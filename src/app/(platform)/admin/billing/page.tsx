import type { Metadata } from 'next';
import { requireAdmin } from '@/server/auth/session';
import { PageHead } from '@/ui/Feedback';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { BillingSettingsForm, PlanForm, type FeatureChoice, type ModelChoice, type PlanInfo } from '@/features/admin/BillingForms';
import { deletePlanAction } from '@/features/admin/billingActions';
import { shortDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Plans and billing' };

const STATUS: Record<string, string> = { trialing: 'Trial', active: 'Active', past_due: 'Payment overdue', incomplete: 'Awaiting payment' };
const money = (amount: number, currency: string) => `${currency} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default async function AdminBilling() {
  const { supabase } = await requireAdmin();
  const [{ data: plans }, { data: models }, { data: features }, { data: pm }, { data: pf }, { data: settings }, { data: subs }] = await Promise.all([
    supabase.from('subscription_plans').select('*').order('sort').order('name'),
    supabase.from('ai_models').select('id, display_name, modality, enabled').order('sort').order('display_name'),
    supabase.from('features').select('key, name, description, status').order('sort'),
    supabase.from('plan_model_entitlements').select('plan_id, model_id'),
    supabase.from('plan_feature_entitlements').select('plan_id, feature_key'),
    supabase.from('billing_settings').select('past_due_grace_days').eq('id', true).single(),
    supabase
      .from('workspace_subscriptions')
      .select('id, status, source, current_period_end, cancel_at_period_end, plan_id, workspace:workspaces(id, name)')
      .in('status', ['incomplete', 'trialing', 'active', 'past_due'])
      .order('created_at', { ascending: false })
      .limit(200),
  ]);
  const modelChoices: ModelChoice[] = (models ?? []).map((m) => ({ id: m.id, name: m.display_name, modality: m.modality, enabled: m.enabled }));
  const featureChoices = (features ?? []) as FeatureChoice[];
  const infos: PlanInfo[] = (plans ?? []).map((p) => ({
    id: p.id,
    key: p.key,
    name: p.name,
    description: p.description,
    tier: p.tier as 'free' | 'paid',
    is_default: p.is_default,
    active: p.active,
    price_amount: p.price_amount === null ? null : Number(p.price_amount),
    currency: p.currency,
    billing_interval: p.billing_interval,
    models: (pm ?? []).filter((e) => e.plan_id === p.id).map((e) => e.model_id),
    features: (pf ?? []).filter((e) => e.plan_id === p.id).map((e) => e.feature_key),
  }));
  const planName = new Map(infos.map((p) => [p.id, p.name]));
  const subscribers = new Map<string, number>();
  for (const s of subs ?? []) subscribers.set(s.plan_id, (subscribers.get(s.plan_id) ?? 0) + 1);

  return (
    <>
      <PageHead eyebrow="Platform admin" title="Plans and billing">
        Which models and capabilities each plan includes. The server enforces it on every request, on the dashboard and the API. Payments aren’t connected yet, so plans can’t be bought; an administrator can give a workspace a plan from its page under Workspaces.
      </PageHead>

      <div className="stack-lg">
        {infos.map((p) => (
          <section key={p.id} className="section" aria-labelledby={`plan-${p.key}`}>
            <div className="section__head">
              <h2 className="eyebrow" id={`plan-${p.key}`}>
                {p.name}
              </h2>
              <span className="small muted">
                {p.tier === 'free' ? 'Free' : p.price_amount !== null ? `${money(p.price_amount, p.currency!)} a ${p.billing_interval}` : 'Paid · no price set'}
                {p.is_default && ' · default'}
                {!p.active && ' · not offered'}
                {' · '}
                {subscribers.get(p.id) ?? 0} subscribed
              </span>
            </div>
            <PlanForm plan={p} models={modelChoices} features={featureChoices} />
            {!p.is_default && !subscribers.get(p.id) && (
              <form action={deletePlanAction}>
                <input type="hidden" name="id" value={p.id} />
                <ConfirmButton message={`Remove the ${p.name} plan?`} className="btn btn--quiet btn--sm" label={`Remove plan ${p.name}`}>
                  Remove plan
                </ConfirmButton>
              </form>
            )}
          </section>
        ))}

        <section className="section" aria-labelledby="new-plan">
          <details>
            <summary>
              <h2 className="eyebrow" id="new-plan" style={{ display: 'inline' }}>
                Add a plan
              </h2>
            </summary>
            <PlanForm models={modelChoices} features={featureChoices} />
          </details>
        </section>

        <section className="section" aria-labelledby="subscriptions">
          <div className="section__head">
            <h2 className="eyebrow" id="subscriptions">
              Subscriptions
            </h2>
            <span className="mono">{subs?.length ?? 0}</span>
          </div>
          {!subs?.length ? (
            <p className="muted">No workspace has a subscription. Every workspace is on the default plan.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Workspace</th>
                    <th scope="col">Plan</th>
                    <th scope="col">Status</th>
                    <th scope="col">From</th>
                    <th scope="col">Ends</th>
                  </tr>
                </thead>
                <tbody>
                  {subs.map((s) => {
                    const ws = s.workspace as { id: string; name: string } | null;
                    return (
                      <tr key={s.id}>
                        <td>{ws ? <a href={`/admin/workspaces/${ws.id}`}>{ws.name}</a> : '—'}</td>
                        <td>{planName.get(s.plan_id) ?? '—'}</td>
                        <td>{STATUS[s.status] ?? s.status}</td>
                        <td>{s.source === 'admin_grant' ? 'Given by an administrator' : 'Payment'}</td>
                        <td>{s.current_period_end ? shortDate(s.current_period_end) : 'No end date'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="section" aria-labelledby="billing-settings">
          <div className="section__head">
            <h2 className="eyebrow" id="billing-settings">
              Settings
            </h2>
          </div>
          <BillingSettingsForm graceDays={settings?.past_due_grace_days ?? 3} />
        </section>
      </div>
    </>
  );
}
