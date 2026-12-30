import crypto from "node:crypto";
import type { ToolTrace } from "@/agent/tools/types";

export interface TurnTelemetryEvent {
  conversationId: string;
  messageId: string;
  modelName: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  citedDocs: string[];
  traces: ToolTrace[];
}

// Optional Langfuse export (Phase 3). Core DB logging always runs in /api/chat.
// Uses Langfuse's standard ingestion HTTP endpoint directly so no SDK delays core builds.
export async function exportOptionalLangfuseTrace(
  event: TurnTelemetryEvent
): Promise<void> {
  const publicKey = process.env.LANGFUSE_PUBLIC_KEY?.trim();
  const secretKey = process.env.LANGFUSE_SECRET_KEY?.trim();
  if (!publicKey || !secretKey) return;

  const baseUrl = (
    process.env.LANGFUSE_BASE_URL?.trim() ||
    process.env.LANGFUSE_BASEURL?.trim() ||
    "https://cloud.langfuse.com"
  ).replace(/\/+$/, "");

  const auth = Buffer.from(`${publicKey}:${secretKey}`).toString("base64");
  const timestamp = new Date().toISOString();

  try {
    await fetch(`${baseUrl}/api/public/ingestion`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        batch: [
          {
            id: crypto.randomUUID(),
            type: "trace-create",
            timestamp,
            body: {
              id: event.messageId,
              sessionId: event.conversationId,
              name: "tidewell-support-turn",
              metadata: {
                model: event.modelName,
                inputTokens: event.inputTokens,
                outputTokens: event.outputTokens,
                costUsd: event.costUsd,
                latencyMs: event.latencyMs,
                citedDocs: event.citedDocs,
                toolCount: event.traces.length,
              },
            },
          },
        ],
      }),
      signal: AbortSignal.timeout(2000),
    });
  } catch {
    // Optional observability must never break customer responses.
  }
}
