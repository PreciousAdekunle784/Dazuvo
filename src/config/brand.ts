/**
 * Brand configuration.
 *
 * LOGO: the official DAZUVO logo lives in /public/brand/. The files there are the
 * supplied artwork with only the white background removed (shapes, proportions
 * and colours untouched):
 *   dazuvo-logo.png                   original colours, for light backgrounds
 *   dazuvo-logo-reversed.png          white letterforms + brand green, for dark backgrounds
 *   dazuvo-mark.png / -reversed.png   the "D" symbol on its own
 *   dazuvo-logo-source.png            the file as supplied
 * Swap in vector (SVG) masters when available: keep the names or update the paths below.
 */
export const brand = {
  name: 'DAZUVO',
  logo: {
    original: '/brand/dazuvo-logo.png',
    reversed: '/brand/dazuvo-logo-reversed.png',
    width: 1079, // intrinsic pixels; rendered height is set in CSS
    height: 203,
  },
};

/** Where early-access sign-ups are POSTed. See .env.example. */
export const waitlistEndpoint: string = (import.meta.env.VITE_WAITLIST_ENDPOINT as string | undefined) ?? '';

export const nav = [
  { label: 'Platform', href: '#platform' },
  { label: 'Capabilities', href: '#capabilities' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'About', href: '#about' },
] as const;
