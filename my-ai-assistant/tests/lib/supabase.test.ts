import { beforeEach, describe, expect, it, vi } from 'vitest';

const createClient = vi.hoisted(() => vi.fn(() => ({ id: 'supabase-client' })));

vi.mock('@supabase/supabase-js', () => ({ createClient }));

describe('lib/supabase', () => {
  beforeEach(() => {
    vi.resetModules();
    createClient.mockClear();
  });

  it('creates a single client from the public env credentials', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key-123');

    const { supabase } = await import('@/lib/supabase');

    expect(createClient).toHaveBeenCalledTimes(1);
    expect(createClient).toHaveBeenCalledWith('https://project.supabase.co', 'anon-key-123');
    expect(supabase).toEqual({ id: 'supabase-client' });
  });

  it('exports the same client instance on repeated imports', async () => {
    const first = await import('@/lib/supabase');
    const second = await import('@/lib/supabase');

    expect(second.supabase).toBe(first.supabase);
    expect(createClient).toHaveBeenCalledTimes(1);
  });
});
