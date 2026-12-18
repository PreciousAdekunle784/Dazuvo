import type { ReactNode } from 'react';

export function AuthFrame({
  title,
  intro,
  eyebrow,
  children,
  aside,
  foot,
}: {
  title: string;
  intro?: ReactNode;
  eyebrow?: string;
  children: ReactNode;
  aside?: ReactNode;
  foot?: ReactNode;
}) {
  return (
    <div className="auth">
      <main className="auth__main" id="main">
        <a href="/" className="auth__brand" aria-label="DAZUVO home">
          <img src="/brand/dazuvo-logo.png" alt="DAZUVO" width={1079} height={203} />
        </a>
        <div className="auth__body">
          <header className="auth__head">
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            <h1 className="display-2">{title}</h1>
            {intro && <p className="muted">{intro}</p>}
          </header>
          {children}
        </div>
        {foot && <p className="auth__foot">{foot}</p>}
      </main>
      <aside className="auth__aside" aria-label="About DAZUVO">
        {aside ?? <JourneyAside />}
      </aside>
    </div>
  );
}

export function JourneyAside({ current = 1 }: { current?: number }) {
  const steps = [
    ['Create your account', 'Your name, email and a password.'],
    ['Confirm your email', 'One link, valid for an hour.'],
    ['Get access', 'Straight in when places are open; otherwise the waitlist.'],
    ['Set up your workspace', 'Five short steps that build your Business Brain.'],
  ];
  return (
    <>
      <p className="auth__aside-title">
        One workspace for your whole <em>marketing engine.</em>
      </p>
      <div>
        <p className="eyebrow" style={{ marginBottom: 12 }}>
          How access works
        </p>
        <ol className="steps">
          {steps.map(([t, d], i) => (
            <li key={t} data-current={i + 1 === current ? '' : undefined}>
              <span>
                <strong>{t}</strong>
                {d}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
