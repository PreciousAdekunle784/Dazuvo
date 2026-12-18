import type { ReactNode } from 'react';

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="content" style={{ margin: '0 auto', maxWidth: 820 }} id="main">
      <a href="/" aria-label="DAZUVO home" style={{ display: 'inline-block', marginBottom: 48 }}>
        <img src="/brand/dazuvo-logo.png" alt="DAZUVO" width={128} height={24} style={{ height: 24, width: 'auto' }} />
      </a>
      <div className="stack-lg">
        <div className="notice notice--warn" role="note">
          <span className="notice__dot" aria-hidden="true" />
          <div>
            <strong>Draft for review.</strong> This document is a working draft written for the early-access period and has not yet been reviewed by legal counsel. It will be replaced before general availability.
          </div>
        </div>
        <h1 className="display-1">{title}</h1>
        <div className="prose">{children}</div>
      </div>
    </main>
  );
}
