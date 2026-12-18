/**
 * Canonical site URL, used for metadata and absolute links in email.
 * Order: SITE_URL or NEXT_PUBLIC_SITE_URL (set one in production), the Vercel production
 * domain, the Vercel deployment URL, then localhost for development.
 */
export function siteUrl(): string {
  const explicit = process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return explicit.replace(/\/$/, '');
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return 'http://localhost:3000';
}
