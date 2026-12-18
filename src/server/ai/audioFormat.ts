/**
 * Recognising audio by its bytes, never by a declared type or file name.
 * No server-only import, so the unit tests can use it.
 */

export type AudioType = 'audio/mpeg' | 'audio/wav' | 'audio/ogg' | 'audio/webm' | 'audio/flac' | 'audio/mp4';
export type AudioInfo = { mimeType: AudioType; durationMs: number | null };

export const AUDIO_EXTENSION: Record<AudioType, string> = {
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/flac': 'flac',
  'audio/mp4': 'm4a',
};
export const AUDIO_TYPES = Object.keys(AUDIO_EXTENSION) as AudioType[];

const ascii = (b: Uint8Array, at: number, s: string) => b.length >= at + s.length && s.split('').every((c, i) => b[at + i] === c.charCodeAt(0));
const u32le = (b: Uint8Array, at: number) => (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) | (b[at + 3]! << 24)) >>> 0;

/** A WAV file's length from its header: data size over bytes per second. */
function wavDuration(b: Uint8Array): number | null {
  let i = 12;
  let byteRate = 0;
  while (i + 8 <= b.length) {
    const id = String.fromCharCode(b[i]!, b[i + 1]!, b[i + 2]!, b[i + 3]!);
    const size = u32le(b, i + 4);
    if (id === 'fmt ' && i + 16 <= b.length) byteRate = u32le(b, i + 16);
    if (id === 'data') return byteRate > 0 ? Math.round((size / byteRate) * 1000) : null;
    i += 8 + size + (size % 2);
  }
  return null;
}

/** The audio's type (and, for WAV, its length) if the bytes are a supported audio file; otherwise null. */
export function sniffAudio(b: Uint8Array): AudioInfo | null {
  if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WAVE')) return { mimeType: 'audio/wav', durationMs: wavDuration(b) };
  if (ascii(b, 0, 'ID3')) return { mimeType: 'audio/mpeg', durationMs: null };
  // An MPEG audio frame: 11 sync bits, then a layer other than 0 (layer 0 is AAC's ADTS header, which isn't supported).
  if (b.length >= 2 && b[0] === 0xff && (b[1]! & 0xe0) === 0xe0 && ((b[1]! >> 1) & 3) !== 0) return { mimeType: 'audio/mpeg', durationMs: null };
  if (ascii(b, 0, 'OggS')) return { mimeType: 'audio/ogg', durationMs: null };
  if (ascii(b, 0, 'fLaC')) return { mimeType: 'audio/flac', durationMs: null };
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { mimeType: 'audio/webm', durationMs: null };
  if (ascii(b, 4, 'ftyp')) return { mimeType: 'audio/mp4', durationMs: null };
  return null;
}

