import { STAFF_COOKIE_NAME } from "@/lib/auth";

export async function POST(req: Request) {
  const proto = req.headers.get("x-forwarded-proto");
  const isHttps = proto
    ? proto.split(",")[0]?.trim() === "https"
    : req.url.startsWith("https://");
  const secureFlag = isHttps ? "; Secure" : "";

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": `${STAFF_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`,
    },
  });
}
