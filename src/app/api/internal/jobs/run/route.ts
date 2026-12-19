import { cronJson as json, refuseUnlessScheduler } from '@/server/security/cron';
import { sweepJobs } from '@/server/ai/jobs';
import { sweepCredits } from '@/server/billing/credits';
import { createAdminClient } from '@/server/supabase/admin';

/**
 * Scheduled sweeper: takes the due step of up to 10 jobs (checking on
 * model servers' video jobs, retrying failed steps, and picking up jobs whose
 * worker stopped), and deletes jobs finished over 30 days ago. Called every
 * minute by a scheduler with `Authorization: Bearer <DAZUVO_CRON_SECRET>`; see
 * docs/SELF_HOSTING.md. Also releases credit holds left by requests that
 * never finished, and writes off expired purchased credits. Answers with counts only.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

async function run(req: Request) {
  const refused = await refuseUnlessScheduler(req);
  if (refused) return refused;
  try {
    const { claimed, purged } = await sweepJobs(10);
    // Credit holds of requests that never finished go back; expired purchased credits are written off.
    const admin = createAdminClient();
    const credits = admin ? await sweepCredits(admin) : { released: 0, expired: 0 };
    return json(200, { ran_at: new Date().toISOString(), jobs_stepped: claimed, jobs_purged: purged, holds_released: credits.released, credit_lots_expired: credits.expired });
  } catch (e) {
    console.error('[jobs] sweep failed:', e);
    return json(503, { error: { code: 'sweep_failed', message: 'The job queue couldn’t be read. It will be tried again on the next run.' } });
  }
}

export const GET = run;
export const POST = run;
