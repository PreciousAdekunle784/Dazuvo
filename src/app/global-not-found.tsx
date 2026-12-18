import type { Metadata } from 'next';
import '@/ui/styles/index.css';

export const metadata: Metadata = { title: 'Page not found — DAZUVO' };

export default function GlobalNotFound() {
  return (
    <html lang="en">
      <body>
        <main className="state-page">
          <a href="/" className="state-page__brand" aria-label="DAZUVO home">
            <img src="/brand/dazuvo-logo.png" alt="DAZUVO" width={120} height={23} />
          </a>
          <p className="eyebrow">404</p>
          <h1 className="display-2">This page doesn’t exist.</h1>
          <p className="muted">Check the address, or go back to somewhere you know.</p>
          <div className="row">
            <a className="btn btn--primary" href="/">Go to the homepage</a>
            <a className="btn btn--quiet" href="/app">Open your workspace</a>
          </div>
        </main>
      </body>
    </html>
  );
}
