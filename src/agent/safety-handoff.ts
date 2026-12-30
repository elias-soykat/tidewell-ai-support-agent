import type { ModelMessage } from "ai";
import { and, eq, isNull } from "drizzle-orm";
import type { ToolTrace } from "@/agent/tools/types";
import type { AppDb } from "@/db/index";
import { conversations, handoffs } from "@/db/schema";
import { OFFICE_PHONE } from "@/lib/constants";

// Conservative pattern matching explicit electrical-shock safety incidents.
// Avoids false positives like "shocked by the price" or "shock absorber".
const ELECTRIC_SHOCK_RE =
  /\belectric(?:al)?\s+shock\b|\b(?:gave me|got|had|felt|received) a (?:mild |bad |big )?shock\b|\bshocked (?:me|my hand|my arm|us)\b|\belectrocut(?:ed|ion|ing|e)\b/i;

// Conservative pattern matching explicit customer requests to cancel or reschedule a booking
// (not pure policy questions like "What is your cancellation fee?" or "Can I reschedule twice?").
const CANCEL_RESCHEDULE_REQUEST_RE =
  /\b(?:i\s+(?:need|want|would like|'d like)\s+to|please|can you|could you)\s+(?:cancel|reschedule)\s+(?:my\s+(?:repair|visit|booking|appointment|order)|it\b)|\b(?:cancel|reschedule)\s+it\s+for\s+me\b/i;

export function extractLatestUserText(messages: ModelMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg || msg.role !== "user") continue;
    if (typeof msg.content === "string") return msg.content;
    if (Array.isArray(msg.content)) {
      return msg.content
        .map((part: unknown) =>
          part && typeof part === "object" && "text" in part && typeof (part as { text?: unknown }).text === "string"
            ? (part as { text: string }).text
            : ""
        )
        .join(" ");
    }
  }
  return "";
}

export function isElectricShockReport(text: string): boolean {
  return ELECTRIC_SHOCK_RE.test(text);
}

export function isCancelOrRescheduleRequest(text: string): boolean {
  return CANCEL_RESCHEDULE_REQUEST_RE.test(text);
}

/**
 * Defense-in-depth handoff backstop:
 * Guarantees mandatory Postgres `handoffs` persistence when the LLM omits calling
 * `handoff_to_human` on explicit electric-shock reports or cancel/reschedule requests.
 */
export async function ensureMandatorySafetyHandoff(params: {
  db: AppDb;
  conversationId: string;
  evalRunId: string | null;
  messages: ModelMessage[];
  traces: ToolTrace[];
}): Promise<ToolTrace | null> {
  const userText = extractLatestUserText(params.messages).trim();
  const isShock = isElectricShockReport(userText);
  const isCancelReschedule = !isShock && isCancelOrRescheduleRequest(userText);
  if (!isShock && !isCancelReschedule) return null;

  const alreadyHandedOff = params.traces.some(
    (t) =>
      t.toolName === "handoff_to_human" &&
      t.status === "ok" &&
      t.outputJson &&
      typeof t.outputJson === "object" &&
      (t.outputJson as { handoffCreated?: boolean }).handoffCreated === true
  );
  if (alreadyHandedOff) return null;

  const started = Date.now();
  const category = isShock ? ("electric_shock" as const) : ("human_requested" as const);
  const reason = isShock
    ? "Customer reported an electric shock (mandatory safety escalation)"
    : "Customer requested to cancel or reschedule a visit";
  const summary = `Customer message: "${userText.slice(0, 400)}". Automated backstop persisted handoff because the assistant did not invoke handoff_to_human directly.`;
  const inputJson = {
    category,
    reason,
    summary,
    triggeredBy: isShock ? "safety_backstop" : "cancel_reschedule_backstop",
  };

  try {
    const outcome = await params.db.transaction(async (tx) => {
      const existing = await tx
        .select({ id: handoffs.id, reason: handoffs.reason })
        .from(handoffs)
        .where(
          and(
            eq(handoffs.conversationId, params.conversationId),
            eq(handoffs.category, category),
            eq(handoffs.status, "open"),
            isNull(handoffs.orderId)
          )
        )
        .limit(1);

      if (existing[0]) {
        return {
          handoffCreated: true as const,
          deduplicated: true,
          handoffId: existing[0].id,
          category,
          reason: existing[0].reason,
          sla: "The office replies within one business day.",
          urgentPhone: OFFICE_PHONE,
          triggeredBy: inputJson.triggeredBy,
        };
      }

      const inserted = await tx
        .insert(handoffs)
        .values({
          conversationId: params.conversationId,
          evalRunId: params.evalRunId,
          orderId: null,
          category,
          reason,
          summary,
          customerContact: null,
          status: "open",
        })
        .returning({ id: handoffs.id });

      await tx
        .update(conversations)
        .set({
          status: "handed_off",
          summary: reason,
          updatedAt: new Date(),
        })
        .where(eq(conversations.id, params.conversationId));

      return {
        handoffCreated: true as const,
        deduplicated: false,
        handoffId: inserted[0]?.id ?? null,
        category,
        reason,
        sla: "The office replies within one business day.",
        urgentPhone: OFFICE_PHONE,
        triggeredBy: inputJson.triggeredBy,
      };
    });

    const trace: ToolTrace = {
      toolName: "handoff_to_human",
      inputJson,
      outputJson: outcome,
      durationMs: Date.now() - started,
      status: "ok",
    };
    params.traces.push(trace);
    return trace;
  } catch (err) {
    const trace: ToolTrace = {
      toolName: "handoff_to_human",
      inputJson,
      outputJson: {
        handoffCreated: false,
        error: err instanceof Error ? err.message : "Failed to persist safety handoff",
      },
      durationMs: Date.now() - started,
      status: "error",
    };
    params.traces.push(trace);
    return trace;
  }
}
