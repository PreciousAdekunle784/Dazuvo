'use client';

import { useActionState } from 'react';
import { registerAction } from './actions';
import { Field, PasswordInput, SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import type { ActionState } from '@/lib/validation';

export function RegisterForm({ email, invite, next }: { email?: string; invite?: string; next?: string }) {
  const [state, action] = useActionState<ActionState, FormData>(registerAction, { values: { email: email ?? '' } });
  const e = state.errors ?? {};
  return (
    <form action={action} className="form" noValidate>
      {state.message && <Notice tone="error">{state.message}</Notice>}
      {invite && <input type="hidden" name="invite" value={invite} />}
      {next && <input type="hidden" name="next" value={next} />}
      <Field label="Full name" htmlFor="fullName" error={e.fullName}>
        <input id="fullName" name="fullName" className="input" autoComplete="name" defaultValue={state.values?.fullName} aria-invalid={e.fullName ? true : undefined} aria-describedby={e.fullName ? 'fullName-error' : undefined} required maxLength={120} />
      </Field>
      <Field label="Work email" htmlFor="email" error={e.email}>
        <input id="email" name="email" type="email" className="input" autoComplete="email" inputMode="email" defaultValue={state.values?.email} aria-invalid={e.email ? true : undefined} aria-describedby={e.email ? 'email-error' : undefined} required />
      </Field>
      <Field label="Password" htmlFor="password" error={e.password}>
        <PasswordInput id="password" name="password" autoComplete="new-password" error={e.password} meter />
      </Field>
      <Field label="Confirm password" htmlFor="confirmPassword" error={e.confirmPassword}>
        <PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" error={e.confirmPassword} />
      </Field>
      <div className="field">
        <label className="check">
          <input type="checkbox" name="terms" aria-invalid={e.terms ? true : undefined} aria-describedby={e.terms ? 'terms-error' : undefined} />
          <span>
            I agree to the{' '}
            <a className="link" href="/terms" target="_blank" rel="noopener">
              Terms
            </a>{' '}
            and{' '}
            <a className="link" href="/privacy" target="_blank" rel="noopener">
              Privacy Policy
            </a>
            .
          </span>
        </label>
        {e.terms && (
          <p className="field__error" id="terms-error" role="alert">
            {e.terms}
          </p>
        )}
      </div>
      <SubmitButton className="btn btn--primary btn--lg btn--block" pendingLabel="Creating your account…">
        Create account
      </SubmitButton>
    </form>
  );
}
