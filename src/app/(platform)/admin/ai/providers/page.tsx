import type { Metadata } from 'next';
import { requireAdmin } from '@/server/auth/session';
import { loadConnections } from '@/server/ai/provider';
import { PageHead } from '@/ui/Feedback';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { CheckConnection, ProviderForm, RouteForm, type ProviderInfo } from '@/features/admin/AiForms';
import { connectionInfo } from '@/features/admin/aiInfo';
import { AiNav } from '@/features/admin/AiNav';
import { deleteProviderAction, deleteRouteAction, setRouteEnabledAction } from '@/features/admin/aiActions';
import { relativeTime } from '@/lib/format';
import { STRATEGY_LABEL, asStrategy, loadText, providerState } from '@/lib/routing';

export const metadata: Metadata = { title: 'AI providers' };

const KIND_LABEL = { self_hosted: 'DAZUVO server', external: 'External provider', test: 'Test (development only)' } as const;
const SOURCE = { check: 'at the last check', poll: 'at the last scheduled reading', request: 'to the last request' } as const;

/** The machine details an administrator entered, in one line. */
function serverLine(s: NonNullable<ProviderInfo['server']>) {
  return [
    s.gpuType && `${s.gpuCount ? `${s.gpuCount} × ` : ''}${s.gpuType}`,
    s.hosting,
    s.region,
    s.hourlyCostUsd !== null && `US$${s.hourlyCostUsd.toFixed(2)}/hour as entered`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export default async function AdminAiProviders() {
  const { supabase } = await requireAdmin();
  const [registry, { data: rows }, { data: routes }, { data: models }, { data: settings }, { data: slots }] = await Promise.all([
    loadConnections({ fresh: true }),
    supabase.from('ai_providers').select('id, base_url, secret_env, timeout_ms, start_timeout_ms, adapter, data_handling'),
    supabase.from('model_routes').select('id, model_id, provider, provider_model_id, priority, enabled').order('priority'),
    supabase.from('ai_models').select('id, display_name, provider, model_id').order('sort').order('display_name'),
    supabase.from('ai_settings').select('routing_strategy, deployment_failover').eq('id', true).single(),
    supabase.from('inference_slots').select('provider_id').gt('expires_at', new Date().toISOString()),
  ]);
  const inUse = new Map<string, number>();
  for (const s of slots ?? []) inUse.set(s.provider_id, (inUse.get(s.provider_id) ?? 0) + 1);
  const config = new Map((rows ?? []).map((r) => [r.id, r]));
  const connections = registry.list();
  const providers: (ProviderInfo & { health: (typeof connections)[number]['health'] })[] = connections.map((c) => {
    const r = config.get(c.id);
    return {
      ...connectionInfo(c),
      base_url: r?.base_url ?? null,
      secret_env: r?.secret_env ?? null,
      timeout_ms: r?.timeout_ms ?? 60_000,
      start_timeout_ms: r?.start_timeout_ms ?? 20_000,
      adapter: r?.adapter === 'vllm' || r?.adapter === 'runpod_serverless' ? r.adapter : 'openai_compatible',
      data_handling: r?.data_handling ?? '',
      server: c.server,
      health: c.health,
    };
  });
  const usedAsPrimary = new Set((models ?? []).map((m) => m.provider));
  const modelName = new Map((models ?? []).map((m) => [m.id, m.display_name]));
  const label = new Map(providers.map((p) => [p.id, p.label]));
  const routable = providers.filter((p) => p.kind !== 'test');
  const strategy = asStrategy(settings?.routing_strategy) ?? 'self_hosted_first';

  return (
    <>
      <PageHead eyebrow="Platform admin" title="AI models">
        The servers DAZUVO sends model requests to, and which models each one serves. Keys stay in server environment variables and are never shown here.
      </PageHead>

      <AiNav current="/admin/ai/providers" />

      <div className="stack-lg">
        <section className="section" aria-labelledby="providers">
          <div className="section__head">
            <h2 className="eyebrow" id="providers">
              Providers
            </h2>
            <span className="mono">{providers.filter((p) => p.ready && p.kind !== 'test').length} ready</span>
          </div>
          <p className="small muted">
            Where requests run: {STRATEGY_LABEL[strategy]}.
            {settings?.deployment_failover ? ' If a deployment fails before replying, the model’s next deployment is tried.' : ''} Change this under Models and routing.
          </p>
          <ul className="ledger keys" role="list">
            {providers.map((p) => {
              const state = providerState(p);
              return (
                <li key={p.id} className="key" data-testid="provider">
                  <div className="key__details">
                    <span className="ledger__title">{p.label}</span>
                    <span className="ledger__meta">
                      {KIND_LABEL[p.kind]}
                      {p.kind === 'self_hosted' && p.adapter === 'vllm' ? ' · vLLM' : p.kind === 'self_hosted' && p.adapter === 'runpod_serverless' ? ' · RunPod Serverless' : ''} · <span className="mono">{p.id}</span>
                    </span>
                    {p.server && serverLine(p.server) && <span className="ledger__meta">{serverLine(p.server)}</span>}
                    {p.base_url && <span className="ledger__meta mono">{p.base_url}</span>}
                    {p.secret_env && <span className="ledger__meta">Key from <span className="mono">{p.secret_env}</span></span>}
                    {p.problem && <span className="ledger__meta">{p.problem}</span>}
                    {p.health && (
                      <span className="ledger__meta">
                        {p.health.status === 'healthy' ? 'Responding' : 'Not responding'} {SOURCE[p.health.source]}, {relativeTime(p.health.checkedAt)}
                        {p.health.latencyMs !== null && p.health.status === 'healthy' ? ` · ${p.health.latencyMs} ms` : ''}
                        {p.health.status === 'down' && p.health.error ? ` · ${p.health.error}` : ''}
                      </span>
                    )}
                    {p.health?.status === 'healthy' && p.health.load && (
                      <span className="ledger__meta" data-testid="load">
                        Load reported {relativeTime(p.health.load.at)}: {loadText(p.health.load)}
                      </span>
                    )}
                    {p.server?.maxConcurrency && (
                      <span className="ledger__meta" data-testid="slots">
                        DAZUVO requests in progress: {inUse.get(p.id) ?? 0} of {p.server.maxConcurrency}
                      </span>
                    )}
                    {p.health?.models && p.health.models.length > 0 && (
                      <span className="ledger__meta">
                        Serves <span className="mono">{p.health.models.slice(0, 12).join(', ')}</span>
                        {p.health.models.length > 12 ? ` and ${p.health.models.length - 12} more` : ''}
                      </span>
                    )}
                  </div>
                  <span className={`pill ${state ? 'pill--warn' : p.health?.status === 'down' ? 'pill--danger' : 'pill--good'}`}>
                    {state ? state.charAt(0).toUpperCase() + state.slice(1) : p.health?.status === 'down' ? 'Not responding' : 'Ready'}
                  </span>
                  <div className="key__actions">
                    {p.configured && p.canList && <CheckConnection id={p.id} label={p.label} />}
                    {!p.builtin && !usedAsPrimary.has(p.id) && (
                      <form action={deleteProviderAction}>
                        <input type="hidden" name="id" value={p.id} />
                        <ConfirmButton message={`Remove ${p.label}? Its deployments are removed too. Past requests keep their record of it.`} label={`Remove ${p.label}`}>
                          Remove
                        </ConfirmButton>
                      </form>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {providers
            .filter((p) => p.kind !== 'test')
            .map((p) => (
              <details key={p.id} className="disclosure">
                <summary>Edit {p.label}</summary>
                <ProviderForm provider={p} />
              </details>
            ))}
          <details className="disclosure">
            <summary>Add a provider</summary>
            <p className="small muted">
              Any server with the OpenAI-style API works, including vLLM. Set its key as a server environment variable starting <span className="mono">DAZUVO_PROVIDER_KEY_</span>, redeploy, then add it here. External providers aren’t used until you approve them. To set up a GPU server, follow docs/SELF_HOSTING.md.
            </p>
            <ProviderForm />
          </details>
        </section>

        <section className="section" aria-labelledby="deployments">
          <div className="section__head">
            <h2 className="eyebrow" id="deployments">
              Deployments
            </h2>
          </div>
          <p className="small muted">
            Each model is served by its primary provider (set on the model). Add more deployments to run the same model elsewhere. The routing strategy decides the order they’re tried in; every request records which one answered.
          </p>
          {(models ?? []).length === 0 ? (
            <p className="muted">Register a model first, under Models and routing.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Model</th>
                    <th scope="col">Provider</th>
                    <th scope="col">Model ID there</th>
                    <th scope="col">Priority</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(models ?? []).flatMap((m) => [
                    <tr key={`${m.id}-primary`}>
                      <td className="cell-strong">{m.display_name}</td>
                      <td>{label.get(m.provider) ?? m.provider}</td>
                      <td className="mono small">{m.model_id}</td>
                      <td className="muted">Primary</td>
                      <td />
                    </tr>,
                    ...(routes ?? [])
                      .filter((r) => r.model_id === m.id)
                      .map((r) => (
                        <tr key={r.id} data-testid="deployment">
                          <td className="muted">{modelName.get(r.model_id)}</td>
                          <td>{label.get(r.provider) ?? r.provider}</td>
                          <td className="mono small">{r.provider_model_id}</td>
                          <td className="mono">
                            {r.priority}
                            {!r.enabled && <span className="pill" style={{ marginLeft: 8 }}>Off</span>}
                          </td>
                          <td>
                            <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                              <form action={setRouteEnabledAction}>
                                <input type="hidden" name="id" value={r.id} />
                                <input type="hidden" name="enabled" value={r.enabled ? 'false' : 'true'} />
                                <button type="submit" className="btn btn--secondary btn--sm">
                                  {r.enabled ? 'Switch off' : 'Switch on'}
                                </button>
                              </form>
                              <form action={deleteRouteAction}>
                                <input type="hidden" name="id" value={r.id} />
                                <ConfirmButton message={`Remove this deployment of ${modelName.get(r.model_id)}?`} label={`Remove deployment of ${modelName.get(r.model_id)} on ${label.get(r.provider) ?? r.provider}`}>
                                  Remove
                                </ConfirmButton>
                              </form>
                            </div>
                          </td>
                        </tr>
                      )),
                  ])}
                </tbody>
              </table>
            </div>
          )}
          {(models ?? []).length > 0 && routable.length > 0 && (
            <details className="disclosure">
              <summary>Add a deployment</summary>
              <RouteForm models={models ?? []} providers={routable} />
            </details>
          )}
        </section>
      </div>
    </>
  );
}
