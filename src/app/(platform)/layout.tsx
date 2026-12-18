import type { Metadata, Viewport } from 'next';
import '@/ui/styles/index.css';
import { siteUrl } from '@/lib/site';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: 'DAZUVO', template: '%s — DAZUVO' },
  robots: { index: false, follow: false },
  icons: { icon: [{ url: '/favicon.png', type: 'image/png', sizes: '48x48' }], apple: '/apple-touch-icon.png' },
};

export const viewport: Viewport = {
  themeColor: '#ffffff',
  colorScheme: 'light',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
