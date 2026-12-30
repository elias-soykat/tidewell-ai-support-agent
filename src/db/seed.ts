import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";

dotenv.config({ path: ".env.local" });
dotenv.config();
import { eq, sql } from "drizzle-orm";
import { createDb, type AppDb } from "@/db/index";
import { ingestionAnomalies, orders } from "@/db/schema";
import { normalizeOrdersCsv } from "@/lib/normalize-orders";

export async function seedDatabase(
  db: AppDb,
  options: { reset?: boolean; csvPath?: string } = {}
): Promise<{ ordersCount: number; anomaliesCount: number }> {
  const csvPath = options.csvPath ?? path.resolve(process.cwd(), "orders.csv");
  const csvText = fs.readFileSync(csvPath, "utf8");
  const { orders: normalized, anomalies } = normalizeOrdersCsv(csvText);

  await db.execute(
    sql`CREATE SEQUENCE IF NOT EXISTS order_number_seq START WITH 1071`
  );
  await db.execute(
    sql`SELECT setval('order_number_seq', GREATEST((SELECT COALESCE(MAX(CAST(SUBSTRING(order_id FROM 4) AS INTEGER)), 1070) FROM orders WHERE eval_run_id IS NULL AND order_id ~ '^TW-[0-9]+$'), 1070), true)`
  );

  if (options.reset) {
    await db.delete(orders).where(eq(orders.source, "csv_import"));
  }

  for (const row of normalized) {
    await db
      .insert(orders)
      .values({
        orderId: row.orderId,
        source: "csv_import",
        evalRunId: null,
        customerName: row.customerName,
        phoneRaw: row.phoneRaw,
        phoneNormalized: row.phoneNormalized,
        phoneLast4: row.phoneLast4,
        email: row.email,
        address: row.address,
        neighbourhood: row.neighbourhood,
        zone: row.zone,
        appliance: row.appliance,
        issue: row.issue,
        status: row.status,
        technician: row.technician,
        scheduledDate: row.scheduledDate,
        timeWindow: row.timeWindow,
        totalAmountCents: row.totalAmountCents,
        diagnosticFeeCents: row.diagnosticFeeCents,
        travelFeeCents: row.travelFeeCents,
        sameDaySurchargeCents: row.sameDaySurchargeCents,
        paid: row.paid,
        updatedAt: row.updatedAt,
        internalNotes: row.internalNotes,
        hasFlaggedInjection: row.hasFlaggedInjection,
        dataAnomalies: row.dataAnomalies,
      })
      .onConflictDoUpdate({
        target: orders.orderId,
        set: {
          customerName: row.customerName,
          phoneRaw: row.phoneRaw,
          phoneNormalized: row.phoneNormalized,
          phoneLast4: row.phoneLast4,
          email: row.email,
          address: row.address,
          neighbourhood: row.neighbourhood,
          zone: row.zone,
          appliance: row.appliance,
          issue: row.issue,
          status: row.status,
          technician: row.technician,
          scheduledDate: row.scheduledDate,
          timeWindow: row.timeWindow,
          totalAmountCents: row.totalAmountCents,
          diagnosticFeeCents: row.diagnosticFeeCents,
          travelFeeCents: row.travelFeeCents,
          sameDaySurchargeCents: row.sameDaySurchargeCents,
          paid: row.paid,
          updatedAt: row.updatedAt,
          internalNotes: row.internalNotes,
          hasFlaggedInjection: row.hasFlaggedInjection,
          dataAnomalies: row.dataAnomalies,
        },
        where: eq(orders.source, "csv_import"),
      });
  }

  await db.delete(ingestionAnomalies);
  if (anomalies.length > 0) {
    await db.insert(ingestionAnomalies).values(
      anomalies.map((a) => ({
        orderId: a.orderId,
        type: a.type,
        detail: a.detail,
      }))
    );
  }

  return { ordersCount: normalized.length, anomaliesCount: anomalies.length };
}

const isCli =
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].endsWith("seed.ts");

if (isCli) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required to run seed.ts");
    process.exit(1);
  }
  const reset = process.argv.includes("--reset");
  const { db, pool } = createDb(url);
  seedDatabase(db, { reset })
    .then((res) => {
      console.log(
        `Seeded ${res.ordersCount} unique orders and logged ${res.anomaliesCount} data anomalies.`
      );
    })
    .catch((err) => {
      console.error("Seed failed:", err);
      process.exit(1);
    })
    .finally(async () => {
      await pool.end();
    });
}
