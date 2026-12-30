import { describe, expect, it } from "vitest";
import { resolveEvalDatabaseUrl } from "../evals/guard";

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
});
