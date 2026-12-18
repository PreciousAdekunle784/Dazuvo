'use client';

import { useActionState } from 'react';
import { Field, PasswordInput, SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import type { ActionState } from '@/lib/validation';
import { ROLES } from '@/lib/completeness';
import { AUTO, CATEGORY, type AiCatalog } from '@/lib/ai';
import { changeEmailAction, changePasswordAction, createWorkspaceAction, renameWorkspaceAction, saveAiPrefsAction, saveProfileAction } from './actions';

function Result({ state }: { state: ActionState }) {
  if (!state.message) return null;
  return <Notice tone={state.ok ? 'success' : 'error'}>{state.message}</Notice>;
}

export function ProfileForm({ fullName, role }: { fullName: string; role: string | null }) {
  const [state, action] = useActionState<ActionState, FormData>(saveProfileAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="form" noValidate>
      <Result state={state} />
      <div className="field-row">
        <Field label="Full name" htmlFor="s-name" error={e.fullName}>
          <input id="s-name" name="fullName" className="input" defaultValue={fullName} maxLength={120} autoComplete="name" required aria-invalid={e.fullName ? true : undefined} />
        </Field>
        <Field label="Your role" htmlFor="s-role" optional error={e.role}>
          <input id="s-role" name="role" className="input" list="s-roles" defaultValue={role ?? ''} maxLength={120} autoComplete="organization-title" />
          <datalist id="s-roles">
            {ROLES.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </Field>
      </div>
      <div>
        <SubmitButton className="btn btn--secondary" pendingLabel="Saving…">
          Save profile
        </SubmitButton>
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

/** AI and voice preferences. Only offers what this deployment has switched on. */
export function AiPrefsForm({ catalog, motion }: { catalog: AiCatalog; motion: 'system' | 'reduce' }) {
  const [state, action] = useActionState<ActionState, FormData>(saveAiPrefsAction, {});
  const e = state.errors ?? {};
  const models = catalog.models.filter((m) => m.available);
  return (
    <form action={action} className="form" noValidate>
      <Result state={state} />
      {catalog.connected && (
        <Field label="Default model" htmlFor="s-model" error={e.preferredModel} hint="New conversations start with this. You can change it in any conversation from the composer.">
          <select id="s-model" name="preferredModel" className="select" defaultValue={catalog.initialSelection}>
            {catalog.auto && <option value={AUTO}>DAZUVO Auto: picks Fast, Reasoning or Creative per message</option>}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({CATEGORY[m.category].label})
              </option>
            ))}
          </select>
        </Field>
      )}

      {catalog.voice.dictation && (
        <label className="check">
          <input type="checkbox" name="dictationAutosend" defaultChecked={catalog.prefs.dictationAutosend} />
          <span>Send dictated messages straight away. If off, the words go into the composer for you to check first.</span>
        </label>
      )}

      {catalog.voice.voiceMode && (
        <>
          <Field label="Voice" htmlFor="s-voice" error={e.voiceName} hint="The voice DAZUVO uses to read replies in voice mode.">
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
        </>
      )}

      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="field__label">Motion</legend>
        <div className="stack" style={{ gap: 8 }}>
          <label className="choice">
            <input type="radio" name="motion" value="system" defaultChecked={motion === 'system'} />
            <span>
              <strong>Match my device</strong>
              <span className="small muted" style={{ display: 'block' }}>
                Animations play unless your device asks for reduced motion.
              </span>
            </span>
          </label>
          <label className="choice">
            <input type="radio" name="motion" value="reduce" defaultChecked={motion === 'reduce'} />
            <span>
              <strong>Reduce motion</strong>
              <span className="small muted" style={{ display: 'block' }}>
                No welcome sequence and a still logo while DAZUVO works. Progress is shown in words.
              </span>
            </span>
          </label>
        </div>
      </fieldset>
      <div>
        <SubmitButton className="btn btn--secondary" pendingLabel="Saving…">
          Save AI &amp; voice settings
        </SubmitButton>
      </div>
    </form>
  );
}
