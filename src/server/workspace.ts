import 'server-only';
import type { Session, Workspace, WorkspaceRole } from '@/server/auth/session';

/** The user's current workspace, verified by membership; null when they have none. */
export async function currentWorkspace(session: Session): Promise<{ workspace: Workspace; role: WorkspaceRole } | null> {
  const { data } = await session.supabase
    .from('workspace_members')
    .select('role, workspace:workspaces(*)')
    .eq('user_id', session.profile.id)
    .order('created_at', { ascending: true });
  const list = (data ?? []).filter((m) => m.workspace) as { role: WorkspaceRole; workspace: Workspace }[];
  if (list.length === 0) return null;
  return list.find((m) => m.workspace.id === session.profile.current_workspace_id) ?? list[0];
}

type Row = { id: string };

/**
 * Keeps a list-type table in step with a submitted list of {id?, label}.
 * Rows with an id are kept (and relabelled), new labels are inserted, and rows
 * missing from the submission are deleted. RLS scopes every statement.
 */
export async function syncList<T extends Row>(opts: {
  existing: (T & Record<string, unknown>)[];
  submitted: { id?: string; label: string }[];
  labelKey: string;
  insert: (labels: { label: string; position: number }[]) => PromiseLike<{ error: unknown }>;
  update: (id: string, label: string, position: number) => PromiseLike<{ error: unknown }>;
  remove: (ids: string[]) => PromiseLike<{ error: unknown }>;
}) {
  const existingIds = new Set(opts.existing.map((r) => r.id));
  const keep = opts.submitted.filter((s) => s.id && existingIds.has(s.id));
  const keepIds = new Set(keep.map((k) => k.id!));
  const toRemove = opts.existing.filter((r) => !keepIds.has(r.id)).map((r) => r.id);
  const toInsert = opts.submitted
    .map((s, position) => ({ ...s, position }))
    .filter((s) => !s.id || !existingIds.has(s.id))
    .map((s) => ({ label: s.label, position: s.position }));

  if (toRemove.length) await opts.remove(toRemove);
  for (const [position, k] of opts.submitted.entries()) {
    if (!k.id || !keepIds.has(k.id)) continue;
    const prev = opts.existing.find((r) => r.id === k.id);
    if (prev && (prev[opts.labelKey] !== k.label || prev['position'] !== position)) await opts.update(k.id, k.label, position);
  }
  if (toInsert.length) await opts.insert(toInsert);
}

/** Parses repeated "id|label" form values written by the TagInput component. */
export function parseTags(values: FormDataEntryValue[], max = 30, maxLen = 120): { id?: string; label: string }[] {
  const out: { id?: string; label: string }[] = [];
  const seen = new Set<string>();
  for (const v of values.slice(0, max)) {
    const s = String(v);
    const i = s.indexOf('|');
    const id = i > 0 ? s.slice(0, i) : '';
    const label = (i >= 0 ? s.slice(i + 1) : s).trim().slice(0, maxLen);
    if (!label || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    out.push({ id: /^[0-9a-f-]{36}$/.test(id) ? id : undefined, label });
  }
  return out;
}
