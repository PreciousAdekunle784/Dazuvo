import 'server-only';
import { createHash, randomBytes } from 'node:crypto';

/** 256-bit URL-safe token. Only its SHA-256 hash is stored. */
export function newToken(): { token: string; hash: string; hint: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token), hint: token.slice(0, 6) };
}

export function hashToken(token: string) {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
