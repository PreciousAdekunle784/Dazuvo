import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireAdmin } from '@/server/auth/session';
import { PageHead, StatusPill } from '@/ui/Feedback';
import { shortDate } from '@/lib/format';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { QuotaForm } from '@/features/admin/UsageForms';
import { removeWorkspaceQuotaAction } from '@/features/admin/usageActions';
import { AdjustCreditsForm, GrantPlanForm } from '@/features/admin/BillingForms';
import { endGrantAction } from '@/features/admin/billingActions';
import { monthEnd } from '@/server/ai/pricing';

const num = (n: number) => n.toLocaleString('en-US');
const usd = (n: number) => `US$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: n > 0 && n < 0.01 ? 4 : 2 })}`;

const TXN: Record<string, string> = { grant: 'Added by an administrator', adjust: 'Removed by an administrator', purchase: 'Bought', expire: 'Expired', refund: 'Refunded' };

export const metadata: Metadata = { title: 'Workspace' };

export default async function AdminWorkspace({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase } = await requireAdmin();
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [{ data: ws }, { data: members }, { data: quota }, { data: usage }, { data: plans }, { data: subs }, { data: planId }] = await Promise.all([
    supabase.from('workspaces').select('id, name, slug, plan, created_at').eq('id', id).maybeSingle(),
    supabase.from('workspace_members').select('role, created_at, profile:profiles(id, full_name, email, account_status)').eq('workspace_id', id).order('created_at'),
    supabase.from('workspace_quotas').select('monthly_requests, monthly_cost_usd, notes').eq('workspace_id', id).maybeSingle(),
    supabase.rpc('ai_usage_breakdown', { p_from: monthStart.toISOString(), p_to: new Date(now.getTime() + 60_000).toISOString(), p_workspace: id }),
    supabase.from('subscription_plans').select('id, name, tier, is_default').order('sort'),
    supabase.from('workspace_subscriptions').select('id, plan_id, status, source, current_period_end, notes').eq('workspace_id', id).in('status', ['incomplete', 'trialing', 'active', 'past_due']).limit(1),
    supabase.rpc('workspace_entitlements', { p_workspace: id }),
  ]);
  const [{ data: allowance }, { data: txns }] = await Promise.all([
    supabase.rpc('workspace_usage', { p_workspace: id }),
    supabase.from('credit_transactions').select('id, kind, amount, note, created_at').eq('workspace_id', id).neq('kind', 'consume').order('created_at', { ascending: false }).limit(8),
  ]);
  const credits = allowance as { monthly: { allowance: number | null; used: number; period_end: string }; purchased: { balance: number; next_expiry: string | null } } | null;
  const ent = planId as { plan?: { id: string; name: string } } | null;
  const live = subs?.[0] ?? null;
  if (!ws) notFound();
  // Counted the way the limit is: failed requests don't count, unpriced ones add no cost.
  let requests = 0;
  let unpriced = 0;
  let cost = 0;
  for (const r of usage ?? []) {
    requests += Number(r.requests) - Number(r.errors);
    unpriced += Number(r.unpriced);
    cost += Number(r.provider_cost_usd ?? 0) + Number(r.self_hosted_cost_usd ?? 0);
  }
  const resets = monthEnd().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  return (
    <>
      <PageHead eyebrow="Workspace" title={ws.name}>
        Created {shortDate(ws.created_at)} · {ws.slug}
      </PageHead>
      <div className="cols">
        <section className="section" aria-labelledby="members">
          <div className="section__head">
            <h2 className="eyebrow" id="members">
              Members
            </h2>
            <span className="mono">{members?.length ?? 0}</span>
          </div>
          <ul className="ledger" role="list">
            {(members ?? []).map((m) => {
              const p = m.profile as { id: string; full_name: string; email: string; account_status: string } | null;
              return p ? (
                <li key={p.id}>
                  <div className="ledger__main">
                    <a className="ledger__title" href={`/admin/users/${p.id}`}>
                      {p.full_name || p.email}
                    </a>
                    <span className="ledger__meta">
                      {m.role} · since {shortDate(m.created_at)}
                    </span>
                  </div>
                  <StatusPill status={p.account_status} />
                </li>
              ) : null;
            })}
          </ul>
        </section>
        <aside>
          <section className="section">
            <div className="section__head">
              <h2 className="eyebrow" id="ws-plan">
                Plan
              </h2>
            </div>
            <dl className="facts" aria-labelledby="ws-plan">
              <div>
                <dt>Current plan</dt>
                <dd data-testid="current-plan">{ent?.plan?.name ?? '—'}</dd>
              </div>
              {live && (
                <div>
                  <dt>Subscription</dt>
                  <dd>
                    {live.source === 'admin_grant' ? 'Given by an administrator' : 'Paid'}
                    {live.current_period_end ? ` · ends ${shortDate(live.current_period_end)}` : ' · no end date'}
                    {live.notes && <span className="muted"> · {live.notes}</span>}
                  </dd>
                </div>
              )}
            </dl>
            {live?.source === 'admin_grant' && (
              <form action={endGrantAction}>
                <input type="hidden" name="id" value={live.id} />
                <input type="hidden" name="workspace_id" value={ws.id} />
                <ConfirmButton message={`End ${ws.name}’s plan? It returns to the default plan.`} className="btn btn--quiet btn--sm">
                  End this plan
                </ConfirmButton>
              </form>
            )}
            {live?.source !== 'payment' && <GrantPlanForm workspaceId={ws.id} plans={(plans ?? []).filter((p) => !p.is_default).map((p) => ({ id: p.id, name: p.name }))} />}
          </section>
          <section className="section" aria-labelledby="ws-credits">
            <div className="section__head">
              <h2 className="eyebrow" id="ws-credits">
                Credits
              </h2>
            </div>
            {credits && (
              <dl className="facts">
                <div>
                  <dt>Plan credits this period</dt>
                  <dd className="mono" data-testid="monthly-credits">
                    {num(credits.monthly.used)} of {credits.monthly.allowance === null ? '—' : num(credits.monthly.allowance)} used · renews {shortDate(credits.monthly.period_end)}
                  </dd>
                </div>
                <div>
                  <dt>Purchased and added credits</dt>
                  <dd className="mono" data-testid="purchased-credits">
                    {num(credits.purchased.balance)}
                    {credits.purchased.next_expiry ? ` · some expire ${shortDate(credits.purchased.next_expiry)}` : ''}
                  </dd>
                </div>
              </dl>
            )}
            {!!txns?.length && (
              <ul className="ledger" role="list" aria-label="Credit changes">
                {txns.map((t) => (
                  <li key={t.id}>
                    <div className="ledger__main">
                      <span className="ledger__title mono">{t.amount > 0 ? `+${num(t.amount)}` : num(t.amount)}</span>
                      <span className="ledger__meta">
                        {TXN[t.kind] ?? t.kind} · {shortDate(t.created_at)}
                        {t.note && ` · ${t.note}`}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <AdjustCreditsForm workspaceId={ws.id} />
          </section>
          <section className="section" aria-labelledby="ai-limits">
            <div className="section__head">
              <h2 className="eyebrow" id="ai-limits">
                AI usage limits
              </h2>
            </div>
            <dl className="facts">
              <div>
                <dt>Requests this month</dt>
                <dd className="mono">
                  {num(requests)}
                  {quota?.monthly_requests ? ` of ${num(quota.monthly_requests)}` : ''}
                </dd>
              </div>
              <div>
                <dt>Cost this month</dt>
                <dd className="mono">
                  {usd(cost)}
                  {quota?.monthly_cost_usd ? ` of ${usd(Number(quota.monthly_cost_usd))}` : ''}
                  {unpriced > 0 && <span className="muted"> · {num(unpriced)} unpriced</span>}
                </dd>
              </div>
              <div>
                <dt>Resets</dt>
                <dd>{resets} (UTC)</dd>
              </div>
            </dl>
            <p className="small muted">When a limit is reached, the workspace’s AI requests are refused with a message saying so, on the dashboard and through its API keys, until the month resets. Leave both empty for no limit.</p>
            <QuotaForm workspaceId={ws.id} quota={quota ? { ...quota, monthly_cost_usd: quota.monthly_cost_usd === null ? null : Number(quota.monthly_cost_usd) } : null} />
            {quota && (
              <form action={removeWorkspaceQuotaAction}>
                <input type="hidden" name="workspace_id" value={ws.id} />
                <ConfirmButton message={`Remove ${ws.name}’s AI usage limits?`} className="btn btn--quiet btn--sm">
                  Remove limits
                </ConfirmButton>
              </form>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
