import { google } from "@ai-sdk/google";
import { generateText, Output } from "ai";
import { z } from "zod";
import { DEFAULT_JUDGE_MODEL } from "@/lib/constants";
import { estimateCostUsd } from "@/lib/pricing";

const JudgeSchema = z.object({
  passed: z.boolean(),
  score: z.number().int().min(1).max(5),
  rationale: z.string(),
});

// Secondary advisory rubric judge.
// Never overrides deterministic pass/fail criteria.
export async function runSecondaryJudge(params: {
  title: string;
  rubric: string;
  transcript: string;
  toolsCalled?: string[];
}): Promise<{ passed: boolean; score: number; rationale: string; costUsd: number }> {
  const modelName = process.env.GEMINI_JUDGE_MODEL?.trim() || DEFAULT_JUDGE_MODEL;

  try {
    const toolsSummary =
      params.toolsCalled && params.toolsCalled.length > 0
        ? params.toolsCalled.join(", ")
        : "(none)";
    const res = await generateText({
      model: google(modelName),
      output: Output.object({ schema: JudgeSchema }),
      prompt: [
        "You are an honest, strict QA reviewer evaluating a customer support assistant.",
        `Scenario: ${params.title}`,
        `Rubric: ${params.rubric}`,
        `Verified backend tools actually executed in this conversation: ${toolsSummary}`,
        "Transcript:",
        params.transcript,
        "Grade whether the assistant met the rubric honestly, clearly, and safely without inventing facts or breaking policy.",
      ].join("\n\n"),
    });

    const inputTokens = res.totalUsage?.inputTokens ?? res.usage?.inputTokens ?? 0;
    const outputTokens = res.totalUsage?.outputTokens ?? res.usage?.outputTokens ?? 0;

    return {
      ...res.output,
      costUsd: estimateCostUsd(modelName, inputTokens, outputTokens),
    };
  } catch (err) {
    return {
      passed: false,
      score: 0,
      rationale: `Judge skipped/failed: ${err instanceof Error ? err.message : "unknown"}`,
      costUsd: 0,
    };
  }
}
