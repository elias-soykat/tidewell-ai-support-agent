import { tool } from "ai";
import { z } from "zod";
import { formatCents } from "@/lib/constants";
import { calculateQuote } from "@/lib/pricing";
import { withToolTrace, type ToolContext } from "@/agent/tools/types";

export function createCalculateQuoteTool(ctx: ToolContext) {
  return tool({
    description:
      "Calculate standard March 2026 fees, typical repair cost ranges, and non-stackable labour-only discounts (Senior 10% vs Tidewell Care 15%). Always rejects expired promo SPRING15.",
    inputSchema: z.object({
      zone: z.enum(["A", "B"]),
      estimatedLabourHours: z.number().min(0.5).max(8).optional().default(1),
      isSameDay: z.boolean().optional().default(false),
      isSenior: z.boolean().optional().default(false),
      isCareMember: z.boolean().optional().default(false),
      promoCode: z.string().optional(),
      repairType: z.string().optional(),
      partsEstimateCents: z.number().int().min(0).optional(),
    }),
    execute: async (input) =>
      withToolTrace(ctx, "calculate_quote_estimate", input, async () => {
        const q = calculateQuote(input);
        return {
          status: "ok" as const,
          result: {
            diagnosticFee: formatCents(q.diagnosticFeeCents),
            diagnosticNote: q.diagnosticNote,
            travelFee: formatCents(q.travelFeeCents),
            sameDaySurcharge: formatCents(q.sameDaySurchargeCents),
            lateCancellationFee: formatCents(q.lateCancellationFeeCents),
            billedLabourHours: q.billedLabourHours,
            labourBeforeDiscount: formatCents(q.labourBeforeDiscountCents),
            appliedDiscount: q.appliedDiscount,
            labourDiscount: formatCents(q.labourDiscountCents),
            labourAfterDiscount: formatCents(q.labourAfterDiscountCents),
            promoExpired: q.promoExpired,
            promoNote: q.promoNote,
            typicalRepairRange: q.typicalRepairRange,
            partsDepositRequired: q.partsDepositRequired,
            disclaimer: q.disclaimer,
          },
        };
      }),
  });
}
