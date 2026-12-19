import { cronJson as json, refuseUnlessScheduler } from '@/server/security/cron';
import { sweepJobs } from '@/server/ai/jobs';

/**
 * Scheduled job sweeper: takes the due step of up to 10 jobs (checking on
 * model servers' video jobs, retrying failed steps, and picking up jobs whose
 * worker stopped), and deletes jobs finished over 30 days ago. Called every
 * minute by a scheduler with `Authorization: Bearer <DAZUVO_CRON_SECRET>`; see
 * docs/SELF_HOSTING.md. Answers with counts only.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

async function run(req: Request) {
  const refused = await refuseUnlessScheduler(req);
  if (refused) return refused;
  try {
    const { claimed, purged } = await sweepJobs(10);
    return json(200, { ran_at: new Date().toISOString(), jobs_stepped: claimed, jobs_purged: purged });
  } catch (e) {
    console.error('[jobs] sweep failed:', e);
    return json(503, { error: { code: 'sweep_failed', message: 'The job queue couldn’t be read. It will be tried again on the next run.' } });
  }
}

export const GET = run;
export const POST = run;
