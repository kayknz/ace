import { supabase } from '@/lib/supabase';
import type { ChatSession, Message, MessageRole } from '@/lib/chat-types';

const CHAT_SESSIONS_TABLE = 'chat_sessions';
const CHAT_MESSAGES_TABLE = 'chat_messages';

type ChatSessionRow = {
  id: string;
  title: string;
  created_at: string;
};

type ChatMessageRow = {
  id: string;
  role: MessageRole;
  content: string;
  created_at: string;
};

function mapChatSession(row: ChatSessionRow): ChatSession {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
  };
}

function mapChatMessage(row: ChatMessageRow): Message {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
  };
}

export async function loadChatSessions(): Promise<ChatSession[] | null> {
  const { data, error } = await supabase
    .from(CHAT_SESSIONS_TABLE)
    .select('*')
    .order('created_at', { ascending: false });

  if (error || !data) return null;
  return (data as ChatSessionRow[]).map(mapChatSession);
}

export async function loadChatMessages(sessionId: string): Promise<Message[] | null> {
  const { data, error } = await supabase
    .from(CHAT_MESSAGES_TABLE)
    .select('*')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true });

  if (error || !data) return null;
  return (data as ChatMessageRow[]).map(mapChatMessage);
}

export async function createChatSession(userId: string): Promise<ChatSession | null> {
  const { data, error } = await supabase
    .from(CHAT_SESSIONS_TABLE)
    .insert([{ title: 'New Chat', user_id: userId }])
    .select()
    .single();

  if (error || !data) return null;
  return mapChatSession(data as ChatSessionRow);
}

export async function deleteChatSession(id: string): Promise<boolean> {
  const { error } = await supabase
    .from(CHAT_SESSIONS_TABLE)
    .delete()
    .eq('id', id);

  return !error;
}

export async function clearChatMessages(sessionId: string): Promise<boolean> {
  const { error } = await supabase
    .from(CHAT_MESSAGES_TABLE)
    .delete()
    .eq('session_id', sessionId);

  return !error;
}

export async function insertChatMessage(
  sessionId: string | null,
  role: MessageRole,
  content: string,
): Promise<boolean> {
  const { error } = await supabase
    .from(CHAT_MESSAGES_TABLE)
    .insert([{ session_id: sessionId, role, content }]);

  return !error;
}
