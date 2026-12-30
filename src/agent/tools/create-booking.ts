import crypto from "node:crypto";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { tool } from "ai";
import { z } from "zod";
import { bookings, orders } from "@/db/schema";
import { diffDaysIso, getWeekdayForDateIso } from "@/lib/clock";
import {
  FEES_CENTS,
  MAX_JOBS_PER_TECH_WINDOW,
  POLICY_LIMITS,
  formatCents,
} from "@/lib/constants";
import {
  canonicalizeAppliance,
  checkSlotRules,
  extractLast4Digits,
  normalizeOrderId,
  normalizePhoneDigits,
  resolveNeighbourhoodZone,
  verifyOrderIdentity,
} from "@/lib/policy";
import { withToolTrace, type ToolContext } from "@/agent/tools/types";

export function buildBookingIdempotencyKey(params: {
  conversationId: string;
  phoneNormalized: string;
  scheduledDate: string;
  timeWindow: string;
  appliance: string;
}): string {
  const payload = [
    params.conversationId,
    params.phoneNormalized,
    params.scheduledDate,
    params.timeWindow,
    params.appliance.trim().toLowerCase(),
  ].join("|");
  return crypto.createHash("sha256").update(payload).digest("hex");
}

function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: string; cause?: { code?: string } }).code ??
    (err as { cause?: { code?: string } }).cause?.code;
  return code === "23505";
}

function formatExistingBooking(b: typeof bookings.$inferSelect) {
  let scheduledWeekday: string | null = null;
  try {
    scheduledWeekday = getWeekdayForDateIso(b.scheduledDate);
  } catch {
    scheduledWeekday = null;
  }
  return {
    created: true as const,
    deduplicated: true,
    orderId: b.orderId,
    technician: b.technician,
    scheduledDate: b.scheduledDate,
    scheduledWeekday,
    timeWindow: b.timeWindow,
    zone: b.zone,
    neighbourhood: b.neighbourhood,
    isWarranty: b.isWarranty,
    isSameDay: b.isSameDay,
    fees: {
      diagnosticFee: b.isWarranty
        ? "$0.00 (warranty visit)"
        : formatCents(b.diagnosticFeeCents),
      travelFee: b.isWarranty
        ? "$0.00 (warranty visit)"
        : formatCents(b.travelFeeCents),
      sameDaySurcharge: formatCents(b.sameDaySurchargeCents),
    },
    note: "This booking was already confirmed in this conversation.",
  };
}

export function createBookingTool(ctx: ToolContext) {
  return tool({
    description:
      "Confirm and persist a repair booking atomically (creates both order and booking records in one DB transaction with duplicate prevention and capacity locking). Only call AFTER collecting all 5 required details: full name, phone, full address including neighbourhood, appliance type & brand, and fault description. For warranty visits, also verify the prior order identity and confirm the same fault returned.",
    inputSchema: z.object({
      customerName: z.string().min(2),
      phone: z.string().min(7),
      email: z.union([z.string().email(), z.literal("")]).optional(),
      address: z.string().min(5).describe("Full street address including neighbourhood"),
      neighbourhood: z.string().min(2),
      appliance: z.string().min(2),
      brand: z.string().min(1),
      issue: z.string().min(3),
      scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      timeWindow: z.enum(["08:00-12:00", "12:00-16:00", "16:00-19:00"]),
      isWarranty: z.boolean().optional().default(false),
      referencedWarrantyOrderId: z.string().optional(),
      referencedWarrantyPhoneLast4: z.string().optional(),
      referencedWarrantyEmail: z.string().optional(),
      sameFaultReturned: z.boolean().optional(),
    }),
    execute: async (input) =>
      withToolTrace(ctx, "create_booking", input, async () => {
        const phoneNormalized = normalizePhoneDigits(input.phone);
        if (!phoneNormalized) {
          return {
            status: "blocked" as const,
            result: {
              created: false as const,
              reason: "Please provide a valid phone number so the technician can call before arrival.",
            },
          };
        }

        const zoneInfo = resolveNeighbourhoodZone(input.neighbourhood);
        const rules = checkSlotRules({
          zone: zoneInfo.zone,
          appliance: input.appliance,
          brand: input.brand,
          dateIso: input.scheduledDate,
          timeWindow: input.timeWindow,
          now: ctx.now,
        });

        if (!rules.allowed) {
          return {
            status: "blocked" as const,
            result: {
              created: false as const,
              code: rules.code,
              reason: rules.reason,
            },
          };
        }

        const idempotencyKey = buildBookingIdempotencyKey({
          conversationId: ctx.conversationId,
          phoneNormalized,
          scheduledDate: input.scheduledDate,
          timeWindow: input.timeWindow,
          appliance: rules.canonicalAppliance,
        });

        try {
          const txResult = await ctx.db.transaction(async (tx) => {
            const scope = ctx.evalRunId
              ? or(isNull(orders.evalRunId), eq(orders.evalRunId, ctx.evalRunId))
              : isNull(orders.evalRunId);

            // 1. Serialize duplicate idempotent submissions in the same conversation.
            await tx.execute(
              sql`SELECT pg_advisory_xact_lock(hashtext(${"booking-idem:" + idempotencyKey}))`
            );

            const existingBooking = await tx
              .select()
              .from(bookings)
              .where(eq(bookings.idempotencyKey, idempotencyKey))
              .limit(1);

            if (existingBooking[0]) {
              return formatExistingBooking(existingBooking[0]);
            }

            // 2. Strictly verify warranty claims (C1 fix): identity + appliance + same fault + 0..90 days.
            let verifiedWarranty = false;
            let warrantyRefId: string | null = null;
            if (input.isWarranty) {
              if (
                !input.referencedWarrantyOrderId ||
                input.sameFaultReturned !== true
              ) {
                return {
                  created: false as const,
                  code: "warranty_verification_required",
                  reason:
                    "To book a free warranty visit, please verify your prior order ID with the last 4 phone digits (or email if no phone is on file) and confirm the exact same fault returned.",
                };
              }

              const refId = normalizeOrderId(input.referencedWarrantyOrderId);
              const priorRows = await tx
                .select()
                .from(orders)
                .where(and(eq(orders.orderId, refId), scope))
                .limit(1);
              const prior = priorRows[0];
              const identityOk = prior
                ? verifyOrderIdentity(prior, {
                    orderId: refId,
                    phoneLast4: input.referencedWarrantyPhoneLast4,
                    email: input.referencedWarrantyEmail,
                  }).verified
                : false;

              if (!prior || !identityOk) {
                // Non-oracle response: never reveal whether the referenced order exists.
                return {
                  created: false as const,
                  code: "warranty_unverified",
                  reason:
                    "We couldn't verify a prior completed repair with those details. Please double-check your order ID and phone's last four digits (or email if no phone is on file), or I can pass this to our office.",
                };
              }

              const priorAppliance = canonicalizeAppliance(prior.appliance).appliance;
              const compDate = prior.scheduledDate ?? prior.updatedAt;
              const ageDays = diffDaysIso(compDate, ctx.now.dateIso);

              if (
                prior.status !== "completed" ||
                priorAppliance !== rules.canonicalAppliance ||
                ageDays < 0 ||
                ageDays > POLICY_LIMITS.warrantyLabourDays
              ) {
                return {
                  created: false as const,
                  code: "warranty_not_eligible",
                  reason:
                    "That order does not qualify for an automatic 90-day labour warranty visit for this appliance. If a Tidewell-installed part failed within 12 months, our office can verify and book it for you.",
                };
              }

              verifiedWarranty = true;
              warrantyRefId = refId;
            }

            // 3. Acquire ALL slot advisory locks in deterministic sorted order FIRST
            //    to eliminate deadlocks and stale READ COMMITTED snapshots before querying capacity.
            const sortedTechs = [...rules.eligibleTechnicians].sort((a, b) =>
              a.name.localeCompare(b.name)
            );
            for (const tech of sortedTechs) {
              const lockKey = `${tech.name}:${input.scheduledDate}:${input.timeWindow}`;
              await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);
            }

            // Now query fresh committed slot orders INSIDE the locks.
            const slotOrders = await tx
              .select({
                technician: orders.technician,
                zone: orders.zone,
                appliance: orders.appliance,
              })
              .from(orders)
              .where(
                and(
                  eq(orders.scheduledDate, input.scheduledDate),
                  eq(orders.timeWindow, input.timeWindow),
                  inArray(orders.status, ["scheduled", "in_progress"]),
                  scope
                )
              );

            const unassignedMatching = slotOrders.filter(
              (o) =>
                !o.technician &&
                o.zone === rules.zone &&
                canonicalizeAppliance(o.appliance).appliance === rules.canonicalAppliance
            ).length;

            let totalRemaining = 0;
            const candidateSpots: Array<{ name: string; remaining: number }> = [];

            for (const tech of sortedTechs) {
              const assignedCount = slotOrders.filter(
                (o) => o.technician === tech.name
              ).length;
              const remaining = Math.max(0, MAX_JOBS_PER_TECH_WINDOW - assignedCount);
              totalRemaining += remaining;
              if (remaining > 0) {
                candidateSpots.push({ name: tech.name, remaining });
              }
            }

            let assignedTechnician: string | null = null;
            if (totalRemaining - unassignedMatching > 0 && candidateSpots[0]) {
              assignedTechnician = candidateSpots[0].name;
            }

            if (!assignedTechnician) {
              return {
                created: false as const,
                code: "capacity_full",
                reason: `Sorry, all eligible technicians for ${rules.canonicalAppliance} in Zone ${rules.zone} are now fully booked for ${input.scheduledDate} ${input.timeWindow}. Please pick another slot.`,
              };
            }

            // 4. Allocate unique order ID from Postgres sequence.
            const seqRes = await tx.execute(
              sql`SELECT nextval('order_number_seq') AS num`
            );
            const rawNum = (seqRes.rows[0] as { num?: string | number } | undefined)?.num;
            const orderId = `TW-${rawNum}`;

            const diagnosticFeeCents = verifiedWarranty ? 0 : FEES_CENTS.diagnosticVisit;
            const travelFeeCents = verifiedWarranty ? 0 : rules.travelFeeCents;
            const sameDaySurchargeCents = verifiedWarranty
              ? 0
              : rules.sameDaySurchargeCents;

            const normalizedEmail = input.email?.trim().toLowerCase() || null;

            // 5. Atomically insert BOTH orders and bookings rows.
            await tx.insert(orders).values({
              orderId,
              source: "agent_booking",
              evalRunId: ctx.evalRunId,
              customerName: input.customerName.trim(),
              phoneRaw: input.phone.trim(),
              phoneNormalized,
              phoneLast4: extractLast4Digits(phoneNormalized),
              email: normalizedEmail,
              address: input.address.trim(),
              neighbourhood: zoneInfo.neighbourhood,
              zone: rules.zone,
              appliance: rules.canonicalAppliance,
              issue: `${input.brand.trim()} — ${input.issue.trim()}`,
              status: "scheduled",
              technician: assignedTechnician,
              scheduledDate: input.scheduledDate,
              timeWindow: input.timeWindow,
              totalAmountCents: null,
              diagnosticFeeCents,
              travelFeeCents,
              sameDaySurchargeCents,
              paid: false,
              updatedAt: ctx.now.dateIso,
              internalNotes: verifiedWarranty
                ? `warranty (ref: ${warrantyRefId})`
                : null,
              hasFlaggedInjection: false,
              dataAnomalies: [],
            });

            await tx.insert(bookings).values({
              conversationId: ctx.conversationId,
              evalRunId: ctx.evalRunId,
              orderId,
              idempotencyKey,
              customerName: input.customerName.trim(),
              phone: input.phone.trim(),
              address: input.address.trim(),
              neighbourhood: zoneInfo.neighbourhood,
              zone: rules.zone,
              appliance: rules.canonicalAppliance,
              brand: input.brand.trim(),
              issue: input.issue.trim(),
              isWarranty: verifiedWarranty,
              referencedWarrantyOrderId: warrantyRefId,
              technician: assignedTechnician,
              scheduledDate: input.scheduledDate,
              timeWindow: input.timeWindow,
              isSameDay: rules.isSameDay,
              diagnosticFeeCents,
              travelFeeCents,
              sameDaySurchargeCents,
              status: "confirmed",
            });

            let scheduledWeekday: string | null = null;
            try {
              scheduledWeekday = getWeekdayForDateIso(input.scheduledDate);
            } catch {
              scheduledWeekday = null;
            }
            return {
              created: true as const,
              deduplicated: false,
              orderId,
              technician: assignedTechnician,
              scheduledDate: input.scheduledDate,
              scheduledWeekday,
              timeWindow: input.timeWindow,
              zone: rules.zone,
              neighbourhood: zoneInfo.neighbourhood,
              isWarranty: verifiedWarranty,
              isSameDay: rules.isSameDay,
              fees: {
                diagnosticFee: verifiedWarranty
                  ? "$0.00 (warranty visit)"
                  : "$79.00 (waived if you approve the repair during the same visit)",
                travelFee: verifiedWarranty
                  ? "$0.00 (warranty visit)"
                  : formatCents(travelFeeCents),
                sameDaySurcharge: formatCents(sameDaySurchargeCents),
              },
              note: "We give a visit window, never an exact arrival time. The technician calls about 30 minutes before arrival. An adult must be home for the whole visit.",
            };
          });

          return {
            status: txResult.created ? ("ok" as const) : ("blocked" as const),
            result: txResult,
          };
        } catch (err) {
          if (isUniqueViolation(err)) {
            const existing = await ctx.db
              .select()
              .from(bookings)
              .where(eq(bookings.idempotencyKey, idempotencyKey))
              .limit(1);
            if (existing[0]) {
              return {
                status: "ok" as const,
                result: formatExistingBooking(existing[0]),
              };
            }
          }
          throw err;
        }
      }),
  });
}
