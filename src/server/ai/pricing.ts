/**
 * The cost formulas, kept free of server imports so the unit tests can use them.
 * See usage.ts for where they're applied.
 */
import type { Tables } from '@/lib/database.types';

export type Price = Tables<'ai_prices'>;
export type UsageKind = 'chat' | 'transcription' | 'speech' | 'image_generation' | 'image_edit' | 'video_generation' | 'video_understanding';
export type CostBasis = 'provider_price' | 'self_hosted_estimate' | 'unpriced' | 'not_billable';

export const MODALITY: Record<UsageKind, 'text' | 'image' | 'audio' | 'video'> = {
  chat: 'text',
  transcription: 'audio',
  speech: 'audio',
  image_generation: 'image',
  image_edit: 'image',
  video_generation: 'video',
  video_understanding: 'video',
};

export type Quantities = {
  inputTokens?: number;
  outputTokens?: number;
  images?: number;
  audioMs?: number;
  videoMs?: number;
  characters?: number;
  processingMs?: number;
};

export type Costing = { basis: CostBasis; providerCost: number | null; selfHostedCost: number | null; price: Record<string, unknown> };

export const UNPRICED = (why: string): Costing => ({ basis: 'unpriced', providerCost: null, selfHostedCost: null, price: { missing: why } });
const num = (v: number | string | null | undefined) => (v === null || v === undefined ? null : Number(v));
/** Rounded to the column's precision (8 decimal places of a dollar). */
const usd = (v: number) => Math.round(v * 1e8) / 1e8;

/**
 * What an external provider charged, from its entered prices. Each kind of
 * request is priced by its own unit; a unit the provider doesn't list, or a
 * quantity it didn't report, leaves the request unpriced.
 */
export function providerCost(kind: UsageKind, q: Quantities, p: Price | null): Costing {
  if (!p) return UNPRICED('price');
  const used = (unit: string, value: number) => ({ basis: 'provider_price' as const, providerCost: usd(value), selfHostedCost: null, price: { id: p.id, unit, ...unitPrices(p) } });
  switch (kind) {
    case 'chat':
    case 'video_understanding': {
      const inP = num(p.input_per_mtok);
      const outP = num(p.output_per_mtok);
      if (inP === null && outP === null) return UNPRICED('token_price');
      // Both directions are needed when both are priced: a missing count isn't taken as zero.
      if ((inP !== null && q.inputTokens === undefined) || (outP !== null && q.outputTokens === undefined)) return UNPRICED('token_count');
      return used('mtok', ((q.inputTokens ?? 0) * (inP ?? 0) + (q.outputTokens ?? 0) * (outP ?? 0)) / 1_000_000);
    }
    case 'image_generation':
    case 'image_edit': {
      const each = num(p.per_image);
      if (each === null) return UNPRICED('image_price');
      if (q.images === undefined) return UNPRICED('image_count');
      return used('image', q.images * each);
    }
    case 'transcription': {
      const perMin = num(p.per_audio_minute);
      if (perMin === null) return UNPRICED('audio_price');
      if (q.audioMs === undefined) return UNPRICED('audio_length');
      return used('audio_minute', (q.audioMs / 60_000) * perMin);
    }
    case 'speech': {
      const perM = num(p.per_mchars);
      if (perM === null) return UNPRICED('character_price');
      if (q.characters === undefined) return UNPRICED('character_count');
      return used('mchars', (q.characters / 1_000_000) * perM);
    }
    case 'video_generation': {
      const perS = num(p.per_video_second);
      if (perS === null) return UNPRICED('video_price');
      if (q.videoMs === undefined) return UNPRICED('video_length');
      return used('video_second', (q.videoMs / 1000) * perS);
    }
  }
}

function unitPrices(p: Price) {
  return {
    input_per_mtok: num(p.input_per_mtok),
    output_per_mtok: num(p.output_per_mtok),
    per_image: num(p.per_image),
    per_audio_minute: num(p.per_audio_minute),
    per_mchars: num(p.per_mchars),
    per_video_second: num(p.per_video_second),
  };
}

/**
 * An estimate of a request's share of a rented server: its processing time at
 * the server's hourly rate, divided by how many requests the server is allowed
 * to run at once (1 when no limit is set, which overstates rather than
 * understates). A rented server costs its hourly rate whether busy or idle;
 * this is what the request used of it, not what the rental costs.
 */
export function selfHostedCost(q: Quantities, server: { hourly_cost_usd: number | string | null; max_concurrency: number | null } | null): Costing {
  const rate = num(server?.hourly_cost_usd ?? null);
  if (rate === null) return UNPRICED('hourly_rate');
  if (q.processingMs === undefined) return UNPRICED('processing_time');
  const share = Math.max(server?.max_concurrency ?? 1, 1);
  return { basis: 'self_hosted_estimate', providerCost: null, selfHostedCost: usd(((q.processingMs / 3_600_000) * rate) / share), price: { hourly_cost_usd: rate, max_concurrency: server?.max_concurrency ?? null } };
}

/** When this calendar month (UTC) ends. */
export function monthEnd(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

