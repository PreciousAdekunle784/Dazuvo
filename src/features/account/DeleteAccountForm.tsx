'use client';

import { useActionState, useState } from 'react';
import { Field, PasswordInput, SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import type { ActionState } from '@/lib/validation';
import { deleteAccountAction } from './accountActions';

/** The last step: password and a typed confirmation, checked again on the server. */
export function DeleteAccountForm({ soloWorkspaces }: { soloWorkspaces: string[] }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [state, action] = useActionState<ActionState, FormData>(deleteAccountAction, {});
  const e = state.errors ?? {};
  if (!open) {
    return (
      <button type="button" className="btn btn--danger" onClick={() => setOpen(true)}>
        Delete account…
      </button>
    );
  }
  return (
    <form action={action} className="form" noValidate data-testid="delete-account">
      {state.message && <Notice tone="error">{state.message}</Notice>}
      <Notice tone="warn" title="This can’t be undone">
        Your profile, preferences and conversations are deleted, and you leave every workspace you’re in.
        {soloWorkspaces.length > 0 && <> These workspaces, which only you belong to, are deleted with everything in them: {soloWorkspaces.join(', ')}.</>}
      </Notice>
      <Field label="Your password" htmlFor="del-pw" error={e.password}>
        <PasswordInput id="del-pw" name="password" autoComplete="current-password" error={e.password} />
      </Field>
      <Field label="Type DELETE to confirm" htmlFor="del-confirm" error={e.confirm}>
        <input id="del-confirm" name="confirm" className="input" autoComplete="off" spellCheck={false} value={typed} onChange={(ev) => setTyped(ev.target.value)} aria-invalid={e.confirm ? true : undefined} />
      </Field>
      <div className="set-actions">
        <button type="button" className="btn btn--quiet" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <SubmitButton className="btn btn--danger" pendingLabel="Deleting…" disabled={typed.trim() !== 'DELETE'}>
          Delete my account permanently
        </SubmitButton>
      </div>
    </form>
  );
}
