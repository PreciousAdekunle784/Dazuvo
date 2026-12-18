'use client';

import { useActionState, useState, useTransition } from 'react';
import { Field, SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import type { ActionState } from '@/lib/validation';
import { checkConnectionAction, saveModelAction, saveRoutingAction, saveVoiceAction, type ConnectionCheck } from './aiActions';

export type ConnectionInfo = { id: string; label: string; configured: boolean; supportsWebSearch: boolean; chat: boolean; stt: boolean; tts: boolean; canList: boolean };
export type ModelInfo = {
  id: string;
  provider: string;
  model_id: string;
  slug: string;
  display_name: string;
  description: string;
  intended_use: string;
  category: string;
  attachments: boolean;
  webSearch: boolean;
  context_window: number | null;
  input_cost_per_mtok: number | null;
  output_cost_per_mtok: number | null;
  enabled: boolean;
  sort: number;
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

const CATEGORIES = [
  { value: 'fast', label: 'Fast: quick, everyday questions' },
  { value: 'reasoning', label: 'Reasoning: deeper analysis and strategy' },
  { value: 'creative', label: 'Creative: ideas, campaigns and copy' },
];

/** Adds a model to the registry, or edits one. `model` absent means a new one. */
export function ModelForm({ model, connections }: { model?: ModelInfo; connections: ConnectionInfo[] }) {
  const [state, action] = useActionState<ActionState, FormData>(saveModelAction, {});
  const [provider, setProvider] = useState(model?.provider ?? connections.find((c) => c.configured && c.chat)?.id ?? connections[0]?.id ?? '');
  const e = state.errors ?? {};
  const p = model ? `m-${model.id.slice(0, 8)}` : 'm-new';
  const conn = connections.find((c) => c.id === provider);
  return (
    <form action={action} className="form" noValidate>
      <Result state={state} />
      {model && <input type="hidden" name="id" value={model.id} />}
      <div className="field-row">
        <Field label="Connection" htmlFor={`${p}-provider`} error={e.provider} hint={conn && !conn.configured ? 'Not configured on the server yet: the model will show as unavailable.' : undefined}>
          <select id={`${p}-provider`} name="provider" className="select" value={provider} onChange={(ev) => setProvider(ev.target.value)}>
            {connections
              .filter((c) => c.chat)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                  {c.configured ? '' : ' (not configured)'}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Model ID on the provider" htmlFor={`${p}-mid`} error={e.model_id} hint="Exactly as the model server names it.">
          <input id={`${p}-mid`} name="model_id" className="input mono" defaultValue={model?.model_id} maxLength={200} required />
        </Field>
      </div>
      <div className="field-row">
        <Field label="Display name" htmlFor={`${p}-name`} error={e.display_name} hint="What people see in the model menu.">
          <input id={`${p}-name`} name="display_name" className="input" defaultValue={model?.display_name} maxLength={60} required />
        </Field>
        <Field label="API model ID" htmlFor={`${p}-slug`} optional error={e.slug} hint="What developers pass as “model” in DAZUVO’s API. Left empty, it’s made from the display name.">
          <input id={`${p}-slug`} name="slug" className="input mono" defaultValue={model?.slug} maxLength={63} placeholder="dazuvo-fast-1" />
        </Field>
      </div>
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
      <Field label="Description" htmlFor={`${p}-desc`} optional error={e.description}>
        <input id={`${p}-desc`} name="description" className="input" defaultValue={model?.description} maxLength={300} />
      </Field>
      <Field label="Best for" htmlFor={`${p}-use`} optional error={e.intended_use}>
        <input id={`${p}-use`} name="intended_use" className="input" defaultValue={model?.intended_use} maxLength={200} placeholder="Quick questions and edits" />
      </Field>
      <div className="field-row">
        <Field label="Context window (tokens)" htmlFor={`${p}-ctx`} optional error={e.context_window}>
          <input id={`${p}-ctx`} name="context_window" className="input" inputMode="numeric" defaultValue={model?.context_window ?? ''} />
        </Field>
        <Field label="Display order" htmlFor={`${p}-sort`} error={e.sort}>
          <input id={`${p}-sort`} name="sort" className="input" inputMode="numeric" defaultValue={model?.sort ?? 0} />
        </Field>
      </div>
      <div className="field-row">
        <Field label="Input cost per million tokens" htmlFor={`${p}-in`} optional error={e.input_cost_per_mtok} hint="For estimated cost in usage. Same currency for every model.">
          <input id={`${p}-in`} name="input_cost_per_mtok" className="input" inputMode="decimal" defaultValue={model?.input_cost_per_mtok ?? ''} />
        </Field>
        <Field label="Output cost per million tokens" htmlFor={`${p}-out`} optional error={e.output_cost_per_mtok}>
          <input id={`${p}-out`} name="output_cost_per_mtok" className="input" inputMode="decimal" defaultValue={model?.output_cost_per_mtok ?? ''} />
        </Field>
      </div>
      <label className="check">
        <input type="checkbox" name="attachments" defaultChecked={model?.attachments} />
        <span>Reads attached files (images, PDFs, text). Only tick this if the model really accepts them.</span>
      </label>
      {conn?.supportsWebSearch && (
        <label className="check">
          <input type="checkbox" name="webSearch" defaultChecked={model?.webSearch} />
          <span>Researches the web (Research mode).</span>
        </label>
      )}
      <label className="check">
        <input type="checkbox" name="enabled" defaultChecked={model?.enabled ?? false} />
        <span>Switched on: people can choose it, and DAZUVO Auto can route to it.</span>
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
          {c.configured ? '' : ' (not configured)'}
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

/** Live check of a connection: lists the models the server reports. */
export function CheckConnection({ id, label }: { id: string; label: string }) {
  const [result, setResult] = useState<ConnectionCheck | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div>
        <button type="button" className="btn btn--secondary btn--sm" disabled={pending} onClick={() => start(async () => setResult(await checkConnectionAction(id)))} aria-label={`Check ${label}`}>
          {pending ? 'Checking…' : 'Check connection'}
        </button>
      </div>
      {result && (
        <p className={`small ${result.ok ? 'muted' : 'field__error'}`} role="status">
          {result.ok ? (result.models.length ? `Connected. Serves: ${result.models.join(', ')}` : 'Connected. It reported no models.') : result.message}
        </p>
      )}
    </div>
  );
}
