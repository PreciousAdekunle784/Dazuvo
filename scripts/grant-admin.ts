/**
 * Grants (or revokes) platform admin for an existing, registered account.
 *
 *   npm run admin:grant -- person@company.com
 *   npm run admin:grant -- person@company.com --revoke
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY from the environment
 * (or .env.local / .env). The key is never printed. Admin rights can't be
 * granted from the app: the database function behind this is callable only
 * with the secret (service-role) key.
 */
import { readFileSync, existsSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

function loadEnvFile(path: string) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]!] !== undefined) continue;
    process.env[m[1]!] = m[2]!.replace(/^(['"])(.*)\1$/, '$2');
  }
}
loadEnvFile('.env.local');
loadEnvFile('.env');

const args = process.argv.slice(2);
const revoke = args.includes('--revoke');
const email = args.find((a) => !a.startsWith('--'))?.trim().toLowerCase();

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: npm run admin:grant -- <email> [--revoke]');
  process.exit(2);
}
const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SECRET_KEY (in the environment or .env.local).');
  process.exit(2);
}

const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const { data, error } = await supabase.rpc(revoke ? 'revoke_platform_admin' : 'grant_platform_admin', { p_email: email });
if (error) {
  console.error(error.message.includes('no account') ? `No account is registered with ${email}. They need to sign up first.` : `Failed: ${error.message}`);
  process.exit(1);
}
console.log(revoke ? `Removed platform admin from ${email} (${data}).` : `${email} (${data}) is now a platform admin. They can open /admin after signing in.`);
