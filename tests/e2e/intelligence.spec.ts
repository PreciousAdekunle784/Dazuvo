import { test, expect, type Page } from '@playwright/test';
import { collectErrors, createUser, seedAi, service, setPolicy, signIn, uniqueEmail, userWithWorkspace } from './helpers';

/*
 * Conversations, run against the development-only test provider
 * (DAZUVO_TEST_AI=true, set in playwright.config.ts; seeded as the "Test echo" model,
 * which DAZUVO Auto routes every request to by default). It is not AI:
 * it echoes the request and labels every reply as a test, so these tests check the
 * product's plumbing (streaming, stop, retry, persistence, privacy), not answers.
 */

test.beforeAll(async () => {
  await setPolicy({});
  // Only the test echo model is on, so the composer shows the "test provider" note.
  await seedAi({}, { enabled: { fast: false, reasoning: false, creative: false, offline: false } });
});
test.afterAll(() => seedAi());

const composer = (page: Page) => page.getByRole('textbox', { name: 'Message DAZUVO' });
const replies = (page: Page) => page.getByRole('article', { name: 'DAZUVO’s reply' });

async function send(page: Page, text: string) {
  await composer(page).fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
}

async function conversationId(page: Page) {
  await expect(page).toHaveURL(/\/app\/c\/[0-9a-f-]{36}/, { timeout: 20_000 });
  return page.url().split('/app/c/')[1]!.split(/[?#]/)[0]!;
}

test('a conversation streams, persists, retries, opens as a document and continues', async ({ page }) => {
  const errors = collectErrors(page);
  await userWithWorkspace(page, 'convo', 'Convo Co');
  await expect(page.getByText('Test provider (not AI)')).toBeVisible();

  await send(page, 'Plan our spring menu launch [long]');
  const id = await conversationId(page);
  const reply = replies(page).last();
  await expect(reply).toContainText('Test provider: this reply is not AI.', { timeout: 20_000 });
  await expect(reply.getByText('Test provider · not AI')).toBeVisible();
  await expect(reply).toHaveAttribute('data-status', 'complete');

  // Stored: one user turn, one finished reply from the (labelled) test provider.
  const { data: rows } = await service.from('messages').select('role, status, provider').eq('conversation_id', id).order('created_at');
  expect(rows).toEqual([
    { role: 'user', status: 'complete', provider: null },
    { role: 'assistant', status: 'complete', provider: 'test' },
  ]);
  const { data: convo } = await service.from('conversations').select('title').eq('id', id).single();
  expect(convo!.title).toBe('Plan our spring menu launch [long]');

  // Long, structured replies open in the document view, with an outline.
  await reply.getByRole('button', { name: 'Open as document' }).click();
  const doc = page.getByRole('complementary', { name: 'Document view' });
  await expect(doc).toBeVisible();
  await expect(doc.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Recommendations' })).toBeVisible();
  await doc.getByRole('button', { name: 'Close document' }).click();
  await expect(doc).toBeHidden();

  // Retry replaces the latest reply rather than adding another.
  await reply.getByRole('button', { name: 'Retry' }).click();
  await expect(replies(page).last()).toHaveAttribute('data-status', 'complete', { timeout: 20_000 });
  await expect(replies(page)).toHaveCount(1);
  await expect.poll(async () => (await service.from('messages').select('id').eq('conversation_id', id)).data?.length).toBe(2);

  // It survives a reload, and the conversation continues with its history.
  await page.reload();
  await expect(replies(page)).toHaveCount(1);
  await send(page, 'And what about pricing?');
  await expect(replies(page).last()).toContainText('Earlier turns in this conversation: 2.', { timeout: 20_000 });
  expect(errors).toEqual([]);
});

test('stop keeps the partial reply; a failed reply says so and can be retried', async ({ page }) => {
  await userWithWorkspace(page, 'stop', 'Stop Co');
  await send(page, 'Write slowly [slow]');
  const id = await conversationId(page);
  const stop = page.getByRole('button', { name: 'Stop generating' });
  // The DAZUVO mark on the reply follows its lifecycle: generating while text arrives, at rest once stopped.
  const mark = replies(page).last().locator('.dz-mark');
  await expect(replies(page).last()).toContainText('Test provider', { timeout: 20_000 });
  await expect(mark).toHaveAttribute('data-state', 'generating');
  await stop.click();
  await expect(replies(page).last()).toHaveAttribute('data-status', 'stopped');
  await expect(mark).toHaveAttribute('data-state', 'idle');
  await expect(page.getByText('Stopped. What’s above was kept.')).toBeVisible();
  await expect
    .poll(async () => (await service.from('messages').select('status').eq('conversation_id', id).eq('role', 'assistant').single()).data?.status)
    .toBe('stopped');

  await send(page, 'This one breaks [fail]');
  await expect(replies(page).last()).toHaveAttribute('data-status', 'error', { timeout: 20_000 });
  await expect(replies(page).last().locator('.dz-mark')).toHaveAttribute('data-state', 'error');
  await expect(replies(page).last().getByRole('alert')).toBeVisible();
  await expect(replies(page).last().getByRole('button', { name: 'Retry' })).toBeVisible();
});

test('rename, save, archive, search and delete a conversation', async ({ page }) => {
  await userWithWorkspace(page, 'manage', 'Manage Co');
  await send(page, 'Ideas for a loyalty card');
  const id = await conversationId(page);
  await expect(replies(page).last()).toHaveAttribute('data-status', 'complete', { timeout: 20_000 });

  // Rename in place.
  await page.getByRole('button', { name: 'Ideas for a loyalty card', exact: true }).click();
  const name = page.getByRole('textbox', { name: 'Conversation name' });
  await name.fill('Loyalty programme');
  await name.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Loyalty programme' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Navigation' }).getByRole('link', { name: 'Loyalty programme' })).toBeVisible();

  // Save.
  await page.getByRole('button', { name: 'Save conversation' }).click();
  await expect(page.getByRole('button', { name: 'Remove from saved' })).toBeVisible();
  await expect.poll(async () => (await service.from('conversations').select('saved_at').eq('id', id).single()).data?.saved_at).not.toBeNull();

  // Search finds it by what was said, in the palette and on the Conversations page.
  await page.getByRole('button', { name: /^Search/ }).click();
  await page.getByRole('combobox').fill('loyalty card');
  await expect(page.getByRole('option', { name: /Loyalty programme/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto('/app/intelligence?q=loyalty');
  await expect(page.getByRole('main').getByRole('link', { name: /Loyalty programme/ })).toBeVisible();
  await page.goto('/app/intelligence?filter=saved');
  await expect(page.getByRole('main').getByRole('link', { name: /Loyalty programme/ })).toBeVisible();

  // Archive from the list; it moves to Archived and can be restored.
  await page.goto('/app/intelligence');
  await page.getByRole('button', { name: 'Archive “Loyalty programme”' }).click();
  await expect(page.getByRole('main').getByRole('link', { name: /Loyalty programme/ })).toHaveCount(0);
  await page.goto('/app/intelligence?filter=archived');
  await page.getByRole('button', { name: 'Restore “Loyalty programme”' }).click();
  await expect(page.getByRole('main').getByRole('link', { name: /Loyalty programme/ })).toHaveCount(0);

  // Delete asks first, then removes it and its messages.
  await page.goto('/app/intelligence');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete “Loyalty programme”' }).click();
  await expect(page).toHaveURL(/deleted=1/);
  await expect(page.getByRole('main').getByRole('link', { name: /Loyalty programme/ })).toHaveCount(0);
  const { data } = await service.from('messages').select('id').eq('conversation_id', id);
  expect(data).toEqual([]);
});

test('a conversation can be deleted from the sidebar, open or not', async ({ page }) => {
  await userWithWorkspace(page, 'sidedel', 'Side Delete Co');
  await send(page, 'First chat');
  const first = await conversationId(page);
  await expect(replies(page).last()).toHaveAttribute('data-status', 'complete', { timeout: 20_000 });
  await page.getByRole('link', { name: 'New conversation' }).click();
  await send(page, 'Second chat');
  await expect(page).not.toHaveURL(new RegExp(first));
  const second = await conversationId(page);
  await expect(replies(page).last()).toHaveAttribute('data-status', 'complete', { timeout: 20_000 });
  const sidebar = page.getByRole('complementary', { name: 'Navigation' });

  // Cancelling keeps it.
  page.once('dialog', (d) => d.dismiss());
  await sidebar.getByRole('button', { name: 'Delete conversation “First chat”' }).click();
  await expect(sidebar.getByRole('link', { name: 'First chat' })).toBeVisible();

  // Another conversation: it leaves the list and this one stays open.
  page.once('dialog', (d) => d.accept());
  await sidebar.getByRole('button', { name: 'Delete conversation “First chat”' }).click();
  await expect(sidebar.getByRole('link', { name: 'First chat' })).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(second));
  expect((await service.from('messages').select('id').eq('conversation_id', first)).data).toEqual([]);

  // The open one: back to a new conversation.
  page.once('dialog', (d) => d.accept());
  await sidebar.getByRole('button', { name: 'Delete conversation “Second chat”' }).click();
  await expect(page).toHaveURL(/\/app\?deleted=1/);
  await expect(sidebar.getByRole('link', { name: 'Second chat' })).toHaveCount(0);
  expect((await service.from('conversations').select('id').eq('id', second)).data).toEqual([]);
});

test('research mode shows sources and is listed under Research', async ({ page }) => {
  await userWithWorkspace(page, 'research', 'Research Co');
  await page.getByRole('radio', { name: 'Research' }).click();
  await send(page, 'Who else roasts coffee in Leeds?');
  const id = await conversationId(page);
  await expect(page.locator('.dz-convo__title').getByText('Research')).toBeVisible();
  const sources = replies(page).last().getByRole('list', { name: 'Sources' });
  await expect(sources.getByRole('link')).toHaveCount(2, { timeout: 20_000 });
  await expect(sources.getByRole('link').first()).toHaveAttribute('rel', /noopener/);
  await expect
    .poll(async () => ((await service.from('messages').select('sources').eq('conversation_id', id).eq('role', 'assistant').single()).data?.sources as unknown[] | undefined)?.length)
    .toBe(2);
  await page.goto('/app/research');
  await expect(page.getByRole('main').getByRole('link', { name: /Who else roasts coffee/ })).toBeVisible();
});

test('a file attached to a message reaches the reply and stays private', async ({ page }) => {
  const { workspaceId } = await userWithWorkspace(page, 'attach', 'Attach Co');
  await page.locator('.dz-composer input[type=file]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Opening hours: 7am to 4pm.') });
  await expect(page.getByRole('list', { name: 'Attachments' }).getByText('notes.txt')).toBeVisible();
  await composer(page).fill('Summarise the attached notes');
  // Sending waits until the upload has finished.
  await expect(page.locator('.dz-composer .dz-attachment')).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Send message' }).click();
  await conversationId(page);
  await expect(replies(page).last()).toContainText('Attachments received: notes.txt.', { timeout: 20_000 });
  await expect(page.getByRole('article', { name: 'Your message' }).getByText('notes.txt')).toBeVisible();
  const { data } = await service.from('assets').select('kind, status, storage_path').eq('workspace_id', workspaceId).single();
  expect(data).toMatchObject({ kind: 'chat_attachment', status: 'ready' });
  const pub = await page.request.get(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/workspace-files/${data!.storage_path}`);
  expect(pub.ok()).toBe(false);
});

test('conversations are private: another account cannot open, answer or delete one', async ({ page, browser }) => {
  await userWithWorkspace(page, 'owner', 'Owner Co');
  await send(page, 'Our private plans');
  const id = await conversationId(page);
  await expect(replies(page).last()).toHaveAttribute('data-status', 'complete', { timeout: 20_000 });

  const other = await browser.newPage();
  const email = uniqueEmail('snoop');
  await createUser(email);
  await signIn(other, email);
  await expect(other).toHaveURL(/\/onboarding/);
  // Signed in but outside the workspace: the conversation does not exist for them.
  const reply = await other.request.post(`/api/conversations/${id}/reply`, { data: {} });
  expect([403, 404]).toContain(reply.status());
  await other.close();

  // Signed out: the reply endpoint refuses.
  const anon = await browser.newContext();
  const res = await anon.request.post(`http://localhost:3000/api/conversations/${id}/reply`, { data: {} });
  expect(res.status()).toBe(401);
  await anon.close();
  const { data } = await service.from('messages').select('id').eq('conversation_id', id);
  expect(data!.length).toBe(2);
});

test('the sidebar collapses to a rail and remembers it', async ({ page }) => {
  await userWithWorkspace(page, 'rail', 'Rail Co');
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(page.locator('.dz')).toHaveAttribute('data-rail', '');
  await page.reload();
  await expect(page.locator('.dz')).toHaveAttribute('data-rail', '');
  await expect(page.getByRole('link', { name: 'Research' })).toBeVisible();
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(page.locator('.dz')).not.toHaveAttribute('data-rail', '');
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('a conversation fits a phone, with the composer docked', async ({ page }) => {
    await userWithWorkspace(page, 'phone', 'Phone Co');
    await send(page, 'Quick idea for a weekend offer [long]');
    await conversationId(page);
    await expect(replies(page).last()).toHaveAttribute('data-status', 'complete', { timeout: 20_000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
    const box = await composer(page).boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(844);
    await replies(page).last().getByRole('button', { name: 'Open as document' }).click();
    await expect(page.getByRole('complementary', { name: 'Document view' })).toBeVisible();
    await page.getByRole('button', { name: 'Close document' }).click();
  });
});
