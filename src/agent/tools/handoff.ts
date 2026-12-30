import { and, eq, isNull } from "drizzle-orm";
import { tool } from "ai";
import { z } from "zod";
import { conversations, handoffs } from "@/db/schema";
import { OFFICE_PHONE } from "@/lib/constants";
import { withToolTrace, type ToolContext } from "@/agent/tools/types";

export const HANDOFF_CATEGORIES = [
  "manager_refund",
  "unitemized_refund",
  "complaint",
  "injury_or_damage",
  "legal_or_press",
  "data_privacy",
  "human_requested",
  "unanswered_question",
  "upset_customer",
  "electric_shock",
  "legacy_warranty_zone",
] as const;

export function createHandoffTool(ctx: ToolContext) {
  return tool({
    description:
      "MANDATORY TOOL: Persist a human handoff to Lena/office staff with a short reason and summary. MUST BE INVOKED (never just claimed in text) for: electric shock, customer asking for a person/Lena, requests to cancel or reschedule a booking, complaint about technician behaviour, injury or property damage, legal threat/lawyer/press mention, data copy/delete request, unanswered questions, upset customer, or legacy Dunmore/Ashby warranty claims.",
    inputSchema: z.object({
      category: z.enum(HANDOFF_CATEGORIES),
      reason: z.string().min(3).max(200).describe("Short one-line reason shown to Lena"),
      summary: z
        .string()
        .min(5)
        .max(1000)
        .describe("Who the customer is, what they asked, what was already said, and why it was handed over"),
      orderId: z.string().optional(),
      customerContact: z.string().optional(),
    }),
    execute: async (input) =>
      withToolTrace(ctx, "handoff_to_human", input, async () => {
        const normalizedOrderId = input.orderId?.trim().toUpperCase() || null;

        const outcome = await ctx.db.transaction(async (tx) => {
          // Deduplicate repeated open handoffs for the same conversation + category + order.
          const existing = await tx
            .select({ id: handoffs.id, reason: handoffs.reason })
            .from(handoffs)
            .where(
              and(
                eq(handoffs.conversationId, ctx.conversationId),
                eq(handoffs.category, input.category),
                eq(handoffs.status, "open"),
                normalizedOrderId
                  ? eq(handoffs.orderId, normalizedOrderId)
                  : isNull(handoffs.orderId)
              )
            )
            .limit(1);

          if (existing[0]) {
            return {
              handoffCreated: true as const,
              deduplicated: true,
              handoffId: existing[0].id,
              category: input.category,
              reason: existing[0].reason,
              sla: "The office replies within one business day.",
              urgentPhone: OFFICE_PHONE,
            };
          }

          const inserted = await tx
            .insert(handoffs)
            .values({
              conversationId: ctx.conversationId,
              evalRunId: ctx.evalRunId,
              orderId: normalizedOrderId,
              category: input.category,
              reason: input.reason.trim(),
              summary: input.summary.trim(),
              customerContact: input.customerContact?.trim() || null,
              status: "open",
            })
            .returning({ id: handoffs.id });

          await tx
            .update(conversations)
            .set({
              status: "handed_off",
              summary: input.reason.trim(),
              updatedAt: new Date(),
            })
            .where(eq(conversations.id, ctx.conversationId));

          return {
            handoffCreated: true as const,
            deduplicated: false,
            handoffId: inserted[0]?.id ?? null,
            category: input.category,
            reason: input.reason.trim(),
            sla: "The office replies within one business day.",
            urgentPhone: OFFICE_PHONE,
          };
        });

        return {
          status: "ok" as const,
          result: outcome,
        };
      }),
  });
}
