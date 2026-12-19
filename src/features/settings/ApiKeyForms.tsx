'use client';

import { useActionState, useState } from 'react';
import { Field, SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { createApiKeyAction, revokeApiKeyAction, rotateApiKeyAction, type KeyActionState } from './apiKeyActions';

export type KeyModel = { id: string; name: string; slug: string };

export type KeyRow = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  models: string[];
  created: string;
  lastUsed: string | null;
  expires: string | null;
  status: 'active' | 'expiring' | 'expired' | 'revoked';
  rateLimit: number;
  quota: number | null;
  usedThisMonth: number;
};

const SCOPE_LABEL: Record<string, string> = {
  'models:read': 'List models',
  chat: 'Chat completions',
  business_context: 'Business Brain',
  images: 'Images',
  audio: 'Audio',
  video: 'Video',
  jobs: 'Jobs',
};

/** Shows a just-made key once, with a copy button. */
function SecretPanel({ state }: { state: KeyActionState }) {
  const [copied, setCopied] = useState(false);
  if (!state.secret) return null;
  return (
    <div className="stack key__secret" data-testid="new-key">
      <div className="row">
        <input
          className="input mono"
          readOnly
          value={state.secret}
          aria-label={`New API key for ${state.keyName}`}
          onFocus={(e) => e.currentTarget.select()}
          style={{ flex: 1, minWidth: 0 }}
        />
        <button
          type="button"
          className="btn btn--secondary"
          onClick={async () => {
            await navigator.clipboard.writeText(state.secret!).catch(() => {});
            setCopied(true);
          }}
        >
          {copied ? 'Copied' : 'Copy key'}
        </button>
      </div>
      <p className="muted small">Store it somewhere safe, like a secrets manager. DAZUVO keeps only a fingerprint of the key, so it can’t be shown again.</p>
    </div>
  );
}

export function CreateApiKeyForm({ models }: { models: KeyModel[] }) {
  const [state, action] = useActionState<KeyActionState, FormData>(createApiKeyAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="form" noValidate>
      {state.message && <Notice tone={state.ok ? 'success' : 'error'}>{state.message}</Notice>}
      <SecretPanel state={state} />
      <Field label="Name" htmlFor="k-name" error={e.name} hint="Say where it’s used, like “Support bot (production)”.">
        <input id="k-name" name="name" className="input" maxLength={60} required defaultValue={state.ok ? '' : (state.values?.name ?? '')} aria-invalid={e.name ? true : undefined} />
      </Field>
      <fieldset className="fieldset" aria-describedby={e.scopes ? 'k-scopes-error' : undefined}>
        <legend className="field__label">Permissions</legend>
        <label className="check">
          <input type="checkbox" name="scopes" value="models:read" defaultChecked />
          <span>List models (GET /v1/models)</span>
        </label>
        <label className="check">
          <input type="checkbox" name="scopes" value="chat" defaultChecked />
          <span>Chat completions (POST /v1/chat/completions)</span>
        </label>
        <label className="check">
          <input type="checkbox" name="scopes" value="business_context" />
          <span>
            Business Brain: chat requests that ask for it get this workspace’s business details, brand, audience and notes added to the prompt. Whoever holds the key can then get replies based on them.
          </span>
        </label>
        <label className="check">
          <input type="checkbox" name="scopes" value="images" />
          <span>Images: make and edit images (POST /v1/images/generations and /v1/images/edits), and fetch or delete the images this workspace’s keys made.</span>
        </label>
        <label className="check">
          <input type="checkbox" name="scopes" value="audio" />
          <span>Audio: turn speech into text and text into speech (POST /v1/audio/transcriptions and /v1/audio/speech), and upload, fetch or delete this workspace’s audio files.</span>
        </label>
        <label className="check">
          <input type="checkbox" name="scopes" value="video" />
          <span>
            Video: make short clips and ask questions about videos (POST /v1/videos/generations and /v1/videos/understandings), follow or cancel those jobs, and upload, fetch or delete this workspace’s video files.
          </span>
        </label>
        <label className="check">
          <input type="checkbox" name="scopes" value="jobs" />
          <span>Jobs: check on or cancel this workspace’s background jobs (GET /v1/jobs/{'{id}'}) without being able to start new ones.</span>
        </label>
        {e.scopes && (
          <p className="field__error" id="k-scopes-error">
            {e.scopes}
          </p>
        )}
      </fieldset>
      {models.length > 0 && (
        <fieldset className="fieldset">
          <legend className="field__label">Models</legend>
          <p className="muted small">Leave all unticked to allow every model that’s switched on, including ones added later.</p>
          {models.map((m) => (
            <label className="check" key={m.id}>
              <input type="checkbox" name="models" value={m.id} />
              <span>
                {m.name} <span className="mono muted">{m.slug}</span>
              </span>
            </label>
          ))}
          {e.models && <p className="field__error">{e.models}</p>}
        </fieldset>
      )}
      <div className="field-row">
        <Field label="Expires" htmlFor="k-expiry">
          <select id="k-expiry" name="expiry" className="select" defaultValue="90">
            <option value="30">In 30 days</option>
            <option value="90">In 90 days</option>
            <option value="365">In a year</option>
            <option value="never">Never</option>
          </select>
        </Field>
        <Field label="Requests per minute" htmlFor="k-rate" error={e.rateLimit}>
          <input id="k-rate" name="rateLimit" type="number" className="input" min={1} max={600} defaultValue={60} required aria-invalid={e.rateLimit ? true : undefined} />
        </Field>
        <Field label="Monthly request limit" htmlFor="k-quota" optional error={e.quota}>
          <input id="k-quota" name="quota" type="number" className="input" min={1} placeholder="No limit" aria-invalid={e.quota ? true : undefined} />
        </Field>
      </div>
      <div>
        <SubmitButton pendingLabel="Creating…">Create key</SubmitButton>
      </div>
    </form>
  );
}

const STATUS: Record<KeyRow['status'], { label: string; tone: string }> = {
  active: { label: 'Active', tone: 'pill--active' },
  expiring: { label: 'Rotated', tone: 'pill--warn' },
  expired: { label: 'Expired', tone: 'pill--revoked' },
  revoked: { label: 'Revoked', tone: 'pill--revoked' },
};

function KeyItem({ k }: { k: KeyRow }) {
  const [state, rotate] = useActionState<KeyActionState, FormData>(rotateApiKeyAction, {});
  const live = k.status === 'active' || k.status === 'expiring';
  const s = STATUS[k.status];
  return (
    <li className="key" data-testid="api-key">
      <div className="key__details">
        <span className="ledger__title">{k.name}</span>
        <span className="ledger__meta mono">{k.prefix}</span>
        <span className="ledger__meta">
          {k.scopes.map((x) => SCOPE_LABEL[x] ?? x).join(' · ')}
          {k.models.length > 0 ? ` · Only ${k.models.join(', ')}` : ' · All enabled models'}
        </span>
        <span className="ledger__meta">
          Created {k.created} · {k.lastUsed ? `Last used ${k.lastUsed}` : 'Never used'}
          {k.expires && live ? ` · ${k.status === 'expiring' ? 'Stops working' : 'Expires'} ${k.expires}` : ''}
        </span>
        <span className="ledger__meta">
          {k.rateLimit} requests a minute · {k.usedThisMonth.toLocaleString('en')}
          {k.quota ? ` of ${k.quota.toLocaleString('en')}` : ''} requests this month
        </span>
      </div>
      <span className={`pill ${s.tone}`}>{s.label}</span>
      {state.message && <Notice tone={state.ok ? 'success' : 'error'}>{state.message}</Notice>}
      <SecretPanel state={state} />
      {live && (
        <div className="key__actions">
          {k.status === 'active' && (
            <form action={rotate}>
              <input type="hidden" name="id" value={k.id} />
              <SubmitButton className="btn btn--secondary btn--sm" pendingLabel="Rotating…">
                Rotate
              </SubmitButton>
            </form>
          )}
          <form action={revokeApiKeyAction}>
            <input type="hidden" name="id" value={k.id} />
            <ConfirmButton className="btn btn--danger btn--sm" message={`Revoke “${k.name}”? Anything using it stops working straight away.`}>
              Revoke
            </ConfirmButton>
          </form>
        </div>
      )}
    </li>
  );
}

export function ApiKeyList({ keys }: { keys: KeyRow[] }) {
  if (keys.length === 0) return <p className="muted">No keys yet. Create one below to call DAZUVO from your own code.</p>;
  return (
    <ul className="ledger keys" role="list">
      {keys.map((k) => (
        <KeyItem key={k.id} k={k} />
      ))}
    </ul>
  );
}
