import type { Metadata } from 'next';
import { requireAdmin } from '@/server/auth/session';
import { audioCapabilitiesOf, deploymentsOf, imageCapabilitiesOf, loadConnections, loadRoutingContext } from '@/server/ai/provider';
import { videoCapabilitiesOf } from '@/server/ai/catalog';
import { connectionInfo } from '@/features/admin/aiInfo';
import { AiNav } from '@/features/admin/AiNav';
import { PageHead } from '@/ui/Feedback';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { ModelForm, RoutingForm, VoiceForm, type ModelInfo } from '@/features/admin/AiForms';
import { deleteModelAction, setModelEnabledAction } from '@/features/admin/aiActions';
import { relativeTime } from '@/lib/format';

export const metadata: Metadata = { title: 'AI models' };

const CATEGORY_LABEL: Record<string, string> = { fast: 'Fast', reasoning: 'Reasoning', creative: 'Creative' };
const KIND_LABEL: Record<string, string> = { chat: 'Replies', transcription: 'Transcriptions', speech: 'Spoken replies', image_generation: 'Images made', image_edit: 'Image edits' };
const DAYS = 7;

const num = (n: number) => n.toLocaleString('en-US');
const money = (n: number) => (n < 0.01 && n > 0 ? '< 0.01' : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

export default async function AdminAi() {
  const { supabase } = await requireAdmin();
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  // Fresh provider state for administrators (the request path caches it for a few seconds).
  await loadConnections({ fresh: true });
  const [{ data: rows }, { data: settings }, { data: events }, routing] = await Promise.all([
    supabase.from('ai_models').select('*').order('sort').order('display_name'),
    supabase.from('ai_settings').select('*, editor:profiles!ai_settings_updated_by_fkey(full_name, email)').eq('id', true).single(),
    supabase
      .from('ai_requests')
      .select('kind, provider, model, status, input_tokens, output_tokens, audio_ms, video_ms, characters, image_count, cost_estimate, latency_ms, error, created_at')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(5000),
    loadRoutingContext(),
  ]);

  // Providers: their state only. Addresses are on the Providers page; keys are never shown.
  const connections = routing.registry.list().map(connectionInfo);
  const label = new Map(connections.map((c) => [c.id, c.label]));
  const servable = new Map((rows ?? []).map((r) => [r.id, deploymentsOf(r, routing)]));
  const extraRoutes = new Map<string, number>();
  for (const r of routing.routes) extraRoutes.set(r.model_id, (extraRoutes.get(r.model_id) ?? 0) + 1);
  const models: ModelInfo[] = (rows ?? []).map((r) => {
    const caps = (r.capabilities ?? {}) as Record<string, unknown>;
    const img = imageCapabilitiesOf(r);
    const aud = audioCapabilitiesOf(r);
    const vid = videoCapabilitiesOf(r);
    return {
      id: r.id,
      provider: r.provider,
      model_id: r.model_id,
      slug: r.slug,
      display_name: r.display_name,
      description: r.description,
      intended_use: r.intended_use,
      modality: r.modality,
      category: r.category,
      attachments: caps.attachments === true,
      webSearch: caps.webSearch === true,
      generate: img.generate,
      edit: img.edit,
      sizes: img.sizes,
      maxImages: img.maxImages,
      task: aud.task,
      voices: aud.voices,
      durations: vid.durations,
      fromImage: vid.fromImage,
      watchesVideo: r.modality === 'text' && caps.video === true,
      context_window: r.context_window,
      input_cost_per_mtok: r.input_cost_per_mtok === null ? null : Number(r.input_cost_per_mtok),
      output_cost_per_mtok: r.output_cost_per_mtok === null ? null : Number(r.output_cost_per_mtok),
      enabled: r.enabled,
      sort: r.sort,
      version: r.version,
      licence_name: r.licence_name,
      licence_url: r.licence_url,
      commercial_use: r.commercial_use,
      routing_strategy: r.routing_strategy,
    };
  });
  const live = models.filter((m) => m.enabled && (servable.get(m.id)?.length ?? 0) > 0);

  // Usage over the last week, grouped by service and model.
  type Row = { key: string; kind: string; model: string; refused: boolean; requests: number; errors: number; input: number; output: number; audioMs: number; videoMs: number; chars: number; images: number; cost: number; latency: number[] };
  const usage = new Map<string, Row>();
  for (const e of events ?? []) {
    const key = `${e.kind}:${e.provider}:${e.model}`;
    const u = usage.get(key) ?? { key, kind: e.kind, model: e.model, refused: e.provider === 'none', requests: 0, errors: 0, input: 0, output: 0, audioMs: 0, videoMs: 0, chars: 0, images: 0, cost: 0, latency: [] };
    u.requests++;
    if (e.status === 'error') u.errors++;
    u.input += e.input_tokens ?? 0;
    u.output += e.output_tokens ?? 0;
    u.audioMs += e.audio_ms ?? 0;
    u.videoMs += e.video_ms ?? 0;
    u.chars += e.characters ?? 0;
    u.images += e.image_count ?? 0;
    u.cost += Number(e.cost_estimate ?? 0);
    if (e.latency_ms) u.latency.push(e.latency_ms);
    usage.set(key, u);
  }
  const usageRows = [...usage.values()].sort((a, b) => b.requests - a.requests);
  const failures = (events ?? []).filter((e) => e.status === 'error').slice(0, 10);
  const totalCost = usageRows.reduce((s, u) => s + u.cost, 0);
  const median = (l: number[]) => (l.length ? [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)]! : null);
  const editor = settings?.editor as { full_name: string; email: string } | null;

  return (
    <>
      <PageHead eyebrow="Platform admin" title="AI models">
        Which models people can use, how DAZUVO Auto chooses between them, where requests run, and the voice services. Changes apply immediately and are recorded in the audit log.
      </PageHead>

      <AiNav current="/admin/ai" />

      <div className="stack-lg">
        <section className="section" aria-labelledby="models">
          <div className="section__head">
            <h2 className="eyebrow" id="models">
              Models
            </h2>
            <span className="mono">
              {live.length} available of {models.length}
            </span>
          </div>
          {models.length === 0 ? (
            <p className="muted">No models are registered. Add one below once its provider is set up under Providers; until then people see that AI isn’t connected.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Model</th>
                    <th scope="col">Category</th>
                    <th scope="col">Served by</th>
                    <th scope="col">Status</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {models.map((m) => {
                    const ready = servable.get(m.id) ?? [];
                    const extra = extraRoutes.get(m.id) ?? 0;
                    return (
                      <tr key={m.id}>
                        <td>
                          <span className="cell-strong">{m.display_name}</span>
                          <div className="small faint mono">{m.model_id}</div>
                        </td>
                        <td className="muted">
                          {m.modality === 'image' ? 'Image' : m.modality === 'video' ? 'Video' : m.modality === 'audio' ? (m.task === 'speech' ? 'Text to speech' : 'Speech to text') : (CATEGORY_LABEL[m.category] ?? m.category)}
                        </td>
                        <td className="small">
                          {label.get(m.provider) ?? m.provider}
                          {extra > 0 && <div className="faint">+{extra} more deployment{extra === 1 ? '' : 's'}</div>}
                        </td>
                        <td>
                          {!m.enabled ? (
                            <span className="pill">Off</span>
                          ) : ready.length > 0 ? (
                            <span className="pill pill--good">Available</span>
                          ) : (
                            <span className="pill pill--warn" title="Switched on, but no deployment can serve it under the routing strategy">
                              Unavailable
                            </span>
                          )}
                        </td>
                        <td>
                          <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                            <form action={setModelEnabledAction}>
                              <input type="hidden" name="id" value={m.id} />
                              <input type="hidden" name="enabled" value={m.enabled ? 'false' : 'true'} />
                              <button type="submit" className="btn btn--secondary btn--sm" aria-label={`${m.enabled ? 'Switch off' : 'Switch on'} ${m.display_name}`}>
                                {m.enabled ? 'Switch off' : 'Switch on'}
                              </button>
                            </form>
                            <form action={deleteModelAction}>
                              <input type="hidden" name="id" value={m.id} />
                              <ConfirmButton message={`Remove ${m.display_name} from the registry? Past replies keep their record of which model wrote them.`} label={`Remove ${m.display_name}`}>
                                Remove
                              </ConfirmButton>
                            </form>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {models.map((m) => (
            <details key={m.id} className="disclosure">
              <summary>Edit {m.display_name}</summary>
              <ModelForm model={m} connections={connections} />
            </details>
          ))}
          <details className="disclosure" open={models.length === 0}>
            <summary>Add a model</summary>
            <ModelForm connections={connections} />
          </details>
        </section>

        <div className="cols">
          <section className="section" aria-labelledby="routing">
            <div className="section__head">
              <h2 className="eyebrow" id="routing">
                Defaults and routing
              </h2>
              {settings && (
                <span className="small faint">
                  Updated {relativeTime(settings.updated_at)}
                  {editor ? ` by ${editor.full_name || editor.email}` : ''}
                </span>
              )}
            </div>
            {settings && <RoutingForm routing={settings} models={models.filter((m) => m.modality === 'text')} />}
          </section>
          <section className="section" aria-labelledby="voice">
            <div className="section__head">
              <h2 className="eyebrow" id="voice">
                Voice services
              </h2>
            </div>
            {settings && <VoiceForm voice={settings} connections={connections} />}
          </section>
        </div>

        <section className="section" aria-labelledby="usage">
          <div className="section__head">
            <h2 className="eyebrow" id="usage">
              Usage, last {DAYS} days
            </h2>
            {totalCost > 0 && <span className="mono">Estimated cost {money(totalCost)}</span>}
          </div>
          {usageRows.length === 0 ? (
            <p className="muted">No AI requests in the last {DAYS} days.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Service</th>
                    <th scope="col">Model</th>
                    <th scope="col">Requests</th>
                    <th scope="col">Failed</th>
                    <th scope="col">Volume</th>
                    <th scope="col">Median time</th>
                    <th scope="col">Est. cost</th>
                  </tr>
                </thead>
                <tbody>
                  {usageRows.map((u) => {
                    const m = median(u.latency);
                    return (
                      <tr key={u.key}>
                        <td>{KIND_LABEL[u.kind] ?? u.kind}</td>
                        <td className="mono small">
                          {u.model}
                          {u.refused && <span className="muted"> (refused before reaching a model)</span>}
                        </td>
                        <td className="mono">{num(u.requests)}</td>
                        <td className="mono">
                          {u.errors > 0 ? (
                            <span className="pill pill--danger">
                              {num(u.errors)} ({Math.round((u.errors / u.requests) * 100)}%)
                            </span>
                          ) : (
                            '0'
                          )}
                        </td>
                        <td className="small muted">
                          {u.kind === 'chat' || u.kind === 'video_understanding'
                            ? `${num(u.input)} in · ${num(u.output)} out tokens`
                            : u.kind === 'transcription'
                              ? `${Math.round(u.audioMs / 1000)} s of audio`
                              : u.kind === 'video_generation'
                                ? `${Math.round(u.videoMs / 1000)} s of video`
                              : u.kind.startsWith('image_')
                                ? `${num(u.images)} image${u.images === 1 ? '' : 's'}`
                                : `${num(u.chars)} characters`}
                        </td>
                        <td className="mono small">{m === null ? '—' : `${(m / 1000).toFixed(1)} s`}</td>
                        <td className="mono small">{u.cost > 0 ? money(u.cost) : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="small faint">Recorded per request without content: no messages, transcripts or audio. Cost is estimated from the prices entered for each model.</p>
        </section>

        <section className="section" aria-labelledby="failures">
          <div className="section__head">
            <h2 className="eyebrow" id="failures">
              Recent failures
            </h2>
            <span className="mono">{failures.length}</span>
          </div>
          {failures.length === 0 ? (
            <p className="muted">No failed AI requests in the last {DAYS} days.</p>
          ) : (
            <ul className="ledger" role="list">
              {failures.map((f, i) => (
                <li key={i}>
                  <div className="ledger__main">
                    <span className="ledger__title">{f.error ?? 'Failed'}</span>
                    <span className="ledger__meta">
                      {KIND_LABEL[f.kind] ?? f.kind} · <span className="mono">{f.model}</span>
                    </span>
                  </div>
                  <span className="small faint">{relativeTime(f.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
