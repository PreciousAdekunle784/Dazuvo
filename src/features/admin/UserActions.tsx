import { setUserStatusAction } from './actions';
import { ConfirmButton } from '@/ui/ConfirmButton';

/** Status controls for one account. The server action and database re-check everything. */
export function UserActions({ id, status, verified, self, back, compact }: { id: string; status: string; verified: boolean; self: boolean; back: string; compact?: boolean }) {
  if (self) return <span className="small faint">You</span>;
  return (
    <div className="row" style={{ gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
      {status === 'waitlisted' && (
        <form action={setUserStatusAction}>
          <input type="hidden" name="userId" value={id} />
          <input type="hidden" name="status" value="active" />
          <input type="hidden" name="back" value={back} />
          <button className="btn btn--secondary btn--sm" type="submit">
            Grant access
          </button>
        </form>
      )}
      {status === 'suspended' && (
        <form action={setUserStatusAction}>
          <input type="hidden" name="userId" value={id} />
          <input type="hidden" name="status" value={verified ? 'active' : 'pending_verification'} />
          <input type="hidden" name="back" value={back} />
          <button className="btn btn--secondary btn--sm" type="submit">
            {verified ? 'Reactivate' : 'Lift suspension'}
          </button>
        </form>
      )}
      {status !== 'suspended' && compact && (
        <a className="btn btn--quiet btn--sm" href={`/admin/users/${id}`}>
          Manage
        </a>
      )}
      {status !== 'suspended' && !compact && (
        <details className="menu">
          <summary className="btn btn--quiet btn--sm">Suspend…</summary>
          <form action={setUserStatusAction} className="menu__list stack" style={{ padding: 12, width: 260, gap: 8 }}>
            <input type="hidden" name="userId" value={id} />
            <input type="hidden" name="status" value="suspended" />
            <input type="hidden" name="back" value={back} />
            <label className="field__label" htmlFor={`reason-${id}`}>
              Reason <span className="field__opt">(kept in the audit log)</span>
            </label>
            <input id={`reason-${id}`} name="reason" className="input" maxLength={500} />
            <ConfirmButton message="Suspend this account? They’ll be signed out and can’t sign in until reactivated.">Suspend account</ConfirmButton>
          </form>
        </details>
      )}
    </div>
  );
}
