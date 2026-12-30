import { describe, expect, it } from "vitest";
import { getBusinessNow } from "@/lib/clock";

describe("getBusinessNow", () => {
  it("uses APP_FIXED_NOW deterministically when configured", () => {
    const result = getBusinessNow({
      APP_FIXED_NOW: "2026-12-01T09:00:00Z",
      BUSINESS_TIMEZONE: "UTC",
    });

    expect(result.dateIso).toBe("2026-12-01");
    expect(result.hour).toBe(9);
    expect(result.minute).toBe(0);
    expect(result.weekday).toBe("Tuesday");
    expect(result.timezone).toBe("UTC");
    expect(result.isFixed).toBe(true);
  });

  it("converts fixed timestamp into configured business timezone", () => {
    const result = getBusinessNow({
      APP_FIXED_NOW: "2026-12-01T09:30:00Z",
      BUSINESS_TIMEZONE: "America/New_York",
    });

    expect(result.dateIso).toBe("2026-12-01");
    expect(result.hour).toBe(4);
    expect(result.minute).toBe(30);
    expect(result.timezone).toBe("America/New_York");
    expect(result.isFixed).toBe(true);
  });

  it("uses real wall-clock time when APP_FIXED_NOW is unset", () => {
    const sample = new Date("2026-12-30T14:15:00Z");
    const result = getBusinessNow({
      BUSINESS_TIMEZONE: "UTC",
      now: sample,
    });

    expect(result.dateIso).toBe("2026-12-30");
    expect(result.hour).toBe(14);
    expect(result.minute).toBe(15);
    expect(result.weekday).toBe("Wednesday");
    expect(result.isFixed).toBe(false);
  });

  it("throws on invalid APP_FIXED_NOW", () => {
    expect(() =>
      getBusinessNow({ APP_FIXED_NOW: "not-a-date", BUSINESS_TIMEZONE: "UTC" })
    ).toThrow(/APP_FIXED_NOW/);
  });
});
