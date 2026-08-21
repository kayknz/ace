import { streamText } from 'ai';
import { createJsonErrorResponse, logApiError } from '@/lib/api-errors';
import { encodeTextChunk } from '@/lib/chat-stream-protocol';
import { geminiModel } from '@/lib/ai';

export async function POST(req: Request) {
  try {
    const { messages } = await req.json();

    const result = await streamText({
      model: geminiModel,
      messages,
    });

    // Create a generic native web browser readable stream
    const encoder = new TextEncoder();
    const customStream = new ReadableStream({
      async start(controller) {
        for await (const textPart of result.textStream) {
          // Format text blocks exactly how the frontend parser splits them ('0:"text"\n')
          controller.enqueue(encoder.encode(encodeTextChunk(textPart)));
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
    logApiError('Chat API Error:', error);
    return createJsonErrorResponse('Internal Server Error');
  }
}