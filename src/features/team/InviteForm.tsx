'use client';

import { useActionState, useState } from 'react';
import { inviteTeammateAction, type InviteState } from './actions';
import { Field, SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';

export function InviteForm({ canInviteAdmins, email }: { canInviteAdmins: boolean; email?: string }) {
  const [state, action] = useActionState<InviteState, FormData>(inviteTeammateAction, {});
  const [copied, setCopied] = useState(false);
  return (
    <form action={action} className="form" noValidate>
      {state.message && <Notice tone={state.ok ? (state.delivered ? 'success' : 'warn') : 'error'}>{state.message}</Notice>}
      {state.link && (
        <div className="row">
          <input className="input mono" readOnly value={state.link} aria-label="Invitation link" onFocus={(e) => e.currentTarget.select()} style={{ flex: 1, minWidth: 0 }} />
          <button
            type="button"
            className="btn btn--secondary"
            onClick={async () => {
              await navigator.clipboard.writeText(state.link!);
              setCopied(true);
            }}
          >
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
      )}
      <div className="field-row">
        <Field label="Email" htmlFor="invite-email" error={state.errors?.email}>
          <input id="invite-email" name="email" type="email" className="input" defaultValue={email} required autoComplete="off" />
        </Field>
        <Field label="Role" htmlFor="invite-role">
          <select id="invite-role" name="role" className="select" defaultValue="member">
            <option value="member">Member</option>
            {canInviteAdmins && <option value="admin">Admin</option>}
          </select>
        </Field>
      </div>
      <div>
        <SubmitButton pendingLabel="Inviting…">Send invitation</SubmitButton>
      </div>
    </form>
  );
}
