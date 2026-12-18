import type { Metadata, Viewport } from 'next';
import '@/marketing/styles/index.css';
import { siteUrl } from '@/lib/site';

const title = 'DAZUVO — Your Entire Marketing Engine. Powered by Intelligence.';
const description =
  'DAZUVO is a marketing platform that connects research, strategy, creative, advertising, funnels and analytics in one system. Create an account for early access.';
const social = 'Research, strategize, create, launch and optimize your marketing from one platform.';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title,
  description,
  alternates: { canonical: '/' },
  icons: { icon: [{ url: '/favicon.png', type: 'image/png', sizes: '48x48' }], apple: '/apple-touch-icon.png' },
  openGraph: {
    type: 'website',
    siteName: 'DAZUVO',
    title,
    description: social,
    url: '/',
    images: [{ url: '/og.png', width: 1200, height: 630, alt: title }],
  },
  twitter: { card: 'summary_large_image', title, description: social, images: ['/og.png'] },
};

export const viewport: Viewport = {
  themeColor: '#0A0B0D',
  colorScheme: 'dark light',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

/* Motion gate, decided before first paint so nothing shifts on hydration:
   .motion   hero elements wait hidden for their entrance (removed when GSAP takes over)
   .dz-anim  layouts that only exist with motion, e.g. the pinned How It Works stage
   If the app bundle never boots, the fallback restores the static page. */
const motionGate = `(function(){var d=document.documentElement;d.classList.add('js');if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){d.classList.add('motion','dz-anim');setTimeout(function(){if(!window.__dzMotionReady)d.classList.remove('motion','dz-anim');},3500);}})();`;

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'DAZUVO',
  applicationCategory: 'BusinessApplication',
  operatingSystem: 'Web',
  image: `${siteUrl()}/icon-512.png`,
  description: 'A marketing platform that connects research, strategy, creative, advertising, funnels and analytics in one system.',
};

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <style>{'html{background:#0a0b0d}'}</style>
        <script dangerouslySetInnerHTML={{ __html: motionGate }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
