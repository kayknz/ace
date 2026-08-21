import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ChatInterface from '@/components/chat-interface';
import { createFakeSupabase, queryOpNames, type FakeSupabase, type QueryResult } from '../helpers/supabase-mock';

const holder = vi.hoisted(() => ({ client: null as unknown as FakeSupabase }));

vi.mock('@/lib/supabase', () => ({
  supabase: new Proxy(
    {},
    {
      get: (_target, prop: string) => (holder.client as unknown as Record<string, unknown>)[prop],
    },
  ),
}));

const USER = { id: 'user-1', email: 'dev@example.com' };

/** Fake `fetch` response whose body streams the given lines the way /api/chat does. */
function streamingResponse(chunks: string[]) {
  const encoder = new TextEncoder();
  let index = 0;
  return {
    ok: true,
    body: {
      getReader: () => ({
        read: async () =>
          index < chunks.length
            ? { value: encoder.encode(chunks[index++]), done: false }
            : { value: undefined, done: true },
      }),
    },
  };
}

function mockFetch(response: unknown) {
  const fetchMock = vi.fn((...args: [string, RequestInit?]) => {
    void args;
    return Promise.resolve(response);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const sidebar = () => within(document.querySelector('aside') as HTMLElement);

/** Waits for the session list to render, then returns the sidebar scope. */
async function ready(sessionTitle = 'Temporary Session') {
  await sidebar().findByText(sessionTitle);
  return sidebar();
}

/** Buttons in this UI are icon-only, so they are addressed by their lucide icon. */
function iconButton(icon: string, scope: ParentNode = document): HTMLButtonElement {
  const svg = scope.querySelector(`svg.lucide-${icon}`);
  const button = svg?.closest('button');
  if (!button) throw new Error(`No button found for icon "${icon}"`);
  return button as HTMLButtonElement;
}

function submitPrompt(text: string) {
  const input = screen.getByPlaceholderText('Ask ACE anything...') as HTMLInputElement;
  return userEvent.type(input, `${text}{enter}`);
}

beforeEach(() => {
  holder.client = createFakeSupabase();
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.className = '';
});

describe('ChatInterface — guest mode', () => {
  it('starts in a temporary session with the sandbox empty state', async () => {
    render(<ChatInterface />);

    expect(await sidebar().findByText('Temporary Session')).toBeInTheDocument();
    expect(screen.getByText('Apex Coding Environment')).toBeInTheDocument();
    expect(screen.getByText(/temporary local sandbox/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sign in to workspace/i })).toBeInTheDocument();
    expect(holder.client.from).not.toHaveBeenCalled();
  });

  it('applies dark mode by default and toggles it off', async () => {
    render(<ChatInterface />);
    await ready();
    expect(document.documentElement).toHaveClass('dark');

    await userEvent.click(iconButton('sun'));

    await waitFor(() => expect(document.documentElement).not.toHaveClass('dark'));
  });

  it('unsubscribes from auth changes on unmount', async () => {
    const { unmount } = render(<ChatInterface />);
    await ready();

    unmount();

    expect(holder.client.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('prompts for sign-in instead of creating a cloud session', async () => {
    render(<ChatInterface />);
    await ready();

    await userEvent.click(screen.getByRole('button', { name: /new conversation/i }));

    expect(await screen.findByText('Welcome to ACE')).toBeInTheDocument();
    expect(holder.client.from).not.toHaveBeenCalled();
  });

  it('keeps the prompt in the guest transcript and never hits the database', async () => {
    const fetchMock = mockFetch(streamingResponse(['0:"Hel"\n0:"lo"\n', '0:" there"\n']));
    render(<ChatInterface />);
    await ready();

    await submitPrompt('why is my build failing');

    expect(await screen.findByText('why is my build failing')).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(holder.client.from).not.toHaveBeenCalled();
    expect(screen.getByText(/temporary sandbox/i)).toBeInTheDocument();
  });

  // Known bug: setGuestMessages() re-runs the transcript-loading effect, which replaces
  // `messages` with the guest copy and so removes the assistant placeholder the stream
  // writes into. Signed-in sessions are unaffected. Flip to `it` once the effect is fixed.
  it.fails('renders the streamed assistant reply for guests', async () => {
    mockFetch(streamingResponse(['0:"Hello"\n']));
    render(<ChatInterface />);
    await ready();

    await submitPrompt('why is my build failing');

    expect(await screen.findByText('Hello')).toBeInTheDocument();
  });

  it('posts the transcript without ids to /api/chat', async () => {
    const fetchMock = mockFetch(streamingResponse(['0:"ok"\n']));
    render(<ChatInterface />);
    await ready();

    await submitPrompt('hello');

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/chat');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      messages: [{ role: 'user', content: 'hello' }],
    });
  });

  it('targets the host machine when running inside the native Capacitor shell', async () => {
    const original = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...original, protocol: 'capacitor:' },
    });
    const fetchMock = mockFetch(streamingResponse(['0:"ok"\n']));
    try {
      render(<ChatInterface />);
      await ready();

      await submitPrompt('hello from android');

      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      expect(fetchMock.mock.calls[0][0]).toBe('http://10.0.2.2:3000/api/chat');
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original });
    }
  });

  it('does nothing when the prompt is only whitespace', async () => {
    const fetchMock = mockFetch(streamingResponse([]));
    render(<ChatInterface />);
    await ready();

    await submitPrompt('   ');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText('Apex Coding Environment')).toBeInTheDocument();
  });

  it('logs a failed response instead of appending assistant text', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockFetch({ ok: false, body: null });
    render(<ChatInterface />);
    await ready();

    await submitPrompt('boom');

    await waitFor(() => expect(consoleError).toHaveBeenCalled());
    expect(screen.getByPlaceholderText('Ask ACE anything...')).toBeEnabled();
  });

  it('aborts the in-flight request when generation is stopped', async () => {
    let capturedSignal: AbortSignal | undefined;
    const fetchMock = vi.fn((_url: string, init: RequestInit) => {
      capturedSignal = init.signal ?? undefined;
      return new Promise(() => {});
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<ChatInterface />);
    await ready();

    await submitPrompt('long task');
    const stopButton = await waitFor(() => {
      const button = document.querySelector('button.bg-red-600');
      expect(button).toBeTruthy();
      return button as HTMLButtonElement;
    });
    await userEvent.click(stopButton);

    expect(capturedSignal?.aborted).toBe(true);
    await waitFor(() => expect(document.querySelector('button.bg-red-600')).toBeNull());
    expect(screen.getByPlaceholderText('Ask ACE anything...')).toBeInTheDocument();
  });

  it('resets the guest context without touching the database', async () => {
    mockFetch(streamingResponse(['0:"hi"\n']));
    render(<ChatInterface />);
    await ready();
    await submitPrompt('hello');
    await screen.findByText('hello');

    await userEvent.click(await screen.findByRole('button', { name: /reset context/i }));

    await waitFor(() => expect(screen.getByText('Apex Coding Environment')).toBeInTheDocument());
    expect(holder.client.from).not.toHaveBeenCalled();
  });
});

describe('ChatInterface — auth modal', () => {
  it('opens and closes from the sidebar sign-in button', async () => {
    render(<ChatInterface />);
    await ready();

    await userEvent.click(screen.getByRole('button', { name: /sign in to workspace/i }));
    const heading = await screen.findByText('Welcome to ACE');
    const modal = heading.closest('div.fixed') as HTMLElement;

    await userEvent.click(within(modal).getAllByRole('button')[0]);

    await waitFor(() => expect(screen.queryByText('Welcome to ACE')).not.toBeInTheDocument());
  });

  it.each(['google', 'github'] as const)('starts the %s OAuth flow', async (provider) => {
    render(<ChatInterface />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: /sign in to workspace/i }));

    await userEvent.click(await screen.findByRole('button', { name: new RegExp(provider, 'i') }));

    expect(holder.client.auth.signInWithOAuth).toHaveBeenCalledWith({ provider });
  });

  it('surfaces OAuth errors', async () => {
    holder.client.auth.signInWithOAuth.mockResolvedValue({ error: new Error('popup blocked') });
    render(<ChatInterface />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: /sign in to workspace/i }));

    await userEvent.click(await screen.findByRole('button', { name: /google/i }));

    expect(await screen.findByText('popup blocked')).toBeInTheDocument();
  });

  it('sends a magic link and confirms it', async () => {
    render(<ChatInterface />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: /sign in to workspace/i }));

    await userEvent.type(await screen.findByPlaceholderText('name@example.com'), 'dev@example.com');
    await userEvent.click(screen.getByRole('button', { name: /send magic link/i }));

    expect(holder.client.auth.signInWithOtp).toHaveBeenCalledWith({ email: 'dev@example.com' });
    expect(await screen.findByText(/magic link sent/i)).toBeInTheDocument();
  });

  it('does not call Supabase for a blank email', async () => {
    render(<ChatInterface />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: /sign in to workspace/i }));

    await userEvent.type(await screen.findByPlaceholderText('name@example.com'), '   ');
    await userEvent.click(screen.getByRole('button', { name: /send magic link/i }));

    expect(holder.client.auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it('surfaces magic link errors', async () => {
    holder.client.auth.signInWithOtp.mockResolvedValue({ error: new Error('rate limited') });
    render(<ChatInterface />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: /sign in to workspace/i }));

    await userEvent.type(await screen.findByPlaceholderText('name@example.com'), 'dev@example.com');
    await userEvent.click(screen.getByRole('button', { name: /send magic link/i }));

    expect(await screen.findByText('rate limited')).toBeInTheDocument();
  });
});

describe('ChatInterface — signed in', () => {
  const sessionRows = [
    { id: 'session-a', title: 'Streaming bug', created_at: '2026-01-02T00:00:00.000Z' },
    { id: 'session-b', title: 'Older chat', created_at: '2026-01-01T00:00:00.000Z' },
  ];
  const messageRows = [
    { id: 'm1', role: 'user', content: 'why does it hang' },
    { id: 'm2', role: 'assistant', content: 'because the reader never closes' },
  ];

  function signedIn(handler?: (table: string, ops: { method: string; args: unknown[] }[]) => QueryResult) {
    holder.client = createFakeSupabase({
      session: { user: USER },
      queryHandler:
        handler ??
        ((table, ops) => {
          const methods = ops.map((op) => op.method);
          if (table === 'chat_sessions' && methods.includes('select') && !methods.includes('insert')) {
            return { data: sessionRows, error: null };
          }
          if (table === 'chat_messages' && methods.includes('select')) {
            return { data: messageRows, error: null };
          }
          return { data: null, error: null };
        }),
    });
  }

  it('loads cloud sessions and the newest transcript', async () => {
    signedIn();
    render(<ChatInterface />);

    const aside = await ready('Streaming bug');
    expect(aside.getByText('Older chat')).toBeInTheDocument();
    expect(await screen.findByText('why does it hang')).toBeInTheDocument();
    expect(screen.getByText('because the reader never closes')).toBeInTheDocument();
    expect(screen.getByText(USER.email)).toBeInTheDocument();
    expect(screen.getByText('Cloud Synced')).toBeInTheDocument();
    expect(screen.queryByText(/temporary sandbox/i)).not.toBeInTheDocument();
  });

  it('orders sessions newest-first and messages oldest-first', async () => {
    signedIn();
    render(<ChatInterface />);
    await screen.findByText('why does it hang');

    const sessionQuery = holder.client.queries.find((q) => q.table === 'chat_sessions')!;
    const messageQuery = holder.client.queries.find((q) => q.table === 'chat_messages')!;
    expect(queryOpNames(sessionQuery)).toEqual(['select', 'order']);
    expect(sessionQuery.ops[1].args).toEqual(['created_at', { ascending: false }]);
    expect(messageQuery.ops.at(-1)!.args).toEqual(['created_at', { ascending: true }]);
  });

  it('creates a new cloud session and selects it', async () => {
    signedIn((table, ops) => {
      const methods = ops.map((op) => op.method);
      if (table === 'chat_sessions' && methods.includes('insert')) {
        return {
          data: { id: 'session-new', title: 'New Chat', created_at: '2026-02-01T00:00:00.000Z' },
          error: null,
        };
      }
      if (table === 'chat_sessions') return { data: sessionRows, error: null };
      return { data: [], error: null };
    });
    render(<ChatInterface />);
    await ready('Streaming bug');

    await userEvent.click(screen.getByRole('button', { name: /new conversation/i }));

    expect(await sidebar().findByText('New Chat')).toBeInTheDocument();
    const insertQuery = holder.client.queries.find(
      (q) => q.table === 'chat_sessions' && q.ops.some((op) => op.method === 'insert'),
    )!;
    expect(insertQuery.ops[0].args).toEqual([[{ title: 'New Chat', user_id: USER.id }]]);
    expect(queryOpNames(insertQuery)).toEqual(['insert', 'select', 'single']);
  });

  it('deletes a session and falls back to the remaining one', async () => {
    signedIn();
    render(<ChatInterface />);
    const aside = await ready('Streaming bug');
    const row = aside.getByText('Streaming bug').closest('div.group') as HTMLElement;

    await userEvent.click(within(row).getByRole('button'));

    await waitFor(() => expect(sidebar().queryByText('Streaming bug')).not.toBeInTheDocument());
    const deleteQuery = holder.client.queries.find((q) => q.ops.some((op) => op.method === 'delete'))!;
    expect(deleteQuery.table).toBe('chat_sessions');
    expect(deleteQuery.ops[1].args).toEqual(['id', 'session-a']);
    expect(sidebar().getByText('Older chat')).toBeInTheDocument();
  });

  it('switching sessions reloads that transcript', async () => {
    signedIn();
    render(<ChatInterface />);
    const aside = await ready('Streaming bug');

    await userEvent.click(aside.getByText('Older chat'));

    await waitFor(() => {
      const query = holder.client.queries.filter((q) => q.table === 'chat_messages').at(-1)!;
      expect(query.ops[1].args).toEqual(['session_id', 'session-b']);
    });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Older chat');
  });

  it('clears the current chat through the database', async () => {
    signedIn();
    render(<ChatInterface />);
    await screen.findByText('why does it hang');

    await userEvent.click(screen.getByRole('button', { name: /clear chat/i }));

    await waitFor(() => expect(screen.queryByText('why does it hang')).not.toBeInTheDocument());
    const deleteQuery = holder.client.queries.find((q) => q.ops.some((op) => op.method === 'delete'))!;
    expect(deleteQuery.table).toBe('chat_messages');
    expect(deleteQuery.ops[1].args).toEqual(['session_id', 'session-a']);
  });

  it('persists both the prompt and the streamed reply', async () => {
    signedIn();
    mockFetch(streamingResponse(['0:"streamed answer"\n']));
    render(<ChatInterface />);
    await screen.findByText('why does it hang');

    await submitPrompt('new question');

    expect(await screen.findByText('streamed answer')).toBeInTheDocument();
    const inserts = holder.client.queries.filter((q) => q.ops.some((op) => op.method === 'insert'));
    expect(inserts.map((q) => q.ops[0].args)).toEqual([
      [[{ session_id: 'session-a', role: 'user', content: 'new question' }]],
      [[{ session_id: 'session-a', role: 'assistant', content: 'streamed answer' }]],
    ]);
  });

  it('ignores stream lines that are not 0-prefixed text parts', async () => {
    signedIn();
    mockFetch(streamingResponse(['e:{"finish":true}\n0:"kept"\n', 'trailing-without-newline']));
    render(<ChatInterface />);
    await screen.findByText('why does it hang');

    await submitPrompt('hi');

    expect(await screen.findByText('kept')).toBeInTheDocument();
    expect(screen.queryByText(/finish/)).not.toBeInTheDocument();
    expect(screen.queryByText(/trailing-without-newline/)).not.toBeInTheDocument();
  });

  it('logs and skips a text part that is malformed JSON', async () => {
    signedIn();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockFetch(streamingResponse(['0:{oops\n0:"fine"\n']));
    render(<ChatInterface />);
    await screen.findByText('why does it hang');

    await submitPrompt('hi');

    expect(await screen.findByText('fine')).toBeInTheDocument();
    expect(consoleError).toHaveBeenCalled();
  });

  it('reassembles a text part split across two stream reads', async () => {
    signedIn();
    mockFetch(streamingResponse(['0:"split ', 'across reads"\n']));
    render(<ChatInterface />);
    await screen.findByText('why does it hang');

    await submitPrompt('hi');

    expect(await screen.findByText('split across reads')).toBeInTheDocument();
  });

  it('signs out through Supabase, then falls back to a guest session', async () => {
    signedIn();
    render(<ChatInterface />);
    const footer = (await screen.findByText(USER.email)).closest('div.flex') as HTMLElement;

    await userEvent.click(within(footer).getByRole('button'));
    expect(holder.client.auth.signOut).toHaveBeenCalledTimes(1);

    // The client only clears the workspace once Supabase reports the signed-out session.
    await act(async () => holder.client.emitAuthChange(null));

    expect(await sidebar().findByText('Temporary Session')).toBeInTheDocument();
    expect(screen.queryByText('why does it hang')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sign in to workspace/i })).toBeInTheDocument();
  });

  it('replaces cloud sessions with the guest session when auth state changes', async () => {
    signedIn();
    render(<ChatInterface />);
    await ready('Streaming bug');

    await act(async () => holder.client.emitAuthChange(null));

    const aside = sidebar();
    expect(await aside.findByText('Temporary Session')).toBeInTheDocument();
    expect(aside.queryByText('Streaming bug')).not.toBeInTheDocument();
  });
});
