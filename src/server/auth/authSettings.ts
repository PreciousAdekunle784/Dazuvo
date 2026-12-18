import 'server-only';
import { supabasePublicConfig } from '@/lib/supabase/config';

/**
 * Whether Supabase Auth requires people to confirm their email before they can
 * sign in. This follows the project's "Confirm email" setting (Authentication →
 * Sign In / Providers → Email), so it can be switched off while there's no
 * email provider and back on later without a deploy.
 *
 * Read from the Auth settings endpoint and cached for a minute. If the endpoint
 * can't be reached, it assumes confirmation is required (the stricter case).
 */
export async function emailConfirmationRequired(): Promise<boolean> {
  const config = supabasePublicConfig();
  if (!config) return true;
  try {
    const res = await fetch(`${config.url}/auth/v1/settings`, {
      headers: { apikey: config.key },
      next: { revalidate: 60 },
    });
    if (!res.ok) return true;
    const body = (await res.json()) as { mailer_autoconfirm?: boolean };
    return body.mailer_autoconfirm !== true;
  } catch {
    return true;
  }
}
