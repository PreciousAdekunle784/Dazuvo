import { NextResponse, type NextRequest } from 'next/server';
import { getSession } from '@/server/auth/session';
import { createAdminClient } from '@/server/supabase/admin';
import { AVATAR_BUCKET } from '@/server/storage/avatar';

/**
 * Serves a person's picture to someone allowed to see them: themselves,
 * people they share a workspace with, or a platform admin. The check is the
 * profiles row-level policy itself: if the viewer can't read the profile, the
 * picture is a 404 too.
 */
export async function GET(_: NextRequest, { params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return new NextResponse(null, { status: 404 });
  const session = await getSession();
  if (!session) return new NextResponse(null, { status: 401 });
  const { data: p } = await session.supabase.from('profiles').select('avatar_path').eq('id', userId).maybeSingle();
  if (!p?.avatar_path) return new NextResponse(null, { status: 404 });
  const admin = createAdminClient();
  if (!admin) return new NextResponse(null, { status: 503 });
  const { data, error } = await admin.storage.from(AVATAR_BUCKET).download(p.avatar_path);
  if (error || !data) return new NextResponse(null, { status: 404 });
  return new NextResponse(data, {
    headers: {
      'Content-Type': 'image/webp',
      // Private to this browser; the URL's version changes with each new picture.
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}
