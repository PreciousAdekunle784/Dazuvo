import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAT_OUTPUT_ESTIMATE, chatEstimate, describeLimit } from '../../src/server/billing/creditRules.ts';

test('a chat estimate counts four characters to a token, images, and the reply it may write', () => {
  assert.deepEqual(chatEstimate(4001), { inputTokens: 1001, outputTokens: CHAT_OUTPUT_ESTIMATE });
  assert.deepEqual(chatEstimate(0, { images: 2, maxTokens: 50 }), { inputTokens: 2000, outputTokens: 50 });
  assert.equal(chatEstimate(10, { maxTokens: 1_000_000 }).outputTokens, 32_768);
});

test('an hourly refusal says when the hour resets', () => {
  const now = Date.parse('2026-12-19T10:00:00Z');
  const d = describeLimit('hourly', '2026-12-19T10:23:30Z', 5, now);
  assert.equal(d.retryAfter, 1410);
  assert.equal(d.message, 'You’ve used this hour’s AI allowance in this workspace. It resets in 24 minutes, at 10:23 UTC.');
  assert.match(describeLimit('hourly', '2026-12-19T10:00:30Z', 5, now).message, /resets in 1 minute, at/);
});

test('a monthly refusal says when the credits renew; a request too large for an hour says so', () => {
  const now = Date.parse('2026-12-19T10:00:00Z');
  const m = describeLimit('monthly', '2027-01-01T00:00:00Z', 5, now);
  assert.equal(m.message, 'This workspace has used its AI credits for this period. They renew on 1 January.');
  assert.equal(m.retryAfter, 1087200);
  assert.match(describeLimit('too_large', null, 400, now).message, /^This request needs 400 credits, more than an hour’s allowance\./);
});
