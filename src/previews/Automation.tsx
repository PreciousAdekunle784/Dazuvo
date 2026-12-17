import { gsap, EASE } from '../motion/gsap';
import { Win, type PreviewMotion } from './shared';

export function AutomationPreview() {
  return (
    <Win crumbs={['Automation', 'New subscriber welcome']} end={<span className="ui-row" style={{ gap: '0.4em' }}><span className="ui-dot" />On</span>}>
      <div className="op">
        <div className="op__canvas">
          <svg className="op__edges" viewBox="0 0 300 330" preserveAspectRatio="none" aria-hidden="true">
            <path d="M150 52 L150 92" data-edge />
            <path d="M150 140 L150 172" data-edge />
            <path d="M150 210 C 150 232, 78 228, 78 252" data-edge />
            <path d="M150 210 C 150 232, 222 228, 222 252" data-edge />
          </svg>
          <div className="op__node op__node--trigger" style={{ top: '2%' }} data-node>
            <span className="op__tag mono">Trigger</span>
            <span className="ui-title">New subscriber</span>
          </div>
          <div className="op__node" style={{ top: '28%' }} data-node>
            <span className="op__tag mono">Wait</span>
            <span className="ui-title">1 day</span>
          </div>
          <div className="op__node op__node--branch" style={{ top: '52%' }} data-node>
            <span className="op__tag mono">Branch</span>
            <span className="ui-title">Taste profile?</span>
          </div>
          <div className="op__node op__node--sm" style={{ top: '77%', left: '4%' }} data-node>
            <span className="op__tag mono">Light roast</span>
            <span className="ui-title">Send brewing guide</span>
          </div>
          <div className="op__node op__node--sm" style={{ top: '77%', left: 'auto', right: '4%' }} data-node>
            <span className="op__tag mono">Dark roast</span>
            <span className="ui-title">Send pairing tips</span>
            <span className="op__approve mono">Approval on</span>
          </div>
        </div>
        <div className="op__log">
          <div className="ui-label">Run log</div>
          {[
            ['09:12', 'Subscriber #1042 joined'],
            ['09:12', 'Waiting 1 day'],
            ['09:13', 'Profile: light roast'],
            ['09:13', 'Brewing guide queued'],
            ['09:14', 'Team notified in chat'],
          ].map(([t, v], i) => (
            <div key={i} className="op__entry" data-entry>
              <span className="mono">{t}</span>
              <span className="ui-text">{v}</span>
            </div>
          ))}
          <div className="op__stats">
            <div>
              <span className="ui-num">38</span>
              <span className="ui-text">runs this week · 2 awaiting approval</span>
            </div>
          </div>
        </div>
      </div>
    </Win>
  );
}

export function automationMotion(el: HTMLElement): PreviewMotion {
  const q = gsap.utils.selector(el);
  const nodes = q('[data-node]') as HTMLElement[];
  const edges = Array.from(el.querySelectorAll<SVGPathElement>('[data-edge]'));
  const entries = q('[data-entry]') as HTMLElement[];
  edges.forEach((p) => {
    const len = p.getTotalLength();
    gsap.set(p, { strokeDasharray: `${len}`, strokeDashoffset: 0 });
  });
  const intro = gsap.timeline({ paused: true });
  intro
    .from(nodes, { y: 16, opacity: 0, duration: 0.7, stagger: 0.1, ease: EASE.out }, 0.1)
    .from(edges, { strokeDashoffset: (i: number) => edges[i].getTotalLength(), duration: 0.6, stagger: 0.15, ease: EASE.inOut }, 0.4)
    .from(q('.op__log > .ui-label, .op__stats'), { opacity: 0, duration: 0.6 }, 0.6);

  // Loop: one run travels through the flow; nodes light up, the log fills in.
  const path = [0, 1, 2, 3];
  const loop = gsap.timeline({ paused: true, repeat: -1, repeatDelay: 1.2 });
  loop.set(entries, { opacity: 0, x: 8 }, 0);
  loop.call(() => nodes.forEach((n) => n.classList.remove('is-run', 'is-done')), [], 0);
  path.forEach((ni, step) => {
    const t = 0.3 + step * 1.1;
    loop.call(() => nodes[ni].classList.add('is-run'), [], t);
    loop.call(() => nodes[ni].classList.replace('is-run', 'is-done'), [], t + 0.8);
    loop.to(entries[step], { opacity: 1, x: 0, duration: 0.45, ease: EASE.out }, t + 0.5);
  });
  loop.to(entries[4], { opacity: 1, x: 0, duration: 0.45, ease: EASE.out }, 0.3 + 4 * 1.1);
  loop.to({}, { duration: 1.5 });
  return { intro, loop };
}
