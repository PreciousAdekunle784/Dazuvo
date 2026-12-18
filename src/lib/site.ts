/**
 * Canonical site URL, used for metadata and absolute links in email.
 * Order: SITE_URL or NEXT_PUBLIC_SITE_URL (set one in production), the Vercel production
 * domain, the Vercel deployment URL, then localhost for development.
 *
 * Values are tolerated in the forms people type them: with or without
 * "https://", with spaces or quotes around them, with a trailing slash or a
 * path. An unusable value is skipped rather than breaking the build.
 */
export function siteUrl(): string {
  const candidates = [
    process.env.SITE_URL,
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_URL,
  ];
  for (const raw of candidates) {
    const url = normaliseOrigin(raw);
    if (url) return url;
  }
  return 'http://localhost:3000';
}

function normaliseOrigin(raw: string | undefined): string | null {
  const value = raw?.trim().replace(/^["']|["']$/g, '').trim();
  if (!value) return null;
  const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null;
    return url.origin;
  } catch {
    return null;
  }
}
