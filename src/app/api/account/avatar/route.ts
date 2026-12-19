import { NextResponse, type NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getSession } from '@/server/auth/session';
import { createAdminClient } from '@/server/supabase/admin';
import { consume } from '@/server/security/rateLimit';
import { recordAccountEvent } from '@/server/security/accountAudit';
import { AVATAR_BUCKET, AVATAR_MAX_BYTES, newAvatarPath, normaliseAvatar, sniffImage } from '@/server/storage/avatar';
import { avatarSrc } from '@/lib/avatar';

const fail = (status: number, error: string) => NextResponse.json({ error }, { status });

async function signedInActive() {
  const session = await getSession();
  if (!session || session.profile.account_status !== 'active') return null;
  return session;
}

/** Sets the signed-in person's picture. Only ever their own: the id comes from the session. */
export async function POST(request: NextRequest) {
  const session = await signedInActive();
  if (!session) return fail(401, 'Sign in again to change your picture.');
  const { profile } = session;
  if (!(await consume('upload', 'avatar', profile.id))) return fail(429, 'Too many uploads. Wait a few minutes and try again.');
  const admin = createAdminClient();
  if (!admin) return fail(503, 'Picture uploads aren’t available right now.');

  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > AVATAR_MAX_BYTES + 64 * 1024) return fail(413, 'That picture is over 4 MB. Choose a smaller one.');
  const form = await request.formData().catch(() => null);
  const file = form?.get('avatar');
  if (!(file instanceof File) || file.size === 0) return fail(400, 'Choose a picture to upload.');
  if (file.size > AVATAR_MAX_BYTES) return fail(413, 'That picture is over 4 MB. Choose a smaller one.');

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!sniffImage(bytes)) return fail(415, 'Use a JPEG, PNG, WebP or GIF picture.');
  let webp: Buffer;
  try {
    webp = await normaliseAvatar(bytes);
  } catch {
    return fail(415, 'That file couldn’t be read as a picture. Try another.');
  }

  const path = newAvatarPath(profile.id);
  const { error: upError } = await admin.storage.from(AVATAR_BUCKET).upload(path, webp, { contentType: 'image/webp', upsert: false });
  if (upError) {
    console.error('[avatar] upload failed', upError.message);
    return fail(502, 'Your picture couldn’t be saved. Try again.');
  }
  const { error: dbError } = await admin.from('profiles').update({ avatar_path: path }).eq('id', profile.id);
  if (dbError) {
    await admin.storage.from(AVATAR_BUCKET).remove([path]);
    return fail(502, 'Your picture couldn’t be saved. Try again.');
  }
  if (profile.avatar_path) await admin.storage.from(AVATAR_BUCKET).remove([profile.avatar_path]);
  await recordAccountEvent(profile.id, 'avatar.updated');
  revalidatePath('/app', 'layout');
  return NextResponse.json({ ok: true, src: avatarSrc({ id: profile.id, avatar_path: path }) });
}

/** Removes the signed-in person's picture. */
export async function DELETE() {
  const session = await signedInActive();
  if (!session) return fail(401, 'Sign in again to change your picture.');
  const { profile } = session;
  const admin = createAdminClient();
  if (!admin) return fail(503, 'Picture changes aren’t available right now.');
  if (!profile.avatar_path) return NextResponse.json({ ok: true });
  const { error } = await admin.from('profiles').update({ avatar_path: null }).eq('id', profile.id);
  if (error) return fail(502, 'Your picture couldn’t be removed. Try again.');
  await admin.storage.from(AVATAR_BUCKET).remove([profile.avatar_path]);
  await recordAccountEvent(profile.id, 'avatar.removed');
  revalidatePath('/app', 'layout');
  return NextResponse.json({ ok: true });
}
