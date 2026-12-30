import { z } from "zod";
import {
  STAFF_COOKIE_NAME,
  createSessionToken,
  verifyStaffCredentials,
} from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0]?.trim() === "https";
  return req.url.startsWith("https://");
}

export async function POST(req: Request) {
  try {
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    const rl = await checkRateLimit(`staff-login:${ip}`, 10);
    if (!rl.allowed) {
      return Response.json(
        { error: "Too many login attempts. Please wait a minute." },
        { status: 429 }
      );
    }

    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return Response.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const parsed = LoginSchema.safeParse(raw);
    if (!parsed.success) {
      return Response.json(
        { error: "Please enter a valid email and password." },
        { status: 400 }
      );
    }

    if (!verifyStaffCredentials(parsed.data.email, parsed.data.password)) {
      return Response.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const token = await createSessionToken(parsed.data.email.trim().toLowerCase());
    const secureFlag = isHttpsRequest(req) ? "; Secure" : "";

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Set-Cookie": `${STAFF_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${secureFlag}`,
      },
    });
  } catch (err) {
    console.error("Staff login error:", err);
    return Response.json(
      { error: "Staff login is not properly configured." },
      { status: 500 }
    );
  }
}
