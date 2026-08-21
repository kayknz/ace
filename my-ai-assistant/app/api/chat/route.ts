import { google } from '@ai-sdk/google';
import { streamText } from 'ai';
import {
  enforceRateLimit,
  errorResponse,
  parseChatMessages,
  readJsonBody,
} from '@/lib/api-guard';

const REQUESTS_PER_MINUTE = 20;

export async function POST(req: Request) {
  try {
    enforceRateLimit(req, 'chat', REQUESTS_PER_MINUTE);
    const messages = parseChatMessages(await readJsonBody(req));

    const result = await streamText({
      model: google('gemini-2.5-flash'),
      messages,
    });

    // Create a generic native web browser readable stream
    const encoder = new TextEncoder();
    const customStream = new ReadableStream({
      async start(controller) {
        for await (const textPart of result.textStream) {
          // Format text blocks exactly how the frontend parser splits them ('0:"text"\n')
          controller.enqueue(encoder.encode(`0:${JSON.stringify(textPart)}\n`));
        }
        controller.close();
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
    return errorResponse(error, 'Internal Server Error');
  }
}
