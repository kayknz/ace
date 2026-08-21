// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/chat/route';

const { streamText, google } = vi.hoisted(() => ({
  streamText: vi.fn(),
  google: vi.fn((model: string) => ({ model })),
}));

vi.mock('ai', () => ({ streamText }));
vi.mock('@ai-sdk/google', () => ({ google }));

function textStreamOf(parts: string[]): AsyncIterable<string> {
  return {
    async *[Symbol.asyncIterator]() {
      for (const part of parts) yield part;
    },
  };
}

function request(body: unknown): Request {
  return new Request('http://localhost/api/chat', { method: 'POST', body: JSON.stringify(body) });
}

async function readAll(response: Response): Promise<string> {
  return await new Response(response.body).text();
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /api/chat', () => {
  it('forwards the messages to the configured model', async () => {
    streamText.mockResolvedValue({ textStream: textStreamOf(['hi']) });
    const messages = [{ role: 'user', content: 'hello' }];

    await POST(request({ messages }));

    expect(google).toHaveBeenCalledWith('gemini-2.5-flash');
    expect(streamText).toHaveBeenCalledWith({
      model: { model: 'gemini-2.5-flash' },
      messages,
    });
  });

  it('streams each text part as a JSON-encoded 0-prefixed line', async () => {
    streamText.mockResolvedValue({ textStream: textStreamOf(['Hello', ' ', 'world']) });

    const response = await POST(request({ messages: [] }));

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    await expect(readAll(response)).resolves.toBe('0:"Hello"\n0:" "\n0:"world"\n');
  });

  it('escapes newlines and quotes so one text part never spans two lines', async () => {
    streamText.mockResolvedValue({ textStream: textStreamOf(['line one\nline "two"']) });

    const body = await readAll(await POST(request({ messages: [] })));

    expect(body).toBe('0:"line one\\nline \\"two\\""\n');
    expect(body.split('\n').filter(Boolean)).toHaveLength(1);
    expect(JSON.parse(body.trim().slice(2))).toBe('line one\nline "two"');
  });

  it('closes the stream with an empty body when the model yields no parts', async () => {
    streamText.mockResolvedValue({ textStream: textStreamOf([]) });

    await expect(readAll(await POST(request({ messages: [] })))).resolves.toBe('');
  });

  it('returns a 500 JSON error when the model call fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    streamText.mockRejectedValue(new Error('model unavailable'));

    const response = await POST(request({ messages: [] }));

    expect(response.status).toBe(500);
    expect(response.headers.get('Content-Type')).toBe('application/json');
    await expect(response.json()).resolves.toEqual({ error: 'Internal Server Error' });
    expect(consoleError).toHaveBeenCalledWith('Chat API Error:', expect.any(Error));
  });

  it('returns a 500 JSON error when the request body is not valid JSON', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await POST(
      new Request('http://localhost/api/chat', { method: 'POST', body: 'not-json' }),
    );

    expect(response.status).toBe(500);
    expect(streamText).not.toHaveBeenCalled();
  });
});
