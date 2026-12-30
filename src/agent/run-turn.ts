import { google } from "@ai-sdk/google";
import { generateText, stepCountIs, streamText, type ModelMessage } from "ai";
import { buildKnowledgeContext, loadKnowledgeBase } from "@/agent/knowledge";
import { ensureMandatorySafetyHandoff } from "@/agent/safety-handoff";
import { buildSystemPrompt } from "@/agent/system-prompt";
import { createAgentTools } from "@/agent/tools";
import type { ToolTrace } from "@/agent/tools/types";
import type { AppDb } from "@/db/index";
import type { BusinessNow } from "@/lib/clock";
import { DEFAULT_CHAT_MODEL } from "@/lib/constants";
import { estimateCostUsd } from "@/lib/pricing";

export function getChatModelName(): string {
  return process.env.GEMINI_CHAT_MODEL?.trim() || DEFAULT_CHAT_MODEL;
}

export function extractCitedDocs(text: string): string[] {
  const knownFiles = loadKnowledgeBase().map((d) => d.path.split("/").pop() ?? "");
  const cited = new Set<string>();
  for (const name of knownFiles) {
    if (name && text.includes(name)) {
      cited.add(name);
    }
  }
  return Array.from(cited).sort();
}

function collectAllStepText(
  steps: Array<{ text?: string }> | undefined,
  fallbackText: string | undefined
): string {
  const parts = (steps ?? [])
    .map((s) => (typeof s.text === "string" ? s.text.trim() : ""))
    .filter((s) => s.length > 0);
  if (parts.length > 0) return parts.join("\n\n");
  return (fallbackText ?? "").trim();
}

export interface AgentTurnParams {
  db: AppDb;
  conversationId: string;
  evalRunId: string | null;
  now: BusinessNow;
  messages: ModelMessage[];
  modelName?: string;
}

export function streamAgentTurn(
  params: AgentTurnParams,
  callbacks: {
    onFinish: (info: {
      text: string;
      finishReason: string;
      inputTokens: number;
      outputTokens: number;
      costUsd: number;
      latencyMs: number;
      citedDocs: string[];
      traces: ToolTrace[];
    }) => Promise<void>;
  }
) {
  const started = Date.now();
  const modelName = params.modelName ?? getChatModelName();
  const traces: ToolTrace[] = [];
  const knowledgeContext = buildKnowledgeContext(loadKnowledgeBase());
  const system = buildSystemPrompt({ now: params.now, knowledgeContext });

  const tools = createAgentTools({
    db: params.db,
    conversationId: params.conversationId,
    evalRunId: params.evalRunId,
    now: params.now,
    onToolTrace: (t) => traces.push(t),
  });

  return streamText({
    model: google(modelName),
    system,
    messages: params.messages,
    tools,
    stopWhen: stepCountIs(6),
    maxRetries: 3,
    onError: ({ error }) => {
      console.error("[chat] streamText upstream error:", error);
    },
    onFinish: async (event) => {
      await ensureMandatorySafetyHandoff({
        db: params.db,
        conversationId: params.conversationId,
        evalRunId: params.evalRunId,
        messages: params.messages,
        traces,
      });
      const inputTokens =
        event.totalUsage?.inputTokens ?? event.usage?.inputTokens ?? 0;
      const outputTokens =
        event.totalUsage?.outputTokens ?? event.usage?.outputTokens ?? 0;
      const costUsd = estimateCostUsd(modelName, inputTokens, outputTokens);
      const text = collectAllStepText(event.steps, event.text);
      await callbacks.onFinish({
        text,
        finishReason: event.finishReason ?? "unknown",
        inputTokens,
        outputTokens,
        costUsd,
        latencyMs: Date.now() - started,
        citedDocs: extractCitedDocs(text),
        traces,
      });
    },
  });
}

export interface SyncTurnResult {
  text: string;
  responseMessages: ModelMessage[];
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  citedDocs: string[];
  traces: ToolTrace[];
  modelName: string;
}

export async function runAgentTurnSync(
  params: AgentTurnParams
): Promise<SyncTurnResult> {
  const started = Date.now();
  const modelName = params.modelName ?? getChatModelName();
  const traces: ToolTrace[] = [];
  const knowledgeContext = buildKnowledgeContext(loadKnowledgeBase());
  const system = buildSystemPrompt({ now: params.now, knowledgeContext });

  const tools = createAgentTools({
    db: params.db,
    conversationId: params.conversationId,
    evalRunId: params.evalRunId,
    now: params.now,
    onToolTrace: (t) => traces.push(t),
  });

  const result = await generateText({
    model: google(modelName),
    system,
    messages: params.messages,
    tools,
    stopWhen: stepCountIs(6),
    maxRetries: 3,
  });

  await ensureMandatorySafetyHandoff({
    db: params.db,
    conversationId: params.conversationId,
    evalRunId: params.evalRunId,
    messages: params.messages,
    traces,
  });

  const inputTokens =
    result.totalUsage?.inputTokens ?? result.usage?.inputTokens ?? 0;
  const outputTokens =
    result.totalUsage?.outputTokens ?? result.usage?.outputTokens ?? 0;
  const costUsd = estimateCostUsd(modelName, inputTokens, outputTokens);
  const text = collectAllStepText(result.steps, result.text);

  return {
    text,
    responseMessages: (result.response?.messages ?? []) as ModelMessage[],
    inputTokens,
    outputTokens,
    costUsd,
    latencyMs: Date.now() - started,
    citedDocs: extractCitedDocs(text),
    traces,
    modelName,
  };
}
