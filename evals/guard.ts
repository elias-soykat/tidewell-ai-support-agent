export function resolveEvalDatabaseUrl(args: {
  databaseUrl?: string;
  evalDatabaseUrl?: string;
  allowSharedDb: boolean;
}): { url: string; sharedMode: boolean } {
  const prodUrl = args.databaseUrl?.trim();
  const evalUrl = args.evalDatabaseUrl?.trim();

  if (args.allowSharedDb) {
    const chosen = evalUrl || prodUrl;
    if (!chosen) {
      throw new Error(
        "DATABASE_URL (or EVAL_DATABASE_URL) must be set to run evals."
      );
    }
    return { url: chosen, sharedMode: !evalUrl || evalUrl === prodUrl };
  }

  if (!evalUrl) {
    throw new Error(
      "EVAL_DATABASE_URL is required for `pnpm eval` so evaluation runs never touch real customer data. Provide a separate eval database URL or pass --allow-shared-db to use strict per-run evalRunId isolation."
    );
  }

  if (prodUrl && evalUrl === prodUrl) {
    throw new Error(
      "EVAL_DATABASE_URL must not be the same as DATABASE_URL. Use a separate Neon branch/database or pass --allow-shared-db."
    );
  }

  return { url: evalUrl, sharedMode: false };
}
