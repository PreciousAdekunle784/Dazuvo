import 'server-only';
import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/server/supabase/server';
import type { Tables } from '@/lib/database.types';
import { DEFAULT_FORMAT, setFormatPrefs } from '@/lib/format';

export type Profile = Tables<'profiles'>;
export type Workspace = Tables<'workspaces'>;
export type WorkspaceRole = Tables<'workspace_members'>['role'];

/** Claims of an access token that the Auth server has just validated (via getUser). */
function claimsOf(token: string | undefined): { aal?: string; session_id?: string } {
  if (!token) return {};
  try {
    const part = token.split('.')[1] ?? '';
    return JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  } catch {
    return {};
  }
}

/**
 * Who is signed in, before two-step verification is considered. Identity comes
 * from supabase.auth.getUser(), which validates the token with the Auth server;
 * cookie contents are never trusted on their own. The assurance level and
 * session id are read from that same, validated token.
 */
export const getAuth = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const claims = claimsOf(session?.access_token);
  const hasFactor = (user.factors ?? []).some((f) => f.status === 'verified');
  return {
    supabase,
    user,
    sessionId: typeof claims.session_id === 'string' ? claims.session_id : null,
    aal: claims.aal === 'aal2' ? 'aal2' : 'aal1',
    hasFactor,
    // Password accepted, authenticator code still owed. The database refuses such
    // sessions too (public.mfa_satisfied), so this is not the only line of defence.
    mfaPending: hasFactor && claims.aal !== 'aal2',
  };
});

/**
 * The verified session for this request, or null. A session that still owes its
 * authenticator code counts as signed out here; see requireUser.
 */
export const getSession = cache(async () => {
  const auth = await getAuth();
  if (!auth || auth.mfaPending) return null;
  const { supabase, user } = auth;
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (!profile) return null;
  // Dates on every page this request renders follow the person's own settings.
  setFormatPrefs({
    timeZone: profile.timezone ?? DEFAULT_FORMAT.timeZone,
    date: profile.date_format === 'mdy' || profile.date_format === 'ymd' ? profile.date_format : 'dmy',
    time: profile.time_format === '12h' ? '12h' : '24h',
  });
  return { supabase, user, profile, sessionId: auth.sessionId, aal: auth.aal, hasFactor: auth.hasFactor };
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
  if (!session) {
    const q = next ? `?next=${encodeURIComponent(next)}` : '';
    if ((await getAuth())?.mfaPending) redirect(`/mfa${q}`);
    redirect(`/login${q}`);
  }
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
