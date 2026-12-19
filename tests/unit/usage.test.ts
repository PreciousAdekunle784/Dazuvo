import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeCountdown, formatCountdown, limitCopy, limitFromBody, limitFromResult, share } from '../../src/lib/usage.ts';

const none = { upgrade: false, buyCredits: false, extend: false };

test('the countdown reads m:ss under an hour, h:mm:ss under two days, then days', () => {
  assert.equal(formatCountdown(0), '0:00');
  assert.equal(formatCountdown(-5000), '0:00');
  assert.equal(formatCountdown(59_001), '1:00');
  assert.equal(formatCountdown(23 * 60_000 + 4000), '23:04');
  assert.equal(formatCountdown(3600_000), '1:00:00');
  assert.equal(formatCountdown(26 * 3600_000 + 61_000), '26:01:01');
  assert.equal(formatCountdown(3 * 86400_000 + 4 * 3600_000), '3 days 4 h');
  assert.equal(describeCountdown(30_000), '30 seconds');
  assert.equal(describeCountdown(61_000), '2 minutes');
  assert.equal(describeCountdown(3600_000 + 60_000), '1 hour 1 minute');
  assert.equal(describeCountdown(2 * 86400_000), '2 days');
});

test('the free pop-up uses the brief’s words', () => {
  const c = limitCopy('free', 'hourly', none);
  assert.equal(c.title, 'Your usage limit has been reached');
  assert.equal(c.message, 'You’ve used your available AI capacity for this session. Your free usage will reset automatically when the countdown ends.');
});

test('the paid pop-up offers more capacity only once there is a way to add it', () => {
  assert.equal(limitCopy('paid', 'hourly', none).title, 'You’ve reached your current usage limit');
  assert.equal(limitCopy('paid', 'hourly', none).message, 'Your session allowance has been used. It will reset automatically when the countdown ends.');
  assert.equal(
    limitCopy('paid', 'hourly', { ...none, buyCredits: true }).message,
    'Your session allowance has been used. You can wait for your next reset or add more capacity to continue.',
  );
  assert.match(limitCopy('paid', 'monthly', none).message, /renew automatically/);
});

test('only an allowance refusal from the server opens the pop-up', () => {
  assert.deepEqual(limitFromBody({ error: 'usage_limit_reached', reason: 'hourly', resets_at: '2026-12-19T11:00:00Z' }), { reason: 'hourly', resetsAt: '2026-12-19T11:00:00Z' });
  assert.equal(limitFromBody({ error: 'usage_limit_reached', reason: 'too_large' }), null);
  assert.equal(limitFromBody({ error: 'rate_limited' }), null);
  assert.equal(limitFromBody(null), null);
  assert.deepEqual(limitFromResult({ code: 'usage_limit_reached', usage: { reason: 'monthly', resetsAt: null } }), { reason: 'monthly', resetsAt: null });
  assert.equal(limitFromResult({ code: 'model_unavailable' }), null);
  assert.equal(share(50, 100), 0.5);
  assert.equal(share(150, 100), 1);
  assert.equal(share(1, 0), 1);
});
