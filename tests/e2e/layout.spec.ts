import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { userWithWorkspace, setPolicy } from './helpers';
test.use({ viewport: { width: 390, height: 844 } });
test('no page scrolls sideways on a phone', async ({ page }) => {
  await setPolicy({});
  const { email } = await userWithWorkspace(page, 'layout', 'Layout Co');
  execFileSync('node', ['--experimental-strip-types', '--no-warnings', 'scripts/grant-admin.ts', email]);
  const bad: string[] = [];
  for (const path of ['/app', '/app/brain', '/app/brain?tab=brand', '/app/projects', '/app/assets', '/app/team', '/app/settings', '/app/settings?tab=workspace', '/app/strategy', '/admin', '/admin/users', '/admin/registration', '/admin/invitations', '/admin/workspaces', '/admin/audit']) {
    await page.goto(path);
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    if (w > 390) {
      const culprit = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => { if (e.getBoundingClientRect().right <= 392) return false; for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o !== 'visible') return false; } return true; }).slice(0, 6).map((e) => `${e.tagName}.${(e as HTMLElement).className}[${Math.round(e.getBoundingClientRect().width)}]`).join(' | '));
      bad.push(`${path}: ${w} ${culprit}`);
    }
  }
  expect(bad).toEqual([]);
});

test.describe('desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test('the landing page still renders and leads to registration', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await expect(page.locator('h1').first()).toBeVisible();
    const cta = page.locator('a[href^="/register"]').first();
    await expect(cta).toBeVisible();
    await expect(page.locator('a[href="/login"]').first()).toBeAttached();
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('an expired session is sent to sign in with a notice', async ({ page, context }) => {
    await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-eyJhY2Nlc3NfdG9rZW4iOiJleHBpcmVkIn0', url: 'http://localhost:3000' }]);
    await page.goto('/app');
    await expect(page).toHaveURL(/\/login\?next=%2Fapp&expired=1/);
    await expect(page.getByText('Your session ended. Sign in again to continue.')).toBeVisible();
  });
});
