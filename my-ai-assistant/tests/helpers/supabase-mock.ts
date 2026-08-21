import { vi } from 'vitest';

export interface QueryOp {
  method: string;
  args: unknown[];
}

export interface QueryResult {
  data?: unknown;
  error?: unknown;
}

/** Resolves a table query into the result the fake client should return. */
export type QueryHandler = (table: string, ops: QueryOp[]) => QueryResult;

const CHAIN_METHODS = ['select', 'insert', 'update', 'delete', 'eq', 'order', 'single'] as const;

export interface FakeSupabase {
  auth: {
    getSession: ReturnType<typeof vi.fn>;
    onAuthStateChange: ReturnType<typeof vi.fn>;
    signInWithOAuth: ReturnType<typeof vi.fn>;
    signInWithOtp: ReturnType<typeof vi.fn>;
    signOut: ReturnType<typeof vi.fn>;
  };
  from: ReturnType<typeof vi.fn>;
  /** Every query issued through `from()`, in order. */
  queries: { table: string; ops: QueryOp[] }[];
  /** Pushes an auth state change to the component's subscriber. */
  emitAuthChange: (session: unknown) => void;
  unsubscribe: ReturnType<typeof vi.fn>;
  setQueryHandler: (handler: QueryHandler) => void;
}

/**
 * Minimal stand-in for the Supabase JS client: `from()` returns a thenable
 * builder so chains like `.select('*').eq(...).order(...)` resolve to the
 * result produced by the query handler.
 */
export function createFakeSupabase(options: { session?: unknown; queryHandler?: QueryHandler } = {}): FakeSupabase {
  const queries: { table: string; ops: QueryOp[] }[] = [];
  let queryHandler: QueryHandler = options.queryHandler ?? (() => ({ data: [], error: null }));
  const listeners: ((event: string, session: unknown) => void)[] = [];
  const unsubscribe = vi.fn();

  const from = vi.fn((table: string) => {
    const ops: QueryOp[] = [];
    queries.push({ table, ops });

    const builder: Record<string, unknown> = {
      then: (
        onFulfilled: (value: QueryResult) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => Promise.resolve(queryHandler(table, ops)).then(onFulfilled, onRejected),
    };
    for (const method of CHAIN_METHODS) {
      builder[method] = vi.fn((...args: unknown[]) => {
        ops.push({ method, args });
        return builder;
      });
    }
    return builder;
  });

  return {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: options.session ?? null } })),
      onAuthStateChange: vi.fn((listener: (event: string, session: unknown) => void) => {
        listeners.push(listener);
        return { data: { subscription: { unsubscribe } } };
      }),
      signInWithOAuth: vi.fn(async () => ({ error: null })),
      signInWithOtp: vi.fn(async () => ({ error: null })),
      signOut: vi.fn(async () => ({ error: null })),
    },
    from,
    queries,
    emitAuthChange: (session: unknown) => {
      for (const listener of listeners) listener('SIGNED_IN', session);
    },
    unsubscribe,
    setQueryHandler: (handler: QueryHandler) => {
      queryHandler = handler;
    },
  };
}

/** Names of the chained calls of the nth query against `table`, e.g. ['select', 'order']. */
export function queryOpNames(query: { ops: QueryOp[] }): string[] {
  return query.ops.map((op) => op.method);
}
