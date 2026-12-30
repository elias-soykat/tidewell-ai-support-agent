import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/db/schema";

export type AppDb = NodePgDatabase<typeof schema>;

export function createDb(connectionUrl: string): { db: AppDb; pool: Pool } {
  const pool = new Pool({
    connectionString: connectionUrl,
    max: 5,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 15_000,
  });
  pool.on("error", (err) => {
    console.error("Postgres pool error:", err.message);
  });
  const db = drizzle(pool, { schema });
  return { db, pool };
}

let cachedDefault: { db: AppDb; pool: Pool } | null = null;

export function getDb(): AppDb {
  if (cachedDefault) return cachedDefault.db;
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not configured.");
  }
  cachedDefault = createDb(url);
  return cachedDefault.db;
}
