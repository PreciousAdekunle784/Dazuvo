import { test, expect } from '@playwright/test';
import { service, setPolicy, userWithWorkspace } from './helpers';

/*
 * What people see while no AI provider is connected: the state production is in today.
 * These run only against a server started WITHOUT the test provider, for example:
 *   npm run dev   (then)   E2E_AI_OFF=true npx playwright test ai-off
 * The default run (test provider on) skips them.
 */
test.skip(process.env.E2E_AI_OFF !== 'true', 'Needs a server without the test provider (E2E_AI_OFF=true).');
test.beforeAll(() => setPolicy({}));

test('without AI, nothing pretends to answer', async ({ page }) => {
  const { workspaceId } = await userWithWorkspace(page, 'aioff', 'Offline Co');
  // One quiet line says so; the composer is visibly inert and nothing in it works.
  await expect(page.getByRole('note').filter({ hasText: 'AI isn’t connected yet' })).toBeVisible();
  const box = page.getByRole('textbox', { name: /Message DAZUVO/ });
  await expect(box).toBeDisabled();
  await expect(box).toHaveAccessibleDescription('AI isn’t connected yet');
  await expect(page.getByRole('button', { name: /Send message/ })).toBeDisabled();
  for (const control of ['Attach files', 'Dictate', 'Start voice mode']) await expect(page.getByRole('button', { name: control })).toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'Research' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Model: / })).toHaveCount(0);
  // No explanations or task lists below it.
  await expect(page.getByText(/Start from your business|starting points|Workspace setup is on step/i)).toHaveCount(0);

  // The reply endpoint refuses rather than inventing an answer.
  const { data: convo } = await service
    .from('conversations')
    .insert({ workspace_id: workspaceId, created_by: (await service.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).single()).data!.user_id, title: 'Offline' })
    .select('id')
    .single();
  const res = await page.request.post(`/api/conversations/${convo!.id}/reply`, { data: {} });
  expect(res.status()).toBe(503);
  expect((await res.json()).error).toBe('not_configured');

  await page.goto('/app/research');
  await expect(page.getByText(/Research isn’t available yet/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'New research' })).toHaveCount(0);
});
