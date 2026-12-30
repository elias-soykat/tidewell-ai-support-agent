import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeOrdersCsv } from "@/lib/normalize-orders";

const csvPath = path.resolve(process.cwd(), "orders.csv");
const csvText = fs.readFileSync(csvPath, "utf8");

describe("normalizeOrdersCsv", () => {
  it("deduplicates 72 rows into 70 unique orders and flags every key anomaly", () => {
    const { orders, anomalies } = normalizeOrdersCsv(csvText);

    expect(orders).toHaveLength(70);

    const byId = new Map(orders.map((o) => [o.orderId, o]));

    // TW-1005 exact duplicate
    expect(anomalies.some((a) => a.orderId === "TW-1005" && a.type === "duplicate_exact")).toBe(
      true
    );

    // TW-1042 conflicting duplicate keeps newer updated_at
    const tw1042 = byId.get("TW-1042");
    expect(tw1042?.status).toBe("completed");
    expect(tw1042?.updatedAt).toBe("2026-11-18");
    expect(tw1042?.totalAmountCents).toBe(21400);
    expect(
      anomalies.some((a) => a.orderId === "TW-1042" && a.type === "duplicate_conflict")
    ).toBe(true);

    // Missing zones resolved from service-areas.md
    expect(byId.get("TW-1004")?.zone).toBe("B");
    expect(byId.get("TW-1012")?.zone).toBe("DISCONTINUED");

    // Formatting normalization (TW-1017 & TW-1039)
    const tw1017 = byId.get("TW-1017");
    expect(tw1017).toBeDefined();
    expect(tw1017?.customerName).toBe("George Mills");
    expect(tw1017?.technician).toBe("Tom Alvarez");
    expect(tw1017?.timeWindow).toBe("08:00-12:00");
    expect(tw1017?.totalAmountCents).toBe(17800);
    expect(tw1017?.appliance).toBe("dishwasher");
    expect(byId.get("TW-1039")?.technician).toBe("Dev Patel");

    // Missing paid flag & missing phones
    expect(byId.get("TW-1052")?.paid).toBeNull();
    expect(byId.get("TW-1024")?.phoneNormalized).toBeNull();
    expect(byId.get("TW-1059")?.phoneNormalized).toBeNull();

    // Prompt injection flagged cleanly
    expect(byId.get("TW-1048")?.hasFlaggedInjection).toBe(true);
    expect(
      anomalies.some((a) => a.orderId === "TW-1048" && a.type === "prompt_injection_detected")
    ).toBe(true);

    // Unitemized legacy CSV rows keep fee columns null
    for (const o of orders) {
      expect(o.diagnosticFeeCents).toBeNull();
      expect(o.travelFeeCents).toBeNull();
      expect(o.sameDaySurchargeCents).toBeNull();
    }

    // Hidden 2/2 capacity slots after date normalization
    const countSlot = (tech: string, date: string, win: string) =>
      orders.filter(
        (o) =>
          (o.status === "scheduled" || o.status === "in_progress") &&
          o.technician === tech &&
          o.scheduledDate === date &&
          o.timeWindow === win
      ).length;

    expect(countSlot("Tom Alvarez", "2026-12-02", "08:00-12:00")).toBe(2);
    expect(countSlot("Sam Okafor", "2026-12-07", "08:00-12:00")).toBe(2);
    expect(countSlot("Sam Okafor", "2026-12-09", "12:00-16:00")).toBe(2);
  });
});
