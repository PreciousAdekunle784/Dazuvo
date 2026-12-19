'use client';

import { useActionState, useState, useTransition } from 'react';
import { Field, PasswordInput, SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import type { ActionState } from '@/lib/validation';
import { confirmMfaEnrollAction, disableMfaAction, startMfaEnrollAction, verifyMfaAction, type EnrollStart } from './securityActions';

function CodeInput({ id, error, autoFocus }: { id: string; error?: string; autoFocus?: boolean }) {
  return (
    <input
      id={id}
      name="code"
      className="input input--code"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]{6}"
      maxLength={6}
      required
      autoFocus={autoFocus}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? `${id}-error` : undefined}
    />
  );
}

/** The second sign-in step. */
export function MfaChallengeForm({ next }: { next: string }) {
  const [state, action] = useActionState<ActionState, FormData>(verifyMfaAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="form" noValidate>
      {state.message && <Notice tone="error">{state.message}</Notice>}
      <input type="hidden" name="next" value={next} />
      <Field label="6-digit code" htmlFor="mfa-code" error={e.code}>
        <CodeInput id="mfa-code" error={e.code} autoFocus />
      </Field>
      <SubmitButton className="btn btn--primary btn--block" pendingLabel="Checking…">
        Verify and continue
      </SubmitButton>
    </form>
  );
}

/** Turning two-step verification on: scan, then prove the app works. */
export function MfaSetup() {
  const [setup, setSetup] = useState<EnrollStart | null>(null);
  const [starting, start] = useTransition();
  const [state, action] = useActionState<ActionState, FormData>(confirmMfaEnrollAction, {});
  const e = state.errors ?? {};

  if (!setup || 'error' in setup) {
    return (
      <div className="stack">
        {setup && 'error' in setup && <Notice tone="error">{setup.error}</Notice>}
        <div>
          <button type="button" className="btn btn--secondary" disabled={starting} onClick={() => start(async () => setSetup(await startMfaEnrollAction()))}>
            {starting ? 'Starting…' : 'Set up two-step verification'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form action={action} className="mfa-setup" noValidate>
      <input type="hidden" name="factorId" value={setup.factorId} />
      <ol className="mfa-setup__steps">
        <li>
          <p className="set-row__title">Scan this with an authenticator app</p>
          <p className="set-row__desc">Google Authenticator, Microsoft Authenticator, 1Password, Authy or any app that supports time-based codes.</p>
          <img className="mfa-setup__qr" src={setup.qr} alt="QR code for setting up two-step verification" width={168} height={168} />
          <details className="mfa-setup__key">
            <summary>Can’t scan? Enter a setup key instead</summary>
            <code data-testid="mfa-secret">{setup.secret}</code>
          </details>
        </li>
        <li>
          <Field label="Enter the 6-digit code it shows" htmlFor="mfa-enroll-code" error={e.code}>
            <CodeInput id="mfa-enroll-code" error={e.code} />
          </Field>
        </li>
      </ol>
      {state.message && <Notice tone="error">{state.message}</Notice>}
      <div className="set-actions">
        <button type="button" className="btn btn--quiet" onClick={() => setSetup(null)}>
          Cancel
        </button>
        <SubmitButton className="btn btn--primary" pendingLabel="Checking…">
          Turn on
        </SubmitButton>
      </div>
    </form>
  );
}

/** Turning it off needs the password. */
export function MfaDisable() {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState<ActionState, FormData>(disableMfaAction, {});
  const e = state.errors ?? {};
  if (!open) {
    return (
      <button type="button" className="btn btn--secondary btn--sm" onClick={() => setOpen(true)}>
        Turn off
      </button>
    );
  }
  return (
    <form action={action} className="form" noValidate>
      {state.message && <Notice tone="error">{state.message}</Notice>}
      <Field label="Your password" htmlFor="mfa-off-pw" error={e.password} hint="Without a code at sign-in, anyone with your password can get in.">
        <PasswordInput id="mfa-off-pw" name="password" autoComplete="current-password" error={e.password} />
      </Field>
      <div className="set-actions">
        <button type="button" className="btn btn--quiet btn--sm" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <SubmitButton className="btn btn--danger btn--sm" pendingLabel="Turning off…">
          Turn off two-step verification
        </SubmitButton>
      </div>
    </form>
  );
}
