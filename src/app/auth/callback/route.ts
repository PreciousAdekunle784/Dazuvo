import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/server/supabase/server';
import { safeNext } from '@/server/security/request';
import { completeCodeExchange } from '@/features/auth/actions';

/** PKCE callback for Auth links that carry a ?code (e.g. default Supabase templates). */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get('code');
  const next = safeNext(url.searchParams.get('next'), '/onboarding');
  const origin = url.origin;

  if (!code) {
    const recovery = next === '/reset-password';
    return NextResponse.redirect(new URL(recovery ? '/forgot-password?error=link' : '/verify?error=link', origin));
  }
  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    return NextResponse.redirect(new URL(next === '/reset-password' ? '/forgot-password?error=link' : '/login?error=link', origin));
  }
  // May redirect (waitlist, workspace) depending on the account's status.
  if (next !== '/reset-password') await completeCodeExchange(data.user.id);
  return NextResponse.redirect(new URL(next, origin));
}
