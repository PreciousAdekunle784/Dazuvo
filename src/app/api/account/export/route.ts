import { NextResponse } from 'next/server';
import { getSession } from '@/server/auth/session';
import { consume } from '@/server/security/rateLimit';
import { recordAccountEvent } from '@/server/security/accountAudit';

const MAX_CONVERSATIONS = 1000;
const MAX_MESSAGES = 20000;

/**
 * Downloads the signed-in person's own data as JSON: their profile and
 * preferences, workspace memberships, their conversations with every message,
 * files they uploaded (details, not the files) and their security history.
 * Everything is read with their own session, so row-level security decides
 * what is included; nothing belonging to other people is.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Sign in again to download your data.' }, { status: 401 });
  const { supabase, profile, user } = session;
  if (!(await consume('export', 'user', profile.id))) {
    return NextResponse.json({ error: 'You’ve downloaded your data several times in the last hour. Try again later.' }, { status: 429 });
  }

  const [memberships, conversations, uploads, events] = await Promise.all([
    supabase.from('workspace_members').select('role, created_at, workspace:workspaces(id, name, slug)').eq('user_id', profile.id),
    supabase
      .from('conversations')
      .select('id, workspace_id, title, mode, use_brain, saved_at, archived_at, created_at, updated_at')
      .eq('created_by', profile.id)
      .order('created_at')
      .limit(MAX_CONVERSATIONS),
    supabase.from('assets').select('id, workspace_id, name, kind, mime_type, size_bytes, created_at').eq('uploaded_by', profile.id).order('created_at').limit(5000),
    supabase.rpc('my_security_events'),
  ]);
  const convIds = (conversations.data ?? []).map((c) => c.id);
  const messages = convIds.length
    ? await supabase.from('messages').select('id, conversation_id, role, content, status, model, created_at').in('conversation_id', convIds).order('created_at').limit(MAX_MESSAGES)
    : { data: [], error: null };
  if (memberships.error || conversations.error || messages.error) {
    return NextResponse.json({ error: 'Your data couldn’t be gathered. Try again.' }, { status: 500 });
  }

  const byConv = new Map<string, unknown[]>();
  for (const m of messages.data ?? []) {
    const list = byConv.get(m.conversation_id) ?? [];
    list.push({ id: m.id, role: m.role, content: m.content, status: m.status, model: m.model, created_at: m.created_at });
    byConv.set(m.conversation_id, list);
  }

  const body = {
    format: 'dazuvo-account-export',
    version: 1,
    exported_at: new Date().toISOString(),
    account: {
      id: profile.id,
      email: profile.email,
      email_verified_at: user.email_confirmed_at ?? null,
      full_name: profile.full_name,
      first_name: profile.first_name,
      last_name: profile.last_name,
      display_name: profile.display_name,
      professional_role: profile.professional_role,
      bio: profile.bio,
      has_picture: Boolean(profile.avatar_path),
      account_status: profile.account_status,
      created_at: profile.created_at,
      terms_version: profile.terms_version,
      terms_accepted_at: profile.terms_accepted_at,
    },
    preferences: {
      language: profile.locale,
      region: profile.region,
      timezone: profile.timezone ?? 'UTC',
      date_format: profile.date_format,
      time_format: profile.time_format,
      theme: profile.theme,
      density: profile.density,
      response_style: profile.response_style,
      response_length: profile.response_length,
      business_brain_by_default: profile.brain_default,
      usage_popups: profile.usage_popups,
    },
    workspaces: (memberships.data ?? []).map((m) => ({ ...(m.workspace as object), role: m.role, joined_at: m.created_at })),
    conversations: (conversations.data ?? []).map((c) => ({ ...c, messages: byConv.get(c.id) ?? [] })),
    uploaded_files: uploads.data ?? [],
    security_history: events.data ?? [],
    notes: [
      'Workspace content that belongs to the whole workspace (Business Brain, projects, shared files) is not included; a workspace owner or admin manages it.',
      convIds.length >= MAX_CONVERSATIONS || (messages.data?.length ?? 0) >= MAX_MESSAGES ? 'This download reached its size limit; contact support for a complete copy.' : null,
    ].filter(Boolean),
  };

  await recordAccountEvent(profile.id, 'account.exported');
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="dazuvo-account-${day}.json"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
