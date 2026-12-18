import { useEffect, useRef, useState } from 'react';
import { nav } from '../config/brand';
import { Logo } from './Logo';
import { ArrowRight, Close, Menu } from './Icons';

export function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string>('');
  const sheetRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  // Solid background once the page has moved.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Highlight the nav item for the section in view; sections without one clear it.
  useEffect(() => {
    const ids = new Set<string>(nav.map((n) => n.href.slice(1)));
    const els = Array.from(document.querySelectorAll<HTMLElement>('main section[id]'));
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) setActive(ids.has(e.target.id) ? e.target.id : '');
        });
      },
      { rootMargin: '-45% 0px -50% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  // Mobile sheet: scroll lock, Escape to close, focus containment.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const sheet = sheetRef.current;
    sheet?.querySelector<HTMLElement>('a')?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        toggleRef.current?.focus();
      }
      if (e.key === 'Tab' && sheet) {
        const f = Array.from(sheet.querySelectorAll<HTMLElement>('a, button'));
        const all = [toggleRef.current!, ...f];
        const i = all.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey && i <= 0) {
          e.preventDefault();
          all[all.length - 1].focus();
        } else if (!e.shiftKey && i === all.length - 1) {
          e.preventDefault();
          all[0].focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Close the sheet if the viewport grows to desktop.
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 960px)');
    const onChange = () => mq.matches && setOpen(false);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const close = () => setOpen(false);

  return (
    <header className={`nav ${scrolled ? 'is-scrolled' : ''} ${open ? 'is-open' : ''}`}>
      <div className="nav__inner wrap">
        <a href="#top" className="nav__brand" onClick={close}>
          <Logo />
        </a>

        <nav aria-label="Primary" className="nav__links">
          <ul>
            {nav.map((n) => (
              <li key={n.href}>
                <a href={n.href} aria-current={active === n.href.slice(1) ? 'true' : undefined}>
                  {n.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="nav__end">
          <a href="/login" className="nav__signin">
            Sign in
          </a>
          <a href="/register" className="btn btn--primary btn--sm nav__cta">
            Get Early Access
          </a>
          <button
            ref={toggleRef}
            type="button"
            className="nav__toggle"
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? 'Close menu' : 'Open menu'}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <Close /> : <Menu />}
          </button>
        </div>
      </div>

      <div id="mobile-menu" ref={sheetRef} className="nav__sheet" hidden={!open}>
        <nav aria-label="Mobile">
          <ul>
            {nav.map((n, i) => (
              <li key={n.href} style={{ ['--i' as string]: i }}>
                <a href={n.href} onClick={close}>
                  {n.label}
                  <ArrowRight />
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <a href="/register" className="btn btn--primary nav__sheet-cta">
          Get Early Access <ArrowRight />
        </a>
        <a href="/login" className="nav__sheet-signin">
          Sign in
        </a>
      </div>
    </header>
  );
}
