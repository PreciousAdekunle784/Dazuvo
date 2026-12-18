import 'server-only';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { serviceRoleKey, supabaseConfig } from '@/server/env';

/**
 * Service-role client. Bypasses RLS: use only for the narrow, audited tasks
 * listed in docs/ARCHITECTURE.md (rate limiting, Auth bans, notification stamps).
 * Returns null when the secret key is not configured.
 */
export function createAdminClient() {
  const secret = serviceRoleKey();
  if (!secret) return null;
  return createClient<Database>(supabaseConfig().url, secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
