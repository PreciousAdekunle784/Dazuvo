import 'server-only';
import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/server/supabase/server';
import type { Tables } from '@/lib/database.types';
import { DEFAULT_FORMAT, setFormatPrefs } from '@/lib/format';

export type Profile = Tables<'profiles'>;
export type Workspace = Tables<'workspaces'>;
export type WorkspaceRole = Tables<'workspace_members'>['role'];

/**
 * The verified session for this request, or null. Identity comes from
 * supabase.auth.getUser(), which validates the token with the Auth server;
 * cookie contents are never trusted on their own.
 */
export const getSession = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (!profile) return null;
  // Dates on every page this request renders follow the person's own settings.
  setFormatPrefs({
    timeZone: profile.timezone ?? DEFAULT_FORMAT.timeZone,
    date: profile.date_format === 'mdy' || profile.date_format === 'ymd' ? profile.date_format : 'dmy',
    time: profile.time_format === '12h' ? '12h' : '24h',
  });
  return { supabase, user, profile };
});

export type Session = NonNullable<Awaited<ReturnType<typeof getSession>>>;

/** Where an account in a given status belongs. */
export function homeFor(profile: Pick<Profile, 'account_status'>): string {
  switch (profile.account_status) {
    case 'pending_verification':
      return '/verify';
    case 'waitlisted':
      return '/waitlist';
    case 'suspended':
      return '/suspended';
    default:
      return '/app';
  }
}

export async function requireUser(next?: string): Promise<Session> {
  const session = await getSession();
  if (!session) redirect(next ? `/login?next=${encodeURIComponent(next)}` : '/login');
  return session;
}

/** Signed in, verified and active. Otherwise sent to the page for their status. */
export async function requireActiveUser(next?: string): Promise<Session> {
  const session = await requireUser(next);
  if (session.profile.account_status !== 'active') redirect(homeFor(session.profile));
  return session;
}

export type WorkspaceContext = Session & {
  workspace: Workspace;
  role: WorkspaceRole;
  workspaces: { id: string; name: string; role: WorkspaceRole }[];
};

/**
 * Active user plus the workspace they are working in, verified by membership.
 * With no workspace yet, they are sent to onboarding to create one.
 */
export const requireWorkspace = cache(async (): Promise<WorkspaceContext> => {
  const session = await requireActiveUser('/app');
  const { supabase, profile } = session;

  const { data: memberships } = await supabase
    .from('workspace_members')
    .select('role, workspace:workspaces(*)')
    .eq('user_id', profile.id)
    .order('created_at', { ascending: true });

  const list = (memberships ?? []).filter((m) => m.workspace) as { role: WorkspaceRole; workspace: Workspace }[];
  if (list.length === 0) redirect('/onboarding');

  const current = list.find((m) => m.workspace.id === profile.current_workspace_id) ?? list[0];
  if (current.workspace.id !== profile.current_workspace_id) {
    await supabase.from('profiles').update({ current_workspace_id: current.workspace.id }).eq('id', profile.id);
  }
  return {
    ...session,
    workspace: current.workspace,
    role: current.role,
    workspaces: list.map((m) => ({ id: m.workspace.id, name: m.workspace.name, role: m.role })),
  };
});

export function canManageWorkspace(role: WorkspaceRole) {
  return role === 'owner' || role === 'admin';
}

/** Platform administrators only. Everyone else gets a 404, not a hint. */
export async function requireAdmin(): Promise<Session> {
  const session = await getSession();
  if (!session || session.profile.account_status !== 'active' || session.profile.platform_role !== 'admin') notFound();
  return session;
}
