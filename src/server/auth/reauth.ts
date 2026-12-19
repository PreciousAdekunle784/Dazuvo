import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { supabaseConfig } from '@/server/env';
import { consume } from '@/server/security/rateLimit';

/**
 * Checks a password without touching the caller's own session: the check signs
 * in on a separate client that keeps nothing, then signs that new session out.
 * Rate-limited per account. Used before changes that are hard to undo.
 */
export async function confirmPassword(userId: string, email: string, password: string): Promise<'ok' | 'wrong' | 'limited'> {
  if (!password || password.length > 128) return 'wrong';
  if (!(await consume('login', 'reauth', userId))) return 'limited';
  const { url, key } = supabaseConfig();
  const probe = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await probe.auth.signInWithPassword({ email, password });
  if (error || !data.session || data.user?.id !== userId) return 'wrong';
  await probe.auth.signOut({ scope: 'local' }).catch(() => undefined);
  return 'ok';
}
