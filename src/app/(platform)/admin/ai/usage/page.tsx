import type { Metadata } from 'next';
import { requireAdmin } from '@/server/auth/session';
import { AiNav } from '@/features/admin/AiNav';
import { PageHead } from '@/ui/Feedback';

export const metadata: Metadata = { title: 'AI usage and costs' };

const PERIODS = {
  month: 'This month',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
} as const;
type Period = keyof typeof PERIODS;

const KIND_LABEL: Record<string, string> = { self_hosted: 'DAZUVO server', external: 'External', test: 'Test' };

const num = (n: number) => n.toLocaleString('en-US');
const usd = (n: number | null) => (n === null ? '—' : n > 0 && n < 0.01 ? `US$${n.toFixed(4)}` : `US$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

type Totals = {
  requests: number;
  errors: number;
  fallbacks: number;
  unpriced: number;
  input: number;
  output: number;
  images: number;
  audioMs: number;
  videoMs: number;
  chars: number;
  providerCost: number | null;
  selfHostedCost: number | null;
};
const empty = (): Totals => ({ requests: 0, errors: 0, fallbacks: 0, unpriced: 0, input: 0, output: 0, images: 0, audioMs: 0, videoMs: 0, chars: 0, providerCost: null, selfHostedCost: null });
const plus = (a: number | null, b: number | string | null) => (b === null ? a : (a ?? 0) + Number(b));

/** The quantities a group used, leaving out the kinds it didn't use. */
function volume(t: Totals) {
  const parts = [
    (t.input || t.output) && `${num(t.input)} in · ${num(t.output)} out tokens`,
    t.images && `${num(t.images)} image${t.images === 1 ? '' : 's'}`,
    t.audioMs && `${num(Math.round(t.audioMs / 1000))} s audio`,
    t.videoMs && `${num(Math.round(t.videoMs / 1000))} s video`,
    t.chars && `${num(t.chars)} characters`,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : '—';
}

function range(period: Period) {
  const now = new Date();
  const from = period === 'month' ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)) : new Date(now.getTime() - (period === '7d' ? 7 : 30) * 86_400_000);
  return { from, to: new Date(now.getTime() + 60_000) };
}

export default async function AdminAiUsage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const { period: asked } = await searchParams;
  const period: Period = asked && asked in PERIODS ? (asked as Period) : 'month';
  const { from, to } = range(period);
  const { supabase } = await requireAdmin();
  const [{ data: rows, error }, { data: providers }, { data: models }] = await Promise.all([
    supabase.rpc('ai_usage_breakdown', { p_from: from.toISOString(), p_to: to.toISOString() }),
    supabase.from('ai_providers').select('id, label'),
    supabase.from('ai_models').select('id, display_name'),
  ]);
  const breakdown = rows ?? [];
  const workspaceIds = [...new Set(breakdown.map((r) => r.workspace_id).filter((x): x is string => !!x))];
  const [{ data: workspaces }, { data: quotas }] = workspaceIds.length
    ? await Promise.all([supabase.from('workspaces').select('id, name').in('id', workspaceIds), supabase.from('workspace_quotas').select('workspace_id, monthly_requests, monthly_cost_usd').in('workspace_id', workspaceIds)])
    : [{ data: [] }, { data: [] }];

  const providerLabel = new Map((providers ?? []).map((p) => [p.id, p.label]));
  const modelName = new Map((models ?? []).map((m) => [m.id, m.display_name]));
  const workspaceName = new Map((workspaces ?? []).map((w) => [w.id, w.name]));
  const quota = new Map((quotas ?? []).map((q) => [q.workspace_id, q]));

  const total = empty();
  const byProvider = new Map<string, Totals & { kind: string | null }>();
  const byModel = new Map<string, Totals & { name: string; provider: string }>();
  const byWorkspace = new Map<string, Totals>();
  for (const r of breakdown) {
    const groups: Totals[] = [total];
    const p = byProvider.get(r.provider) ?? { ...empty(), kind: r.provider_kind };
    byProvider.set(r.provider, p);
    const mKey = `${r.provider}\u0000${r.model}`;
    const m = byModel.get(mKey) ?? { ...empty(), name: (r.model_ref && modelName.get(r.model_ref)) || r.model, provider: r.provider };
    byModel.set(mKey, m);
    const wKey = r.workspace_id ?? '';
    const w = byWorkspace.get(wKey) ?? empty();
    byWorkspace.set(wKey, w);
    groups.push(p, m, w);
    for (const g of groups) {
      g.requests += Number(r.requests);
      g.errors += Number(r.errors);
      g.fallbacks += Number(r.fallbacks);
      g.unpriced += Number(r.unpriced);
      g.input += Number(r.input_tokens);
      g.output += Number(r.output_tokens);
      g.images += Number(r.images);
      g.audioMs += Number(r.audio_ms);
      g.videoMs += Number(r.video_ms);
      g.chars += Number(r.characters);
      g.providerCost = plus(g.providerCost, r.provider_cost_usd);
      g.selfHostedCost = plus(g.selfHostedCost, r.self_hosted_cost_usd);
    }
  }
  const sortByRequests = <T extends Totals>(m: Map<string, T>) => [...m.entries()].sort(([, a], [, b]) => b.requests - a.requests);
  const cost = (t: Totals) => (t.providerCost === null && t.selfHostedCost === null ? null : (t.providerCost ?? 0) + (t.selfHostedCost ?? 0));
  // Costliest workspaces first, then the busiest.
  const workspaceRows = [...byWorkspace.entries()].sort(([, a], [, b]) => (cost(b) ?? 0) - (cost(a) ?? 0) || b.requests - a.requests).slice(0, 25);

  return (
    <>
      <PageHead eyebrow="Platform admin" title="AI usage and costs">
        Every AI request from the dashboard and the API, with what it used and what it cost. Costs come from the prices administrators entered; requests without a price are counted as unpriced rather than estimated.
      </PageHead>
      <AiNav current="/admin/ai/usage" />

      <nav className="tabs" aria-label="Period" style={{ marginBottom: 24 }}>
        {(Object.keys(PERIODS) as Period[]).map((k) => (
          <a key={k} href={`/admin/ai/usage?period=${k}`} aria-current={k === period ? 'page' : undefined}>
            {PERIODS[k]}
          </a>
        ))}
      </nav>

      {error ? (
        <p className="muted" role="alert">
          Usage couldn’t be loaded. Reload the page to try again.
        </p>
      ) : (
        <div className="stack-lg">
          <section className="section" aria-labelledby="totals">
            <div className="section__head">
              <h2 className="eyebrow" id="totals">
                Totals, {PERIODS[period].toLowerCase()}
              </h2>
              <span className="small muted">Times in UTC</span>
            </div>
            <dl className="facts">
              <div>
                <dt>Requests</dt>
                <dd className="mono">
                  {num(total.requests)}
                  {total.errors > 0 && <span className="muted"> · {num(total.errors)} failed</span>}
                </dd>
              </div>
              <div>
                <dt>Ran on another deployment</dt>
                <dd className="mono">{num(total.fallbacks)}</dd>
              </div>
              <div>
                <dt>External providers</dt>
                <dd className="mono">{usd(total.providerCost)}</dd>
              </div>
              <div>
                <dt>DAZUVO servers (estimate)</dt>
                <dd className="mono">{usd(total.selfHostedCost)}</dd>
              </div>
              <div>
                <dt>Unpriced requests</dt>
                <dd className="mono">
                  {num(total.unpriced)}
                  {total.unpriced > 0 && (
                    <>
                      {' '}
                      · <a href="/admin/ai/prices">enter prices</a>
                    </>
                  )}
                </dd>
              </div>
            </dl>
            {total.unpriced > 0 && <p className="small faint">Costs above leave out unpriced requests, so the real cost is higher. A price applies to requests made after it’s entered.</p>}
          </section>

          {total.requests === 0 ? (
            <p className="muted">No AI requests in this period.</p>
          ) : (
            <>
              <section className="section" aria-labelledby="by-provider">
                <div className="section__head">
                  <h2 className="eyebrow" id="by-provider">
                    By provider
                  </h2>
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th scope="col">Provider</th>
                        <th scope="col">Requests</th>
                        <th scope="col">Failed</th>
                        <th scope="col">Volume</th>
                        <th scope="col">Cost</th>
                        <th scope="col">Unpriced</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortByRequests(byProvider).map(([id, t]) => (
                        <tr key={id}>
                          <td>
                            {providerLabel.get(id) ?? id}
                            {t.kind && <span className="small muted"> · {KIND_LABEL[t.kind] ?? t.kind}</span>}
                          </td>
                          <td className="mono">{num(t.requests)}</td>
                          <td className="mono">{num(t.errors)}</td>
                          <td className="small muted">{volume(t)}</td>
                          <td className="mono">
                            {usd(cost(t))}
                            {t.kind === 'self_hosted' && cost(t) !== null && <span className="small muted"> est.</span>}
                          </td>
                          <td className="mono">{num(t.unpriced)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="section" aria-labelledby="by-model">
                <div className="section__head">
                  <h2 className="eyebrow" id="by-model">
                    By model
                  </h2>
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th scope="col">Model</th>
                        <th scope="col">Requests</th>
                        <th scope="col">Volume</th>
                        <th scope="col">Cost</th>
                        <th scope="col">Unpriced</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortByRequests(byModel).map(([key, t]) => (
                        <tr key={key}>
                          <td>
                            {t.name}
                            <span className="small muted"> · {providerLabel.get(t.provider) ?? t.provider}</span>
                          </td>
                          <td className="mono">{num(t.requests)}</td>
                          <td className="small muted">{volume(t)}</td>
                          <td className="mono">{usd(cost(t))}</td>
                          <td className="mono">{num(t.unpriced)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="section" aria-labelledby="by-workspace">
                <div className="section__head">
                  <h2 className="eyebrow" id="by-workspace">
                    By workspace
                  </h2>
                  {byWorkspace.size > workspaceRows.length && <span className="small muted">Costliest {workspaceRows.length} of {num(byWorkspace.size)}</span>}
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th scope="col">Workspace</th>
                        <th scope="col">Requests</th>
                        <th scope="col">Cost</th>
                        <th scope="col">Monthly limit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {workspaceRows.map(([id, t]) => {
                        const q = id ? quota.get(id) : undefined;
                        return (
                          <tr key={id || 'none'}>
                            <td>{id ? <a href={`/admin/workspaces/${id}`}>{workspaceName.get(id) ?? 'A deleted workspace'}</a> : <span className="muted">No workspace</span>}</td>
                            <td className="mono">{num(t.requests)}</td>
                            <td className="mono">{usd(cost(t))}</td>
                            <td className="small">
                              {q
                                ? [q.monthly_requests !== null && `${num(q.monthly_requests)} requests`, q.monthly_cost_usd !== null && usd(Number(q.monthly_cost_usd))].filter(Boolean).join(' · ')
                                : id
                                  ? <span className="muted">None</span>
                                  : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="small faint">Set a workspace’s limits from its page under Workspaces.</p>
              </section>
            </>
          )}
        </div>
      )}
    </>
  );
}
