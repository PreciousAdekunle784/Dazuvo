import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import { THEME_COOKIE, DENSITY_COOKIE, asTheme, asDensity } from '@/lib/appearance';
import '@/ui/styles/index.css';
import { siteUrl } from '@/lib/site';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: 'DAZUVO', template: '%s — DAZUVO' },
  robots: { index: false, follow: false },
  icons: { icon: [{ url: '/favicon.png', type: 'image/png', sizes: '48x48' }], apple: '/apple-touch-icon.png' },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#111214' },
  ],
  colorScheme: 'light dark',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  // Appearance (Settings → Appearance) is mirrored in cookies when it's saved, so the
  // first paint is already in the right theme. The profile stays the source of truth.
  const jar = await cookies();
  return (
    <html lang="en" data-theme={asTheme(jar.get(THEME_COOKIE)?.value)} data-density={asDensity(jar.get(DENSITY_COOKIE)?.value)}>
      <body>{children}</body>
    </html>
  );
}
