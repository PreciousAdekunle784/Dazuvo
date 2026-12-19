'use client';

import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import { Field, SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import type { ActionState } from '@/lib/validation';
import { STRATEGIES, STRATEGY_LABEL, loadText, providerState } from '@/lib/routing';
import { addRouteAction, checkConnectionAction, saveModelAction, saveProviderAction, saveRoutingAction, saveVoiceAction, type ConnectionCheck } from './aiActions';

export type ConnectionInfo = {
  id: string;
  label: string;
  kind: 'self_hosted' | 'external' | 'test';
  builtin: boolean;
  configured: boolean;
  /** Configured, switched on and (if external) approved. */
  ready: boolean;
  problem: string | null;
  enabled: boolean;
  authorised: boolean;
  supportsWebSearch: boolean;
  chat: boolean;
  stt: boolean;
  tts: boolean;
  images: boolean;
  video: boolean;
  canList: boolean;
};
export type ModelInfo = {
  id: string;
  provider: string;
  model_id: string;
  slug: string;
  display_name: string;
  description: string;
  intended_use: string;
  modality: string;
  category: string;
  attachments: boolean;
  webSearch: boolean;
  generate: boolean;
  edit: boolean;
  sizes: string[];
  maxImages: number;
  /** For audio models: which way it goes, and a speech model's voices. */
  task: 'transcription' | 'speech' | null;
  voices: string[];
  /** For video models: the clip lengths it makes and whether it starts from an image. For chat models: whether it watches video. */
  durations: number[];
  fromImage: boolean;
  watchesVideo: boolean;
  context_window: number | null;
  enabled: boolean;
  sort: number;
  version: string;
  licence_name: string;
  licence_url: string | null;
  commercial_use: string;
  routing_strategy: string | null;
};
export type RoutingInfo = {
  auto_enabled: boolean;
  default_model: string | null;
  route_fast: string | null;
  route_reasoning: string | null;
  route_creative: string | null;
  reasoning_keywords: string[];
  creative_keywords: string[];
  long_prompt_chars: number;
  routing_strategy: string;
  deployment_failover: boolean;
};
export type VoiceInfo = {
  dictation_enabled: boolean;
  voice_mode_enabled: boolean;
  stt_provider: string;
  stt_model: string;
  tts_provider: string;
  tts_model: string;
  tts_voices: string[];
};

function Result({ state }: { state: ActionState }) {
  if (!state.message) return null;
  return <Notice tone={state.ok ? 'success' : 'error'}>{state.message}</Notice>;
}

const suffix = (c: ConnectionInfo) => (providerState(c) ? ` (${providerState(c)})` : '');

const COMMERCIAL = [
  { value: 'unknown', label: 'Not reviewed yet' },
  { value: 'allowed', label: 'Allowed' },
  { value: 'restricted', label: 'Allowed with restrictions' },
  { value: 'not_allowed', label: 'Not allowed' },
];

const CATEGORIES = [
  { value: 'fast', label: 'Fast: quick, everyday questions' },
  { value: 'reasoning', label: 'Reasoning: deeper analysis and strategy' },
  { value: 'creative', label: 'Creative: ideas, campaigns and copy' },
];

/** What a model does, as the form offers it. Audio models are stored as modality 'audio' with a task. */
type Kind = 'text' | 'image' | 'transcription' | 'speech' | 'video';
const fits = (c: ConnectionInfo, kind: Kind) => ({ text: c.chat, image: c.images, transcription: c.stt, speech: c.tts, video: c.video })[kind];

/** Adds a model to the registry, or edits one. `model` absent means a new one. */
export function ModelForm({ model, connections }: { model?: ModelInfo; connections: ConnectionInfo[] }) {
  const [state, action] = useActionState<ActionState, FormData>(saveModelAction, {});
  const [modality, setModality] = useState<Kind>(model?.modality === 'image' || model?.modality === 'video' ? model.modality : model?.modality === 'audio' && model.task ? model.task : 'text');
  const modalitySelect = useRef<HTMLSelectElement>(null);
  const image = modality === 'image';
  const video = modality === 'video';
  const audio = modality === 'transcription' || modality === 'speech';
  const chat = modality === 'text';
  const serves = (c: ConnectionInfo) => fits(c, modality);
  const [provider, setProvider] = useState(model?.provider ?? connections.find((c) => c.ready && c.chat)?.id ?? connections[0]?.id ?? '');
  const e = state.errors ?? {};
  const p = model ? `m-${model.id.slice(0, 8)}` : 'm-new';
  const conn = connections.find((c) => c.id === provider);
  return (
    <form
      action={action}
      className="form"
      noValidate
      // React resets the form after each submission. The fields below follow `modality`, so the select is put back to match it.
      onReset={() => requestAnimationFrame(() => modalitySelect.current && (modalitySelect.current.value = modality))}
    >
      <Result state={state} />
      {model && <input type="hidden" name="id" value={model.id} />}
      <input type="hidden" name="modality" value={modality} />
      <Field label="What it makes" htmlFor={`${p}-modality`} error={e.modality}>
        <select
          ref={modalitySelect}
          id={`${p}-modality`}
          className="select"
          value={modality}
          onChange={(ev) => {
            const next = ev.target.value as Kind;
            setModality(next);
            if (!connections.find((c) => c.id === provider && fits(c, next))) setProvider(connections.find((c) => fits(c, next) && c.ready)?.id ?? connections.find((c) => fits(c, next))?.id ?? '');
          }}
        >
          <option value="text">Text replies (chat, and reading images if it can)</option>
          <option value="image">Images (making or editing them)</option>
          <option value="transcription">Speech to text (transcription)</option>
          <option value="speech">Text to speech (spoken audio)</option>
          <option value="video">Video (making short clips)</option>
        </select>
      </Field>
      <div className="field-row">
        <Field
          label="Primary provider"
          htmlFor={`${p}-provider`}
          error={e.provider}
          hint={conn && !conn.ready ? `This provider is ${providerState(conn)}: the model is unavailable unless another deployment can serve it.` : 'More deployments can be added under Providers.'}
        >
          <select id={`${p}-provider`} name="provider" className="select" value={provider} onChange={(ev) => setProvider(ev.target.value)}>
            {connections
              .filter(serves)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                  {suffix(c)}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Model ID on the provider" htmlFor={`${p}-mid`} error={e.model_id} hint="Exactly as the model server names it.">
          <input id={`${p}-mid`} name="model_id" className="input mono" defaultValue={model?.model_id} maxLength={200} required />
        </Field>
      </div>
      <div className="field-row">
        <Field label="Display name" htmlFor={`${p}-name`} error={e.display_name} hint={chat ? 'What people see in the model menu.' : 'Shown in the API’s model list and in usage.'}>
          <input id={`${p}-name`} name="display_name" className="input" defaultValue={model?.display_name} maxLength={60} required />
        </Field>
        <Field label="API model ID" htmlFor={`${p}-slug`} optional error={e.slug} hint="What developers pass as “model” in DAZUVO’s API. Left empty, it’s made from the display name.">
          <input id={`${p}-slug`} name="slug" className="input mono" defaultValue={model?.slug} maxLength={63} placeholder="dazuvo-fast-1" />
        </Field>
      </div>
      {modality === 'speech' && (
        <Field label="Voices" htmlFor={`${p}-voices`} error={e.voices} hint="The model server’s voice IDs, separated by commas. The first is the default.">
          <input id={`${p}-voices`} name="voices" className="input mono" defaultValue={model?.voices.join(', ')} maxLength={2000} placeholder="alloy, verse" />
        </Field>
      )}
      {chat && (
        <div className="field-row">
          <Field label="Category" htmlFor={`${p}-cat`} error={e.category}>
            <select id={`${p}-cat`} name="category" className="select" defaultValue={model?.category ?? 'fast'}>
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}
      {image && (
        <>
          <div className="field-row">
            <Field label="Sizes it makes" htmlFor={`${p}-sizes`} optional error={e.sizes} hint="WIDTHxHEIGHT, separated by commas. The first is the default. Left empty, any size is passed to the server.">
              <input id={`${p}-sizes`} name="sizes" className="input mono" defaultValue={model?.sizes.join(', ')} maxLength={200} placeholder="1024x1024, 768x1344" />
            </Field>
            <Field label="Most images per request" htmlFor={`${p}-maximg`} error={e.max_images} hint="1 to 4.">
              <input id={`${p}-maximg`} name="max_images" className="input" inputMode="numeric" defaultValue={model?.maxImages ?? 1} />
            </Field>
          </div>
          <label className="check">
            <input type="checkbox" name="generate" defaultChecked={model ? model.generate : true} />
            <span>Makes images from a prompt (POST /v1/images/generations).</span>
          </label>
          <label className="check">
            <input type="checkbox" name="edit" defaultChecked={model?.edit} />
            <span>Edits images, with an optional mask (POST /v1/images/edits). Only tick this if the server really accepts edits.</span>
          </label>
          {e.generate && <p className="field__error">{e.generate}</p>}
        </>
      )}
      {video && (
        <>
          <div className="field-row">
            <Field label="Clip lengths (seconds)" htmlFor={`${p}-durations`} optional error={e.durations} hint="Whole seconds, separated by commas. The first is the default. Left empty, the length is left to the server.">
              <input id={`${p}-durations`} name="durations" className="input mono" defaultValue={model?.durations.join(', ')} maxLength={100} placeholder="4, 8" />
            </Field>
            <Field label="Sizes it makes" htmlFor={`${p}-vsizes`} optional error={e.sizes} hint="WIDTHxHEIGHT, separated by commas. The first is the default. Left empty, any size is passed to the server.">
              <input id={`${p}-vsizes`} name="sizes" className="input mono" defaultValue={model?.sizes.join(', ')} maxLength={200} placeholder="1280x720, 720x1280" />
            </Field>
          </div>
          <label className="check">
            <input type="checkbox" name="fromImage" defaultChecked={model?.fromImage} />
            <span>Can start from an image as the first frame. Only tick this if the server really accepts one.</span>
          </label>
          <p className="small muted">Clips are made in the background: POST /v1/videos/generations returns a job to check with GET /v1/jobs/{'{id}'}.</p>
        </>
      )}
      <Field label="Description" htmlFor={`${p}-desc`} optional error={e.description}>
        <input id={`${p}-desc`} name="description" className="input" defaultValue={model?.description} maxLength={300} />
      </Field>
      <Field label="Best for" htmlFor={`${p}-use`} optional error={e.intended_use}>
        <input id={`${p}-use`} name="intended_use" className="input" defaultValue={model?.intended_use} maxLength={200} placeholder={image ? 'Product shots and banners' : video ? 'Short product clips' : audio ? 'Call notes and voice-overs' : 'Quick questions and edits'} />
      </Field>
      <div className="field-row">
        {chat && (
          <Field label="Context window (tokens)" htmlFor={`${p}-ctx`} optional error={e.context_window}>
            <input id={`${p}-ctx`} name="context_window" className="input" inputMode="numeric" defaultValue={model?.context_window ?? ''} />
          </Field>
        )}
        <Field label="Display order" htmlFor={`${p}-sort`} error={e.sort}>
          <input id={`${p}-sort`} name="sort" className="input" inputMode="numeric" defaultValue={model?.sort ?? 0} />
        </Field>
      </div>
      <p className="small muted">
        Costs are worked out per provider: enter an external provider’s prices under <a href="/admin/ai/prices">Prices</a>, and a server’s hourly rate under Providers.
      </p>
      <div className="field-row">
        <Field label="Licence" htmlFor={`${p}-lic`} optional error={e.licence_name} hint="As published by the model’s authors.">
          <input id={`${p}-lic`} name="licence_name" className="input" defaultValue={model?.licence_name} maxLength={120} placeholder="Apache-2.0" />
        </Field>
        <Field label="Licence link" htmlFor={`${p}-licurl`} optional error={e.licence_url}>
          <input id={`${p}-licurl`} name="licence_url" type="url" className="input" defaultValue={model?.licence_url ?? ''} maxLength={500} placeholder="https://" />
        </Field>
      </div>
      <div className="field-row">
        <Field label="Commercial use" htmlFor={`${p}-com`} error={e.commercial_use} hint="Your reading of the licence. Review it before deploying the model.">
          <select id={`${p}-com`} name="commercial_use" className="select" defaultValue={model?.commercial_use ?? 'unknown'}>
            {COMMERCIAL.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Version" htmlFor={`${p}-ver`} optional error={e.version}>
          <input id={`${p}-ver`} name="version" className="input mono" defaultValue={model?.version} maxLength={60} />
        </Field>
      </div>
      <Field label="Routing" htmlFor={`${p}-strat`} error={e.routing_strategy} hint="Where this model’s requests may run when it has deployments on more than one kind of server.">
        <select id={`${p}-strat`} name="routing_strategy" className="select" defaultValue={model?.routing_strategy ?? ''}>
          <option value="">Platform default</option>
          {STRATEGIES.map((v) => (
            <option key={v} value={v}>
              {STRATEGY_LABEL[v]}
            </option>
          ))}
        </select>
      </Field>
      {chat && (
        <label className="check">
          <input type="checkbox" name="attachments" defaultChecked={model?.attachments} />
          <span>Reads attached files (images, PDFs, text). Only tick this if the model really accepts them.</span>
        </label>
      )}
      {chat && (
        <label className="check">
          <input type="checkbox" name="watchesVideo" defaultChecked={model?.watchesVideo} />
          <span>Watches video (POST /v1/videos/understandings, with the Video permission). Only tick this if the model really accepts video.</span>
        </label>
      )}
      {chat && conn?.supportsWebSearch && (
        <label className="check">
          <input type="checkbox" name="webSearch" defaultChecked={model?.webSearch} />
          <span>Researches the web (Research mode).</span>
        </label>
      )}
      <label className="check">
        <input type="checkbox" name="enabled" defaultChecked={model?.enabled ?? false} />
        <span>
          {image
            ? 'Switched on: API keys with the Images permission can use it.'
            : video
              ? 'Switched on: API keys with the Video permission can use it.'
              : audio
              ? 'Switched on: API keys with the Audio permission can use it.'
              : 'Switched on: people can choose it, and DAZUVO Auto can route to it.'}
        </span>
      </label>
      <div>
        <SubmitButton className="btn btn--secondary" pendingLabel="Saving…">
          {model ? 'Save model' : 'Add model'}
        </SubmitButton>
      </div>
    </form>
  );
}

function ModelSelect({ id, name, label, value, models, empty, error, hint }: { id: string; name: string; label: string; value: string | null; models: ModelInfo[]; empty: string; error?: string; hint?: string }) {
  return (
    <Field label={label} htmlFor={id} error={error} hint={hint}>
      <select id={id} name={name} className="select" defaultValue={value ?? ''}>
        <option value="">{empty}</option>
        {models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.display_name}
            {m.enabled ? '' : ' (switched off)'}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function RoutingForm({ routing, models }: { routing: RoutingInfo; models: ModelInfo[] }) {
  const [state, action] = useActionState<ActionState, FormData>(saveRoutingAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="form" noValidate>
      <Result state={state} />
      <label className="check">
        <input type="checkbox" name="auto_enabled" defaultChecked={routing.auto_enabled} />
        <span>Offer DAZUVO Auto, which picks a model for each message by what it asks.</span>
      </label>
      <ModelSelect
        id="r-default"
        name="default_model"
        label="Default for new conversations"
        value={routing.default_model}
        models={models}
        empty="DAZUVO Auto"
        error={e.default_model}
        hint="People who haven’t chosen a model start here. A model that’s switched off is skipped."
      />
      <p className="eyebrow">DAZUVO Auto routes</p>
      <div className="field-row">
        <ModelSelect id="r-fast" name="route_fast" label="Fast requests" value={routing.route_fast} models={models} empty="Any Fast model" error={e.route_fast} />
        <ModelSelect id="r-reason" name="route_reasoning" label="Reasoning requests" value={routing.route_reasoning} models={models} empty="Any Reasoning model" error={e.route_reasoning} />
      </div>
      <div className="field-row">
        <ModelSelect id="r-creative" name="route_creative" label="Creative requests" value={routing.route_creative} models={models} empty="Any Creative model" error={e.route_creative} />
        <Field label="Long message threshold (characters)" htmlFor="r-long" error={e.long_prompt_chars} hint="Messages at least this long count as Reasoning.">
          <input id="r-long" name="long_prompt_chars" className="input" inputMode="numeric" defaultValue={routing.long_prompt_chars} />
        </Field>
      </div>
      <Field label="Reasoning keywords" htmlFor="r-rk" optional error={e.reasoning_keywords} hint="A message with any of these words counts as Reasoning. Separate with commas.">
        <textarea id="r-rk" name="reasoning_keywords" className="textarea" rows={2} defaultValue={routing.reasoning_keywords.join(', ')} />
      </Field>
      <Field label="Creative keywords" htmlFor="r-ck" optional error={e.creative_keywords} hint="Checked first: a message with any of these words counts as Creative.">
        <textarea id="r-ck" name="creative_keywords" className="textarea" rows={2} defaultValue={routing.creative_keywords.join(', ')} />
      </Field>
      <p className="small muted">When the assigned model is unavailable, Auto uses another available model and the reply is marked “fallback”. A model someone chose themselves is never swapped.</p>
      <p className="eyebrow">Hybrid routing</p>
      <Field label="Where requests run" htmlFor="r-strategy" error={e.routing_strategy} hint="Applies to every model that doesn’t set its own. External providers are only used once approved.">
        <select id="r-strategy" name="routing_strategy" className="select" defaultValue={routing.routing_strategy}>
          {STRATEGIES.map((v) => (
            <option key={v} value={v}>
              {STRATEGY_LABEL[v]}
            </option>
          ))}
        </select>
      </Field>
      <label className="check">
        <input type="checkbox" name="deployment_failover" defaultChecked={routing.deployment_failover} />
        <span>If a deployment fails before it starts replying, try the same model’s next deployment. The request log records every failover.</span>
      </label>
      <div>
        <SubmitButton className="btn btn--secondary" pendingLabel="Saving…">
          Save routing
        </SubmitButton>
      </div>
    </form>
  );
}

export function VoiceForm({ voice, connections }: { voice: VoiceInfo; connections: ConnectionInfo[] }) {
  const [state, action] = useActionState<ActionState, FormData>(saveVoiceAction, {});
  const e = state.errors ?? {};
  const options = (kind: 'stt' | 'tts') =>
    connections
      .filter((c) => c[kind])
      .map((c) => (
        <option key={c.id} value={c.id}>
          {c.label}
          {suffix(c)}
        </option>
      ));
  return (
    <form action={action} className="form" noValidate>
      <Result state={state} />
      <label className="check">
        <input type="checkbox" name="dictation_enabled" defaultChecked={voice.dictation_enabled} />
        <span>Dictation: people can speak a message and review the text before sending.</span>
      </label>
      <div className="field-row">
        <Field label="Speech-to-text connection" htmlFor="v-stt-p" error={e.stt_provider}>
          <select id="v-stt-p" name="stt_provider" className="select" defaultValue={voice.stt_provider}>
            {options('stt')}
          </select>
        </Field>
        <Field label="Speech-to-text model" htmlFor="v-stt-m" error={e.stt_model}>
          <input id="v-stt-m" name="stt_model" className="input mono" defaultValue={voice.stt_model} maxLength={200} />
        </Field>
      </div>
      <label className="check">
        <input type="checkbox" name="voice_mode_enabled" defaultChecked={voice.voice_mode_enabled} />
        <span>Voice mode: spoken back-and-forth, with replies read aloud. Needs dictation and text-to-speech.</span>
      </label>
      {e.voice_mode_enabled && <p className="field__error">{e.voice_mode_enabled}</p>}
      <div className="field-row">
        <Field label="Text-to-speech connection" htmlFor="v-tts-p" error={e.tts_provider}>
          <select id="v-tts-p" name="tts_provider" className="select" defaultValue={voice.tts_provider}>
            {options('tts')}
          </select>
        </Field>
        <Field label="Text-to-speech model" htmlFor="v-tts-m" error={e.tts_model}>
          <input id="v-tts-m" name="tts_model" className="input mono" defaultValue={voice.tts_model} maxLength={200} />
        </Field>
      </div>
      <Field label="Voices" htmlFor="v-voices" optional error={e.tts_voices} hint="The provider’s voice IDs people can choose from, separated by commas. The first is the default.">
        <input id="v-voices" name="tts_voices" className="input mono" defaultValue={voice.tts_voices.join(', ')} />
      </Field>
      <p className="small muted">Recordings are sent for transcription and discarded; they aren’t stored. Voice mode is turn-based: DAZUVO listens, then replies.</p>
      <div>
        <SubmitButton className="btn btn--secondary" pendingLabel="Saving…">
          Save voice settings
        </SubmitButton>
      </div>
    </form>
  );
}

/** Live check of a connection: lists the models the server reports, and a vLLM server's load. */
export function CheckConnection({ id, label }: { id: string; label: string }) {
  const [result, setResult] = useState<ConnectionCheck | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="conn-check">
      <div>
        <button type="button" className="btn btn--secondary btn--sm" disabled={pending} onClick={() => start(async () => setResult(await checkConnectionAction(id)))} aria-label={`Check ${label}`}>
          {pending ? 'Checking…' : 'Check now'}
        </button>
      </div>
      {result?.ok && result.missing?.length ? (
        <p className="small field__error" role="alert">
          {`It doesn’t serve ${result.missing.length === 1 ? 'this model ID' : 'these model IDs'} registered for it: ${result.missing.join(', ')}. Requests for ${result.missing.length === 1 ? 'it' : 'them'} fail. Change the model ID in Models (or the deployment) to one this provider serves.`}
        </p>
      ) : null}
      {result && (
        <p className={`small ${result.ok ? 'muted' : 'field__error'}`} role="status">
          {result.ok
            ? [
                result.models === null
                  ? `Connected in ${result.latencyMs} ms.`
                  : result.models.length
                    ? `Connected in ${result.latencyMs} ms. Serves: ${result.models.join(', ')}.`
                    : `Connected in ${result.latencyMs} ms. It reported no models.`,
                result.load ? `Load: ${loadText(result.load)}.` : '',
                result.loadProblem ?? '',
              ]
                .filter(Boolean)
                .join(' ')
            : result.message}
        </p>
      )}
    </div>
  );
}

export type ServerInfo = {
  hosting: string;
  gpuType: string;
  gpuCount: number | null;
  region: string;
  maxConcurrency: number | null;
  hourlyCostUsd: number | null;
  notes: string;
};

export type ProviderInfo = ConnectionInfo & {
  base_url: string | null;
  secret_env: string | null;
  timeout_ms: number;
  start_timeout_ms: number;
  adapter: 'openai_compatible' | 'vllm' | 'runpod_serverless';
  data_handling: string;
  server: ServerInfo | null;
};

/** Server software and the two time limits. */
function TimingFields({ p, provider, e, selfHosted }: { p: string; provider?: ProviderInfo; e: Record<string, string>; selfHosted: boolean }) {
  return (
    <>
      {selfHosted ? (
        <Field
          label="Server software"
          htmlFor={`${p}-adapter`}
          error={e.adapter}
          hint="With vLLM or RunPod Serverless, DAZUVO also reads the server’s health and load and routes around a busy one. A RunPod Serverless address looks like https://api.runpod.ai/v2/<endpoint ID>/openai/v1."
        >
          <select id={`${p}-adapter`} name="adapter" className="select" defaultValue={provider?.adapter ?? 'openai_compatible'}>
            <option value="vllm">vLLM (including a RunPod Pod)</option>
            {!provider?.builtin && <option value="runpod_serverless">RunPod Serverless (vLLM worker)</option>}
            <option value="openai_compatible">Another server with the OpenAI-style API</option>
          </select>
        </Field>
      ) : (
        <input type="hidden" name="adapter" value="openai_compatible" />
      )}
      <div className="field-row">
        <Field label="Request time limit (seconds)" htmlFor={`${p}-timeout`} error={e.timeout_s} hint="How long DAZUVO waits without hearing from the server. A reply that keeps arriving isn’t cut off.">
          <input id={`${p}-timeout`} name="timeout_s" className="input" inputMode="numeric" defaultValue={Math.round((provider?.timeout_ms ?? 60_000) / 1000)} />
        </Field>
        <Field label="Start time limit (seconds)" htmlFor={`${p}-start`} error={e.start_timeout_s} hint="If the model hasn’t started (text, or the reasoning a thinking model streams first), the request moves to the model’s next deployment. The last deployment left is waited for.">
          <input id={`${p}-start`} name="start_timeout_s" className="input" inputMode="numeric" defaultValue={Math.round((provider?.start_timeout_ms ?? 20_000) / 1000)} />
        </Field>
      </div>
    </>
  );
}

/** What an administrator knows about the machine behind a self-hosted provider. Entered, never measured. */
function ServerFields({ p, server, e }: { p: string; server: ServerInfo | null | undefined; e: Record<string, string> }) {
  return (
    <fieldset className="fieldset">
      <legend className="eyebrow">Server</legend>
      <div className="field-row">
        <Field label="Hosting" htmlFor={`${p}-hosting`} optional error={e.hosting} hint="Where the GPU is rented.">
          <input id={`${p}-hosting`} name="hosting" className="input" maxLength={80} defaultValue={server?.hosting} />
        </Field>
        <Field label="Region" htmlFor={`${p}-region`} optional error={e.region}>
          <input id={`${p}-region`} name="region" className="input" maxLength={80} defaultValue={server?.region} />
        </Field>
      </div>
      <div className="field-row">
        <Field label="GPU" htmlFor={`${p}-gpu`} optional error={e.gpu_type}>
          <input id={`${p}-gpu`} name="gpu_type" className="input" maxLength={80} defaultValue={server?.gpuType} />
        </Field>
        <Field label="Number of GPUs" htmlFor={`${p}-gpus`} optional error={e.gpu_count}>
          <input id={`${p}-gpus`} name="gpu_count" className="input" inputMode="numeric" defaultValue={server?.gpuCount ?? ''} />
        </Field>
      </div>
      <div className="field-row">
        <Field label="Most requests at once" htmlFor={`${p}-conc`} optional error={e.max_concurrency} hint="DAZUVO sends no more than this; extra requests go to another deployment. Empty for no limit.">
          <input id={`${p}-conc`} name="max_concurrency" className="input" inputMode="numeric" defaultValue={server?.maxConcurrency ?? ''} />
        </Field>
        <Field label="Rental cost (US$ per hour)" htmlFor={`${p}-cost`} optional error={e.hourly_cost_usd} hint="As your hosting bills it. Used for cost estimates later; DAZUVO doesn’t measure it.">
          <input id={`${p}-cost`} name="hourly_cost_usd" className="input" inputMode="decimal" defaultValue={server?.hourlyCostUsd ?? ''} />
        </Field>
      </div>
      <Field label="Notes" htmlFor={`${p}-notes`} optional error={e.notes}>
        <textarea id={`${p}-notes`} name="notes" className="textarea" rows={2} maxLength={500} defaultValue={server?.notes} />
      </Field>
    </fieldset>
  );
}

/** Registers a provider, or edits one. Built-in providers keep their address and key, which are environment variables. */
export function ProviderForm({ provider }: { provider?: ProviderInfo }) {
  const [state, action] = useActionState<ActionState, FormData>(saveProviderAction, {});
  const [pending, start] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const initialKind = provider?.kind === 'external' ? 'external' : 'self_hosted';
  const [kind, setKind] = useState<'self_hosted' | 'external'>(initialKind);
  const e = state.errors ?? {};
  const p = provider ? `p-${provider.id}` : 'p-new';

  // Submitted by hand rather than through the form's action, so a refused save keeps everything as typed.
  // A new provider's form is cleared once it has been added.
  const submit = (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const fd = new FormData(ev.currentTarget);
    start(() => action(fd));
  };
  useEffect(() => {
    if (state.ok && !provider) {
      form.current?.reset();
      setKind('self_hosted');
    }
  }, [state, provider]);

  const button = (label: string) => (
    <div>
      <button type="submit" className="btn btn--secondary" disabled={pending} aria-busy={pending || undefined}>
        {pending ? 'Saving…' : label}
      </button>
    </div>
  );

  if (provider?.builtin) {
    return (
      <form ref={form} onSubmit={submit} className="form" noValidate>
        <Result state={state} />
        <input type="hidden" name="id" value={provider.id} />
        <input type="hidden" name="builtin" value="true" />
        <p className="small muted">Built in. Its address and key are the DAZUVO_AI_BASE_URL and DAZUVO_AI_API_KEY environment variables.</p>
        <TimingFields p={p} provider={provider} e={e} selfHosted />
        <ServerFields p={p} server={provider.server} e={e} />
        <label className="check">
          <input type="checkbox" name="enabled" defaultChecked={provider.enabled} />
          <span>Switched on: models can be served from it.</span>
        </label>
        {button('Save provider')}
      </form>
    );
  }
  return (
    <form ref={form} onSubmit={submit} className="form" noValidate>
      <Result state={state} />
      <input type="hidden" name="isNew" value={provider ? 'false' : 'true'} />
      {provider && <input type="hidden" name="id" value={provider.id} />}
      <div className="field-row">
        <Field label="Name" htmlFor={`${p}-label`} error={e.label}>
          <input id={`${p}-label`} name="label" className="input" defaultValue={provider?.label} maxLength={60} required placeholder="GPU server, Frankfurt" />
        </Field>
        {!provider && (
          <Field label="ID" htmlFor={`${p}-id`} error={e.id} hint="Recorded with every request it serves. Can’t be changed later.">
            <input id={`${p}-id`} name="id" className="input mono" maxLength={40} required placeholder="gpu-fra-1" />
          </Field>
        )}
      </div>
      <Field label="Runs on" htmlFor={`${p}-kind`} error={e.kind}>
        <select id={`${p}-kind`} name="kind" className="select" defaultValue={initialKind} onChange={(ev) => setKind(ev.target.value === 'external' ? 'external' : 'self_hosted')}>
          <option value="self_hosted">DAZUVO’s own server (self-hosted, for example vLLM on a rented GPU)</option>
          <option value="external">An external provider</option>
        </select>
      </Field>
      <div className="field-row">
        <Field label="API address" htmlFor={`${p}-url`} error={e.base_url} hint="The OpenAI-style API root: ending in /v1 for vLLM (on a RunPod Pod, https://<pod ID>-8000.proxy.runpod.net/v1), or https://api.runpod.ai/v2/<endpoint ID>/openai/v1 for RunPod Serverless. https:// outside development.">
          <input id={`${p}-url`} name="base_url" className="input mono" defaultValue={provider?.base_url ?? ''} maxLength={500} required placeholder="https://gpu-fra-1.example.com/v1" />
        </Field>
        <Field label="Key variable" htmlFor={`${p}-env`} optional error={e.secret_env} hint="The name of the server environment variable that holds its key. The key itself never goes here.">
          <input id={`${p}-env`} name="secret_env" className="input mono" defaultValue={provider?.secret_env ?? ''} maxLength={80} placeholder="DAZUVO_PROVIDER_KEY_GPU_FRA_1" />
        </Field>
      </div>
      <TimingFields p={p} provider={provider} e={e} selfHosted={kind === 'self_hosted'} />
      {kind === 'self_hosted' && <ServerFields p={p} server={provider?.server} e={e} />}
      <Field label="Data handling" htmlFor={`${p}-data`} optional={kind !== 'external'} error={e.data_handling} hint="Where it runs, what it keeps and for how long. Required before approving an external provider.">
        <textarea id={`${p}-data`} name="data_handling" className="textarea" rows={2} maxLength={500} defaultValue={provider?.data_handling} />
      </Field>
      <label className="check">
        <input type="checkbox" name="enabled" defaultChecked={provider?.enabled ?? true} />
        <span>Switched on: models can be served from it.</span>
      </label>
      {kind === 'external' && (
        <label className="check">
          <input type="checkbox" name="authorised" defaultChecked={provider?.authorised ?? false} />
          <span>Approved: I’ve reviewed this provider’s terms and data handling, and DAZUVO may send people’s requests to it.</span>
        </label>
      )}
      {button(provider ? 'Save provider' : 'Add provider')}
    </form>
  );
}

/** Adds another deployment of a model: the same model, served by another provider. */
export function RouteForm({ models, providers }: { models: { id: string; display_name: string }[]; providers: ConnectionInfo[] }) {
  const [state, action] = useActionState<ActionState, FormData>(addRouteAction, {});
  const e = state.errors ?? {};
  const t = state.ok ? undefined : state.values;
  return (
    <form action={action} className="form" noValidate>
      <Result state={state} />
      <div className="field-row">
        <Field label="Model" htmlFor="d-model" error={e.model_id}>
          <select id="d-model" name="model_id" className="select" defaultValue={t?.model_id}>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.display_name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Provider" htmlFor="d-provider" error={e.provider}>
          <select id="d-provider" name="provider" className="select" defaultValue={t?.provider}>
            {providers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
                {suffix(c)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="field-row">
        <Field label="Model ID on that provider" htmlFor="d-mid" error={e.provider_model_id} hint="Exactly as that provider names it.">
          <input id="d-mid" name="provider_model_id" className="input mono" defaultValue={t?.provider_model_id} maxLength={200} required />
        </Field>
        <Field label="Priority" htmlFor="d-priority" error={e.priority} hint="Lower is tried first among servers of the same kind. The primary deployment is 0.">
          <input id="d-priority" name="priority" className="input" inputMode="numeric" defaultValue={t?.priority ?? 10} />
        </Field>
      </div>
      <div>
        <SubmitButton className="btn btn--secondary" pendingLabel="Adding…">
          Add deployment
        </SubmitButton>
      </div>
    </form>
  );
}
