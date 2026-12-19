import type { Metadata } from 'next';
import { requireAdmin } from '@/server/auth/session';
import { audioCapabilitiesOf } from '@/server/ai/catalog';
import { AiNav } from '@/features/admin/AiNav';
import { PageHead } from '@/ui/Feedback';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { PriceForm, type PriceValues } from '@/features/admin/UsageForms';
import { PRICE_UNIT_KEYS as UNITS, type PriceUnit } from '@/features/admin/priceUnits';
import { deletePriceAction } from '@/features/admin/usageActions';
import { relativeTime } from '@/lib/format';

export const metadata: Metadata = { title: 'AI prices' };

type Deployment = { providerId: string; providerModelId: string; units: Set<PriceUnit>; usedBy: Set<string> };

/** The units a model of this kind is charged in. */
function unitsFor(modality: string, capabilities: unknown): PriceUnit[] {
  if (modality === 'image') return ['per_image'];
  if (modality === 'video') return ['per_video_second'];
  if (modality === 'audio') {
    const task = audioCapabilitiesOf({ capabilities: capabilities as never }).task;
    return task === 'transcription' ? ['per_audio_minute'] : task === 'speech' ? ['per_mchars'] : ['per_audio_minute', 'per_mchars'];
  }
  return ['input_per_mtok', 'output_per_mtok'];
}

export default async function AdminAiPrices() {
  const { supabase } = await requireAdmin();
  const [{ data: providers }, { data: models }, { data: routes }, { data: settings }, { data: prices }, { data: servers }] = await Promise.all([
    supabase.from('ai_providers').select('id, label, kind, enabled').order('label'),
    supabase.from('ai_models').select('id, display_name, provider, model_id, modality, capabilities').order('sort').order('display_name'),
    supabase.from('model_routes').select('model_id, provider, provider_model_id'),
    supabase.from('ai_settings').select('stt_provider, stt_model, tts_provider, tts_model').eq('id', true).single(),
    supabase.from('ai_prices').select('*, editor:profiles!ai_prices_updated_by_fkey(full_name)'),
    supabase.from('inference_servers').select('provider_id, hourly_cost_usd, max_concurrency, gpu_type, gpu_count'),
  ]);

  const provider = new Map((providers ?? []).map((p) => [p.id, p]));
  const external = (id: string) => provider.get(id)?.kind === 'external';
  const modelById = new Map((models ?? []).map((m) => [m.id, m]));

  // Every place an external provider is asked to run a model: a model's own entry,
  // its extra deployments, and the voice services.
  const deployments = new Map<string, Deployment>();
  const add = (providerId: string, providerModelId: string, units: PriceUnit[], use: string) => {
    if (!external(providerId) || !providerModelId) return;
    const key = `${providerId}\u0000${providerModelId}`;
    const d = deployments.get(key) ?? { providerId, providerModelId, units: new Set(), usedBy: new Set() };
    units.forEach((u) => d.units.add(u));
    d.usedBy.add(use);
    deployments.set(key, d);
  };
  for (const m of models ?? []) add(m.provider, m.model_id, unitsFor(m.modality, m.capabilities), m.display_name);
  for (const r of routes ?? []) {
    const m = modelById.get(r.model_id);
    if (m) add(r.provider, r.provider_model_id, unitsFor(m.modality, m.capabilities), m.display_name);
  }
  if (settings) {
    add(settings.stt_provider, settings.stt_model, ['per_audio_minute'], 'Dictation');
    add(settings.tts_provider, settings.tts_model, ['per_mchars'], 'Spoken replies');
  }

  const priceByKey = new Map((prices ?? []).map((p) => [`${p.provider_id}\u0000${p.provider_model_id}`, p]));
  const listed = [...deployments.entries()].sort(([, a], [, b]) => (provider.get(a.providerId)?.label ?? '').localeCompare(provider.get(b.providerId)?.label ?? '') || a.providerModelId.localeCompare(b.providerModelId));
  const orphans = (prices ?? []).filter((p) => !deployments.has(`${p.provider_id}\u0000${p.provider_model_id}`));
  const selfHosted = (providers ?? []).filter((p) => p.kind === 'self_hosted');
  const server = new Map((servers ?? []).map((s) => [s.provider_id, s]));

  return (
    <>
      <PageHead eyebrow="Platform admin" title="AI prices">
        What each request costs DAZUVO. Enter external providers’ prices as they publish them; DAZUVO’s own servers are costed from the hourly rate on the Providers page. A request with no figure is recorded as unpriced, not given a guessed cost.
      </PageHead>
      <AiNav current="/admin/ai/prices" />

      <div className="stack-lg">
        <section className="section" aria-labelledby="external">
          <div className="section__head">
            <h2 className="eyebrow" id="external">
              External providers
            </h2>
          </div>
          {listed.length === 0 ? (
            <p className="muted">No models run on an external provider. Add a provider and a model under Models and routing first.</p>
          ) : (
            <ul className="ledger">
              {listed.map(([key, d], i) => {
                const p = priceByKey.get(key);
                const editor = (p?.editor as { full_name: string } | null) ?? null;
                const units = UNITS.filter((u) => d.units.has(u));
                const values: PriceValues | null = p ? { ...Object.fromEntries(UNITS.map((u) => [u, p[u] === null ? null : Number(p[u])])), source_url: p.source_url, notes: p.notes } as PriceValues : null;
                const title = `${provider.get(d.providerId)?.label ?? d.providerId}: ${d.providerModelId}`;
                return (
                  <li key={key} aria-label={title}>
                    <div className="ledger__main stack">
                      <div>
                        <h3 className="ledger__title">
                          {provider.get(d.providerId)?.label ?? d.providerId} · <span className="mono">{d.providerModelId}</span>
                        </h3>
                        <p className="small muted">
                          Used by {[...d.usedBy].join(', ')}.{' '}
                          {p ? (
                            <>
                              Price updated {relativeTime(p.updated_at)}
                              {editor ? ` by ${editor.full_name}` : ''}.
                            </>
                          ) : (
                            <span className="pill pill--warn">No price entered: its requests are unpriced</span>
                          )}
                        </p>
                      </div>
                      <PriceForm providerId={d.providerId} providerModelId={d.providerModelId} units={units} price={values} idPrefix={`p${i}`} />
                      {p && (
                        <form action={deletePriceAction}>
                          <input type="hidden" name="id" value={p.id} />
                          <ConfirmButton message={`Remove the price for ${title}? New requests will be recorded as unpriced.`} className="btn btn--quiet btn--sm" label={`Remove price for ${title}`}>
                            Remove price
                          </ConfirmButton>
                        </form>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="small faint">A price applies to requests made after it’s saved. Each request keeps the price it was costed with, so changing a price doesn’t rewrite past costs.</p>
        </section>

        {orphans.length > 0 && (
          <section className="section" aria-labelledby="unused">
            <div className="section__head">
              <h2 className="eyebrow" id="unused">
                Prices no deployment uses
              </h2>
            </div>
            <p className="small muted">Kept in case the model is deployed again. Remove any that are out of date.</p>
            <ul className="ledger">
              {orphans.map((p) => {
                const title = `${provider.get(p.provider_id)?.label ?? p.provider_id}: ${p.provider_model_id}`;
                return (
                  <li key={p.id}>
                    <span>
                      {provider.get(p.provider_id)?.label ?? p.provider_id} · <span className="mono">{p.provider_model_id}</span>
                    </span>
                    <form action={deletePriceAction}>
                      <input type="hidden" name="id" value={p.id} />
                      <ConfirmButton message={`Remove the price for ${title}?`} label={`Remove price for ${title}`}>
                        Remove
                      </ConfirmButton>
                    </form>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <section className="section" aria-labelledby="own">
          <div className="section__head">
            <h2 className="eyebrow" id="own">
              DAZUVO servers
            </h2>
            <a href="/admin/ai/providers" className="small">
              Edit on Providers
            </a>
          </div>
          <p className="small muted">
            Estimated per request as processing time × hourly rate ÷ requests the server handles at once. It is an estimate of the rental cost, not a bill, and it needs the hourly rate the server is rented at.
          </p>
          {selfHosted.length === 0 ? (
            <p className="muted">No self-hosted providers.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Server</th>
                    <th scope="col">Hourly rate</th>
                    <th scope="col">Requests at once</th>
                    <th scope="col">Costing</th>
                  </tr>
                </thead>
                <tbody>
                  {selfHosted.map((p) => {
                    const s = server.get(p.id);
                    const rate = s?.hourly_cost_usd === null || s?.hourly_cost_usd === undefined ? null : Number(s.hourly_cost_usd);
                    return (
                      <tr key={p.id}>
                        <td>{p.label}</td>
                        <td className="mono">{rate === null ? '—' : `US$${rate.toFixed(2)}`}</td>
                        <td className="mono">{s?.max_concurrency ?? 1}</td>
                        <td className="small">{rate === null ? <span className="pill pill--warn">No hourly rate: its requests are unpriced</span> : 'Estimated from processing time'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
