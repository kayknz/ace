// lib/chat-request.ts

export type ChatRole = 'user' | 'assistant';

export interface ChatRequestMessage {
  role: ChatRole;
  content: string;
}

export const MAX_MESSAGES = 40;
export const MAX_TOTAL_CHARS = 24_000;
export const MAX_MESSAGE_CHARS = 12_000;

/**
 * Validates an untrusted `messages` payload. The route handler is a public
 * endpoint backed by a paid model, so the shape, the roles (no injected
 * `system` turns) and the total size are all constrained here.
 */
export function parseChatMessages(value: unknown): ChatRequestMessage[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_MESSAGES) {
    return null;
  }

  const messages: ChatRequestMessage[] = [];
  let totalChars = 0;

  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) return null;

    const { role, content } = entry as { role?: unknown; content?: unknown };
    if (role !== 'user' && role !== 'assistant') return null;
    if (typeof content !== 'string') return null;

    const trimmed = content.trim();
    if (!trimmed || trimmed.length > MAX_MESSAGE_CHARS) return null;

    totalChars += trimmed.length;
    if (totalChars > MAX_TOTAL_CHARS) return null;

    messages.push({ role, content: trimmed });
  }

  return messages;
}
