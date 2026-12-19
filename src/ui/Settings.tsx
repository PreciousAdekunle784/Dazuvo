import type { ReactNode } from 'react';

/** A titled group of settings rows. */
export function SetBlock({ id, title, lead, aside, children }: { id: string; title: string; lead?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="set-block" aria-labelledby={id}>
      <div className="set-block__head">
        <h2 id={id}>{title}</h2>
        {aside}
      </div>
      {lead && <p className="set-block__lead">{lead}</p>}
      {children}
    </section>
  );
}

/** One setting: what it is on the left, its value or control on the right. */
export function SetRow({ title, desc, children, stack, testId }: { title: string; desc?: ReactNode; children?: ReactNode; stack?: boolean; testId?: string }) {
  return (
    <div className={`set-row${stack ? ' set-row--stack' : ''}`} data-testid={testId}>
      <div>
        <p className="set-row__title">{title}</p>
        {desc && <p className="set-row__desc">{desc}</p>}
      </div>
      {children !== undefined && <div className="set-row__control">{children}</div>}
    </div>
  );
}

/** Initials, or the person's picture. */
export function Avatar({ name, src, size = 32, square }: { name: string; src?: string | null; size?: number; square?: boolean }) {
  const initials =
    name
      .trim()
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join('') || '?';
  return (
    <span className={`dz-avatar${square ? ' dz-avatar--square' : ''}`} style={{ ['--size' as string]: `${size}px` }} aria-hidden="true">
      {src ? <img src={src} alt="" width={size} height={size} /> : initials}
    </span>
  );
}
