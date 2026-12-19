import 'server-only';
import { lockedFeatureMessage, lockedModelMessage, type Feature } from '@/server/billing/entitlements';
import { errors, type ApiError } from './errors';
import type { ApiCaller } from './auth';

/** A refusal when the workspace's plan doesn't include this capability, else null. */
export function featureRefusal(caller: ApiCaller, feature: Feature): ApiError | null {
  return caller.plan.features.has(feature) ? null : errors.forbidden(lockedFeatureMessage(feature), 'feature_not_in_plan');
}

/** A refusal when the workspace's plan doesn't include this model, else null. */
export function modelRefusal(caller: ApiCaller, model: { id: string; display_name: string }): ApiError | null {
  return caller.plan.models.has(model.id) ? null : errors.forbidden(lockedModelMessage(model.display_name), 'model_not_in_plan');
}
