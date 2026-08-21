import { google } from '@ai-sdk/google';
import { streamText } from 'ai';
import { getErrorMessage, isAbortError } from '@/lib/errors';

interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

function jsonError(message: string, status: number) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function parseMessages(body: unknown): ChatMessage[] {
  if (typeof body !== 'object' || body === null || !('messages' in body)) {
    throw new Error('Request body must include a "messages" array');
  }

  const { messages } = body as { messages: unknown };
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error('"messages" must be a non-empty array');
  }

  return messages.map((message, index) => {
    if (typeof message !== 'object' || message === null) {
      throw new Error(`messages[${index}] must be an object`);
    }
    const { role, content } = message as { role?: unknown; content?: unknown };
    if (role !== 'user' && role !== 'assistant' && role !== 'system') {
      throw new Error(`messages[${index}].role must be "user", "assistant" or "system"`);
    }
    if (typeof content !== 'string') {
      throw new Error(`messages[${index}].content must be a string`);
    }
    return { role, content };
  });
}

export async function POST(req: Request) {
  let messages: ChatMessage[];
  try {
    messages = parseMessages(await req.json());
  } catch (error) {
    console.error('Chat API bad request:', error);
    return jsonError(getErrorMessage(error), 400);
  }

  try {
    const result = streamText({
      model: google('gemini-2.5-flash'),
      messages,
      abortSignal: req.signal,
    });

    // Create a generic native web browser readable stream
    const encoder = new TextEncoder();
    const customStream = new ReadableStream({
      async start(controller) {
        try {
          for await (const textPart of result.textStream) {
            // Format text blocks exactly how the frontend parser splits them ('0:"text"\n')
            controller.enqueue(encoder.encode(`0:${JSON.stringify(textPart)}\n`));
          }
          controller.close();
        } catch (error) {
          if (isAbortError(error)) {
            controller.close();
            return;
          }
          // Signal the failure to the consumer instead of closing as if the
          // response were complete, so the client can surface it.
          console.error('Chat API stream error:', error);
          controller.enqueue(encoder.encode(`3:${JSON.stringify(getErrorMessage(error))}\n`));
          controller.error(error instanceof Error ? error : new Error(getErrorMessage(error)));
        }
      },
    });

    return new Response(customStream, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Transfer-Encoding': 'chunked',
      },
    });
  } catch (error) {
    console.error('Chat API Error:', error);
    return jsonError(getErrorMessage(error), 500);
  }
}
