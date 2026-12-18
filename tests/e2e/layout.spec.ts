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
