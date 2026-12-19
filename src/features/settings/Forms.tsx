'use client';

import { useActionState, useEffect, useRef } from 'react';
import { Field, PasswordInput, SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import type { ActionState } from '@/lib/validation';
import { ROLES } from '@/lib/completeness';
import { AUTO, CATEGORY, type AiCatalog } from '@/lib/ai';
import { RESPONSE_LENGTHS, RESPONSE_STYLES, type ResponseLength, type ResponseStyle } from '@/lib/replyStyle';
import { useUnsaved } from '@/features/account/useUnsaved';
import { changeEmailAction, changePasswordAction, createWorkspaceAction, renameWorkspaceAction, saveAiPrefsAction, saveProfileAction } from './actions';

function Result({ state }: { state: ActionState }) {
  if (!state.message) return null;
  return <Notice tone={state.ok ? 'success' : 'error'}>{state.message}</Notice>;
}

export function ProfileForm({ initial }: { initial: { firstName: string; lastName: string; displayName: string; role: string; bio: string } }) {
  const [state, action] = useActionState<ActionState, FormData>(saveProfileAction, {});
  const form = useRef<HTMLFormElement>(null);
  const { dirty, saved } = useUnsaved(form);
  useEffect(() => {
    if (state.ok) saved();
  }, [state, saved]);
  const e = state.errors ?? {};
  return (
    <form ref={form} action={action} className="form" noValidate style={{ paddingTop: 20 }}>
      {state.message && !state.ok && <Notice tone="error">{state.message}</Notice>}
      <div className="field-row">
        <Field label="First name" htmlFor="p-first" error={e.firstName}>
          <input id="p-first" name="firstName" className="input" defaultValue={initial.firstName} maxLength={60} autoComplete="given-name" required aria-invalid={e.firstName ? true : undefined} />
        </Field>
        <Field label="Last name" htmlFor="p-last" optional error={e.lastName}>
          <input id="p-last" name="lastName" className="input" defaultValue={initial.lastName} maxLength={60} autoComplete="family-name" />
        </Field>
      </div>
      <div className="field-row">
        <Field label="Display name" htmlFor="p-display" optional error={e.displayName} hint="What DAZUVO calls you, and how teammates see you. Your first name if left empty.">
          <input id="p-display" name="displayName" className="input" defaultValue={initial.displayName} maxLength={60} autoComplete="nickname" />
        </Field>
        <Field label="Your role" htmlFor="p-role" optional error={e.role}>
          <input id="p-role" name="role" className="input" list="p-roles" defaultValue={initial.role} maxLength={120} autoComplete="organization-title" />
          <datalist id="p-roles">
            {ROLES.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </Field>
      </div>
      <Field label="Short bio" htmlFor="p-bio" optional error={e.bio} hint="Up to 280 characters. Teammates see it in the member list.">
        <textarea id="p-bio" name="bio" className="textarea" rows={3} maxLength={280} defaultValue={initial.bio} />
      </Field>
      <div className="set-actions" style={{ paddingTop: 0 }}>
        <SubmitButton className="btn btn--primary" pendingLabel="Saving…" disabled={!dirty}>
          Save profile
        </SubmitButton>
        <span className="save-state" data-state={dirty ? 'dirty' : state.ok ? 'saved' : undefined} role="status">
          {dirty ? 'Unsaved changes' : state.ok ? 'Saved' : ''}
        </span>
      </div>
    </form>
  );
}

export function EmailForm({ email }: { email: string }) {
  const [state, action] = useActionState<ActionState, FormData>(changeEmailAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="form" noValidate>
      <Result state={state} />
      <Field label="Email address" htmlFor="s-email" error={e.email} hint={`Currently ${email}. We’ll ask you to confirm the change from both addresses.`}>
        <input id="s-email" name="email" type="email" className="input" autoComplete="email" defaultValue={state.values?.email ?? ''} placeholder="new@company.com" required aria-invalid={e.email ? true : undefined} />
      </Field>
      <div>
        <SubmitButton className="btn btn--secondary" pendingLabel="Sending…">
          Change email
        </SubmitButton>
      </div>
    </form>
  );
}

export function PasswordForm() {
  const [state, action] = useActionState<ActionState, FormData>(changePasswordAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="form" noValidate key={state.ok ? 'done' : 'form'}>
      <Result state={state} />
      <Field label="Current password" htmlFor="s-current" error={e.current}>
        <PasswordInput id="s-current" name="current" autoComplete="current-password" error={e.current} />
      </Field>
      <Field label="New password" htmlFor="s-password" error={e.password}>
        <PasswordInput id="s-password" name="password" autoComplete="new-password" error={e.password} meter />
      </Field>
      <Field label="Confirm new password" htmlFor="s-confirm" error={e.confirmPassword}>
        <PasswordInput id="s-confirm" name="confirmPassword" autoComplete="new-password" error={e.confirmPassword} />
      </Field>
      <div>
        <SubmitButton className="btn btn--secondary" pendingLabel="Changing…">
          Change password
        </SubmitButton>
      </div>
    </form>
  );
}

export function RenameWorkspaceForm({ name }: { name: string }) {
  const [state, action] = useActionState<ActionState, FormData>(renameWorkspaceAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="form" noValidate>
      <Result state={state} />
      <Field label="Workspace name" htmlFor="s-ws" error={e.name}>
        <input id="s-ws" name="name" className="input" defaultValue={name} maxLength={80} required aria-invalid={e.name ? true : undefined} />
      </Field>
      <div>
        <SubmitButton className="btn btn--secondary" pendingLabel="Saving…">
          Rename workspace
        </SubmitButton>
      </div>
    </form>
  );
}

export function CreateWorkspaceForm() {
  const [state, action] = useActionState<ActionState, FormData>(createWorkspaceAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="form" noValidate>
      <Result state={state} />
      <Field label="New workspace name" htmlFor="s-new-ws" error={e.name} hint="Each workspace has its own Business Brain, projects, files and team.">
        <input id="s-new-ws" name="name" className="input" maxLength={80} required aria-invalid={e.name ? true : undefined} />
      </Field>
      <div>
        <SubmitButton className="btn btn--secondary" pendingLabel="Creating…">
          Create workspace
        </SubmitButton>
      </div>
    </form>
  );
}

/** AI preferences. Only offers what this deployment and the workspace's plan include. */
export function AiPrefsForm({ catalog, style, length, brain }: { catalog: AiCatalog; style: ResponseStyle; length: ResponseLength; brain: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(saveAiPrefsAction, {});
  const form = useRef<HTMLFormElement>(null);
  const { dirty, saved } = useUnsaved(form);
  useEffect(() => {
    if (state.ok) saved();
  }, [state, saved]);
  const e = state.errors ?? {};
  const models = catalog.models.filter((m) => m.available);
  return (
    <form ref={form} action={action} noValidate>
      {state.message && !state.ok && <Notice tone="error">{state.message}</Notice>}
      {catalog.connected && (
        <div className="set-row">
          <div>
            <p className="set-row__title">Default model</p>
            <p className="set-row__desc">New conversations start with this. You can change it in any conversation. Models your plan doesn’t include can’t be chosen.</p>
          </div>
          <div className="set-row__control">
            <Field srLabel label="Default model" htmlFor="s-model" error={e.preferredModel}>
              <select id="s-model" name="preferredModel" className="select" defaultValue={catalog.initialSelection}>
                {catalog.auto && <option value={AUTO}>DAZUVO Auto: picks Fast, Reasoning or Creative per message</option>}
                {models.map((m) => (
                  <option key={m.id} value={m.id} disabled={m.locked}>
                    {m.name} ({CATEGORY[m.category].label}){m.locked ? ' · not in your plan' : ''}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </div>
      )}
      <div className="set-row">
        <div>
          <p className="set-row__title">Response style</p>
          <p className="set-row__desc">How DAZUVO writes its replies to you in conversations.</p>
        </div>
        <div className="set-row__control">
          <fieldset className="stack" style={{ gap: 6, border: 0, padding: 0, margin: 0 }}>
            <legend className="sr-only">Response style</legend>
            {(Object.keys(RESPONSE_STYLES) as ResponseStyle[]).map((k) => (
              <label className="choice" key={k}>
                <input type="radio" name="responseStyle" value={k} defaultChecked={style === k} />
                <span>
                  <strong>{RESPONSE_STYLES[k].label}</strong>
                  <span className="small muted" style={{ display: 'block' }}>
                    {RESPONSE_STYLES[k].hint}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        </div>
      </div>
      <div className="set-row">
        <div>
          <p className="set-row__title">Response length</p>
          <p className="set-row__desc">{RESPONSE_LENGTHS[length].hint}</p>
        </div>
        <div className="set-row__control">
          <fieldset className="segmented" aria-label="Response length">
            {(Object.keys(RESPONSE_LENGTHS) as ResponseLength[]).map((k) => (
              <label key={k}>
                <input type="radio" name="responseLength" value={k} defaultChecked={length === k} />
                <span>{RESPONSE_LENGTHS[k].label}</span>
              </label>
            ))}
          </fieldset>
        </div>
      </div>
      {catalog.features.includes('business_brain') && (
        <div className="set-row">
          <div>
            <p className="set-row__title">Business Brain in new conversations</p>
            <p className="set-row__desc">Whether new conversations start with your workspace’s Business Brain switched on. You can switch it per conversation.</p>
          </div>
          <div className="set-row__control">
            <label className="check">
              <input type="checkbox" name="brainDefault" defaultChecked={brain} />
              <span>Use the Business Brain by default</span>
            </label>
          </div>
        </div>
      )}

      {catalog.voice.dictation && (
        <div className="set-row">
          <div>
            <p className="set-row__title">Dictation</p>
            <p className="set-row__desc">What happens to the words you dictate.</p>
          </div>
          <div className="set-row__control">
            <label className="check">
              <input type="checkbox" name="dictationAutosend" defaultChecked={catalog.prefs.dictationAutosend} />
              <span>Send dictated messages straight away. If off, the words go into the composer for you to check first.</span>
            </label>
          </div>
        </div>
      )}

      {catalog.voice.voiceMode && (
        <div className="set-row">
          <div>
            <p className="set-row__title">Voice mode</p>
            <p className="set-row__desc">The voice DAZUVO uses, and how a spoken turn ends.</p>
          </div>
          <div className="set-row__control">
            <Field label="Voice" htmlFor="s-voice" error={e.voiceName}>
              <select id="s-voice" name="voiceName" className="select" defaultValue={catalog.prefs.voiceName ?? catalog.voice.voices[0]}>
                {catalog.voice.voices.map((v) => (
                  <option key={v} value={v}>
                    {v.charAt(0).toUpperCase() + v.slice(1)}
                  </option>
                ))}
              </select>
            </Field>
            <label className="check">
              <input type="checkbox" name="speakReplies" defaultChecked={catalog.prefs.speakReplies} />
              <span>Read replies aloud in voice mode. If off, replies appear in the transcript only.</span>
            </label>
            <label className="check">
              <input type="checkbox" name="voiceAutoEnd" defaultChecked={catalog.prefs.voiceAutoEnd} />
              <span>In voice mode, send what I said when I pause. If off, press Send when you’ve finished.</span>
            </label>
          </div>
        </div>
      )}
      <div className="set-actions">
        <SubmitButton className="btn btn--primary" pendingLabel="Saving…" disabled={!dirty}>
          Save changes
        </SubmitButton>
        <span className="save-state" data-state={dirty ? 'dirty' : state.ok ? 'saved' : undefined} role="status">
          {dirty ? 'Unsaved changes' : state.ok ? 'Saved' : ''}
        </span>
      </div>
    </form>
  );
}
