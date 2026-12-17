import { nav } from '../config/brand';
import { Logo } from './Logo';

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap footer__inner">
        <div className="footer__brand">
          <Logo className="logo--lg" />
          <p>An AI-powered marketing platform: research, strategy, creative, advertising, funnels and analytics in one connected system.</p>
        </div>
        <nav aria-label="Footer">
          <ul className="footer__links">
            {nav.map((n) => (
              <li key={n.href}>
                <a href={n.href}>{n.label}</a>
              </li>
            ))}
            <li>
              <a href="#access">Get Early Access</a>
            </li>
          </ul>
        </nav>
      </div>
      <div className="wrap footer__base">
        <p suppressHydrationWarning>© {new Date().getFullYear()} DAZUVO. All rights reserved.</p>
        <p>Product previews are illustrative and use a fictional brand and sample data.</p>
        <a href="#top">Back to top ↑</a>
      </div>
    </footer>
  );
}
