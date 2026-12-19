import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeDevice } from '../../src/lib/device.ts';
import { avatarSrc } from '../../src/lib/avatar.ts';

test('devices are described in plain words', () => {
  assert.equal(describeDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36'), 'Chrome on macOS');
  assert.equal(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'), 'Safari on iOS');
  assert.equal(describeDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0'), 'Edge on Windows');
  assert.equal(describeDevice('Mozilla/5.0 (Linux; Android 15) Gecko/20100101 Firefox/140.0'), 'Firefox on Android');
  assert.equal(describeDevice('node'), 'Script or app');
  assert.equal(describeDevice(null), 'Unknown device');
});

test('pictures are served through the checked route, versioned by file', () => {
  const id = '11111111-2222-3333-4444-555555555555';
  assert.equal(avatarSrc({ id, avatar_path: `avatars/${id}/0123456789abcdef01234567.webp` }), `/api/avatar/${id}?v=0123456789abcdef01234567`);
  assert.equal(avatarSrc({ id, avatar_path: null }), null);
  assert.equal(avatarSrc(null), null);
});
