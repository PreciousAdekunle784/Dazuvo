import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * DAZUVO API keys look like  dzv_<lookup>_<secret>
 *   lookup  12 lowercase letters/digits, stored in clear to find the key
 *   secret  40 hex characters (160 random bits), never stored
 * The database keeps HMAC-SHA256(pepper, full key). The pepper is a server
 * environment variable, so the stored hashes are useless without it.
 */
const KEY_RE = /^dzv_([a-z0-9]{12})_([0-9a-f]{40})$/;
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

export const SCOPES = ['models:read', 'chat', 'business_context', 'images'] as const;
/** Scopes that exist in the data model but whose endpoints aren't built yet. Not offered in the interface. */
export const FUTURE_SCOPES = ['audio', 'video', 'jobs'] as const;
export type Scope = (typeof SCOPES)[number] | (typeof FUTURE_SCOPES)[number];

function lookupId() {
  const bytes = randomBytes(12);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

export function hashKey(key: string, pepper: string) {
  return createHmac('sha256', pepper).update(key).digest('hex');
}

export function generateKey(pepper: string) {
  const lookup = lookupId();
  const key = `dzv_${lookup}_${randomBytes(20).toString('hex')}`;
  return { key, lookup, hash: hashKey(key, pepper) };
}

export function parseKey(raw: string): { lookup: string } | null {
  const m = KEY_RE.exec(raw);
  return m ? { lookup: m[1]! } : null;
}

export function sameHash(a: string, b: string) {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The part of a key that is safe to display. */
export const displayKey = (lookup: string) => `dzv_${lookup}_…`;
