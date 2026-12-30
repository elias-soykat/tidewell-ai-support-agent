// Optional Upstash Redis adapter (Phase 3).
// Defaults to lightweight in-memory sliding window so the core app has zero external dependency.

const hits = new Map<string, number[]>();
const WINDOW_MS = 60_000;
const DEFAULT_MAX_REQUESTS = 25;

export async function checkRateLimit(
  key: string,
  maxRequests = DEFAULT_MAX_REQUESTS
): Promise<{ allowed: boolean }> {
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (upstashUrl && upstashToken) {
    try {
      // Lightweight Redis REST fixed-window counter (no extra SDK required)
      const bucket = Math.floor(Date.now() / WINDOW_MS);
      const redisKey = `tidewell:rl:${key}:${bucket}`;
      const res = await fetch(`${upstashUrl}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${upstashToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["INCR", redisKey],
          ["EXPIRE", redisKey, 90],
        ]),
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) {
        const data = (await res.json()) as Array<{ result?: number }>;
        const count = Number(data[0]?.result ?? 0);
        return { allowed: count <= maxRequests };
      }
    } catch {
      // Fail open to local in-memory limiter if optional Redis is unreachable.
    }
  }

  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= maxRequests) {
    hits.set(key, recent);
    return { allowed: false };
  }
  recent.push(now);
  hits.set(key, recent);

  if (hits.size > 5000) {
    const firstKey = hits.keys().next().value;
    if (firstKey) hits.delete(firstKey);
  }
  return { allowed: true };
}
