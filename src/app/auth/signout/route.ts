import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/server/supabase/server';

/** Sign out. POST only, so a link or prefetch can't end a session. */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const scope = form?.get('scope') === 'global' ? 'global' : 'local';
  const supabase = await createClient();
  await supabase.auth.signOut({ scope });
  return NextResponse.redirect(new URL('/login?signedout=1', request.nextUrl.origin), { status: 303 });
}
