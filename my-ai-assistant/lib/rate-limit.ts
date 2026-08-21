// Best-effort abuse guard for the model-backed routes. The counters live in the
// process, so a serverless deployment enforces the limit per instance rather
// than globally — enough to stop a single client hammering the Gemini key, not a
// substitute for a shared store (Upstash/Redis) if this ever needs to be exact.
const WINDOW_MS = 60_000;

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

export function clientKey(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  return (
    forwarded?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    req.headers.get('x-nf-client-connection-ip') ||
    'unknown'
  );
}

/** Returns the seconds to wait when the caller is over budget, otherwise null. */
export function rateLimit(key: string, limit: number, now = Date.now()): number | null {
  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });

    // Opportunistic cleanup so the map cannot grow without bound.
    if (buckets.size > 10_000) {
      for (const [existingKey, existing] of buckets) {
        if (existing.resetAt <= now) buckets.delete(existingKey);
      }
    }

    return null;
  }

  if (bucket.count >= limit) {
    return Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  }

  bucket.count += 1;
  return null;
}
