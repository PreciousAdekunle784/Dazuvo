/**
 * The credit engine's plain rules: how a request is estimated before it runs,
 * and how a refusal is worded. Kept free of server imports so the unit tests
 * can use them.
 */

/** Output tokens assumed for a chat request that doesn't set max_tokens. Settlement charges what was actually produced. */
export const CHAT_OUTPUT_ESTIMATE = 1000;
/** Input tokens assumed for each image sent to a chat model. */
const IMAGE_INPUT_ESTIMATE = 1000;

export type LimitReason = 'hourly' | 'monthly' | 'too_large';

/** A chat request's estimate: about four characters to a token, plus the reply it may write. */
export function chatEstimate(textChars: number, opts: { images?: number; maxTokens?: number } = {}) {
  return {
    inputTokens: Math.ceil(Math.max(textChars, 0) / 4) + (opts.images ?? 0) * IMAGE_INPUT_ESTIMATE,
    outputTokens: Math.min(opts.maxTokens ?? CHAT_OUTPUT_ESTIMATE, 32_768),
  };
}

const at = (d: Date) => `${d.toISOString().slice(11, 16)} UTC`;
const day = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** What to tell someone whose request was refused, and how long until it could succeed. */
export function describeLimit(reason: LimitReason, resetsAt: string | null, credits: number | null, now = Date.now()) {
  const when = resetsAt ? new Date(resetsAt) : null;
  const seconds = when ? Math.max(Math.ceil((when.getTime() - now) / 1000), 1) : 60;
  if (reason === 'monthly') {
    return {
      retryAfter: seconds,
      message: `This workspace has used its AI credits for this period.${when ? ` They renew on ${day(when)}.` : ''}`,
    };
  }
  if (reason === 'too_large') {
    return {
      retryAfter: seconds,
      message: `This request needs ${credits ?? 'more'} credits, more than an hour’s allowance. Make it smaller (for example, ask for a shorter reply) and try again.`,
    };
  }
  const minutes = Math.max(Math.ceil(seconds / 60), 1);
  return {
    retryAfter: seconds,
    message: `You’ve used this hour’s AI allowance in this workspace.${when ? ` It resets in ${minutes} minute${minutes === 1 ? '' : 's'}, at ${at(when)}.` : ''}`,
  };
}
