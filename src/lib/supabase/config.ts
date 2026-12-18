/**
 * Where the Supabase project URL and publishable key come from. Either naming
 * works, so the variables can be set in Vercel with or without the
 * NEXT_PUBLIC_ prefix (and the names the Supabase–Vercel integration uses):
 *
 *   URL: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_URL
 *   Key: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_PUBLISHABLE_KEY,
 *        NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_ANON_KEY
 *
 * Values are read at request time on the server (dynamic lookups are never
 * inlined into browser bundles). The browser receives the URL and publishable
 * key from the server only where it needs them (direct uploads).
 */
const URL_NAMES = ['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_URL'];
const KEY_NAMES = [
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_PUBLISHABLE_KEY',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_ANON_KEY',
];

/** First non-empty value among the names, trimmed of spaces and surrounding quotes. */
export function readEnv(...names: string[]): string | undefined {
  for (const name of names) {
    const v = process.env[name]?.trim().replace(/^["']|["']$/g, '').trim();
    if (v) return v;
  }
  return undefined;
}

export function supabasePublicConfig(): { url: string; key: string } | null {
  const raw = readEnv(...URL_NAMES);
  const key = readEnv(...KEY_NAMES);
  if (!raw || !key) return null;
  // Accept the project URL with or without https:// and with a trailing slash or path.
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).origin;
    return { url, key };
  } catch {
    return null;
  }
}
