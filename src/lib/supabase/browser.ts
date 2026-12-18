'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { Database } from '@/lib/database.types';

let client: ReturnType<typeof createBrowserClient<Database>> | undefined;

/**
 * Browser client, used only for direct-to-storage uploads with signed URLs.
 * The project URL and publishable (public) key come from the server with each
 * upload, so they don't have to be baked into the build as NEXT_PUBLIC_ values.
 */
export function browserClient(url: string, key: string) {
  if (!client) client = createBrowserClient<Database>(url, key);
  return client;
}
