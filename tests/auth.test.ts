import { describe, expect, it } from "vitest";
import {
  createSessionToken,
  getStaffSessionFromCookies,
  verifySessionToken,
  verifyStaffCredentials,
} from "@/lib/auth";

describe("staff auth", () => {
  const secret = "test-secret-key-that-is-at-least-32-chars-long";

  it("signs and verifies valid session tokens", async () => {
    const token = await createSessionToken("lena@tidewell.example", secret);
    const payload = await verifySessionToken(token, secret);
    expect(payload?.email).toBe("lena@tidewell.example");
  });

  it("rejects tampered tokens and wrong secrets", async () => {
    const token = await createSessionToken("lena@tidewell.example", secret);
    expect(await verifySessionToken(`${token}tamper`, secret)).toBeNull();
    expect(await verifySessionToken(token, "another-secret-key-at-least-32-chars")).toBeNull();
  });

  it("verifies credentials safely", () => {
    expect(
      verifyStaffCredentials(
        "lena@tidewell.example",
        "correct-horse",
        "lena@tidewell.example",
        "correct-horse"
      )
    ).toBe(true);
    expect(
      verifyStaffCredentials(
        "lena@tidewell.example",
        "wrong-pass",
        "lena@tidewell.example",
        "correct-horse"
      )
    ).toBe(false);
    expect(
      verifyStaffCredentials(
        "LENA@TIDEWELL.EXAMPLE",
        "correct-horse",
        "lena@tidewell.example",
        "correct-horse"
      )
    ).toBe(true);
  });

  it("handles malformed URI encoding in staff session cookie without throwing", async () => {
    await expect(
      getStaffSessionFromCookies("tidewell_staff_session=%E0%A4%A")
    ).resolves.toBeNull();
  });
});
