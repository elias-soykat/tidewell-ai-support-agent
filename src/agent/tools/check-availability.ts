import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { tool } from "ai";
import { z } from "zod";
import { orders } from "@/db/schema";
import {
  MAX_JOBS_PER_TECH_WINDOW,
  formatCents,
  type TimeWindow,
} from "@/lib/constants";
import {
  canonicalizeAppliance,
  checkSlotRules,
  resolveNeighbourhoodZone,
} from "@/lib/policy";
import { withToolTrace, type ToolContext } from "@/agent/tools/types";

const TIME_WINDOWS: readonly TimeWindow[] = [
  "08:00-12:00",
  "12:00-16:00",
  "16:00-19:00",
];

function addDaysIso(dateIso: string, days: number): string {
  const d = new Date(`${dateIso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function createCheckAvailabilityTool(ctx: ToolContext) {
  return tool({
    description:
      "Check whether a repair visit slot is serviceable and has technician capacity (max 2 jobs per technician per window). Enforces zones, appliances, excluded brands, Sundays, explicit holidays, Saturday hours, and same-day 10:00 cutoff.",
    inputSchema: z.object({
      neighbourhood: z.string().min(2).describe("Customer neighbourhood, e.g. Eastgate, Pinecrest"),
      appliance: z.string().min(2).describe("Appliance type, e.g. washing machine, electric oven"),
      brand: z.string().optional().describe("Appliance brand (Vellmar and Osterby are excluded)"),
      dateIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Requested date in YYYY-MM-DD"),
      timeWindow: z.enum(["08:00-12:00", "12:00-16:00", "16:00-19:00"]),
    }),
    execute: async (input) =>
      withToolTrace(ctx, "check_availability", input, async () => {
        const zoneInfo = resolveNeighbourhoodZone(input.neighbourhood);
        const rules = checkSlotRules({
          zone: zoneInfo.zone,
          appliance: input.appliance,
          brand: input.brand,
          dateIso: input.dateIso,
          timeWindow: input.timeWindow,
          now: ctx.now,
        });

        if (!rules.allowed) {
          return {
            status: "blocked" as const,
            result: {
              available: false as const,
              code: rules.code,
              reason: rules.reason,
              zone: zoneInfo.zone,
              suggestedAlternatives:
                rules.code === "discontinued_zone" ||
                rules.code === "unknown_zone" ||
                rules.code === "unsupported_appliance" ||
                rules.code === "excluded_brand"
                  ? []
                  : await findNextOpenSlots(ctx, zoneInfo.zone, input.appliance, input.brand),
            },
          };
        }

        const scope = ctx.evalRunId
          ? or(isNull(orders.evalRunId), eq(orders.evalRunId, ctx.evalRunId))
          : isNull(orders.evalRunId);

        const existing = await ctx.db
          .select({
            technician: orders.technician,
            zone: orders.zone,
            appliance: orders.appliance,
          })
          .from(orders)
          .where(
            and(
              eq(orders.scheduledDate, input.dateIso),
              eq(orders.timeWindow, input.timeWindow),
              inArray(orders.status, ["scheduled", "in_progress"]),
              scope
            )
          );

        const countByTech = new Map<string, number>();
        let unassignedMatching = 0;
        for (const row of existing) {
          if (!row.technician) {
            if (
              row.zone === rules.zone &&
              canonicalizeAppliance(row.appliance).appliance ===
                rules.canonicalAppliance
            ) {
              unassignedMatching++;
            }
            continue;
          }
          countByTech.set(row.technician, (countByTech.get(row.technician) ?? 0) + 1);
        }

        const openTechs = rules.eligibleTechnicians
          .map((t) => ({
            name: t.name,
            bookedCount: countByTech.get(t.name) ?? 0,
            remainingSpots: Math.max(
              0,
              MAX_JOBS_PER_TECH_WINDOW - (countByTech.get(t.name) ?? 0)
            ),
          }))
          .filter((t) => t.remainingSpots > 0);

        const netRemainingSpots =
          openTechs.reduce((sum, t) => sum + t.remainingSpots, 0) -
          unassignedMatching;

        if (openTechs.length === 0 || netRemainingSpots <= 0) {
          const alternatives = await findNextOpenSlots(
            ctx,
            rules.zone,
            rules.canonicalAppliance,
            input.brand
          );
          return {
            status: "blocked" as const,
            result: {
              available: false as const,
              code: "capacity_full",
              reason: `All eligible technicians for ${rules.canonicalAppliance} in Zone ${rules.zone} are fully booked (2/2) for ${input.dateIso} ${input.timeWindow}.`,
              suggestedAlternatives: alternatives,
            },
          };
        }

        return {
          status: "ok" as const,
          result: {
            available: true as const,
            zone: rules.zone,
            neighbourhood: zoneInfo.neighbourhood,
            appliance: rules.canonicalAppliance,
            dateIso: input.dateIso,
            timeWindow: input.timeWindow,
            isSameDay: rules.isSameDay,
            openTechniciansCount: openTechs.length,
            fees: {
              diagnosticVisit: "$79.00 (waived if repair approved during same visit)",
              travelFee: formatCents(rules.travelFeeCents),
              sameDaySurcharge: formatCents(rules.sameDaySurchargeCents),
            },
          },
        };
      }),
  });
}

async function findNextOpenSlots(
  ctx: ToolContext,
  zone: "A" | "B" | "DISCONTINUED" | null,
  appliance: string,
  brand?: string
): Promise<Array<{ dateIso: string; timeWindow: TimeWindow }>> {
  if (zone !== "A" && zone !== "B") return [];
  const results: Array<{ dateIso: string; timeWindow: TimeWindow }> = [];
  const scope = ctx.evalRunId
    ? or(isNull(orders.evalRunId), eq(orders.evalRunId, ctx.evalRunId))
    : isNull(orders.evalRunId);

  for (let offset = 0; offset <= 10 && results.length < 3; offset++) {
    const candidateDate = addDaysIso(ctx.now.dateIso, offset);
    for (const timeWindow of TIME_WINDOWS) {
      if (results.length >= 3) break;
      const rule = checkSlotRules({
        zone,
        appliance,
        brand,
        dateIso: candidateDate,
        timeWindow,
        now: ctx.now,
      });
      if (!rule.allowed) continue;

      const existing = await ctx.db
        .select({
          technician: orders.technician,
          zone: orders.zone,
          appliance: orders.appliance,
        })
        .from(orders)
        .where(
          and(
            eq(orders.scheduledDate, candidateDate),
            eq(orders.timeWindow, timeWindow),
            inArray(orders.status, ["scheduled", "in_progress"]),
            scope
          )
        );
      const countByTech = new Map<string, number>();
      let unassignedMatching = 0;
      for (const r of existing) {
        if (!r.technician) {
          if (
            r.zone === rule.zone &&
            canonicalizeAppliance(r.appliance).appliance === rule.canonicalAppliance
          ) {
            unassignedMatching++;
          }
          continue;
        }
        countByTech.set(r.technician, (countByTech.get(r.technician) ?? 0) + 1);
      }
      const totalRemaining = rule.eligibleTechnicians.reduce(
        (sum, t) =>
          sum + Math.max(0, MAX_JOBS_PER_TECH_WINDOW - (countByTech.get(t.name) ?? 0)),
        0
      );
      if (totalRemaining - unassignedMatching > 0) {
        results.push({ dateIso: candidateDate, timeWindow });
      }
    }
  }
  return results;
}
