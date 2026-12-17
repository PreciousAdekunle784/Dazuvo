/**
 * Brand configuration.
 *
 * LOGO: no official DAZUVO logo file was supplied with the project, so the site
 * renders a plain typographic wordmark as a stand-in. To use the official logo,
 * add the file to /public/brand/ and set `logoSrc` (and its intrinsic size) below.
 * The logo is then rendered unmodified, at its original proportions.
 */
export const brand = {
  name: 'DAZUVO',
  logoSrc: null as string | null, // e.g. '/brand/dazuvo-logo.svg'
  logoWidth: 132,
  logoHeight: 28,
};

/** Where early-access sign-ups are POSTed. See .env.example. */
export const waitlistEndpoint: string = (import.meta.env.VITE_WAITLIST_ENDPOINT as string | undefined) ?? '';

export const nav = [
  { label: 'Platform', href: '#platform' },
  { label: 'Capabilities', href: '#capabilities' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'About', href: '#about' },
] as const;
