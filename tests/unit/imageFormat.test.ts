import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDataUrl, parseSize, sniffImage } from '../../src/server/ai/imageFormat.ts';

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));
const u32be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u24le = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];

test('PNG: type and size from the IHDR chunk', () => {
  const png = bytes([0x89], 'PNG\r\n\x1a\n', u32be(13), 'IHDR', u32be(1024), u32be(768));
  assert.deepEqual(sniffImage(png), { mimeType: 'image/png', width: 1024, height: 768 });
});

test('JPEG: size from the start-of-frame marker, after other segments', () => {
  const app0 = [0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0)];
  const sof0 = [0xff, 0xc0, 0x00, 0x11, 0x08, ...[0x02, 0x58], ...[0x03, 0x20], 0x03, 0, 0, 0];
  assert.deepEqual(sniffImage(bytes([0xff, 0xd8], app0, sof0)), { mimeType: 'image/jpeg', width: 800, height: 600 });
  // A JPEG whose frame header is missing is still a JPEG, of unknown size.
  assert.deepEqual(sniffImage(bytes([0xff, 0xd8, 0xff, 0xe0])), { mimeType: 'image/jpeg', width: null, height: null });
});

test('WebP: extended, lossless and lossy headers', () => {
  const vp8x = bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8X', [10, 0, 0, 0], [0, 0, 0, 0], u24le(511), u24le(255));
  assert.deepEqual(sniffImage(vp8x), { mimeType: 'image/webp', width: 512, height: 256 });
  const bits = (100 - 1) | ((50 - 1) << 14);
  const vp8l = bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8L', [0, 0, 0, 0], [0x2f], [bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >>> 24) & 255]);
  assert.deepEqual(sniffImage(vp8l), { mimeType: 'image/webp', width: 100, height: 50 });
  const vp8 = bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8 ', [0, 0, 0, 0], new Array(6).fill(0), [0x40, 0x01], [0xf0, 0x00]);
  assert.deepEqual(sniffImage(vp8), { mimeType: 'image/webp', width: 320, height: 240 });
});

test('GIF: logical screen size', () => {
  assert.deepEqual(sniffImage(bytes('GIF89a', [0x20, 0x00, 0x10, 0x00])), { mimeType: 'image/gif', width: 32, height: 16 });
});

test('anything else is not an image, whatever it claims', () => {
  assert.equal(sniffImage(bytes('<html><body>not an image</body></html>')), null);
  assert.equal(sniffImage(bytes('%PDF-1.7 ...............')), null);
  assert.equal(sniffImage(new Uint8Array()), null);
});

test('data: URLs are decoded; web addresses and other schemes are not', () => {
  const parsed = parseDataUrl('data:image/png;base64,aGVsbG8=');
  assert.equal(parsed?.declaredType, 'image/png');
  assert.equal(new TextDecoder().decode(parsed!.data), 'hello');
  assert.equal(parseDataUrl('https://example.com/cat.png'), null);
  assert.equal(parseDataUrl('http://169.254.169.254/latest/meta-data'), null);
  assert.equal(parseDataUrl('file:///etc/passwd'), null);
  assert.equal(parseDataUrl('data:image/png,not-base64'), null);
});

test('sizes are WIDTHxHEIGHT within 64–4096 pixels a side', () => {
  assert.deepEqual(parseSize('1024x768'), { width: 1024, height: 768 });
  assert.equal(parseSize('32x32'), null);
  assert.equal(parseSize('5000x5000'), null);
  assert.equal(parseSize('1024'), null);
  assert.equal(parseSize('1024X1024'), null);
});
