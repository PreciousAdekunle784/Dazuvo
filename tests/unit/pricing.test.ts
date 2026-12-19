import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthEnd, providerCost, selfHostedCost, type Price } from '../../src/server/ai/pricing.ts';

const price = (p: Partial<Price>): Price => ({
  id: 'p1',
  provider_id: 'ext',
  provider_model_id: 'm',
  input_per_mtok: null,
  output_per_mtok: null,
  per_image: null,
  per_audio_minute: null,
  per_mchars: null,
  per_video_second: null,
  source_url: null,
  notes: '',
  created_at: '',
  updated_at: '',
  updated_by: null,
  ...p,
});

test('tokens: input and output at their own prices', () => {
  const c = providerCost('chat', { inputTokens: 2_000_000, outputTokens: 500_000 }, price({ input_per_mtok: 0.5, output_per_mtok: 1.5 }));
  assert.equal(c.basis, 'provider_price');
  assert.equal(c.providerCost, 1.75);
  assert.equal(c.selfHostedCost, null);
  assert.equal(c.price.unit, 'mtok');
  assert.equal(c.price.input_per_mtok, 0.5);
});

test('prices stored as numeric strings are read as numbers', () => {
  const c = providerCost('chat', { inputTokens: 1000, outputTokens: 1000 }, price({ input_per_mtok: '0.25' as never, output_per_mtok: '1' as never }));
  assert.equal(c.providerCost, 0.00125);
});

test('a missing token count is not taken as zero', () => {
  assert.deepEqual(providerCost('chat', { inputTokens: 10 }, price({ input_per_mtok: 1, output_per_mtok: 2 })).price, { missing: 'token_count' });
  // Only input priced: output count isn't needed.
  assert.equal(providerCost('chat', { inputTokens: 1_000_000 }, price({ input_per_mtok: 3 })).providerCost, 3);
});

test('no price, or no price for this unit, leaves the request unpriced', () => {
  assert.deepEqual(providerCost('chat', { inputTokens: 1, outputTokens: 1 }, null), { basis: 'unpriced', providerCost: null, selfHostedCost: null, price: { missing: 'price' } });
  assert.equal(providerCost('image_generation', { images: 1 }, price({ input_per_mtok: 1 })).basis, 'unpriced');
  assert.equal(providerCost('speech', { characters: 10 }, price({ per_audio_minute: 1 })).basis, 'unpriced');
});

test('each kind of request uses its own unit', () => {
  assert.equal(providerCost('image_generation', { images: 3 }, price({ per_image: 0.04 })).providerCost, 0.12);
  assert.equal(providerCost('image_edit', { images: 1 }, price({ per_image: 0.04 })).providerCost, 0.04);
  assert.equal(providerCost('transcription', { audioMs: 90_000 }, price({ per_audio_minute: 0.006 })).providerCost, 0.009);
  assert.equal(providerCost('speech', { characters: 2000 }, price({ per_mchars: 15 })).providerCost, 0.03);
  assert.equal(providerCost('video_generation', { videoMs: 8000 }, price({ per_video_second: 0.5 })).providerCost, 4);
  assert.equal(providerCost('video_understanding', { inputTokens: 1_000_000, outputTokens: 0 }, price({ input_per_mtok: 2, output_per_mtok: 4 })).providerCost, 2);
  assert.deepEqual(providerCost('transcription', {}, price({ per_audio_minute: 0.006 })).price, { missing: 'audio_length' });
});

test('costs are rounded to eight decimal places', () => {
  assert.equal(providerCost('chat', { inputTokens: 1, outputTokens: 0 }, price({ input_per_mtok: 0.123456, output_per_mtok: 0 })).providerCost, 0.00000012);
});

test('self-hosted: processing time at the hourly rate, shared by concurrent requests', () => {
  const c = selfHostedCost({ processingMs: 1_800_000 }, { hourly_cost_usd: 0.85, max_concurrency: 2 });
  assert.equal(c.basis, 'self_hosted_estimate');
  assert.equal(c.selfHostedCost, 0.2125);
  assert.equal(c.providerCost, null);
  assert.deepEqual(c.price, { hourly_cost_usd: 0.85, max_concurrency: 2 });
  // No concurrency limit: the whole server.
  assert.equal(selfHostedCost({ processingMs: 3_600_000 }, { hourly_cost_usd: '1.2', max_concurrency: null }).selfHostedCost, 1.2);
});

test('self-hosted without an hourly rate or a time is unpriced', () => {
  assert.deepEqual(selfHostedCost({ processingMs: 1000 }, null).price, { missing: 'hourly_rate' });
  assert.deepEqual(selfHostedCost({ processingMs: 1000 }, { hourly_cost_usd: null, max_concurrency: 4 }).price, { missing: 'hourly_rate' });
  assert.deepEqual(selfHostedCost({}, { hourly_cost_usd: 1, max_concurrency: 4 }).price, { missing: 'processing_time' });
});

test('the month ends at midnight UTC on the first of the next month', () => {
  assert.equal(monthEnd(new Date('2026-12-19T10:00:00Z')).toISOString(), '2027-01-01T00:00:00.000Z');
  assert.equal(monthEnd(new Date('2026-02-28T23:59:59Z')).toISOString(), '2026-03-01T00:00:00.000Z');
});
