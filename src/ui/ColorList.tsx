'use client';

import { useEffect, useRef, useState } from 'react';

/** Up to 8 brand colours, written as repeated "color" inputs. */
export function ColorList({ initial }: { initial: string[] }) {
  const [colors, setColors] = useState<string[]>(initial);
  const marker = useRef<HTMLInputElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    marker.current?.dispatchEvent(new Event('input', { bubbles: true }));
  }, [colors]);
  const set = (i: number, v: string) => setColors((c) => c.map((x, j) => (j === i ? v : x)));
  return (
    <div className="color-list">
      <input ref={marker} type="hidden" />
      {colors.map((c, i) => (
        <span className="color-item" key={i}>
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(c) ? c : '#000000'} onChange={(e) => set(i, e.target.value)} aria-label={`Colour ${i + 1}`} data-autosave-ignore="" />
          <input type="text" name="color" value={c} onChange={(e) => set(i, e.target.value)} aria-label={`Colour ${i + 1} hex value`} maxLength={7} data-autosave-ignore="" onBlur={() => marker.current?.dispatchEvent(new Event('input', { bubbles: true }))} />
          <button type="button" className="chip__x" onClick={() => setColors((x) => x.filter((_, j) => j !== i))} aria-label={`Remove colour ${c}`}>
            ×
          </button>
        </span>
      ))}
      {colors.length < 8 && (
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => setColors((c) => [...c, '#14161a'])}>
          Add colour
        </button>
      )}
    </div>
  );
}
