import crypto from "node:crypto";
import { SignJWT, jwtVerify } from "jose";

export const STAFF_COOKIE_NAME = "tidewell_staff_session";

function getSecretKey(override?: string): Uint8Array {
  const raw = override ?? process.env.STAFF_SESSION_SECRET;
  if (!raw || raw.length < 16) {
    throw new Error(
      "STAFF_SESSION_SECRET must be set to a strong random string (at least 16 characters)."
    );
  }
  return new TextEncoder().encode(raw);
}

function constantTimeEqualHashed(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function verifyStaffCredentials(
  inputEmail: string,
  inputPassword: string,
  expectedEmail = process.env.STAFF_EMAIL ?? "",
  expectedPassword = process.env.STAFF_PASSWORD ?? ""
): boolean {
  if (!expectedEmail || !expectedPassword) return false;

  const emailMatch = constantTimeEqualHashed(
    inputEmail.trim().toLowerCase(),
    expectedEmail.trim().toLowerCase()
  );
  const passMatch = constantTimeEqualHashed(inputPassword, expectedPassword);

  return emailMatch && passMatch;
}

export async function createSessionToken(
  email: string,
  secretOverride?: string
): Promise<string> {
  return new SignJWT({ email })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(getSecretKey(secretOverride));
}

export async function verifySessionToken(
  token: string,
  secretOverride?: string
): Promise<{ email: string } | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey(secretOverride), {
      algorithms: ["HS256"],
    });
    if (typeof payload.email !== "string" || !payload.email) {
      return null;
    }
    return { email: payload.email };
  } catch {
    return null;
  }
}

export async function getStaffSessionFromCookies(
  cookieHeader: string | null
): Promise<{ email: string } | null> {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === STAFF_COOKIE_NAME) {
      const value = rest.join("=");
      if (!value) return null;
      try {
        return await verifySessionToken(decodeURIComponent(value));
      } catch {
        return null;
      }
    }
  }
  return null;
}
