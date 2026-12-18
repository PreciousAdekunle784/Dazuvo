'use client';

import { useActionState, useState } from 'react';
import { Field, SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import { createInvitationsAction, type InviteResult } from './actions';

export function InvitationForm() {
  const [state, action] = useActionState<InviteResult, FormData>(createInvitationsAction, {});
  const [usage, setUsage] = useState<'single' | 'limited' | 'unlimited'>('single');
  const [count, setCount] = useState('1');
  const [copied, setCopied] = useState(false);
  const e = state.errors ?? {};
  const batch = Number(count) > 1;
  const all = state.links?.map((l) => l.url).join('\n') ?? '';

  return (
    <div className="stack-lg">
      {state.message && <Notice tone={state.ok ? 'success' : 'error'}>{state.message}</Notice>}
      {state.links && state.links.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <label className="field__label" htmlFor="new-links">
            {state.links.length === 1 ? 'Invitation link' : `${state.links.length} invitation links`} (shown once)
          </label>
          <textarea id="new-links" className="textarea mono" readOnly rows={Math.min(8, state.links.length + 1)} value={all} onFocus={(ev) => ev.currentTarget.select()} style={{ fontSize: 12 }} />
          <div>
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={async () => {
                await navigator.clipboard.writeText(all);
                setCopied(true);
              }}
            >
              {copied ? 'Copied' : state.links.length === 1 ? 'Copy link' : 'Copy all links'}
            </button>
          </div>
        </div>
      )}
      <form action={action} className="form" noValidate onSubmit={() => setCopied(false)}>
        <div className="field-row">
          <Field label="Number of links" htmlFor="inv-count" error={e.count} hint="More than one creates a batch you can track and revoke together.">
            <input id="inv-count" name="count" className="input" inputMode="numeric" value={count} onChange={(ev) => setCount(ev.target.value)} />
          </Field>
          <Field label="Label" htmlFor="inv-label" optional error={e.label} hint="For your records, e.g. “Founders community”.">
            <input id="inv-label" name="label" className="input" maxLength={120} />
          </Field>
        </div>
        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="field__label">Usage</legend>
          <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
            {(
              [
                ['single', 'Single use'],
                ['limited', 'Limited uses'],
                ['unlimited', 'Reusable, no limit'],
              ] as const
            ).map(([v, l]) => (
              <label key={v} className="check">
                <input type="radio" name="usage" value={v} checked={usage === v} onChange={() => setUsage(v)} />
                <span>{l}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="field-row">
          {usage === 'limited' ? (
            <Field label="Uses per link" htmlFor="inv-max" error={e.maxUses}>
              <input id="inv-max" name="maxUses" className="input" inputMode="numeric" defaultValue="10" />
            </Field>
          ) : (
            <div />
          )}
          <Field label="Expires after (days)" htmlFor="inv-exp" optional error={e.expiresDays} hint="Leave empty for no expiry.">
            <input id="inv-exp" name="expiresDays" className="input" inputMode="numeric" defaultValue="14" />
          </Field>
        </div>
        <div className="field-row">
          <Field label="Cohort" htmlFor="inv-cohort" optional error={e.cohort} hint="Tags everyone who registers with these links.">
            <input id="inv-cohort" name="cohort" className="input" maxLength={60} />
          </Field>
          <Field label="Restrict to email" htmlFor="inv-email" optional error={e.email} hint={batch ? 'Only for single links.' : 'Only this address can use the link.'}>
            <input id="inv-email" name="email" type="email" className="input" disabled={batch} autoComplete="off" />
          </Field>
        </div>
        {!batch && (
          <label className="check">
            <input type="checkbox" name="send" />
            <span>Email the invitation to that address</span>
          </label>
        )}
        <div>
          <SubmitButton pendingLabel="Creating…">{batch ? `Create ${Number(count) || ''} links` : 'Create invitation'}</SubmitButton>
        </div>
      </form>
    </div>
  );
}
