'use client';

import { useActionState } from 'react';
import { forgotPasswordAction, loginAction, resendVerificationAction, resetPasswordAction } from './actions';
import { Field, PasswordInput, SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import type { ActionState } from '@/lib/validation';

export function LoginForm({ next, email }: { next?: string; email?: string }) {
  const [state, action] = useActionState<ActionState, FormData>(loginAction, { values: { email: email ?? '' } });
  const e = state.errors ?? {};
  return (
    <form action={action} className="form" noValidate>
      {state.message && <Notice tone="error">{state.message}</Notice>}
      {next && <input type="hidden" name="next" value={next} />}
      <Field label="Email" htmlFor="email" error={e.email}>
        <input id="email" name="email" type="email" className="input" autoComplete="email" inputMode="email" defaultValue={state.values?.email} aria-invalid={e.email ? true : undefined} required />
      </Field>
      <Field
        label="Password"
        htmlFor="password"
        error={e.password}
        hint={
          <a className="link" href="/forgot-password">
            Forgot your password?
          </a>
        }
      >
        <PasswordInput id="password" name="password" autoComplete="current-password" error={e.password} />
      </Field>
      <SubmitButton className="btn btn--primary btn--lg btn--block" pendingLabel="Signing in…">
        Sign in
      </SubmitButton>
    </form>
  );
}

export function ResendForm({ email }: { email?: string }) {
  const [state, action] = useActionState<ActionState, FormData>(resendVerificationAction, { values: { email: email ?? '' } });
  const e = state.errors ?? {};
  return (
    <form action={action} className="form" noValidate>
      {state.message && <Notice tone={state.ok ? 'success' : 'error'}>{state.message}</Notice>}
      <Field label="Email" htmlFor="resend-email" error={e.email}>
        <input id="resend-email" name="email" type="email" className="input" autoComplete="email" defaultValue={state.values?.email} required />
      </Field>
      <SubmitButton className="btn btn--secondary btn--block" pendingLabel="Sending…">
        Send a new link
      </SubmitButton>
    </form>
  );
}

export function ForgotForm() {
  const [state, action] = useActionState<ActionState, FormData>(forgotPasswordAction, {});
  const e = state.errors ?? {};
  if (state.ok) return <Notice tone="success">{state.message}</Notice>;
  return (
    <form action={action} className="form" noValidate>
      {state.message && <Notice tone="error">{state.message}</Notice>}
      <Field label="Email" htmlFor="email" error={e.email}>
        <input id="email" name="email" type="email" className="input" autoComplete="email" defaultValue={state.values?.email} required />
      </Field>
      <SubmitButton className="btn btn--primary btn--lg btn--block" pendingLabel="Sending…">
        Send reset link
      </SubmitButton>
    </form>
  );
}

export function ResetForm() {
  const [state, action] = useActionState<ActionState, FormData>(resetPasswordAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="form" noValidate>
      {state.message && (
        <Notice tone="error">
          {state.message}{' '}
          <a className="link" href="/forgot-password">
            Request a new link
          </a>
        </Notice>
      )}
      <Field label="New password" htmlFor="password" error={e.password}>
        <PasswordInput id="password" name="password" autoComplete="new-password" error={e.password} meter />
      </Field>
      <Field label="Confirm new password" htmlFor="confirmPassword" error={e.confirmPassword}>
        <PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" error={e.confirmPassword} />
      </Field>
      <SubmitButton className="btn btn--primary btn--lg btn--block" pendingLabel="Saving…">
        Save new password
      </SubmitButton>
    </form>
  );
}
