'use client';

import { useActionState, useState } from 'react';
import { Field, SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import type { ActionState } from '@/lib/validation';
import { releaseWaitlistAction, saveRegistrationSettingsAction } from './actions';

type Settings = {
  mode: 'open' | 'controlled' | 'invite_only';
  registration_enabled: boolean;
  capacity: number | null;
  allowed_domains: string[];
  waitlist_enabled: boolean;
  default_cohort: string | null;
};

const MODES = [
  { value: 'open', label: 'Open', detail: 'Anyone who verifies their email gets access.' },
  {
    value: 'controlled',
    label: 'Controlled Early Access',
    detail: 'Verified sign-ups get access automatically while they meet your rules (capacity, approved domains). Others join the waitlist. Invitation links always grant access.',
  },
  { value: 'invite_only', label: 'Invite-only', detail: 'Only people with a valid invitation link (or a team invitation) can register.' },
] as const;

export function RegistrationSettingsForm({ settings, activeCount }: { settings: Settings; activeCount: number }) {
  const [state, action] = useActionState<ActionState, FormData>(saveRegistrationSettingsAction, {});
  const [mode, setMode] = useState(settings.mode);
  const e = state.errors ?? {};
  return (
    <form action={action} className="form" noValidate>
      {state.message && <Notice tone={state.ok ? 'success' : 'error'}>{state.message}</Notice>}
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="field__label">Registration mode</legend>
        <div className="stack" style={{ gap: 8 }}>
          {MODES.map((m) => (
            <label key={m.value} className="choice">
              <input type="radio" name="mode" value={m.value} checked={mode === m.value} onChange={() => setMode(m.value)} />
              <span>
                <strong>{m.label}</strong>
                <span className="small muted" style={{ display: 'block' }}>
                  {m.detail}
                </span>
              </span>
            </label>
          ))}
        </div>
        {e.mode && <p className="field__error">{e.mode}</p>}
      </fieldset>

      <label className="check">
        <input type="checkbox" name="registration_enabled" defaultChecked={settings.registration_enabled} />
        <span>Accept new registrations. Turn off to pause all sign-ups, including invitations.</span>
      </label>

      <div hidden={mode !== 'controlled'} className="stack" style={{ gap: 16 }}>
        <p className="eyebrow">Controlled Early Access rules</p>
        <div className="field-row">
          <Field label="Capacity" htmlFor="capacity" optional error={e.capacity} hint={`Active accounts, admins excluded. ${activeCount} in use. Leave empty for no limit.`}>
            <input id="capacity" name="capacity" className="input" inputMode="numeric" defaultValue={settings.capacity ?? ''} />
          </Field>
          <Field label="Default cohort" htmlFor="cohort" optional error={e.default_cohort} hint="Tags new sign-ups, so you can release the waitlist by cohort.">
            <input id="cohort" name="default_cohort" className="input" maxLength={60} defaultValue={settings.default_cohort ?? ''} />
          </Field>
        </div>
        <Field label="Approved email domains" htmlFor="domains" optional error={e.allowed_domains} hint="If set, only these domains get instant access; others join the waitlist. Separate with commas or new lines.">
          <textarea id="domains" name="allowed_domains" className="textarea" rows={3} defaultValue={settings.allowed_domains.join('\n')} placeholder="company.com" />
        </Field>
        <label className="check">
          <input type="checkbox" name="waitlist_enabled" defaultChecked={settings.waitlist_enabled} />
          <span>Put people who don’t qualify on the waitlist. If off, they’re turned away at sign-up.</span>
        </label>
      </div>
      <div>
        <SubmitButton pendingLabel="Saving…">Save registration settings</SubmitButton>
      </div>
    </form>
  );
}

export function ReleaseWaitlistForm({ waiting }: { waiting: number }) {
  const [state, action] = useActionState<ActionState, FormData>(releaseWaitlistAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="form" noValidate>
      {state.message && <Notice tone={state.ok ? 'success' : 'error'}>{state.message}</Notice>}
      <div className="field-row">
        <Field label="How many" htmlFor="release-count" error={e.count}>
          <input id="release-count" name="count" className="input" inputMode="numeric" defaultValue={Math.min(Math.max(waiting, 1), 25)} />
        </Field>
        <Field label="Cohort" htmlFor="release-cohort" optional error={e.cohort} hint="Leave empty for anyone.">
          <input id="release-cohort" name="cohort" className="input" maxLength={60} />
        </Field>
      </div>
      <div>
        <SubmitButton className="btn btn--secondary" pendingLabel="Releasing…" disabled={waiting === 0}>
          Release in sign-up order
        </SubmitButton>
      </div>
    </form>
  );
}
