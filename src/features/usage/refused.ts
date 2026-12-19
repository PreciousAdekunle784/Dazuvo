import { announceLimit, limitFromResult } from '@/lib/usage';

/**
 * A refused send: opens the limit pop-up when the allowance is spent, and
 * returns the message to show. The composer shows nothing more for a spent
 * allowance (the pop-up and the composer's own notice say it); voice mode,
 * which has no notice, still gets the words.
 */
export function refused(r: { message: string; code?: string; usage?: { reason: string; resetsAt: string | null } }, opts: { quiet?: boolean } = {}): string {
  const limit = limitFromResult(r);
  if (!limit) return r.message;
  announceLimit(limit);
  return opts.quiet ? '' : r.message;
}
