import { NextResponse } from 'next/server';
import { google } from '@ai-sdk/google';
import { generateText } from 'ai';
import { getErrorMessage } from '@/lib/errors';

export async function POST(req: Request) {
  let prompt: string;
  try {
    const body: unknown = await req.json();
    const rawPrompt =
      typeof body === 'object' && body !== null && 'prompt' in body
        ? (body as { prompt: unknown }).prompt
        : undefined;
    if (typeof rawPrompt !== 'string' || !rawPrompt.trim()) {
      return NextResponse.json({ error: '"prompt" must be a non-empty string' }, { status: 400 });
    }
    prompt = rawPrompt.trim();
  } catch (error) {
    console.error('Title generation bad request:', error);
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 400 });
  }

  try {
    const { text } = await generateText({
      model: google('gemini-2.5-flash'),
      prompt: `Generate a short, maximum 4-word title summarizing this chat prompt. Do not use quotes or punctuation. Prompt: "${prompt}"`,
    });

    return NextResponse.json({ title: text?.trim() || prompt.slice(0, 20) });
  } catch (error) {
    console.error('Title generation error:', error);
    // Report the failure and let the caller decide whether to use the fallback.
    return NextResponse.json(
      { error: getErrorMessage(error), fallbackTitle: prompt.slice(0, 20) },
      { status: 502 },
    );
  }
}
