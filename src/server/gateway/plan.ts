import 'server-only';
import { lockedFeatureMessage, lockedModelMessage, type Feature } from '@/server/billing/entitlements';
import { ApiError, errors } from './errors';
import { reserveCredits } from '@/server/billing/credits';
import type { Quantities, UsageKind } from '@/server/ai/pricing';
import type { ApiCaller } from './auth';

/** A refusal when the workspace's plan doesn't include this capability, else null. */
export function featureRefusal(caller: ApiCaller, feature: Feature): ApiError | null {
  return caller.plan.features.has(feature) ? null : errors.forbidden(lockedFeatureMessage(feature), 'feature_not_in_plan');
}

/** A refusal when the workspace's plan doesn't include this model, else null. */
export function modelRefusal(caller: ApiCaller, model: { id: string; display_name: string }): ApiError | null {
  return caller.plan.models.has(model.id) ? null : errors.forbidden(lockedModelMessage(model.display_name), 'model_not_in_plan');
}

/**
 * Holds the credits a request is expected to cost, against the key creator's
 * hourly window and the workspace's month. Returns the hold, or the refusal to
 * record and throw: 429 usage_limit_reached with when it resets, or 503 when
 * the allowance couldn't be checked.
 */
export async function holdCredits(
  caller: ApiCaller,
  r: { modelId: string | null; kind: UsageKind; estimate: Quantities; requestId: string; ttlSeconds?: number },
): Promise<{ reservationId: string | null; refusal?: undefined } | { refusal: ApiError }> {
  if (!caller.userId) return { refusal: errors.forbidden('The person who created this key is no longer in the workspace. Create a new key.', 'key_owner_missing') };
  const hold = await reserveCredits(caller.admin, { workspaceId: caller.workspaceId, userId: caller.userId, ...r });
  if (hold.ok) return { reservationId: hold.reservationId };
  if (hold.status === 503) return { refusal: new ApiError(503, 'service_unavailable', hold.code, hold.message, { retryAfter: hold.retryAfter }) };
  return {
    refusal: new ApiError(429, 'rate_limit_error', hold.code, hold.message, {
      retryAfter: hold.retryAfter,
      details: { reason: hold.reason, resets_at: hold.resetsAt, credits: hold.credits },
    }),
  };
}
