/**
 * Recognising video by its bytes, never by a declared type or file name.
 * No server-only import, so the unit tests can use it.
 */

export type VideoType = 'video/mp4' | 'video/webm' | 'video/quicktime';
export type VideoInfo = { mimeType: VideoType; durationMs: number | null };

export const VIDEO_TYPES: readonly VideoType[] = ['video/mp4', 'video/webm', 'video/quicktime'];
export const VIDEO_EXTENSION: Record<VideoType, string> = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };

const ascii = (b: Uint8Array, at: number, len: number) => String.fromCharCode(...b.subarray(at, at + len));
const u32 = (b: Uint8Array, at: number) => ((b[at]! << 24) >>> 0) + ((b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!);

/** ISO media brands that mean audio only (M4A, audiobooks), so not a video. */
const AUDIO_BRANDS = new Set(['M4A ', 'M4B ', 'M4P ', 'F4A ', 'F4B ']);

/** The movie's length from its `moov/mvhd` box, when that box is within the bytes given. */
function isoDuration(b: Uint8Array): number | null {
  const walk = (start: number, end: number, path: string[]): number | null => {
    let at = start;
    while (at + 8 <= end) {
      let size = u32(b, at);
      const type = ascii(b, at + 4, 4);
      let header = 8;
      if (size === 1) {
        if (at + 16 > end) return null;
        // 64-bit size: boxes this large are never the ones read here.
        const hi = u32(b, at + 8);
        size = hi === 0 ? u32(b, at + 12) : Number.MAX_SAFE_INTEGER;
        header = 16;
      } else if (size === 0) size = end - at;
      if (size < header) return null;
      const boxEnd = Math.min(at + size, end);
      if (path.length === 0 && type === 'moov') return walk(at + header, boxEnd, ['moov']);
      if (path[0] === 'moov' && type === 'mvhd') {
        const v = at + header;
        if (v + 32 > boxEnd) return null;
        const version = b[v]!;
        const timescale = version === 1 ? u32(b, v + 20) : u32(b, v + 12);
        const duration = version === 1 ? u32(b, v + 24) * 2 ** 32 + u32(b, v + 28) : u32(b, v + 16);
        if (!timescale || duration === 0xffffffff) return null;
        return Math.round((duration / timescale) * 1000);
      }
      at += size;
    }
    return null;
  };
  return walk(0, b.length, []);
}

/** A video DAZUVO accepts, by its first bytes, or null. */
export function sniffVideo(b: Uint8Array): VideoInfo | null {
  if (b.length < 12) return null;
  // ISO base media (MP4, MOV): an `ftyp` box first.
  if (ascii(b, 4, 4) === 'ftyp') {
    const brand = ascii(b, 8, 4);
    if (AUDIO_BRANDS.has(brand)) return null;
    return { mimeType: brand === 'qt  ' ? 'video/quicktime' : 'video/mp4', durationMs: isoDuration(b) };
  }
  // Matroska/WebM: an EBML header whose DocType is "webm".
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    const head = ascii(b, 0, Math.min(b.length, 64));
    return head.includes('webm') ? { mimeType: 'video/webm', durationMs: null } : null;
  }
  return null;
}
