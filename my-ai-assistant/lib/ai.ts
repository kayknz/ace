import { google } from '@ai-sdk/google';

export const GEMINI_MODEL_NAME = 'gemini-2.5-flash';
export const geminiModel = google(GEMINI_MODEL_NAME);
