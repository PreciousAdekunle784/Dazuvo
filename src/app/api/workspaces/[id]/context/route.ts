import { NextResponse, type NextRequest } from 'next/server';
import { getSession } from '@/server/auth/session';
import { getBusinessContext, formatContextForPrompt, WorkspaceNotFound } from '@/server/context/businessContext';

/**
 * Structured Business Brain context for one workspace: the retrieval contract
 * later AI modules use. Identity is verified with the Auth server, the
 * account must be active, and every query runs under the caller's RLS, so a
 * workspace the caller doesn't belong to is indistinguishable from one that
 * doesn't exist.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404, headers });

  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers });
  if (session.profile.account_status !== 'active') return NextResponse.json({ error: 'forbidden' }, { status: 403, headers });

  try {
    const context = await getBusinessContext(session.supabase, id);
    return NextResponse.json({ context, prompt: formatContextForPrompt(context) }, { headers });
  } catch (e) {
    if (e instanceof WorkspaceNotFound) return NextResponse.json({ error: 'not_found' }, { status: 404, headers });
    return NextResponse.json({ error: 'server_error' }, { status: 500, headers });
  }
}
