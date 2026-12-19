'use client';

import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import { Field, SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import type { ActionState } from '@/lib/validation';
import type { Density, Theme } from '@/lib/appearance';
import { saveAppearanceAction, saveGeneralAction, syncAppearanceAction } from './preferenceActions';
import { useUnsaved } from './useUnsaved';

type GeneralValues = { locale: string; region: string; timezone: string; date_format: 'dmy' | 'mdy' | 'ymd'; time_format: '12h' | '24h' };

const SAMPLE = new Date(Date.UTC(2026, 2, 14, 15, 30));

function sampleDate(format: GeneralValues['date_format'], tz: string) {
  if (format === 'ymd') return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: tz }).format(SAMPLE);
  return SAMPLE.toLocaleDateString(format === 'mdy' ? 'en-US' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: tz });
}
function sampleTime(format: GeneralValues['time_format'], tz: string) {
  return SAMPLE.toLocaleTimeString(format === '12h' ? 'en-US' : 'en-GB', { hour: 'numeric', minute: '2-digit', hour12: format === '12h', timeZone: tz });
}

export function GeneralForm({ initial, regions, zones }: { initial: GeneralValues; regions: { code: string; name: string }[]; zones: string[] }) {
  const [state, action] = useActionState<ActionState, FormData>(saveGeneralAction, {});
  const form = useRef<HTMLFormElement>(null);
  const { dirty, saved } = useUnsaved(form);
  const [tz, setTz] = useState(initial.timezone);
  const [dateFormat, setDateFormat] = useState(initial.date_format);
  const [timeFormat, setTimeFormat] = useState(initial.time_format);
  const [device, setDevice] = useState<string | null>(null);
  const e = state.errors ?? {};

  useEffect(() => {
    if (state.ok) saved();
  }, [state, saved]);
  useEffect(() => {
    const d = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (d && zones.includes(d)) setDevice(d);
  }, [zones]);

  const useDevice = () => {
    if (!device || !form.current) return;
    const select = form.current.elements.namedItem('timezone') as HTMLSelectElement;
    select.value = device;
    setTz(device);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };

  return (
    <form ref={form} action={action} noValidate>
      {state.message && !state.ok && <Notice tone="error">{state.message}</Notice>}
      <div className="set-row">
        <div>
          <p className="set-row__title">Language</p>
          <p className="set-row__desc">DAZUVO’s interface is in English only for now. You can still write to DAZUVO in any language.</p>
        </div>
        <div className="set-row__control">
          <Field srLabel label="Language" htmlFor="g-locale" error={e.locale}>
            <select id="g-locale" name="locale" className="select" defaultValue={initial.locale}>
              <option value="en">English</option>
            </select>
          </Field>
        </div>
      </div>
      <div className="set-row">
        <div>
          <p className="set-row__title">Country or region</p>
          <p className="set-row__desc">Where you’re based. It isn’t shared with your teammates.</p>
        </div>
        <div className="set-row__control">
          <Field srLabel label="Country or region" htmlFor="g-region" error={e.region}>
            <select id="g-region" name="region" className="select" defaultValue={initial.region}>
              <option value="">Not set</option>
              {regions.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </div>
      <div className="set-row">
        <div>
          <p className="set-row__title">Timezone</p>
          <p className="set-row__desc">Dates and times across DAZUVO are shown in this timezone.</p>
        </div>
        <div className="set-row__control">
          <Field srLabel label="Timezone" htmlFor="g-tz" error={e.timezone}>
            <select id="g-tz" name="timezone" className="select" defaultValue={initial.timezone} onChange={(ev) => setTz(ev.target.value)}>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </Field>
          {device && device !== tz && (
            <button type="button" className="btn btn--quiet btn--sm" onClick={useDevice} style={{ justifySelf: 'start' }}>
              Use this device’s timezone ({device.replace(/_/g, ' ')})
            </button>
          )}
        </div>
      </div>
      <div className="set-row">
        <div>
          <p className="set-row__title">Date format</p>
          <p className="set-row__desc">
            For example, <span data-testid="date-sample">{sampleDate(dateFormat, tz)}</span>.
          </p>
        </div>
        <div className="set-row__control">
          <Field srLabel label="Date format" htmlFor="g-date" error={e.date_format}>
            <select id="g-date" name="date_format" className="select" defaultValue={initial.date_format} onChange={(ev) => setDateFormat(ev.target.value as GeneralValues['date_format'])}>
              <option value="dmy">Day month year (14 Mar 2026)</option>
              <option value="mdy">Month day, year (Mar 14, 2026)</option>
              <option value="ymd">Year-month-day (2026-03-14)</option>
            </select>
          </Field>
        </div>
      </div>
      <div className="set-row">
        <div>
          <p className="set-row__title">Time format</p>
          <p className="set-row__desc">
            For example, <span data-testid="time-sample">{sampleTime(timeFormat, tz)}</span>.
          </p>
        </div>
        <div className="set-row__control">
          <fieldset className="segmented" aria-label="Time format">
            {(['24h', '12h'] as const).map((f) => (
              <label key={f}>
                <input type="radio" name="time_format" value={f} defaultChecked={initial.time_format === f} onChange={() => setTimeFormat(f)} />
                <span>{f === '24h' ? '24-hour' : '12-hour'}</span>
              </label>
            ))}
          </fieldset>
          {e.time_format && <p className="field__error">{e.time_format}</p>}
        </div>
      </div>
      <div className="set-actions">
        <SubmitButton className="btn btn--primary" pendingLabel="Saving…" disabled={!dirty}>
          Save changes
        </SubmitButton>
        <span className="save-state" data-state={dirty ? 'dirty' : state.ok ? 'saved' : undefined} role="status">
          {dirty ? 'Unsaved changes' : state.ok ? 'Saved' : ''}
        </span>
      </div>
    </form>
  );
}

const THEME_LABEL: Record<Theme, string> = { light: 'Light', dark: 'Dark', system: 'Match device' };

/**
 * Theme, density and motion. Each change applies at once and is saved straight
 * away; if the save fails, the previous choice is put back.
 */
export function AppearanceForm({ initial }: { initial: { theme: Theme; density: Density; motion: 'system' | 'reduce' } }) {
  const [value, setValue] = useState(initial);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const lastSaved = useRef(initial);

  const apply = (v: typeof initial) => {
    document.documentElement.dataset.theme = v.theme;
    document.documentElement.dataset.density = v.density;
  };

  const change = (patch: Partial<typeof initial>) => {
    const next = { ...value, ...patch };
    setValue(next);
    apply(next);
    setStatus(null);
    start(async () => {
      const r = await saveAppearanceAction(next);
      if (r.ok) {
        lastSaved.current = next;
        setStatus({ ok: true, text: 'Saved' });
      } else {
        setValue(lastSaved.current);
        apply(lastSaved.current);
        setStatus({ ok: false, text: r.message ?? 'Couldn’t save. Try again.' });
      }
    });
  };

  return (
    <div>
      <div className="set-row set-row--stack">
        <div>
          <p className="set-row__title">Theme</p>
          <p className="set-row__desc">Applies to the whole dashboard on this and your other devices.</p>
        </div>
        <div className="set-row__control">
          <div className="theme-choices" role="radiogroup" aria-label="Theme">
            {(['light', 'dark', 'system'] as const).map((t) => (
              <label className="theme-choice" key={t}>
                <input type="radio" name="theme" value={t} checked={value.theme === t} onChange={() => change({ theme: t })} />
                <span className="theme-choice__art" data-art={t} aria-hidden="true" />
                <span className="theme-choice__label">{THEME_LABEL[t]}</span>
              </label>
            ))}
          </div>
        </div>
      </div>
      <div className="set-row">
        <div>
          <p className="set-row__title">Density</p>
          <p className="set-row__desc">Compact fits more on screen with tighter spacing.</p>
        </div>
        <div className="set-row__control">
          <fieldset className="segmented" aria-label="Density">
            {(['comfortable', 'compact'] as const).map((d) => (
              <label key={d}>
                <input type="radio" name="density" value={d} checked={value.density === d} onChange={() => change({ density: d })} />
                <span>{d === 'comfortable' ? 'Comfortable' : 'Compact'}</span>
              </label>
            ))}
          </fieldset>
        </div>
      </div>
      <div className="set-row">
        <div>
          <p className="set-row__title">Motion</p>
          <p className="set-row__desc">Reduce motion removes the welcome sequence and keeps the logo still while DAZUVO works.</p>
        </div>
        <div className="set-row__control">
          <fieldset className="segmented" aria-label="Motion">
            {(['system', 'reduce'] as const).map((m) => (
              <label key={m}>
                <input type="radio" name="motion" value={m} checked={value.motion === m} onChange={() => change({ motion: m })} />
                <span>{m === 'system' ? 'Match device' : 'Reduce motion'}</span>
              </label>
            ))}
          </fieldset>
        </div>
      </div>
      <p className="save-state" data-state={status?.ok ? 'saved' : undefined} role="status" aria-live="polite" style={status && !status.ok ? { color: 'var(--danger)' } : undefined}>
        {pending ? 'Saving…' : (status?.text ?? '')}
      </p>
    </div>
  );
}

/**
 * Keeps this browser's theme in step with the profile: if the theme was changed
 * on another device, the page switches and the cookie is updated for next time.
 */
export function AppearanceSync({ theme, density }: { theme: Theme; density: Density }) {
  useEffect(() => {
    const root = document.documentElement;
    if (root.dataset.theme !== theme || root.dataset.density !== density) {
      root.dataset.theme = theme;
      root.dataset.density = density;
      void syncAppearanceAction();
    }
  }, [theme, density]);
  return null;
}
