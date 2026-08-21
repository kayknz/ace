// lib/supabase.ts
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** Non-null when Supabase is not configured, so callers can report it instead of failing cryptically. */
export const supabaseConfigError: string | null = !supabaseUrl
  ? 'Missing NEXT_PUBLIC_SUPABASE_URL environment variable'
  : !supabaseAnonKey
    ? 'Missing NEXT_PUBLIC_SUPABASE_ANON_KEY environment variable'
    : null;

let client: SupabaseClient | null = null;

/** Returns the shared Supabase client, throwing a descriptive error when unconfigured. */
export function getSupabaseClient(): SupabaseClient {
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(`${supabaseConfigError}. Add it to .env.local before starting the app.`);
  }
  client ??= createClient(supabaseUrl, supabaseAnonKey);
  return client;
}
