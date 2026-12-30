import type { ModelMessage } from "ai";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { getChatModelName, streamAgentTurn } from "@/agent/run-turn";
import { getDb } from "@/db/index";
import { conversations, messages, toolRuns } from "@/db/schema";
import { parseChatRequestBody } from "@/lib/chat-request";
import { getBusinessNow } from "@/lib/clock";
import { checkRateLimit } from "@/lib/rate-limit";
import { exportOptionalLangfuseTrace } from "@/lib/telemetry";

export const maxDuration = 60;

function formatSafeStreamError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  console.error("[chat] SSE stream error:", error);
  if (/503|unavailable|high demand|overloaded/i.test(msg)) {
    return "Support AI is temporarily busy due to high demand. Please click Retry or call (555) 010-0100.";
  }
  if (/429|rate limit|quota|resource_exhausted/i.test(msg)) {
    return "Too many requests right now. Please wait a moment and click Retry.";
  }
  return "Connection interrupted before the reply finished. Please click Retry or call (555) 010-0100.";
}

export async function POST(req: Request) {
  try {
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    const rl = await checkRateLimit(ip);
    if (!rl.allowed) {
      return Response.json(
        { error: "Too many messages sent quickly. Please wait a moment." },
        { status: 429 }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return Response.json({ error: "Invalid JSON request." }, { status: 400 });
    }

    const parsed = parseChatRequestBody(rawBody);
    if (!parsed.ok) {
      return Response.json({ error: parsed.error }, { status: parsed.status });
    }

    const { latestUserText } = parsed;

    const db = getDb();
    const now = getBusinessNow();

    let conversationId = parsed.conversationId;
    if (conversationId) {
      const existing = await db
        .select({ id: conversations.id })
        .from(conversations)
        .where(
          and(eq(conversations.id, conversationId), isNull(conversations.evalRunId))
        )
        .limit(1);
      if (!existing[0]) {
        conversationId = null;
      }
    }

    if (!conversationId) {
      const created = await db
        .insert(conversations)
        .values({
          evalRunId: null,
          status: "active",
          summary: latestUserText.slice(0, 120),
        })
        .returning({ id: conversations.id });
      conversationId = created[0]!.id;
    }

    // Load authoritative transcript from Postgres (never trusting client assistant/tool spoofs).
    const existingHistory = await db
      .select({ role: messages.role, content: messages.content })
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(asc(messages.createdAt));

    const lastRow = existingHistory[existingHistory.length - 1];
    const isDuplicateRetry =
      lastRow?.role === "user" && lastRow.content === latestUserText;

    // Persist incoming user message BEFORE calling the model (skip duplicate on retry).
    if (!isDuplicateRetry) {
      await db.insert(messages).values({
        conversationId,
        role: "user",
        content: latestUserText,
        citedDocs: [],
      });
    }

    const historyRows = isDuplicateRetry
      ? existingHistory
      : [...existingHistory, { role: "user" as const, content: latestUserText }];

    const modelMessages: ModelMessage[] = historyRows
      .filter((r) => r.role === "user" || r.role === "assistant")
      .slice(-40)
      .map((r) => ({
        role: r.role as "user" | "assistant",
        content: r.content,
      }));

    const modelName = getChatModelName();

    const streamResult = streamAgentTurn(
      {
        db,
        conversationId,
        evalRunId: null,
        now,
        messages: modelMessages,
        modelName,
      },
      {
        onFinish: async (info) => {
          // Do not persist broken/truncated replies when no tool action ran, so Retry stays clean.
          const completedNormally =
            info.finishReason === "stop" || info.finishReason === "length";
          if (!completedNormally && info.traces.length === 0) {
            console.warn(
              `[chat] skipping truncated assistant save (conv=${conversationId}, finishReason=${info.finishReason}, len=${info.text.length})`
            );
            return;
          }

          try {
            const inserted = await db
              .insert(messages)
              .values({
                conversationId: conversationId!,
                role: "assistant",
                content: info.text || "(Action completed)",
                citedDocs: info.citedDocs,
                inputTokens: info.inputTokens,
                outputTokens: info.outputTokens,
                costUsd: info.costUsd.toFixed(6),
                latencyMs: info.latencyMs,
              })
              .returning({ id: messages.id });

            const assistantMessageId = inserted[0]!.id;

            if (info.traces.length > 0) {
              await db.insert(toolRuns).values(
                info.traces.map((t) => ({
                  conversationId: conversationId!,
                  messageId: assistantMessageId,
                  toolName: t.toolName,
                  inputJson: t.inputJson,
                  outputJson: t.outputJson,
                  durationMs: t.durationMs,
                  status: t.status,
                }))
              );
            }

            await db
              .update(conversations)
              .set({
                totalInputTokens: sql`${conversations.totalInputTokens} + ${info.inputTokens}`,
                totalOutputTokens: sql`${conversations.totalOutputTokens} + ${info.outputTokens}`,
                estimatedCostUsd: sql`(${conversations.estimatedCostUsd}::numeric + ${info.costUsd})::numeric(10,6)`,
                updatedAt: new Date(),
              })
              .where(eq(conversations.id, conversationId!));

            await exportOptionalLangfuseTrace({
              conversationId: conversationId!,
              messageId: assistantMessageId,
              modelName,
              inputTokens: info.inputTokens,
              outputTokens: info.outputTokens,
              costUsd: info.costUsd,
              latencyMs: info.latencyMs,
              citedDocs: info.citedDocs,
              traces: info.traces,
            });
          } catch (persistErr) {
            // Never turn a completed customer response into an error banner on transient DB blip.
            console.error("[chat] onFinish persistence error:", persistErr);
          }
        },
      }
    );

    const response = streamResult.toUIMessageStreamResponse({
      onError: formatSafeStreamError,
    });
    response.headers.set("x-conversation-id", conversationId);
    return response;
  } catch (err) {
    console.error("Chat API error:", err);
    return Response.json(
      { error: "Unable to process your message right now. Please try again." },
      { status: 500 }
    );
  }
}
