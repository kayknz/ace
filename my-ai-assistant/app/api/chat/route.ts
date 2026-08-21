import { google } from '@ai-sdk/google';
import { streamText } from 'ai';
import { aiPersona } from '@/config/ai-config';
import { parseChatMessages } from '@/lib/chat-request';
import { clientKey, rateLimit } from '@/lib/rate-limit';

export const maxDuration = 60;

const REQUESTS_PER_MINUTE = 20;

const MODEL_ID = process.env.GOOGLE_MODEL_ID ?? 'gemini-2.5-flash';

function errorResponse(message: string, status: number, headers: HeadersInit = {}) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

export async function POST(req: Request) {
  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    console.error('Chat API: GOOGLE_GENERATIVE_AI_API_KEY is not configured');
    return errorResponse('Model provider is not configured', 500);
  }

  const retryAfter = rateLimit(clientKey(req), REQUESTS_PER_MINUTE);
  if (retryAfter !== null) {
    return errorResponse('Too many requests, please slow down', 429, {
      'Retry-After': String(retryAfter),
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return errorResponse('Malformed JSON body', 400);
  }

  const messages = parseChatMessages((body as { messages?: unknown } | null)?.messages);
  if (!messages) {
    return errorResponse('Invalid or oversized messages payload', 400);
  }

  const result = streamText({
    model: google(MODEL_ID),
    system: aiPersona,
    messages,
    // Stops generation (and billing) when the client aborts the request.
    abortSignal: req.signal,
    onError: ({ error }) => {
      console.error('Chat API stream error:', error);
    },
  });

  return result.toTextStreamResponse();
}
