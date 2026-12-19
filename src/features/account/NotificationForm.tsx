'use client';

import { useActionState, useEffect, useRef } from 'react';
import { SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import type { ActionState } from '@/lib/validation';
import { useUnsaved } from './useUnsaved';
import { saveNotificationsAction } from './preferenceActions';

export function NotificationForm({ usagePopups }: { usagePopups: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(saveNotificationsAction, {});
  const form = useRef<HTMLFormElement>(null);
  const { dirty, saved } = useUnsaved(form);
  useEffect(() => {
    if (state.ok) saved();
  }, [state, saved]);
  return (
    <form ref={form} action={action} noValidate>
      {state.message && !state.ok && <Notice tone="error">{state.message}</Notice>}
      <div className="set-row">
        <div>
          <p className="set-row__title">Usage limit window</p>
          <p className="set-row__desc">When a message is refused because an allowance is used up, open a window that explains why and when it resets. Off, the notice under the message box still says so.</p>
        </div>
        <div className="set-row__control">
          <label className="check">
            <input name="usage_popups" type="checkbox" defaultChecked={usagePopups} />
            <span>Show the window</span>
          </label>
        </div>
      </div>
      <div className="set-actions">
        <SubmitButton className="btn btn--primary" pendingLabel="Saving…">
          Save changes
        </SubmitButton>
        <span className="save-state" role="status" aria-live="polite">
          {dirty ? 'Unsaved changes' : state.ok ? 'Saved' : ''}
        </span>
      </div>
    </form>
  );
}
