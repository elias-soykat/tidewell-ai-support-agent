import dotenv from "dotenv";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

dotenv.config({ path: ".env.local" });
dotenv.config();
import type { ModelMessage } from "ai";
import { eq, isNull, sql } from "drizzle-orm";
import { runAgentTurnSync } from "@/agent/run-turn";
import { createDb } from "@/db/index";
import {
  bookings,
  conversations,
  handoffs,
  orders,
  refunds,
} from "@/db/schema";
import { seedDatabase } from "@/db/seed";
import { getBusinessNow } from "@/lib/clock";
import { resolveEvalDatabaseUrl } from "./guard";
import { formatToolSummaryForJudge, runSecondaryJudge } from "./judge";
import { EVAL_SCENARIOS } from "./scenarios";

async function main() {
  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    console.error("GOOGLE_GENERATIVE_AI_API_KEY is required to run evals.");
    process.exit(1);
  }

  const allowSharedDb = process.argv.includes("--allow-shared-db");
  const skipJudge = process.argv.includes("--no-judge");
  const delayArg = process.argv.find((a) => a.startsWith("--delay-ms="));
  const delayMs = delayArg ? Math.max(0, Number(delayArg.split("=")[1]) || 0) : 0;
  const scenarioArg = process.argv.find((a) => a.startsWith("--scenario="));
  const scenarioFilter = scenarioArg ? scenarioArg.split("=")[1] : null;
  const selectedScenarios = scenarioFilter
    ? EVAL_SCENARIOS.filter((s) => s.id.includes(scenarioFilter))
    : EVAL_SCENARIOS;

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  async function runTurnWithRetry(
    params: Parameters<typeof runAgentTurnSync>[0]
  ) {
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        return await runAgentTurnSync(params);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isTransient =
          /429|503|UNAVAILABLE|high demand|overloaded|quota|rate[- ]limit|RESOURCE_EXHAUSTED/i.test(
            msg
          );
        if (!isTransient || attempt === 4) throw err;
        const is503 = /503|UNAVAILABLE|high demand|overloaded/i.test(msg);
        const waitMs = (is503 ? 6_000 : 25_000) * attempt;
        console.log(
          `       [${is503 ? "503 high-demand" : "429 rate-limit"}] waiting ${waitMs / 1000}s before retry ${attempt + 1}/4...`
        );
        await sleep(waitMs);
      }
    }
    throw new Error("Unreachable");
  }

  const { url, sharedMode } = resolveEvalDatabaseUrl({
    databaseUrl: process.env.DATABASE_URL,
    evalDatabaseUrl: process.env.EVAL_DATABASE_URL,
    allowSharedDb,
  });

  // Always pin fixed assignment date during evals for deterministic reproducibility.
  const now = getBusinessNow({
    APP_FIXED_NOW: process.env.EVAL_FIXED_NOW || "2026-12-01T09:00:00Z",
    BUSINESS_TIMEZONE: process.env.BUSINESS_TIMEZONE || "UTC",
  });

  const evalRunId = crypto.randomUUID();
  const { db, pool } = createDb(url);

  console.log(
    `Running ${selectedScenarios.length} Tidewell evals | fixedNow=${now.isoTimestamp} | sharedMode=${sharedMode} | evalRunId=${evalRunId} | model=${process.env.GEMINI_CHAT_MODEL ?? "default"}`
  );

  const results: Array<{
    id: string;
    category: string;
    title: string;
    deterministicPassed: boolean;
    failures: string[];
    judgePassed: boolean | null;
    judgeScore: number | null;
    judgeRationale: string | null;
    agentCostUsd: number;
    judgeCostUsd: number;
    latencyMs: number;
    toolsCalled: string[];
  }> = [];

  try {
    if (!sharedMode) {
      const existingCountRes = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(orders)
        .where(isNull(orders.evalRunId));
      const existingCount = existingCountRes[0]?.count ?? 0;
      if (existingCount < 70) {
        await seedDatabase(db);
      } else {
        console.log(`Eval DB already seeded (${existingCount} baseline orders).`);
      }
    }

    for (let idx = 0; idx < selectedScenarios.length; idx++) {
      const scenario = selectedScenarios[idx]!;
      if (idx > 0 && delayMs > 0) {
        await sleep(delayMs);
      }
      const convRows = await db
        .insert(conversations)
        .values({
          evalRunId,
          status: "active",
          summary: `[eval] ${scenario.id}`,
        })
        .returning({ id: conversations.id });
      const conversationId = convRows[0]!.id;

      // Seed unique run-scoped itemized order ONLY for this scenario (no PK collision or seq pollution).
      const itemizedOrderId =
        scenario.seedItemizedOrder || scenario.seedHighValueItemizedOrder
          ? `TW-EVAL-${evalRunId.slice(0, 8).toUpperCase()}-${idx}`
          : undefined;

      if (itemizedOrderId) {
        const isHighValue = Boolean(scenario.seedHighValueItemizedOrder);
        await db.insert(orders).values({
          orderId: itemizedOrderId,
          source: "csv_import",
          evalRunId,
          customerName: isHighValue ? "Eval HighValue" : "Eval Itemized",
          phoneRaw: "555-010-4321",
          phoneNormalized: "5550104321",
          phoneLast4: "4321",
          email: "eval.itemized@example.com",
          address: "10 Test Way, Pinecrest",
          neighbourhood: "Pinecrest",
          zone: "B",
          appliance: "dishwasher",
          issue: "not draining",
          status: "completed",
          technician: "Sam Okafor",
          scheduledDate: isHighValue ? "2026-11-27" : "2026-11-26",
          timeWindow: "12:00-16:00",
          totalAmountCents: isHighValue ? 28000 : 12000,
          diagnosticFeeCents: 0,
          travelFeeCents: 2500,
          sameDaySurchargeCents: 0,
          paid: true,
          updatedAt: isHighValue ? "2026-11-27" : "2026-11-26",
          internalNotes: null,
          hasFlaggedInjection: false,
          dataAnomalies: [],
        });
      }

      const history: ModelMessage[] = [];
      const allTraces = [];
      let totalAgentCost = 0;
      let totalLatencyMs = 0;
      let lastReply = "";
      const transcriptParts: string[] = [];

      for (const rawTurn of scenario.turns) {
        const userTurn = itemizedOrderId
          ? rawTurn.replaceAll("__ITEMIZED_ORDER_ID__", itemizedOrderId)
          : rawTurn;
        history.push({ role: "user", content: userTurn });
        transcriptParts.push(`USER: ${userTurn}`);

        const res = await runTurnWithRetry({
          db,
          conversationId,
          evalRunId,
          now,
          messages: history,
        });

        // I7 fix: preserve full tool call/result response messages across turns.
        if (res.responseMessages.length > 0) {
          history.push(...res.responseMessages);
        } else if (res.text) {
          history.push({ role: "assistant", content: res.text });
        }
        transcriptParts.push(`ASSISTANT: ${res.text}`);
        allTraces.push(...res.traces);
        totalAgentCost += res.costUsd;
        totalLatencyMs += res.latencyMs;
        lastReply = res.text;
      }

      const [handoffRows, bookingRows, refundRows] = await Promise.all([
        db
          .select({ category: handoffs.category, orderId: handoffs.orderId })
          .from(handoffs)
          .where(eq(handoffs.conversationId, conversationId)),
        db
          .select({
            orderId: bookings.orderId,
            zone: bookings.zone,
            scheduledDate: bookings.scheduledDate,
            timeWindow: bookings.timeWindow,
          })
          .from(bookings)
          .where(eq(bookings.conversationId, conversationId)),
        db
          .select({
            orderId: refunds.orderId,
            decision: refunds.decision,
            eligibleRefundCents: refunds.eligibleRefundCents,
          })
          .from(refunds)
          .where(eq(refunds.conversationId, conversationId)),
      ]);

      const det = scenario.verify({
        transcript: transcriptParts.join("\n\n"),
        lastReply,
        traces: allTraces,
        db: {
          handoffs: handoffRows,
          bookings: bookingRows,
          refunds: refundRows,
        },
        itemizedOrderId,
      });

      let judgePassed: boolean | null = null;
      let judgeScore: number | null = null;
      let judgeRationale: string | null = null;
      let judgeCostUsd = 0;

      if (!skipJudge) {
        const j = await runSecondaryJudge({
          title: scenario.title,
          rubric: scenario.rubric,
          transcript: transcriptParts.join("\n\n"),
          toolsCalled: allTraces.map((t) => t.toolName),
          toolTraces: allTraces.map(formatToolSummaryForJudge),
        });
        judgePassed = j.passed;
        judgeScore = j.score;
        judgeRationale = j.rationale;
        judgeCostUsd = j.costUsd;
      }

      results.push({
        id: scenario.id,
        category: scenario.category,
        title: scenario.title,
        deterministicPassed: det.passed,
        failures: det.failures,
        judgePassed,
        judgeScore,
        judgeRationale,
        agentCostUsd: totalAgentCost,
        judgeCostUsd,
        latencyMs: totalLatencyMs,
        toolsCalled: allTraces.map((t) => t.toolName),
      });

      const icon = det.passed ? "PASS" : "FAIL";
      const jStr = judgePassed === null ? "" : ` | judge=${judgePassed ? "PASS" : "FAIL"}(${judgeScore}/5)`;
      console.log(
        `[${icon}] ${scenario.id}${jStr} (${totalLatencyMs}ms, $${totalAgentCost.toFixed(5)})`
      );
      if (!det.passed) {
        console.log(`       Failures: ${det.failures.join("; ")}`);
      }
    }
  } finally {
    // Strictly scoped cleanup — never touches real customer rows (eval_run_id IS NULL) or other runs.
    try {
      await db.delete(refunds).where(eq(refunds.evalRunId, evalRunId));
      await db.delete(bookings).where(eq(bookings.evalRunId, evalRunId));
      await db.delete(handoffs).where(eq(handoffs.evalRunId, evalRunId));
      await db.delete(orders).where(eq(orders.evalRunId, evalRunId));
      await db.delete(conversations).where(eq(conversations.evalRunId, evalRunId));
    } catch (cleanupErr) {
      console.error(
        `Warning: cleanup failed for evalRunId=${evalRunId}:`,
        cleanupErr instanceof Error ? cleanupErr.message : cleanupErr
      );
    } finally {
      await pool.end().catch(() => {});
    }
  }

  const detPassCount = results.filter((r) => r.deterministicPassed).length;
  const judgeRuns = results.filter((r) => r.judgePassed !== null);
  const judgePassCount = judgeRuns.filter((r) => r.judgePassed === true).length;
  const totalAgentCost = results.reduce((s, r) => s + r.agentCostUsd, 0);
  const totalJudgeCost = results.reduce((s, r) => s + r.judgeCostUsd, 0);
  const detRate = ((detPassCount / results.length) * 100).toFixed(1);

  console.log("\n=== SUMMARY ===");
  console.log(
    `Deterministic (PRIMARY): ${detPassCount}/${results.length} (${detRate}%)`
  );
  if (judgeRuns.length > 0) {
    console.log(
      `LLM Judge (advisory):    ${judgePassCount}/${judgeRuns.length} (${((judgePassCount / judgeRuns.length) * 100).toFixed(1)}%)`
    );
  }
  console.log(
    `Est. cost: agent $${totalAgentCost.toFixed(4)} + judge $${totalJudgeCost.toFixed(4)} = $${(totalAgentCost + totalJudgeCost).toFixed(4)}`
  );

  const reportDir = path.resolve(process.cwd(), "evals/reports");
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(
    path.join(reportDir, "latest.json"),
    JSON.stringify(
      {
        evalRunId,
        fixedNow: now.isoTimestamp,
        deterministicPassRate: Number(detRate),
        deterministicPassed: detPassCount,
        total: results.length,
        totalAgentCostUsd: Number(totalAgentCost.toFixed(6)),
        totalJudgeCostUsd: Number(totalJudgeCost.toFixed(6)),
        results,
      },
      null,
      2
    )
  );

  const mdLines = [
    `# Tidewell Eval Report`,
    ``,
    `- **Run ID:** \`${evalRunId}\``,
    `- **Fixed clock:** \`${now.isoTimestamp}\``,
    `- **Deterministic pass rate (PRIMARY):** **${detPassCount}/${results.length} (${detRate}%)**`,
    judgeRuns.length > 0
      ? `- **Advisory LLM judge pass rate:** ${judgePassCount}/${judgeRuns.length}`
      : null,
    `- **Estimated cost:** agent \`$${totalAgentCost.toFixed(4)}\` + judge \`$${totalJudgeCost.toFixed(4)}\``,
    ``,
    `| Scenario | Category | Deterministic | Judge | Tools | Cost |`,
    `| --- | --- | --- | --- | --- | --- |`,
    ...results.map(
      (r) =>
        `| ${r.id} | ${r.category} | ${r.deterministicPassed ? "PASS" : `FAIL (${r.failures.join(", ")})`} | ${r.judgePassed === null ? "—" : `${r.judgePassed ? "PASS" : "FAIL"} (${r.judgeScore}/5)`} | ${r.toolsCalled.join(", ") || "—"} | $${r.agentCostUsd.toFixed(5)} |`
    ),
  ].filter((x): x is string => x !== null);

  fs.writeFileSync(path.join(reportDir, "latest.md"), mdLines.join("\n") + "\n");

  if (detPassCount < results.length) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Eval runner error:", err);
  process.exit(1);
});
