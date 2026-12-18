'use client';

import { useActionState } from 'react';
import { createProjectAction, updateProjectAction } from './actions';
import { Field, SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import type { ActionState } from '@/lib/validation';

export const STATUS_OPTIONS = [
  { value: 'planned', label: 'Planned' },
  { value: 'active', label: 'Active' },
  { value: 'on_hold', label: 'On hold' },
  { value: 'completed', label: 'Completed' },
  { value: 'archived', label: 'Archived' },
];
export const MODULE_OPTIONS = [
  { value: 'general', label: 'General' },
  { value: 'intelligence', label: 'Intelligence' },
  { value: 'strategy', label: 'Strategy' },
  { value: 'creative', label: 'Creative' },
  { value: 'campaigns', label: 'Campaigns' },
  { value: 'funnels', label: 'Funnels & Conversion' },
  { value: 'analytics', label: 'Analytics' },
  { value: 'automations', label: 'Automations' },
];

type P = { id?: string; name?: string; description?: string | null; status?: string; module?: string | null; due_on?: string | null };

export function ProjectForm({ project, onCancel, defaultName, defaultModule }: { project?: P; onCancel?: () => void; defaultName?: string; defaultModule?: string }) {
  const [state, action] = useActionState<ActionState, FormData>(project?.id ? updateProjectAction : createProjectAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="form" noValidate>
      {state.message && <Notice tone="error">{state.message}</Notice>}
      {state.ok && <Notice tone="success">Saved.</Notice>}
      {project?.id && <input type="hidden" name="id" value={project.id} />}
      <Field label="Project name" htmlFor="p-name" error={e.name}>
        <input id="p-name" name="name" className="input" defaultValue={project?.name ?? state.values?.name ?? defaultName} maxLength={120} required aria-invalid={e.name ? true : undefined} autoFocus={!project?.id} />
      </Field>
      <Field label="Description" htmlFor="p-desc" optional error={e.description}>
        <textarea id="p-desc" name="description" className="textarea" defaultValue={project?.description ?? ''} maxLength={4000} />
      </Field>
      <div className="field-row">
        <Field label="Status" htmlFor="p-status">
          <select id="p-status" name="status" className="select" defaultValue={project?.status ?? 'planned'}>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Area" htmlFor="p-module">
          <select id="p-module" name="module" className="select" defaultValue={project?.module ?? (MODULE_OPTIONS.some((o) => o.value === defaultModule) ? defaultModule : 'general')}>
            {MODULE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Due date" htmlFor="p-due" optional error={e.due_on}>
          <input id="p-due" name="due_on" type="date" className="input" defaultValue={project?.due_on ?? ''} />
        </Field>
      </div>
      <div className="row">
        <SubmitButton pendingLabel="Saving…">{project?.id ? 'Save changes' : 'Create project'}</SubmitButton>
        {onCancel && (
          <button type="button" className="btn btn--quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

export function NewProjectPanel({ open: initial, defaultName, defaultModule }: { open: boolean; defaultName?: string; defaultModule?: string }) {
  return initial ? (
    <div className="panel">
      <div className="panel__head">
        <h2 className="subtitle">New project</h2>
        <a className="btn btn--quiet btn--sm" href="/app/projects">
          Close
        </a>
      </div>
      <div className="panel__body">
        <ProjectForm defaultName={defaultName} defaultModule={defaultModule} />
      </div>
    </div>
  ) : null;
}
