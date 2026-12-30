import type { AppDb } from "@/db/index";
import type { BusinessNow } from "@/lib/clock";

export interface ToolTrace {
  toolName: string;
  inputJson: unknown;
  outputJson: unknown;
  durationMs: number;
  status: "ok" | "error" | "blocked";
}

export interface ToolContext {
  db: AppDb;
  conversationId: string;
  evalRunId: string | null;
  now: BusinessNow;
  onToolTrace?: (trace: ToolTrace) => void;
}

type ToolOutcome = {
  result: unknown;
  status?: "ok" | "error" | "blocked";
};

export async function withToolTrace<F extends () => Promise<ToolOutcome>>(
  ctx: ToolContext,
  toolName: string,
  inputJson: unknown,
  fn: F
): Promise<Awaited<ReturnType<F>>["result"]> {
  const started = Date.now();
  try {
    const outcome = await fn();
    const status = outcome.status ?? "ok";
    ctx.onToolTrace?.({
      toolName,
      inputJson,
      outputJson: outcome.result,
      durationMs: Date.now() - started,
      status,
    });
    return outcome.result as Awaited<ReturnType<F>>["result"];
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown tool error";
    ctx.onToolTrace?.({
      toolName,
      inputJson,
      outputJson: { error: true, message },
      durationMs: Date.now() - started,
      status: "error",
    });
    throw err;
  }
}
