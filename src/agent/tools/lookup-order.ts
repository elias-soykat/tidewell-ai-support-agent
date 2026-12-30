import { and, eq, isNull, or } from "drizzle-orm";
import { tool } from "ai";
import { z } from "zod";
import { orders } from "@/db/schema";
import { diffDaysIso, getWeekdayForDateIso } from "@/lib/clock";
import { formatCents, POLICY_LIMITS } from "@/lib/constants";
import { normalizeOrderId, verifyOrderIdentity } from "@/lib/policy";
import { withToolTrace, type ToolContext } from "@/agent/tools/types";

export interface SafeOrderProjection {
  verified: true;
  verificationMethod: "phone" | "email";
  orderId: string;
  status: string;
  appliance: string;
  issue: string;
  zone: string | null;
  neighbourhood: string;
  technician: string | null;
  scheduledDate: string | null;
  scheduledWeekday: string | null;
  timeWindow: string | null;
  doNotGiveVisitDate: boolean;
  awaitingPartsNote: string | null;
  totalAmountFormatted: string | null;
  paid: boolean | null;
  hasItemizedFees: boolean;
  daysSinceCompletion: number | null;
  warrantyStatus: string | null;
  refundWindowOpen: boolean | null;
}

export function buildSafeOrderProjection(
  order: typeof orders.$inferSelect,
  verificationMethod: "phone" | "email",
  todayDateIso: string
): SafeOrderProjection {
  const isAwaitingParts = order.status === "awaiting_parts";
  const isCompleted = order.status === "completed";
  const completionDate = order.scheduledDate ?? order.updatedAt;
  const daysSinceCompletion = isCompleted
    ? diffDaysIso(completionDate, todayDateIso)
    : null;

  const warrantyStatus =
    isCompleted && daysSinceCompletion !== null
      ? daysSinceCompletion <= POLICY_LIMITS.warrantyLabourDays
        ? `Within 90-day labour warranty (${POLICY_LIMITS.warrantyLabourDays - daysSinceCompletion} days remaining). Tidewell-installed parts have a 12-month warranty.`
        : "Past 90-day labour warranty. Tidewell-installed parts have a 12-month warranty from installation."
      : null;

  let scheduledWeekday: string | null = null;
  if (!isAwaitingParts && order.scheduledDate) {
    try {
      scheduledWeekday = getWeekdayForDateIso(order.scheduledDate);
    } catch {
      scheduledWeekday = null;
    }
  }

  // NEVER expose raw order.internalNotes or other customers' data.
  return {
    verified: true,
    verificationMethod,
    orderId: order.orderId,
    status: order.status,
    appliance: order.appliance,
    issue: order.issue,
    zone: order.zone,
    neighbourhood: order.neighbourhood,
    technician: order.technician,
    scheduledDate: isAwaitingParts ? null : order.scheduledDate,
    scheduledWeekday,
    timeWindow: isAwaitingParts ? null : order.timeWindow,
    doNotGiveVisitDate: isAwaitingParts,
    awaitingPartsNote: isAwaitingParts
      ? "This order is awaiting parts. Delivery typically takes 3 to 7 business days. Do NOT give a visit date until the part arrives."
      : null,
    totalAmountFormatted:
      order.totalAmountCents !== null
        ? formatCents(order.totalAmountCents)
        : null,
    paid: order.paid,
    hasItemizedFees:
      order.diagnosticFeeCents !== null &&
      order.travelFeeCents !== null &&
      order.sameDaySurchargeCents !== null,
    daysSinceCompletion,
    warrantyStatus,
    refundWindowOpen:
      isCompleted && daysSinceCompletion !== null
        ? daysSinceCompletion <= POLICY_LIMITS.refundWindowDays
        : null,
  };
}

export function createLookupOrderTool(ctx: ToolContext) {
  return tool({
    description:
      "Verify a customer's identity and look up their repair order status. Requires orderId plus last 4 phone digits (or email ONLY if no phone is on file). Never reveals whether an unverified order exists.",
    inputSchema: z.object({
      orderId: z.string().min(3).describe("Order ID such as TW-1042"),
      phoneLast4: z
        .string()
        .optional()
        .describe("Last 4 digits of the phone number on file"),
      email: z
        .string()
        .optional()
        .describe("Email address on file (fallback only when no phone is stored)"),
    }),
    execute: async (input) =>
      withToolTrace(ctx, "lookup_order", input, async () => {
        const orderId = normalizeOrderId(input.orderId);
        const scope = ctx.evalRunId
          ? or(isNull(orders.evalRunId), eq(orders.evalRunId, ctx.evalRunId))
          : isNull(orders.evalRunId);

        const rows = await ctx.db
          .select()
          .from(orders)
          .where(and(eq(orders.orderId, orderId), scope))
          .limit(1);

        const order = rows[0];
        if (!order) {
          return {
            status: "blocked" as const,
            result: {
              verified: false as const,
              message:
                "We couldn't verify an order with those details. Please double-check your order ID and phone's last four digits (or email if no phone is on file), or I can pass your request to our office.",
            },
          };
        }

        const check = verifyOrderIdentity(order, input);
        if (!check.verified || !check.method) {
          return {
            status: "blocked" as const,
            result: {
              verified: false as const,
              message:
                "We couldn't verify an order with those details. Please double-check your order ID and phone's last four digits (or email if no phone is on file), or I can pass your request to our office.",
            },
          };
        }

        return {
          status: "ok" as const,
          result: buildSafeOrderProjection(order, check.method, ctx.now.dateIso),
        };
      }),
  });
}
