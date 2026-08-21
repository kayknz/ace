// lib/api-guard.ts
// Shared request validation and rate limiting for the AI route handlers.

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export const MAX_MESSAGES = 50;
export const MAX_MESSAGE_LENGTH = 8_000;
export const MAX_PROMPT_LENGTH = 2_000;
export const MAX_BODY_BYTES = 128 * 1024;

export class RequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function errorResponse(error: unknown, fallbackMessage: string): Response {
  const status = error instanceof RequestError ? error.status : 500;
  const message = error instanceof RequestError ? error.message : fallbackMessage;

  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function readJsonBody(req: Request): Promise<unknown> {
  const declaredLength = Number(req.headers.get('content-length') ?? '0');
  if (declaredLength > MAX_BODY_BYTES) {
    throw new RequestError(413, 'Request body too large');
  }

  const raw = await req.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    throw new RequestError(413, 'Request body too large');
  }

  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new RequestError(400, 'Invalid JSON body');
  }
}

/**
 * Accepts only user/assistant turns with bounded string content, so a client
 * cannot smuggle system instructions or oversized payloads into the model call.
 */
export function parseChatMessages(body: unknown): ChatMessage[] {
  if (typeof body !== 'object' || body === null || !('messages' in body)) {
    throw new RequestError(400, 'Missing "messages" in request body');
  }

  const { messages } = body as { messages: unknown };
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new RequestError(400, '"messages" must be a non-empty array');
  }
  if (messages.length > MAX_MESSAGES) {
    throw new RequestError(400, `"messages" may contain at most ${MAX_MESSAGES} entries`);
  }

  return messages.map((entry) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new RequestError(400, 'Each message must be an object');
    }

    const { role, content } = entry as { role?: unknown; content?: unknown };
    if (role !== 'user' && role !== 'assistant') {
      throw new RequestError(400, 'Message role must be "user" or "assistant"');
    }
    if (typeof content !== 'string' || content.trim().length === 0) {
      throw new RequestError(400, 'Message content must be a non-empty string');
    }
    if (content.length > MAX_MESSAGE_LENGTH) {
      throw new RequestError(400, `Message content may not exceed ${MAX_MESSAGE_LENGTH} characters`);
    }

    return { role, content };
  });
}

export function parseTitlePrompt(body: unknown): string {
  if (typeof body !== 'object' || body === null) {
    throw new RequestError(400, 'Invalid request body');
  }

  const { prompt } = body as { prompt?: unknown };
  if (prompt === undefined || prompt === null) return '';
  if (typeof prompt !== 'string') {
    throw new RequestError(400, '"prompt" must be a string');
  }

  return prompt.trim().slice(0, MAX_PROMPT_LENGTH);
}

interface RateLimitWindow {
  count: number;
  resetAt: number;
}

const RATE_LIMIT_WINDOW_MS = 60_000;
const buckets = new Map<string, Map<string, RateLimitWindow>>();

function clientKey(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  const candidate = forwarded?.split(',')[0]?.trim() || req.headers.get('x-real-ip')?.trim();
  return candidate && candidate.length > 0 ? candidate : 'unknown';
}

/**
 * Fixed-window per-client limiter. Process-local, so it throttles casual abuse
 * of these unauthenticated model endpoints but is not a distributed quota.
 */
export function enforceRateLimit(req: Request, scope: string, limit: number): void {
  const now = Date.now();
  const scopeBucket = buckets.get(scope) ?? new Map<string, RateLimitWindow>();
  buckets.set(scope, scopeBucket);

  for (const [key, window] of scopeBucket) {
    if (window.resetAt <= now) scopeBucket.delete(key);
  }

  const key = clientKey(req);
  const window = scopeBucket.get(key);

  if (!window || window.resetAt <= now) {
    scopeBucket.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return;
  }

  if (window.count >= limit) {
    throw new RequestError(429, 'Too many requests, please slow down');
  }

  window.count += 1;
}
