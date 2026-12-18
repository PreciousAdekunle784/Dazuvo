import { nav } from '../config/brand';
import { Logo } from './Logo';

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap footer__inner">
        <div className="footer__brand">
          <Logo className="logo--lg" />
          <p>A marketing platform that connects research, strategy, creative, advertising, funnels and analytics in one system.</p>
        </div>
        <nav aria-label="Footer">
          <ul className="footer__links">
            {nav.map((n) => (
              <li key={n.href}>
                <a href={n.href}>{n.label}</a>
              </li>
            ))}
            <li>
              <a href="/register">Get Early Access</a>
            </li>
          </ul>
        </nav>
      </div>
      <div className="wrap footer__base">
        <p suppressHydrationWarning>© {new Date().getFullYear()} DAZUVO. All rights reserved.</p>
        <p>Capability availability is shown under Capabilities. Nothing marked in development or on the roadmap is available yet.</p>
        <p className="footer__legal">
          <a href="/terms">Terms</a> <a href="/privacy">Privacy</a> <a href="/login">Sign in</a>
        </p>
        <a href="#top">Back to top ↑</a>
      </div>
    </footer>
  );
}
