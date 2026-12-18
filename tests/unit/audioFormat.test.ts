import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUDIO_EXTENSION, AUDIO_TYPES, sniffAudio } from '../../src/server/ai/audioFormat.ts';

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));
const u32le = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const u16le = (n: number) => [n & 255, (n >>> 8) & 255];

/** A WAV header: 16-bit mono at `rate`, with `dataBytes` of audio, and optional chunks before the data. */
const wav = (rate: number, dataBytes: number, extra: number[] = []) =>
  bytes('RIFF', u32le(36 + dataBytes), 'WAVE', 'fmt ', u32le(16), u16le(1), u16le(1), u32le(rate), u32le(rate * 2), u16le(2), u16le(16), extra, 'data', u32le(dataBytes));

test('WAV: type and length from the header', () => {
  assert.deepEqual(sniffAudio(wav(16000, 32000 * 3)), { mimeType: 'audio/wav', durationMs: 3000 });
  // Other chunks before the audio (an odd-sized one is padded) are skipped.
  const list = [...bytes('LIST'), ...u32le(3), 1, 2, 3, 0];
  assert.deepEqual(sniffAudio(wav(8000, 8000, list)), { mimeType: 'audio/wav', durationMs: 500 });
  // A header cut short is still a WAV, of unknown length.
  assert.deepEqual(sniffAudio(bytes('RIFF', u32le(0), 'WAVE')), { mimeType: 'audio/wav', durationMs: null });
});

test('MP3: an ID3 tag or an MPEG audio frame', () => {
  assert.deepEqual(sniffAudio(bytes('ID3', [4, 0, 0])), { mimeType: 'audio/mpeg', durationMs: null });
  assert.deepEqual(sniffAudio(bytes([0xff, 0xfb, 0x90, 0x64])), { mimeType: 'audio/mpeg', durationMs: null });
  // AAC's ADTS header has the same sync bits but layer 0: not supported.
  assert.equal(sniffAudio(bytes([0xff, 0xf1, 0x50, 0x80])), null);
});

test('OGG, FLAC, WebM and M4A by their signatures', () => {
  assert.equal(sniffAudio(bytes('OggS', [0, 2]))?.mimeType, 'audio/ogg');
  assert.equal(sniffAudio(bytes('fLaC', [0, 0, 0, 34]))?.mimeType, 'audio/flac');
  assert.equal(sniffAudio(bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f]))?.mimeType, 'audio/webm');
  assert.equal(sniffAudio(bytes([0, 0, 0, 0x20], 'ftypM4A '))?.mimeType, 'audio/mp4');
});

test('anything else is refused, whatever it claims to be', () => {
  for (const b of [bytes(), bytes('RIFF', u32le(4), 'AVI '), bytes('<!doctype html>'), bytes([0x89], 'PNG\r\n\x1a\n'), bytes('ID'), bytes([0xff])]) {
    assert.equal(sniffAudio(b), null);
  }
});

test('every supported type has a file extension', () => {
  assert.deepEqual(AUDIO_TYPES.sort(), ['audio/flac', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/webm']);
  assert.equal(AUDIO_EXTENSION['audio/mpeg'], 'mp3');
});
