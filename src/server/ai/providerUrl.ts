/**
 * Checks a provider address an administrator entered. Provider addresses are
 * set by platform admins only, but the server sends model requests (and a
 * provider key) to them, so outside development they must be https and must
 * not point at this server's own network: loopback, private, link-local or
 * metadata addresses. Hostnames are checked as written; DNS is not resolved here.
 */
const PRIVATE_V4 = [
  [0, 8],
  [10, 8],
  [100.64, 10],
  [127, 8],
  [169.254, 16],
  [172.16, 12],
  [192.168, 16],
] as const;

function v4(host: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((p) => p <= 255) ? parts : null;
}

function inRange(ip: number[], base: number, bits: number) {
  const [a = 0, b = 0] = String(base).split('.').map(Number);
  const value = (ip[0]! << 24) | (ip[1]! << 16) | (ip[2]! << 8) | ip[3]!;
  const start = (a << 24) | (b << 16);
  const mask = bits === 0 ? 0 : ~((1 << (32 - bits)) - 1);
  return (value & mask) === (start & mask);
}

export function isInternalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  const ip = v4(host);
  if (ip) return PRIVATE_V4.some(([base, bits]) => inRange(ip, base, bits));
  if (host.includes(':')) return host === '::' || host === '::1' || /^f[cd]/.test(host) || /^fe[89ab]/.test(host) || host.startsWith('::ffff:');
  return false;
}

/** Returns a reason the address can't be used, or null. `production` defaults to NODE_ENV. */
export function providerUrlProblem(raw: string, production = process.env.NODE_ENV === 'production'): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return 'Enter a full address, like https://models.example.com/v1.';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Use an https:// address.';
  if (production && url.protocol !== 'https:') return 'Use an https:// address.';
  if (url.username || url.password) return 'Don’t put credentials in the address. Use the key variable instead.';
  if (url.search || url.hash) return 'Leave out the query string and fragment.';
  if (production && isInternalHost(url.hostname)) return 'That address points at a private or local network.';
  return null;
}

/** The address as stored: no trailing slash. */
export const normaliseProviderUrl = (raw: string) => raw.trim().replace(/\/+$/, '');
