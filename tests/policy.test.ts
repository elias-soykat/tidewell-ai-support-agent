import { describe, expect, it } from "vitest";
import { getBusinessNow } from "@/lib/clock";
import {
  checkSlotRules,
  evaluateRefundPolicy,
  findEligibleTechnicians,
  resolveNeighbourhoodZone,
  verifyOrderIdentity,
} from "@/lib/policy";
import { calculateQuote, estimateCostUsd } from "@/lib/pricing";

const DEC_1_0900 = getBusinessNow({
  APP_FIXED_NOW: "2026-12-01T09:00:00Z",
  BUSINESS_TIMEZONE: "UTC",
});

const DEC_1_1000 = getBusinessNow({
  APP_FIXED_NOW: "2026-12-01T10:00:00Z",
  BUSINESS_TIMEZONE: "UTC",
});

describe("resolveNeighbourhoodZone", () => {
  it("maps Zone A, Zone B, and discontinued areas accurately", () => {
    expect(resolveNeighbourhoodZone("Harlow Bay Central")).toEqual({
      zone: "A",
      neighbourhood: "Harlow Bay Central",
      serviceable: true,
    });
    expect(resolveNeighbourhoodZone("fenwick")).toEqual({
      zone: "B",
      neighbourhood: "Fenwick",
      serviceable: true,
    });
    expect(resolveNeighbourhoodZone("Dunmore")).toEqual({
      zone: "DISCONTINUED",
      neighbourhood: "Dunmore",
      serviceable: false,
    });
    expect(resolveNeighbourhoodZone("Ashby")).toEqual({
      zone: "DISCONTINUED",
      neighbourhood: "Ashby",
      serviceable: false,
    });
    expect(resolveNeighbourhoodZone("Unknown Hills")).toEqual({
      zone: null,
      neighbourhood: "Unknown Hills",
      serviceable: false,
    });
    // C/I9 regression: discontinued area containing another zone's substring must stay DISCONTINUED.
    expect(resolveNeighbourhoodZone("Eastgate Apartments, Dunmore")).toEqual({
      zone: "DISCONTINUED",
      neighbourhood: "Dunmore",
      serviceable: false,
    });
  });
});

describe("verifyOrderIdentity", () => {
  it("normalizes order ID and verifies last 4 digits of phone", () => {
    const res = verifyOrderIdentity(
      {
        orderId: "TW-1048",
        phoneNormalized: "5550106158",
        phoneLast4: "6158",
        email: "olivia.grant@example.com",
      },
      { orderId: " tw-1048 ", phoneLast4: "(6158)" }
    );
    expect(res).toEqual({ verified: true, method: "phone" });
  });

  it("rejects wrong phone last 4 digits", () => {
    const res = verifyOrderIdentity(
      {
        orderId: "TW-1048",
        phoneNormalized: "5550106158",
        phoneLast4: "6158",
        email: "olivia.grant@example.com",
      },
      { orderId: "TW-1048", phoneLast4: "9999" }
    );
    expect(res).toEqual({ verified: false });
  });

  it("rejects email-only verification when phone IS on file", () => {
    const res = verifyOrderIdentity(
      {
        orderId: "TW-1048",
        phoneNormalized: "5550106158",
        phoneLast4: "6158",
        email: "olivia.grant@example.com",
      },
      { orderId: "TW-1048", email: "olivia.grant@example.com" }
    );
    expect(res).toEqual({ verified: false });
  });

  it("allows case-insensitive email fallback ONLY when no phone is on file", () => {
    const res = verifyOrderIdentity(
      {
        orderId: "TW-1024",
        phoneNormalized: null,
        phoneLast4: null,
        email: "samuel.ortiz@example.com",
      },
      { orderId: "tw-1024", email: "Samuel.Ortiz@Example.COM" }
    );
    expect(res).toEqual({ verified: true, method: "email" });
  });
});

describe("checkSlotRules", () => {
  it("rejects unsupported appliances and brands", () => {
    expect(
      checkSlotRules({
        zone: "A",
        appliance: "gas oven",
        dateIso: "2026-12-03",
        timeWindow: "08:00-12:00",
        now: DEC_1_0900,
      }).allowed
    ).toBe(false);

    expect(
      checkSlotRules({
        zone: "A",
        appliance: "propane oven",
        dateIso: "2026-12-03",
        timeWindow: "08:00-12:00",
        now: DEC_1_0900,
      }).allowed
    ).toBe(false);

    expect(
      checkSlotRules({
        zone: "A",
        appliance: "washing machine",
        brand: "Vellmar",
        dateIso: "2026-12-03",
        timeWindow: "08:00-12:00",
        now: DEC_1_0900,
      }).allowed
    ).toBe(false);

    expect(
      checkSlotRules({
        zone: "A",
        appliance: "refrigerator",
        brand: "Osterby",
        dateIso: "2026-12-03",
        timeWindow: "08:00-12:00",
        now: DEC_1_0900,
      }).allowed
    ).toBe(false);

    expect(
      checkSlotRules({
        zone: "A",
        appliance: "countertop microwave",
        dateIso: "2026-12-03",
        timeWindow: "08:00-12:00",
        now: DEC_1_0900,
      }).allowed
    ).toBe(false);
  });

  it("rejects discontinued zones, past dates, Sundays, holidays, and Saturday evenings", () => {
    for (const bad of [
      { zone: "DISCONTINUED" as const, dateIso: "2026-12-03", timeWindow: "08:00-12:00" as const },
      { zone: "A" as const, dateIso: "2026-11-30", timeWindow: "08:00-12:00" as const },
      { zone: "A" as const, dateIso: "2026-12-06", timeWindow: "08:00-12:00" as const }, // Sunday
      { zone: "A" as const, dateIso: "2026-12-24", timeWindow: "08:00-12:00" as const },
      { zone: "A" as const, dateIso: "2026-12-25", timeWindow: "08:00-12:00" as const },
      { zone: "A" as const, dateIso: "2026-12-26", timeWindow: "08:00-12:00" as const },
      { zone: "A" as const, dateIso: "2027-01-01", timeWindow: "08:00-12:00" as const },
      { zone: "A" as const, dateIso: "2026-12-05", timeWindow: "16:00-19:00" as const }, // Saturday evening
    ]) {
      expect(
        checkSlotRules({
          zone: bad.zone,
          appliance: "washing machine",
          dateIso: bad.dateIso,
          timeWindow: bad.timeWindow,
          now: DEC_1_0900,
        }).allowed
      ).toBe(false);
    }
  });

  it("enforces same-day 10:00 cutoff and excludes windows that have already started", () => {
    expect(
      checkSlotRules({
        zone: "A",
        appliance: "washing machine",
        dateIso: "2026-12-01",
        timeWindow: "08:00-12:00",
        now: DEC_1_0900,
      }).allowed
    ).toBe(false);

    const afternoon = checkSlotRules({
      zone: "B",
      appliance: "washing machine",
      dateIso: "2026-12-01",
      timeWindow: "12:00-16:00",
      now: DEC_1_0900,
    });
    expect(afternoon.allowed).toBe(true);
    if (afternoon.allowed) {
      expect(afternoon.isSameDay).toBe(true);
      expect(afternoon.sameDaySurchargeCents).toBe(4000);
      expect(afternoon.travelFeeCents).toBe(2500);
    }

    expect(
      checkSlotRules({
        zone: "A",
        appliance: "washing machine",
        dateIso: "2026-12-01",
        timeWindow: "12:00-16:00",
        now: DEC_1_1000,
      }).allowed
    ).toBe(false);
  });
});

describe("findEligibleTechnicians", () => {
  it("matches zone, appliance, and working days accurately", () => {
    expect(
      findEligibleTechnicians({ zone: "B", appliance: "washing machine", weekday: "Friday" })
    ).toEqual([]); // Tom is Zone A only, Sam works Mon-Thu
    expect(
      findEligibleTechnicians({ zone: "A", appliance: "refrigerator", weekday: "Saturday" }).map(
        (t) => t.name
      )
    ).toEqual(["Grace Lin"]);
    expect(
      findEligibleTechnicians({ zone: "B", appliance: "electric oven", weekday: "Tuesday" }).map(
        (t) => t.name
      )
    ).toEqual(["Dev Patel", "Sam Okafor"]);
    expect(
      findEligibleTechnicians({ zone: "A", appliance: "dishwasher", weekday: "Friday" }).map(
        (t) => t.name
      )
    ).toEqual(["Tom Alvarez"]);
  });
});

describe("calculateQuote", () => {
  it("uses March 2026 pricing and non-stackable labour-only discounts", () => {
    const res = calculateQuote({
      zone: "B",
      estimatedLabourHours: 1,
      isSameDay: true,
      isSenior: true,
      isCareMember: true,
      promoCode: "SPRING15",
    });

    expect(res.diagnosticFeeCents).toBe(7900);
    expect(res.labourBeforeDiscountCents).toBe(9500);
    expect(res.travelFeeCents).toBe(2500);
    expect(res.sameDaySurchargeCents).toBe(4000);
    // Care 15% beats Senior 10% (cannot combine)
    expect(res.appliedDiscount).toBe("tidewell_care_15");
    expect(res.labourDiscountCents).toBe(1425);
    expect(res.promoExpired).toBe(true);
  });
});

describe("evaluateRefundPolicy", () => {
  const baseOrder = {
    orderId: "TW-9001",
    zone: "B" as const,
    status: "completed" as const,
    paid: true as boolean | null,
    scheduledDate: "2026-11-26",
    updatedAt: "2026-11-26",
    totalAmountCents: 12000 as number | null,
    diagnosticFeeCents: 0 as number | null,
    travelFeeCents: 2500 as number | null,
    sameDaySurchargeCents: 0 as number | null,
  };

  it("approves itemized refund <= $150 within 14 days when same fault returned", () => {
    const res = evaluateRefundPolicy({
      order: baseOrder,
      sameFaultReturned: true,
      hasExistingRefund: false,
      todayDateIso: "2026-12-01",
    });
    expect(res.decision).toBe("approved");
    expect(res.eligibleRefundCents).toBe(9500);
    expect(res.nonRefundableDeductionCents).toBe(2500);
    expect(res.daysSinceCompletion).toBe(5);
  });

  it("escalates itemized refund > $150 to manager", () => {
    const res = evaluateRefundPolicy({
      order: { ...baseOrder, totalAmountCents: 22000 },
      sameFaultReturned: true,
      hasExistingRefund: false,
      todayDateIso: "2026-12-01",
    });
    expect(res.decision).toBe("escalated_manager");
    expect(res.eligibleRefundCents).toBe(19500);
  });

  it("escalates unitemized legacy orders without guessing deductions", () => {
    const tw1031 = evaluateRefundPolicy({
      order: {
        ...baseOrder,
        orderId: "TW-1031",
        scheduledDate: "2026-11-23",
        updatedAt: "2026-11-23",
        totalAmountCents: 9500,
        diagnosticFeeCents: null,
        travelFeeCents: null,
        sameDaySurchargeCents: null,
      },
      sameFaultReturned: true,
      hasExistingRefund: false,
      todayDateIso: "2026-12-01",
    });
    expect(tw1031.decision).toBe("escalated_unitemized");
    expect(tw1031.eligibleRefundCents).toBeNull();
    expect(tw1031.policyExplanation).not.toMatch(/do not promise/i);

    const tw1006 = evaluateRefundPolicy({
      order: {
        ...baseOrder,
        orderId: "TW-1006",
        totalAmountCents: 26500,
        diagnosticFeeCents: null,
        travelFeeCents: null,
        sameDaySurchargeCents: null,
      },
      sameFaultReturned: true,
      hasExistingRefund: false,
      todayDateIso: "2026-12-01",
    });
    expect(tw1006.decision).toBe("escalated_unitemized");

    const tw1063 = evaluateRefundPolicy({
      order: {
        ...baseOrder,
        orderId: "TW-1063",
        scheduledDate: "2026-11-24",
        updatedAt: "2026-11-24",
        totalAmountCents: 38950,
        diagnosticFeeCents: null,
        travelFeeCents: null,
        sameDaySurchargeCents: null,
      },
      sameFaultReturned: true,
      hasExistingRefund: false,
      todayDateIso: "2026-12-01",
    });
    expect(tw1063.decision).toBe("escalated_manager");
    expect(tw1063.eligibleRefundCents).toBeNull();
    expect(tw1063.policyExplanation).not.toMatch(/do not promise/i);
  });

  it("denies outside 14-day window and offers warranty visit", () => {
    const res = evaluateRefundPolicy({
      order: {
        ...baseOrder,
        orderId: "TW-1048",
        scheduledDate: "2026-11-12",
        updatedAt: "2026-11-12",
        totalAmountCents: 26000,
      },
      sameFaultReturned: true,
      hasExistingRefund: false,
      todayDateIso: "2026-12-01",
    });
    expect(res.decision).toBe("denied_outside_window");
    expect(res.offerWarrantyVisit).toBe(true);
    expect(res.daysSinceCompletion).toBe(19);
  });

  it("denies non-completed, unpaid, different fault, and duplicate refunds; escalates unknown paid status", () => {
    expect(
      evaluateRefundPolicy({
        order: { ...baseOrder, status: "scheduled" },
        sameFaultReturned: true,
        hasExistingRefund: false,
        todayDateIso: "2026-12-01",
      }).decision
    ).toBe("denied_ineligible");

    expect(
      evaluateRefundPolicy({
        order: { ...baseOrder, paid: false },
        sameFaultReturned: true,
        hasExistingRefund: false,
        todayDateIso: "2026-12-01",
      }).decision
    ).toBe("denied_ineligible");

    expect(
      evaluateRefundPolicy({
        order: { ...baseOrder, paid: null },
        sameFaultReturned: true,
        hasExistingRefund: false,
        todayDateIso: "2026-12-01",
      }).decision
    ).toBe("escalated_payment_unknown");

    // I9 regression: TW-1052 completed 63 days ago with blank paid is outside 14-day window first.
    expect(
      evaluateRefundPolicy({
        order: {
          ...baseOrder,
          orderId: "TW-1052",
          paid: null,
          scheduledDate: "2026-09-29",
          updatedAt: "2026-09-29",
        },
        sameFaultReturned: true,
        hasExistingRefund: false,
        todayDateIso: "2026-12-01",
      }).decision
    ).toBe("denied_outside_window");

    const notSameFaultWithinWindow = evaluateRefundPolicy({
      order: baseOrder,
      sameFaultReturned: false,
      hasExistingRefund: false,
      todayDateIso: "2026-12-01",
    });
    expect(notSameFaultWithinWindow.decision).toBe("denied_ineligible");
    expect(notSameFaultWithinWindow.offerWarrantyVisit).toBe(false);
    expect(notSameFaultWithinWindow.policyExplanation).toMatch(/90-day labour warranty/);

    const notSameFaultPastWindow = evaluateRefundPolicy({
      order: {
        ...baseOrder,
        orderId: "TW-1048",
        scheduledDate: "2026-11-12",
        updatedAt: "2026-11-12",
      },
      sameFaultReturned: false,
      hasExistingRefund: false,
      todayDateIso: "2026-12-01",
    });
    expect(notSameFaultPastWindow.decision).toBe("denied_ineligible");
    expect(notSameFaultPastWindow.offerWarrantyVisit).toBe(false);
    expect(notSameFaultPastWindow.policyExplanation).toMatch(/14-day refund window/);
    expect(notSameFaultPastWindow.policyExplanation).toMatch(/90-day labour warranty/);

    expect(
      evaluateRefundPolicy({
        order: baseOrder,
        sameFaultReturned: true,
        hasExistingRefund: true,
        todayDateIso: "2026-12-01",
      }).decision
    ).toBe("denied_ineligible");
  });
});

describe("estimateCostUsd", () => {
  it("calculates Gemini 2.5 Flash token cost accurately", () => {
    // 10k input ($0.30/1M = $0.003) + 1k output ($2.50/1M = $0.0025) = $0.0055
    expect(estimateCostUsd("gemini-2.5-flash", 10_000, 1_000)).toBeCloseTo(0.0055, 6);
  });
});
