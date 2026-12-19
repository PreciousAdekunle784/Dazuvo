import type { Metadata } from 'next';
import { requireWorkspace, canManageWorkspace } from '@/server/auth/session';
import { Notice } from '@/ui/Feedback';
import { SetBlock, SetRow } from '@/ui/Settings';
import { shortDate, shortTime } from '@/lib/format';
import { loadPlan, loadUsage, volume } from '@/features/settings/loaders';

export const metadata: Metadata = { title: 'Usage & billing' };

const SOURCE_LABEL: Record<string, string> = { dashboard: 'Dashboard', api: 'API' };
const num = (n: number) => n.toLocaleString('en-US');

export default async function BillingSettings() {
  const { supabase, workspace, role } = await requireWorkspace();
  const manage = canManageWorkspace(role);
  const [plan, usage] = await Promise.all([loadPlan(supabase, workspace.id), manage ? loadUsage(supabase, workspace.id) : Promise.resolve(null)]);

  return (
    <>
      {plan ? (
        <SetBlock
          id="plan"
          title="Plan"
          lead={`${workspace.name}’s plan decides which models and capabilities everyone in it can use.`}
          aside={
            <span className="mono" data-testid="plan-name">
              {plan.name}
            </span>
          }
        >
          {plan.ends && <SetRow title="Current period ends">{shortDate(plan.ends)}</SetRow>}
          <SetRow title="Models" desc="Included in this plan.">
            <p className="set-row__value">{plan.models.length ? plan.models.join(', ') : 'None'}</p>
          </SetRow>
          {plan.locked.length > 0 && (
            <SetRow title="Not in this plan" desc="Shown in the model picker, but they can’t be chosen." testId="not-in-plan">
              <p className="set-row__value">{plan.locked.join(', ')}</p>
            </SetRow>
          )}
          <SetRow title="Capabilities">
            <p className="set-row__value">{plan.features.length ? plan.features.join(', ') : 'None'}</p>
          </SetRow>
          <SetRow title="Upgrades" desc="Paid plans and extra credits will be bought here.">
            <p className="set-row__value muted">{plan.tier === 'free' ? 'Paid plans can’t be bought in DAZUVO yet: payments are being set up.' : 'Payments are being set up.'}</p>
          </SetRow>
        </SetBlock>
      ) : (
        <Notice tone="error">This workspace’s plan couldn’t be loaded. Reload the page to try again.</Notice>
      )}

      {plan?.usage && plan.usage.hourly.allowance !== null && plan.usage.monthly.allowance !== null && (
        <SetBlock id="credits" title="AI credits" lead="Each request costs credits, by the model and how much it reads and writes. Your hourly credits start with your first request and renew 60 minutes later; the workspace’s credits renew each period.">
          <SetRow title="Your credits this hour">
            <p className="set-row__value mono" data-testid="hourly-credits">
              {num(plan.usage.hourly.used)} of {num(plan.usage.hourly.allowance)} used
              {plan.usage.hourly.resets_at ? (
                <span className="muted">
                  {' '}
                  · resets at <time dateTime={plan.usage.hourly.resets_at}>{shortTime(plan.usage.hourly.resets_at)}</time>
                </span>
              ) : (
                <span className="muted"> · your next request starts the hour</span>
              )}
            </p>
          </SetRow>
          <SetRow title="Workspace credits this period">
            <p className="set-row__value mono" data-testid="monthly-credits">
              {num(plan.usage.monthly.used)} of {num(plan.usage.monthly.allowance)} used
              <span className="muted"> · renews {shortDate(plan.usage.monthly.period_end)}</span>
            </p>
          </SetRow>
          {plan.usage.purchased.balance > 0 && (
            <SetRow title="Added credits" desc="Credits added to the workspace on top of the plan.">
              <p className="set-row__value mono" data-testid="purchased-credits">
                {num(plan.usage.purchased.balance)}
                {plan.usage.purchased.next_expiry && <span className="muted"> · some expire {shortDate(plan.usage.purchased.next_expiry)}</span>}
              </p>
            </SetRow>
          )}
        </SetBlock>
      )}

      <SetBlock id="usage" title="AI usage this month" aside={usage ? <span className="small muted">Resets {usage.resets}</span> : undefined}>
        {!manage && <p className="set-block__lead">Only workspace owners and admins can see {workspace.name}’s AI usage.</p>}
        {usage?.failed && (
          <p className="set-block__lead" role="alert">
            Usage couldn’t be loaded. Reload the page to try again.
          </p>
        )}
        {usage && !usage.failed && (
          <>
            <SetRow title="AI requests">
              <p className="set-row__value mono">
                {num(usage.counted)}
                {usage.limit ? ` of ${num(usage.limit)}` : ''}
                {usage.errors > 0 && <span className="muted"> · {num(usage.errors)} failed (not counted)</span>}
              </p>
            </SetRow>
            {usage.limit && usage.counted >= usage.limit && <Notice tone="error">This workspace has used its AI requests for this month. They’re available again on {usage.resets}.</Notice>}
            {usage.spendLimit && <p className="small muted">DAZUVO has also set a monthly usage allowance for this workspace. AI requests pause if it’s reached, until the month resets.</p>}
            {usage.rows.length === 0 ? (
              <p className="muted" style={{ paddingTop: 16 }}>
                No AI requests yet this month.
              </p>
            ) : (
              <div className="table-wrap" style={{ marginTop: 16 }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Model</th>
                      <th scope="col">From</th>
                      <th scope="col">Requests</th>
                      <th scope="col">Volume</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usage.rows.map((r) => (
                      <tr key={`${r.source}:${r.modality}:${r.model}`}>
                        <td>{r.model}</td>
                        <td>{SOURCE_LABEL[r.source] ?? r.source}</td>
                        <td className="mono">{num(Number(r.requests))}</td>
                        <td className="small muted">{volume(r)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="small faint" style={{ paddingTop: 12 }}>
              Counted per request, without content: no messages, files or recordings. Requests through your API keys are included.
            </p>
          </>
        )}
      </SetBlock>

      <SetBlock id="history" title="Billing history">
        <p className="set-block__lead">No payments have been made: DAZUVO doesn’t take payments yet. Invoices will be listed here once it does.</p>
      </SetBlock>
    </>
  );
}
