// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/generate-title/route';

const { generateText, google } = vi.hoisted(() => ({
  generateText: vi.fn(),
  google: vi.fn((model: string) => ({ model })),
}));

vi.mock('ai', () => ({ generateText }));
vi.mock('@ai-sdk/google', () => ({ google }));

function request(body: unknown): Request {
  return new Request('http://localhost/api/generate-title', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /api/generate-title', () => {
  it('returns the generated title, trimmed', async () => {
    generateText.mockResolvedValue({ text: '  Streaming Chat Bug  ' });

    const response = await POST(request({ prompt: 'why does my stream hang' }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ title: 'Streaming Chat Bug' });
  });

  it('asks the configured model for a short title containing the prompt', async () => {
    generateText.mockResolvedValue({ text: 'Fix Hydration Error' });

    await POST(request({ prompt: 'hydration mismatch' }));

    expect(google).toHaveBeenCalledWith('gemini-2.5-flash');
    const [args] = generateText.mock.calls[0];
    expect(args.model).toEqual({ model: 'gemini-2.5-flash' });
    expect(args.prompt).toContain('maximum 4-word title');
    expect(args.prompt).toContain('hydration mismatch');
  });

  it("short-circuits to 'New Chat' when the prompt is missing or empty", async () => {
    await expect(POST(request({})).then((r) => r.json())).resolves.toEqual({ title: 'New Chat' });
    await expect(POST(request({ prompt: '' })).then((r) => r.json())).resolves.toEqual({
      title: 'New Chat',
    });
    expect(generateText).not.toHaveBeenCalled();
  });

  it('falls back to the first 20 characters of the prompt when the model returns nothing', async () => {
    generateText.mockResolvedValue({ text: '   ' });
    const prompt = 'a very long prompt that will need truncating';

    await expect(POST(request({ prompt })).then((r) => r.json())).resolves.toEqual({
      title: prompt.slice(0, 20),
    });
  });

  it('falls back when the model response has no text at all', async () => {
    generateText.mockResolvedValue({});

    await expect(POST(request({ prompt: 'short prompt' })).then((r) => r.json())).resolves.toEqual({
      title: 'short prompt',
    });
  });

  it("returns 'New Conversation' and logs when generation throws", async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    generateText.mockRejectedValue(new Error('quota exceeded'));

    const response = await POST(request({ prompt: 'anything' }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ title: 'New Conversation' });
    expect(consoleError).toHaveBeenCalled();
  });

  it("returns 'New Conversation' when the request body is not valid JSON", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await POST(
      new Request('http://localhost/api/generate-title', { method: 'POST', body: 'not-json' }),
    );

    await expect(response.json()).resolves.toEqual({ title: 'New Conversation' });
    expect(generateText).not.toHaveBeenCalled();
  });
});
