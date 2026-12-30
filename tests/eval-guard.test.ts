import { describe, expect, it } from "vitest";
import { resolveEvalDatabaseUrl } from "../evals/guard";
import { formatToolSummaryForJudge } from "../evals/judge";

describe("eval database safety guard", () => {
  it("throws when EVAL_DATABASE_URL is missing and allowSharedDb is false", () => {
    expect(() =>
      resolveEvalDatabaseUrl({
        databaseUrl: "postgres://prod/db",
        evalDatabaseUrl: undefined,
        allowSharedDb: false,
      })
    ).toThrow(/EVAL_DATABASE_URL/);
  });

  it("throws when EVAL_DATABASE_URL equals DATABASE_URL and allowSharedDb is false", () => {
    expect(() =>
      resolveEvalDatabaseUrl({
        databaseUrl: "postgres://prod/db",
        evalDatabaseUrl: "postgres://prod/db",
        allowSharedDb: false,
      })
    ).toThrow(/same as DATABASE_URL/i);
  });

  it("allows separate eval database", () => {
    expect(
      resolveEvalDatabaseUrl({
        databaseUrl: "postgres://prod/db",
        evalDatabaseUrl: "postgres://eval/db",
        allowSharedDb: false,
      })
    ).toEqual({ url: "postgres://eval/db", sharedMode: false });
  });

  it("allows explicit --allow-shared-db fallback tagged as sharedMode", () => {
    expect(
      resolveEvalDatabaseUrl({
        databaseUrl: "postgres://prod/db",
        evalDatabaseUrl: undefined,
        allowSharedDb: true,
      })
    ).toEqual({ url: "postgres://prod/db", sharedMode: true });
  });

  it("summarizes verified tool decisions safely for the advisory judge", () => {
    const summary = formatToolSummaryForJudge({
      toolName: "evaluate_and_process_refund",
      status: "ok",
      outputJson: {
        verified: true,
        orderId: "TW-1003",
        decision: "denied_outside_window",
        daysSinceCompletion: 27,
        offerWarrantyVisit: true,
        internalAgentNote: "secret internal note should be omitted",
      },
    });
    expect(summary.toolName).toBe("evaluate_and_process_refund");
    expect(summary.status).toBe("ok");
    expect(summary.outputSummary).toContain("denied_outside_window");
    expect(summary.outputSummary).toContain("TW-1003");
    expect(summary.outputSummary).not.toContain("secret internal note");
  });
});
