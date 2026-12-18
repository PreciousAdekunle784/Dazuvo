import { useRef } from 'react';
import { capabilities, statusHelp, statusLabel, type Status } from '../config/capabilities';
import { gsap } from '../motion/gsap';
import { mask, panel, rise, rule, onEnter } from '../motion/reveal';
import { useSectionMotion } from '../motion/useSectionMotion';

const order: Status[] = ['early-access', 'in-development', 'roadmap'];

export function Capabilities() {
  const root = useRef<HTMLElement>(null);

  useSectionMotion(root, ({ el, q, desktop }) => {
    if (desktop) panel(el);

    const legend = q('.legend')[0];
    onEnter(legend, rise(q('.legend li'), gsap.timeline(), 0, 12), 'top 88%');

    q('.cap').forEach((row) => {
      const tl = gsap.timeline();
      rule(row.querySelector('.cap__rule'), tl, 0);
      mask(row.querySelector('.cap__name'), tl, 0.12);
      rise(row.querySelectorAll('.cap__side .status, .cap__main > *'), tl, 0.28, 14);
      onEnter(row, tl, 'top 86%');
    });
  });

  return (
    <section className="section paper capabilities" id="capabilities" ref={root} aria-labelledby="cap-title">
      <div className="wrap">
        <header className="split-head" data-head>
          <div>
            <p className="label">Capabilities</p>
            <h2 className="h2" id="cap-title">
              <span className="ln">Eight capabilities.</span> <span className="ln">One system that learns as it works.</span>
            </h2>
          </div>
          <p className="lead" data-follow>
            Each capability is useful on its own. Connected, research shapes strategy, strategy shapes creative, and
            results inform the next decision.
          </p>
        </header>

        <ul className="legend" aria-label="What each status means">
          {order.map((s) => (
            <li key={s}>
              <span className={`status status--${s}`}>{statusLabel[s]}</span>
              <span className="legend__help">{statusHelp[s]}</span>
            </li>
          ))}
        </ul>

        <div className="caps">
          {capabilities.map((c) => (
            <article key={c.id} className="cap" id={`cap-${c.id}`} aria-labelledby={`cap-${c.id}-name`}>
              <span className="cap__rule" aria-hidden="true" />
              <div className="cap__side">
                <span className="cap__mask">
                  <h3 className="cap__name" id={`cap-${c.id}-name`}>
                    {c.name}
                  </h3>
                </span>
                <span className={`status status--${c.status}`}>{statusLabel[c.status]}</span>
              </div>
              <div className="cap__main">
                <p className="cap__lead">{c.lead}</p>
                <ul className="cap__points">
                  {c.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
                <p className="cap__feeds">
                  <span>Works with</span> {c.feeds.join(', ')}
                </p>
              </div>
            </article>
          ))}
        </div>

        <p className="caps__note">
          Capabilities marked “In development” or “On the roadmap” are not available yet. Statuses will change as
          DAZUVO rolls out.
        </p>
      </div>
    </section>
  );
}
