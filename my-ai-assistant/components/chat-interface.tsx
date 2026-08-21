'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot, CornerDownLeft, Square, Trash2, Plus, MessageSquare, Menu, X, Sun, Moon,
  LogIn, LogOut, Mail, ShieldAlert, AlertTriangle
} from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { apiUrl, createId } from '@/lib/client-runtime';
import { MarkdownRenderer } from './markdown-renderer';

const GUEST_SESSION_ID = 'guest-session';
const DEFAULT_SESSION_TITLE = 'New Chat';
const THEME_STORAGE_KEY = 'ace-theme';
const BOTTOM_LOCK_PX = 120;

type Theme = 'light' | 'dark';
type StreamStatus = 'idle' | 'submitted' | 'streaming';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
}

interface CloudMessages {
  sessionId: string | null;
  messages: Message[];
}

const GUEST_SESSION: ChatSession = {
  id: GUEST_SESSION_ID,
  title: 'Temporary Session',
  createdAt: '',
};

const NO_MESSAGES: Message[] = [];

function readStoredTheme(): Theme {
  if (typeof window === 'undefined') return 'dark';
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Storage can be unavailable (private mode); fall through to the media query.
  }
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function ChatInterface() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [authError, setAuthError] = useState('');

  const [cloudSessions, setCloudSessions] = useState<ChatSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [cloudMessages, setCloudMessages] = useState<CloudMessages>({ sessionId: null, messages: [] });
  const [guestMessages, setGuestMessages] = useState<Message[]>([]);

  const [localInput, setLocalInput] = useState('');
  const [status, setStatus] = useState<StreamStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(readStoredTheme);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pinnedToBottomRef = useRef(true);
  const abortControllerRef = useRef<AbortController | null>(null);
  // Sessions created in this tab already have their (empty) message list in
  // state, so the loader must not race a send and overwrite it.
  const locallyCreatedSessionsRef = useRef<Set<string>>(new Set());

  const isGuest = !user;
  const sessions = isGuest ? [GUEST_SESSION] : cloudSessions;
  const activeSessionId = isGuest
    ? GUEST_SESSION_ID
    : selectedSessionId && cloudSessions.some((s) => s.id === selectedSessionId)
      ? selectedSessionId
      : cloudSessions[0]?.id ?? null;
  const messages = isGuest
    ? guestMessages
    : cloudMessages.sessionId === activeSessionId
      ? cloudMessages.messages
      : NO_MESSAGES;
  const messagesReady = isGuest || activeSessionId === null || cloudMessages.sessionId === activeSessionId;
  const isBusy = status !== 'idle';

  /** Routes an update to the store that owns `sessionId`, dropping it if that
   * session is no longer loaded — which is what keeps a stream that outlives a
   * session switch from writing into the wrong conversation. */
  const applyMessages = useCallback((sessionId: string, updater: (prev: Message[]) => Message[]) => {
    if (sessionId === GUEST_SESSION_ID) {
      setGuestMessages(updater);
      return;
    }
    setCloudMessages((prev) => (prev.sessionId === sessionId ? { sessionId, messages: updater(prev.messages) } : prev));
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Persisting the preference is best-effort.
    }
  }, [theme]);

  useEffect(() => {
    // Keep the same User object across token refreshes so that identity-based
    // effects (message loading, stream aborts) do not fire spuriously.
    const applyUser = (next: User | null) => {
      setUser((prev) => (prev?.id === next?.id ? prev : next));
      setAuthReady(true);
    };

    supabase.auth.getSession().then(({ data: { session } }) => applyUser(session?.user ?? null));

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      applyUser(session?.user ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) {
      return;
    }

    let cancelled = false;

    (async () => {
      const { data, error: loadError } = await supabase
        .from('chat_sessions')
        .select('id, title, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (cancelled) return;

      if (loadError) {
        console.error('Failed to load sessions:', loadError);
        setError('Could not load your conversations.');
        return;
      }

      setCloudSessions(
        (data ?? []).map((session) => ({
          id: session.id,
          title: session.title,
          createdAt: session.created_at,
        }))
      );
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user || !activeSessionId || activeSessionId === GUEST_SESSION_ID) return;
    if (locallyCreatedSessionsRef.current.has(activeSessionId)) return;

    let cancelled = false;

    (async () => {
      const { data, error: loadError } = await supabase
        .from('chat_messages')
        .select('id, role, content')
        .eq('session_id', activeSessionId)
        .order('created_at', { ascending: true });

      if (cancelled) return;

      if (loadError) {
        console.error('Failed to load messages:', loadError);
        setError('Could not load this conversation.');
        return;
      }

      setCloudMessages({
        sessionId: activeSessionId,
        messages: (data ?? []).map((row) => ({
          id: row.id,
          role: row.role === 'assistant' ? 'assistant' : 'user',
          content: row.content,
        })),
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [user, activeSessionId]);

  // Switching conversation (or signing out) must not leave a stream running
  // against the previous one.
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, [activeSessionId, user]);

  useEffect(() => {
    if (!pinnedToBottomRef.current) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, status]);

  useEffect(() => {
    if (!isAuthModalOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsAuthModalOpen(false);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAuthModalOpen]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    pinnedToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_LOCK_PX;
  };

  const handleOAuthLogin = async (provider: 'google' | 'github') => {
    setAuthLoading(true);
    setAuthError('');
    try {
      const { error: oauthError } = await supabase.auth.signInWithOAuth({ provider });
      if (oauthError) throw oauthError;
    } catch (err) {
      setAuthError(errorMessage(err, 'Authentication failed'));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleMagicLinkLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!emailInput.trim()) return;

    setAuthLoading(true);
    setAuthMessage('');
    setAuthError('');
    try {
      const { error: otpError } = await supabase.auth.signInWithOtp({ email: emailInput.trim() });
      if (otpError) throw otpError;
      setAuthMessage('Magic link sent! Check your inbox.');
    } catch (err) {
      setAuthError(errorMessage(err, 'Failed to send login link'));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    abortControllerRef.current?.abort();
    await supabase.auth.signOut();
    setCloudSessions([]);
    setSelectedSessionId(null);
    setCloudMessages({ sessionId: null, messages: [] });
    setGuestMessages([]);
    locallyCreatedSessionsRef.current.clear();
  };

  const insertSession = useCallback(async (owner: User): Promise<ChatSession | null> => {
    const { data, error: insertError } = await supabase
      .from('chat_sessions')
      .insert({ title: DEFAULT_SESSION_TITLE, user_id: owner.id })
      .select('id, title, created_at')
      .single();

    if (insertError || !data) {
      console.error('Failed to create session:', insertError);
      setError('Could not start a new conversation.');
      return null;
    }

    const session: ChatSession = { id: data.id, title: data.title, createdAt: data.created_at };
    locallyCreatedSessionsRef.current.add(session.id);
    setCloudSessions((prev) => [session, ...prev]);
    setCloudMessages({ sessionId: session.id, messages: [] });
    setSelectedSessionId(session.id);
    return session;
  }, []);

  const createNewSession = async () => {
    if (!user) {
      setIsAuthModalOpen(true);
      return;
    }
    setError(null);
    const created = await insertSession(user);
    if (created) setIsSidebarOpen(false);
  };

  const deleteSession = async (id: string, event: React.MouseEvent) => {
    event.stopPropagation();
    if (!user) return;
    if (!window.confirm('Delete this conversation and all of its messages?')) return;

    // Deleted first so the rows are never orphaned if there is no cascade.
    const { error: messagesError } = await supabase.from('chat_messages').delete().eq('session_id', id);
    if (messagesError) {
      console.error('Failed to delete messages:', messagesError);
      setError('Could not delete this conversation.');
      return;
    }

    const { error: sessionError } = await supabase
      .from('chat_sessions')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (sessionError) {
      console.error('Failed to delete session:', sessionError);
      setError('Could not delete this conversation.');
      return;
    }

    locallyCreatedSessionsRef.current.delete(id);
    setCloudSessions((prev) => prev.filter((s) => s.id !== id));
    if (id === activeSessionId) {
      abortControllerRef.current?.abort();
      setSelectedSessionId(null);
      setCloudMessages({ sessionId: null, messages: [] });
    }
  };

  const clearCurrentChat = async () => {
    if (!activeSessionId) return;
    setError(null);

    if (!user || activeSessionId === GUEST_SESSION_ID) {
      setGuestMessages([]);
      return;
    }

    const { error: deleteError } = await supabase.from('chat_messages').delete().eq('session_id', activeSessionId);
    if (deleteError) {
      console.error('Failed to clear chat:', deleteError);
      setError('Could not clear this conversation.');
      return;
    }
    setCloudMessages({ sessionId: activeSessionId, messages: [] });
  };

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  };

  const maybeGenerateTitle = useCallback(async (sessionId: string, prompt: string) => {
    try {
      const response = await fetch(apiUrl('/api/generate-title'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
      });
      if (!response.ok) return;

      const { title } = (await response.json()) as { title?: unknown };
      if (typeof title !== 'string' || !title.trim()) return;

      const { error: updateError } = await supabase
        .from('chat_sessions')
        .update({ title })
        .eq('id', sessionId);

      if (updateError) {
        console.error('Failed to save generated title:', updateError);
        return;
      }
      setCloudSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, title } : s)));
    } catch (err) {
      // A missing title is cosmetic; never surface it to the user.
      console.error('Title generation failed:', err);
    }
  }, []);

  const sendMessage = async () => {
    const userQuery = localInput.trim();
    if (!userQuery || isBusy) return;

    setError(null);

    let sessionId = activeSessionId;
    if (user && (!sessionId || sessionId === GUEST_SESSION_ID)) {
      const created = await insertSession(user);
      if (!created) return;
      sessionId = created.id;
    }
    if (!user) sessionId = GUEST_SESSION_ID;
    if (!sessionId) return;

    const isFirstExchange = messages.length === 0;
    const history: Message[] = [...messages, { id: createId(), role: 'user', content: userQuery }];
    const assistantMsgId = createId();

    setLocalInput('');
    setStatus('submitted');
    pinnedToBottomRef.current = true;
    applyMessages(sessionId, () => history);

    if (user) {
      const { error: insertError } = await supabase
        .from('chat_messages')
        .insert({ session_id: sessionId, role: 'user', content: userQuery });
      if (insertError) {
        console.error('Failed to save message:', insertError);
        setError('Your message was sent but could not be saved to this workspace.');
      }
    }

    applyMessages(sessionId, (prev) => [...prev, { id: assistantMsgId, role: 'assistant', content: '' }]);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let accumulatedText = '';
    const appendChunk = (chunk: string) => {
      if (!chunk) return;
      accumulatedText += chunk;
      setStatus('streaming');
      applyMessages(sessionId as string, (prev) =>
        prev.map((message) =>
          message.id === assistantMsgId ? { ...message, content: message.content + chunk } : message
        )
      );
    };

    try {
      const response = await fetch(apiUrl('/api/chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history.map(({ role, content }) => ({ role, content })) }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const detail = await response
          .json()
          .then((body: { error?: unknown }) => (typeof body.error === 'string' ? body.error : null))
          .catch(() => null);
        throw new Error(detail ?? `Request failed with status ${response.status}`);
      }
      if (!response.body) throw new Error('The server returned an empty response');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        appendChunk(decoder.decode(value, { stream: true }));
      }
      appendChunk(decoder.decode());

      if (!accumulatedText.trim()) {
        throw new Error('ACE returned an empty response. Try rephrasing your prompt.');
      }
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === 'AbortError';
      if (!aborted) {
        console.error('Chat request failed:', err);
        setError(errorMessage(err, 'Something went wrong talking to ACE.'));
      }
      if (!accumulatedText) {
        // Drop the empty placeholder bubble.
        applyMessages(sessionId, (prev) => prev.filter((message) => message.id !== assistantMsgId));
      }
    } finally {
      setStatus('idle');
      if (abortControllerRef.current === controller) abortControllerRef.current = null;

      // Persisted even when the stream was stopped or failed part-way, so a
      // reload does not leave an unanswered user message behind.
      if (user && sessionId !== GUEST_SESSION_ID && accumulatedText.trim()) {
        const { error: insertError } = await supabase
          .from('chat_messages')
          .insert({ session_id: sessionId, role: 'assistant', content: accumulatedText });
        if (insertError) console.error('Failed to save reply:', insertError);

        if (isFirstExchange) void maybeGenerateTitle(sessionId, userQuery);
      }
    }
  };

  const handleFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendMessage();
  };

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void sendMessage();
    }
  };

  const activeTitle = sessions.find((s) => s.id === activeSessionId)?.title ?? 'ACE Workspace';

  if (!authReady) {
    return (
      <div className="flex h-dvh items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Bot size={32} className="text-indigo-500 animate-pulse" aria-label="Loading workspace" />
      </div>
    );
  }

  return (
    <div className="flex h-dvh bg-slate-50 dark:bg-slate-950 font-sans transition-colors duration-200 relative">

      {/* AUTH MODAL */}
      {isAuthModalOpen && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="auth-modal-title"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md overflow-hidden p-6 shadow-2xl relative space-y-6"
          >
            <button
              type="button"
              aria-label="Close sign in dialog"
              onClick={() => { setIsAuthModalOpen(false); setAuthMessage(''); setAuthError(''); }}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X size={18} />
            </button>

            <div className="text-center space-y-2 select-none">
              <div className="mx-auto w-12 h-12 bg-indigo-600/10 dark:bg-indigo-500/10 text-indigo-500 rounded-2xl flex items-center justify-center border border-indigo-500/10 shadow-sm">
                <Bot size={24} />
              </div>
              <h3 id="auth-modal-title" className="font-bold text-xl text-slate-800 dark:text-slate-100">Welcome to ACE</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-[280px] mx-auto leading-relaxed">Sign in to save workspaces securely, sync code history, and resume active sessions.</p>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={authLoading}
                onClick={() => handleOAuthLogin('google')}
                className="w-full flex items-center justify-center gap-3 p-3 text-sm font-medium bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-all active:scale-[0.99] disabled:opacity-60"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
                Continue with Google
              </button>
              <button
                type="button"
                disabled={authLoading}
                onClick={() => handleOAuthLogin('github')}
                className="w-full flex items-center justify-center gap-3 p-3 text-sm font-medium bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-all active:scale-[0.99] disabled:opacity-60"
              >
                <svg className="w-4 h-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 2A10 10 0 0 0 2 12c0 4.42 2.87 8.17 6.84 9.5.5.08.66-.23.66-.5v-1.69c-2.77.6-3.36-1.34-3.36-1.34-.46-1.16-1.11-1.47-1.11-1.47-.9-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.07 2.91.83.1-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.92 0-1.11.38-2 1.03-2.71-.1-.25-.45-1.29.1-2.64 0 0 .84-.27 2.75 1.02.79-.22 1.65-.33 2.5-.33.85 0 1.71.11 2.5.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.35.2 2.39.1 2.64.65.71 1.03 1.6 1.03 2.71 0 3.82-2.34 4.66-4.57 4.91.36.31.67.92.67 1.85V21c0 .27.16.59.67.5C19.14 20.16 22 16.42 22 12A10 10 0 0 0 12 2z" />
                </svg>
                Continue with GitHub
              </button>
            </div>

            <div className="relative flex py-1 items-center select-none">
              <div className="grow border-t border-slate-200 dark:border-slate-800"></div>
              <span className="shrink mx-3 text-[10px] uppercase font-bold tracking-wider text-slate-400 dark:text-slate-500">or use magic link</span>
              <div className="grow border-t border-slate-200 dark:border-slate-800"></div>
            </div>

            <form onSubmit={handleMagicLinkLogin} className="space-y-2">
              <div className="relative">
                <Mail size={16} className="absolute left-3.5 top-3.5 text-slate-400" aria-hidden="true" />
                <input
                  type="email"
                  name="email"
                  autoComplete="email"
                  aria-label="Email address"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="name@example.com"
                  required
                  className="w-full bg-slate-50 dark:bg-slate-950 p-3 pl-10 text-sm rounded-xl border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-indigo-500 text-slate-800 dark:text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={authLoading}
                className="w-full p-3 text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 transition-colors text-white rounded-xl shadow-lg shadow-indigo-600/10 active:scale-[0.99] disabled:opacity-60"
              >
                {authLoading ? 'Sending link...' : 'Send Magic Link'}
              </button>
            </form>

            {authMessage && (
              <p className="text-center text-xs font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-500/5 p-2.5 rounded-lg border border-emerald-500/10">
                {authMessage}
              </p>
            )}
            {authError && (
              <p role="alert" className="text-center text-xs font-medium text-red-600 dark:text-red-400 bg-red-500/5 p-2.5 rounded-lg border border-red-500/10">
                {authError}
              </p>
            )}
          </div>
        </div>
      )}

      {/* MOBILE SIDEBAR BACKDROP */}
      {isSidebarOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setIsSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-slate-950/40 md:hidden"
        />
      )}

      {/* SIDEBAR */}
      <aside className={`fixed inset-y-0 left-0 z-40 w-64 bg-slate-900 text-white flex flex-col transform transition-transform duration-300 ease-in-out md:static md:translate-x-0 ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="p-4 flex justify-between items-center border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2 font-semibold text-lg bg-linear-to-r from-indigo-400 to-cyan-400 bg-clip-text text-transparent">
            <Bot size={22} className="text-indigo-400" aria-hidden="true" />
            <span>ACE Workspace</span>
          </div>
          <button type="button" aria-label="Close navigation" onClick={() => setIsSidebarOpen(false)} className="md:hidden p-1.5 hover:bg-slate-800 rounded-lg"><X size={18} /></button>
        </div>

        <div className="p-3 shrink-0">
          <button type="button" onClick={createNewSession} className="w-full flex items-center justify-center gap-2 p-3 bg-indigo-600 hover:bg-indigo-700 transition-all font-medium text-sm rounded-xl text-white shadow-lg shadow-indigo-600/10">
            <Plus size={16} aria-hidden="true" /> New Conversation
          </button>
        </div>

        <nav aria-label="Conversations" className="flex-1 overflow-y-auto px-2 py-1 space-y-1">
          {sessions.map((session) => {
            const isActive = session.id === activeSessionId;
            return (
              <div
                key={session.id}
                className={`group flex items-center gap-1 rounded-xl text-sm font-medium transition-all ${isActive ? 'bg-indigo-600/15 text-indigo-400 border border-indigo-500/20' : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'}`}
              >
                <button
                  type="button"
                  aria-current={isActive ? 'true' : undefined}
                  onClick={() => {
                    if (!user && session.id !== GUEST_SESSION_ID) { setIsAuthModalOpen(true); return; }
                    setSelectedSessionId(session.id);
                    setIsSidebarOpen(false);
                  }}
                  className="flex flex-1 items-center gap-2.5 overflow-hidden p-3 text-left"
                >
                  <MessageSquare size={16} className={isActive ? 'text-indigo-400' : 'text-slate-500'} aria-hidden="true" />
                  <span className="truncate">{session.title}</span>
                </button>
                {user && session.id !== GUEST_SESSION_ID && (
                  <button
                    type="button"
                    aria-label={`Delete conversation ${session.title}`}
                    onClick={(e) => deleteSession(session.id, e)}
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 mr-2 p-1 rounded-md text-slate-500 hover:text-red-400 transition-all"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800 shrink-0 select-none">
          {user ? (
            <div className="flex items-center justify-between p-2 bg-slate-800/40 rounded-xl border border-slate-800">
              <div className="min-w-0 flex-1 pr-2">
                <p className="text-xs font-semibold text-slate-200 truncate">{user.email}</p>
                <p className="text-[10px] text-slate-500 font-medium tracking-wide uppercase mt-0.5">Cloud Synced</p>
              </div>
              <button type="button" aria-label="Sign out" onClick={handleLogout} className="p-1.5 hover:bg-slate-700/60 text-slate-400 hover:text-slate-100 rounded-lg transition-colors"><LogOut size={14} /></button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setIsAuthModalOpen(true)}
              className="w-full flex items-center justify-center gap-2 p-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs rounded-xl transition-all border border-slate-700/40 active:scale-[0.98]"
            >
              <LogIn size={14} aria-hidden="true" /> Sign In to Workspace
            </button>
          )}
        </div>
      </aside>

      {/* CHAT AREA */}
      <div className="flex-1 flex flex-col min-w-0 relative h-full">
        <header className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center px-4 shrink-0 shadow-sm">
          <div className="flex items-center gap-3">
            <button type="button" aria-label="Open navigation" onClick={() => setIsSidebarOpen(true)} className="md:hidden p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl text-slate-600 dark:text-slate-300"><Menu size={20} /></button>
            <h1 className="font-semibold text-slate-800 dark:text-slate-100 text-sm truncate max-w-[200px] md:max-w-xs">
              {activeTitle}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="p-2 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-600 dark:text-slate-300 transition-colors"
            >
              {/* Driven by the `dark` class rather than state, so the server and
                  client markup match regardless of the stored preference. */}
              <Sun size={18} className="hidden dark:block" />
              <Moon size={18} className="block dark:hidden" />
            </button>
            {messages.length > 0 && (
              <button type="button" onClick={clearCurrentChat} className="flex items-center gap-1 px-3 py-2 text-xs font-semibold bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 rounded-xl text-red-600 dark:text-red-500 transition-colors">
                <Trash2 size={14} aria-hidden="true" /> <span>{user ? 'Clear Chat' : 'Reset Context'}</span>
              </button>
            )}
          </div>
        </header>

        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto p-4 md:p-6 space-y-6 bg-slate-50/50 dark:bg-slate-950/40"
        >
          {messages.length === 0 && messagesReady ? (
            <div className="h-full flex flex-col justify-center items-center text-center max-w-md mx-auto space-y-3 select-none">
              <div className="p-4 bg-indigo-600/10 dark:bg-indigo-500/5 text-indigo-500 rounded-3xl border border-indigo-500/10 shadow-inner"><Bot size={40} aria-hidden="true" /></div>
              <h2 className="font-bold text-xl text-slate-800 dark:text-slate-200">Apex Coding Environment</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                {user
                  ? 'Your dedicated production workspace is active and synced securely.'
                  : 'You are using a temporary local sandbox. Sign in to maintain dedicated project sidebars permanently.'}
              </p>
            </div>
          ) : (
            <>
              {!user && messages.length > 0 && (
                <div className="max-w-4xl mx-auto flex items-center gap-2 px-4 py-2.5 bg-amber-500/10 border border-amber-500/20 rounded-xl text-xs text-amber-600 dark:text-amber-400 select-none">
                  <ShieldAlert size={14} className="shrink-0" aria-hidden="true" />
                  <span>You&apos;re typing inside a temporary sandbox. The current log will clear on page reload. <button type="button" onClick={() => setIsAuthModalOpen(true)} className="underline font-semibold ml-1 hover:text-amber-700 dark:hover:text-amber-300">Save workspace</button></span>
                </div>
              )}

              {messages.map((message) => (
                <div key={message.id} className={`flex gap-4 max-w-4xl mx-auto ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  {message.role === 'assistant' && (
                    <div className="w-8 h-8 rounded-xl bg-linear-to-br from-indigo-500 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-500/20 shrink-0 mt-0.5"><Bot size={16} aria-hidden="true" /></div>
                  )}
                  <div className={`max-w-[85%] px-4 py-3 rounded-2xl shadow-sm border text-sm leading-relaxed ${message.role === 'user' ? 'bg-indigo-600 border-indigo-700 text-white rounded-br-none shadow-indigo-600/10 whitespace-pre-wrap' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 rounded-bl-none'}`}>
                    {message.role === 'assistant' ? (
                      message.content ? (
                        <MarkdownRenderer content={message.content} />
                      ) : (
                        <div className="flex gap-1.5 items-center select-none" role="status" aria-label="ACE is thinking">
                          <div className="w-2 h-2 rounded-full bg-slate-400 dark:bg-slate-500 animate-bounce [animation-delay:-0.3s]" />
                          <div className="w-2 h-2 rounded-full bg-slate-400 dark:bg-slate-500 animate-bounce [animation-delay:-0.15s]" />
                          <div className="w-2 h-2 rounded-full bg-slate-400 dark:bg-slate-500 animate-bounce" />
                        </div>
                      )
                    ) : (
                      message.content
                    )}
                  </div>
                </div>
              ))}
            </>
          )}
          <div ref={messagesEndRef} />
        </div>

        {error && (
          <div role="alert" className="mx-4 mb-2 max-w-4xl md:mx-auto flex items-start gap-2 px-4 py-2.5 bg-red-500/10 border border-red-500/20 rounded-xl text-xs text-red-600 dark:text-red-400">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss error" className="shrink-0 hover:text-red-800 dark:hover:text-red-300"><X size={14} /></button>
          </div>
        )}

        <footer className="p-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0">
          <form onSubmit={handleFormSubmit} className="max-w-4xl mx-auto flex gap-2 items-end">
            <textarea
              value={localInput}
              onChange={(e) => setLocalInput(e.target.value)}
              onKeyDown={handleInputKeyDown}
              rows={1}
              disabled={isBusy}
              aria-label="Message ACE"
              placeholder={isBusy ? 'ACE is processing...' : 'Ask ACE anything... (Shift+Enter for a new line)'}
              className="flex-1 resize-none max-h-40 bg-slate-50 dark:bg-slate-950 p-3 text-sm rounded-xl border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-indigo-500 text-slate-800 dark:text-slate-100 disabled:opacity-60"
            />
            {isBusy ? (
              <button type="button" aria-label="Stop generating" onClick={handleStopGeneration} className="p-3 bg-red-600 text-white rounded-xl hover:bg-red-700 transition-colors shadow-md active:scale-95"><Square size={16} /></button>
            ) : (
              <button type="submit" aria-label="Send message" disabled={!localInput.trim()} className="p-3 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 transition-colors shadow-md active:scale-95 disabled:opacity-50"><CornerDownLeft className="w-4 h-4" /></button>
            )}
          </form>
        </footer>
      </div>
    </div>
  );
}
