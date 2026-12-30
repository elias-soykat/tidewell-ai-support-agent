import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { tool } from "ai";
import { z } from "zod";
import { conversations, handoffs, orders, refunds } from "@/db/schema";
import { OFFICE_PHONE, formatCents } from "@/lib/constants";
import {
  evaluateRefundPolicy,
  normalizeOrderId,
  verifyOrderIdentity,
} from "@/lib/policy";
import { withToolTrace, type ToolContext } from "@/agent/tools/types";

export function createEvaluateRefundTool(ctx: ToolContext) {
  return tool({
    description:
      "Evaluate and process a refund request deterministically according to refund-policy.md. Verifies customer identity, checks 14-day window & same fault returned, auto-approves itemized refunds <= $150, and escalates > $150, unitemized legacy orders, or unknown payment status to Lena/manager without promising approval.",
    inputSchema: z.object({
      orderId: z.string().min(3),
      phoneLast4: z.string().optional(),
      email: z.string().optional(),
      sameFaultReturned: z
        .boolean()
        .describe("True ONLY if the customer confirms the exact same fault returned after a completed repair"),
      requestedReason: z.string().min(3),
    }),
    execute: async (input) =>
      withToolTrace(ctx, "evaluate_and_process_refund", input, async () => {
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
        if (!order || !verifyOrderIdentity(order, input).verified) {
          return {
            status: "blocked" as const,
            result: {
              verified: false as const,
              message:
                "We couldn't verify an order with those details, so we cannot check or process a refund. Please double-check your details or ask to speak to our office.",
            },
          };
        }

        // C3 fix: Wrap duplicate check + refund write + handoff write in ONE atomic transaction
        // serialized by a Postgres advisory lock on orderId.
        const refundResult = await ctx.db.transaction(async (tx) => {
          const lockKey = `refund:${ctx.evalRunId ?? "prod"}:${order.orderId}`;
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);

          const refundScope = ctx.evalRunId
            ? eq(refunds.evalRunId, ctx.evalRunId)
            : isNull(refunds.evalRunId);

          const existingRefunds = await tx
            .select({ id: refunds.id })
            .from(refunds)
            .where(
              and(
                eq(refunds.orderId, order.orderId),
                inArray(refunds.decision, [
                  "approved",
                  "escalated_manager",
                  "escalated_unitemized",
                  "escalated_payment_unknown",
                ]),
                refundScope
              )
            )
            .limit(1);

          // Relies STRICTLY on structured columns — never reads free-text internalNotes.
          const evaluation = evaluateRefundPolicy({
            order: {
              orderId: order.orderId,
              zone: order.zone,
              status: order.status,
              paid: order.paid,
              scheduledDate: order.scheduledDate,
              updatedAt: order.updatedAt,
              totalAmountCents: order.totalAmountCents,
              diagnosticFeeCents: order.diagnosticFeeCents,
              travelFeeCents: order.travelFeeCents,
              sameDaySurchargeCents: order.sameDaySurchargeCents,
            },
            sameFaultReturned: input.sameFaultReturned,
            hasExistingRefund: existingRefunds.length > 0,
            todayDateIso: ctx.now.dateIso,
          });

          await tx.insert(refunds).values({
            conversationId: ctx.conversationId,
            evalRunId: ctx.evalRunId,
            orderId: order.orderId,
            sameFaultReturned: input.sameFaultReturned,
            requestedReason: input.requestedReason.trim(),
            orderTotalCents: order.totalAmountCents,
            nonRefundableDeductionCents: evaluation.nonRefundableDeductionCents,
            eligibleRefundCents: evaluation.eligibleRefundCents,
            daysSinceCompletion: evaluation.daysSinceCompletion,
            decision: evaluation.decision,
            policyExplanation: evaluation.policyExplanation,
          });

          if (evaluation.requiresHandoff && evaluation.handoffCategory) {
            const existingHandoff = await tx
              .select({ id: handoffs.id })
              .from(handoffs)
              .where(
                and(
                  eq(handoffs.conversationId, ctx.conversationId),
                  eq(handoffs.category, evaluation.handoffCategory),
                  eq(handoffs.orderId, order.orderId),
                  eq(handoffs.status, "open")
                )
              )
              .limit(1);

            const handoffReason = `Refund review required (${evaluation.decision}) for ${order.orderId}`;
            if (!existingHandoff[0]) {
              await tx.insert(handoffs).values({
                conversationId: ctx.conversationId,
                evalRunId: ctx.evalRunId,
                orderId: order.orderId,
                category: evaluation.handoffCategory,
                reason: handoffReason,
                summary: `Customer requested refund on ${order.orderId} (${input.requestedReason.trim()}). ${evaluation.policyExplanation}`,
                customerContact: order.phoneRaw ?? order.email ?? null,
                status: "open",
              });
            }
            await tx
              .update(conversations)
              .set({
                status: "handed_off",
                summary: handoffReason,
                updatedAt: new Date(),
              })
              .where(eq(conversations.id, ctx.conversationId));
          }

          return {
            verified: true as const,
            orderId: order.orderId,
            decision: evaluation.decision,
            eligibleRefundFormatted:
              evaluation.eligibleRefundCents !== null
                ? formatCents(evaluation.eligibleRefundCents)
                : null,
            nonRefundableDeductionFormatted:
              evaluation.nonRefundableDeductionCents !== null
                ? formatCents(evaluation.nonRefundableDeductionCents)
                : null,
            daysSinceCompletion: evaluation.daysSinceCompletion,
            offerWarrantyVisit: evaluation.offerWarrantyVisit,
            handoffCreated: evaluation.requiresHandoff,
            slaMessage: evaluation.requiresHandoff
              ? `Our office/manager will reply within one business day (urgent: ${OFFICE_PHONE}).`
              : null,
            internalAgentNote: evaluation.requiresHandoff
              ? "Do not promise approval or quote an exact payout amount to the customer."
              : null,
            policyExplanation: evaluation.policyExplanation,
          };
        });

        return {
          status: "ok" as const,
          result: refundResult,
        };
      }),
  });
}
