import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sniffVideo, VIDEO_EXTENSION, VIDEO_TYPES } from '../../src/server/ai/videoFormat.ts';

const bytes = (...parts: (number[] | string | Uint8Array)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : [...p])));
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const box = (type: string, ...body: (number[] | string | Uint8Array)[]) => {
  const inner = bytes(...body);
  return bytes(u32(8 + inner.length), type, inner);
};
/** A version 0 mvhd box: timescale and duration, then the rest zeroed. */
const mvhd0 = (timescale: number, duration: number) => box('mvhd', [0, 0, 0, 0], u32(0), u32(0), u32(timescale), u32(duration), new Array(80).fill(0));
/** A version 1 mvhd box, with 64-bit times. */
const mvhd1 = (timescale: number, hi: number, lo: number) => box('mvhd', [1, 0, 0, 0], u32(0), u32(0), u32(0), u32(0), u32(timescale), u32(hi), u32(lo), new Array(80).fill(0));
const ftyp = (brand: string) => box('ftyp', brand, u32(0x200), 'isomiso2mp41');

test('MP4: type and length from moov/mvhd', () => {
  assert.deepEqual(sniffVideo(bytes(ftyp('isom'), box('moov', mvhd0(1000, 4000)))), { mimeType: 'video/mp4', durationMs: 4000 });
  // The movie box after the media data, as most encoders write it, and another box before mvhd.
  assert.deepEqual(sniffVideo(bytes(ftyp('mp42'), box('mdat', new Array(64).fill(7)), box('moov', box('iods', [0, 0, 0, 0]), mvhd0(600, 1500)))), { mimeType: 'video/mp4', durationMs: 2500 });
  // Version 1, with 64-bit durations.
  assert.deepEqual(sniffVideo(bytes(ftyp('isom'), box('moov', mvhd1(90000, 0, 900000)))), { mimeType: 'video/mp4', durationMs: 10000 });
  // No movie box in the bytes given: still a video, of unknown length.
  assert.deepEqual(sniffVideo(ftyp('isom')), { mimeType: 'video/mp4', durationMs: null });
  // An unknown duration (all ones) or a zero timescale is reported as unknown.
  assert.deepEqual(sniffVideo(bytes(ftyp('isom'), box('moov', mvhd0(1000, 0xffffffff)))), { mimeType: 'video/mp4', durationMs: null });
  assert.deepEqual(sniffVideo(bytes(ftyp('isom'), box('moov', mvhd0(0, 10)))), { mimeType: 'video/mp4', durationMs: null });
});

test('QuickTime by its brand', () => {
  assert.deepEqual(sniffVideo(bytes(ftyp('qt  '), box('moov', mvhd0(600, 600)))), { mimeType: 'video/quicktime', durationMs: 1000 });
});

test('audio-only ISO files are not videos', () => {
  for (const brand of ['M4A ', 'M4B ', 'M4P ', 'F4A ']) assert.equal(sniffVideo(bytes(ftyp(brand), box('moov', mvhd0(1000, 1000)))), null, brand);
});

test('WebM by its EBML DocType; other Matroska is refused', () => {
  const ebml = (doc: string) => bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x80 | doc.length], doc, new Array(16).fill(0));
  assert.deepEqual(sniffVideo(ebml('webm')), { mimeType: 'video/webm', durationMs: null });
  assert.equal(sniffVideo(ebml('matroska')), null);
});

test('anything else, short or malformed, is not a video', () => {
  assert.equal(sniffVideo(bytes('<!doctype html><title>x</title>')), null);
  assert.equal(sniffVideo(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])), null);
  assert.equal(sniffVideo(bytes(u32(8), 'ftyp')), null);
  // A box claiming to be smaller than its own header stops the walk without throwing.
  assert.deepEqual(sniffVideo(bytes(ftyp('isom'), u32(4), 'moov', [0, 0, 0, 0])), { mimeType: 'video/mp4', durationMs: null });
});

test('every type has an extension', () => {
  for (const t of VIDEO_TYPES) assert.ok(VIDEO_EXTENSION[t]);
});
