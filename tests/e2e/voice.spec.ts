import { test, expect, type Page } from '@playwright/test';
import { collectErrors, fakeMicrophone, MODEL, seedAi, service, setPolicy, userWithWorkspace } from './helpers';

/*
 * Dictation and voice mode, end to end. The microphone is a generated tone the
 * test turns up and down (fakeMicrophone); the browser really records it with
 * MediaRecorder and uploads it, and transcription and speech come from
 * tests/mock-model-server.mjs through the real adapters. The mock's transcript
 * is fixed, which is what lets the tests check the text that comes back.
 */
const TRANSCRIPT = 'Draft a short note to the team about Friday.';

test.beforeAll(() => setPolicy({}));
test.beforeEach(() => seedAi());
test.afterAll(() => seedAi());

const composer = (page: Page) => page.getByRole('textbox', { name: 'Message DAZUVO' });
const replies = (page: Page) => page.getByRole('article', { name: 'DAZUVO’s reply' });
const speak = (page: Page) => page.evaluate(() => (window as unknown as { __mic: { speak(): void } }).__mic.speak());
const silence = (page: Page) => page.evaluate(() => (window as unknown as { __mic: { silence(): void } }).__mic.silence());

test('dictation records, transcribes into the composer for review, and never sends by itself', async ({ page }) => {
  const errors = collectErrors(page);
  await fakeMicrophone(page);
  const { id: userId } = await userWithWorkspace(page, 'dictate', 'Dictate Co');

  // Cancel throws the recording away: nothing is uploaded, nothing is typed.
  let uploads = 0;
  page.on('request', (r) => r.url().includes('/api/voice/transcribe') && uploads++);
  await page.getByRole('button', { name: 'Dictate' }).click();
  await expect(page.getByRole('button', { name: 'Cancel recording' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel recording' }).click();
  await expect(page.getByRole('button', { name: 'Dictate' })).toBeVisible();
  await expect(composer(page)).toHaveValue('');
  expect(uploads).toBe(0);

  // Record, with a live duration and waveform, then stop: the words land in the composer.
  await composer(page).fill('Please:');
  await page.getByRole('button', { name: 'Dictate' }).click();
  await speak(page);
  await expect(page.locator('.dz-rec__time')).toHaveText(/0:0[1-9]/, { timeout: 5_000 });
  await expect.poll(() => page.locator('.dz-wave__bar').evaluateAll((bars) => bars.some((b) => (b as HTMLElement).style.transform !== 'scaleY(0.06)'))).toBe(true);
  await page.getByRole('button', { name: 'Stop recording and transcribe' }).click();
  await expect(composer(page)).toHaveValue(`Please: ${TRANSCRIPT}`);
  await expect(composer(page)).toBeFocused();
  expect(uploads).toBe(1);

  // Nothing was sent; the text can be edited first.
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/app$/);
  await composer(page).fill(`${TRANSCRIPT} Keep it brief.`);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(replies(page).last()).toContainText('Keep it brief.', { timeout: 20_000 });

  // Transcription is logged for administrators without the audio or the words.
  const { data: events } = await service.from('ai_requests').select('kind, model, status, audio_ms, characters').eq('user_id', userId).eq('kind', 'transcription');
  expect(events).toHaveLength(1);
  expect(events![0]).toMatchObject({ model: 'mock-whisper', status: 'ok', characters: TRANSCRIPT.length });
  expect(events![0]!.audio_ms).toBeGreaterThan(500);
  expect(errors).toEqual([]);
});

test('dictation sends straight away only for people who turned that on', async ({ page }) => {
  await fakeMicrophone(page);
  const { id } = await userWithWorkspace(page, 'autosend', 'Autosend Co');
  await service.from('profiles').update({ dictation_autosend: true }).eq('id', id);
  await page.reload();
  await page.getByRole('button', { name: 'Dictate' }).click();
  await speak(page);
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Stop recording and transcribe' }).click();
  await expect(page).toHaveURL(/\/app\/c\//, { timeout: 20_000 });
  await expect(page.getByRole('article', { name: 'Your message' }).first()).toContainText(TRANSCRIPT);
});

test('a refused microphone, an unsupported browser and a switched-off service each explain themselves', async ({ page, context }) => {
  await fakeMicrophone(page, 'deny');
  await userWithWorkspace(page, 'micdeny', 'Mic Deny Co');
  await page.getByRole('button', { name: 'Dictate' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Microphone access is blocked' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel recording' })).toHaveCount(0);

  const other = await context.newPage();
  await fakeMicrophone(other, 'unsupported');
  await other.goto('/app');
  const mic = other.getByRole('button', { name: 'Dictate' });
  await expect(mic).toBeDisabled();
  await expect(mic).toHaveAttribute('title', /can’t record audio/);
  await other.close();

  // Switched off by an administrator: no microphone button, and the endpoint refuses.
  await seedAi({ dictation_enabled: false });
  await page.reload();
  await expect(composer(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dictate' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start voice mode' })).toHaveCount(0);
  const res = await page.request.post('/api/voice/transcribe', { multipart: { audio: { name: 'a.webm', mimeType: 'audio/webm', buffer: Buffer.from('x') } } });
  expect(res.status()).toBe(503);
});

test('the voice endpoints refuse people who are signed out and fall back to a configured voice', async ({ page, request }) => {
  const anon = await request.post('/api/voice/speech', { data: { text: 'Hello', voice: 'ember' } });
  expect(anon.status()).toBe(401);
  await userWithWorkspace(page, 'voiceapi', 'Voice API Co');
  // An unknown voice is never passed to the provider: the first configured voice is used instead.
  const unknown = await page.request.post('/api/voice/speech', { data: { text: 'Hello', voice: 'not-a-voice' } });
  expect(unknown.status()).toBe(200);
  const empty = await page.request.post('/api/voice/speech', { data: { text: '   ', voice: 'slate' } });
  expect(empty.status()).toBe(400);
  const ok = await page.request.post('/api/voice/speech', { data: { text: 'Hello there.', voice: 'slate' } });
  expect(ok.status()).toBe(200);
  expect(ok.headers()['content-type']).toContain('audio/');
});

test('voice mode: talk, hear the reply, interrupt, mute, read the transcript and carry on typing', async ({ page }) => {
  await seedAi({ route_fast: MODEL.fast, route_reasoning: MODEL.fast, route_creative: MODEL.fast });
  const errors = collectErrors(page);
  await fakeMicrophone(page);
  await userWithWorkspace(page, 'voicemode', 'Voice Co');
  const speech: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/voice/speech')) speech.push(JSON.parse(r.postData() ?? '{}').text);
  });
  // Every phase voice mode passes through, recorded in the page: a short phase can start and end between two checks.
  await page.evaluate(() => {
    const w = window as unknown as { __phases: string[] };
    w.__phases = [];
    const note = () => {
      const p = document.querySelector('.dz-voice')?.getAttribute('data-phase');
      if (p && w.__phases.at(-1) !== p) w.__phases.push(p);
    };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-phase'] });
  });
  const phases = () => page.evaluate(() => (window as unknown as { __phases: string[] }).__phases);

  await page.getByRole('button', { name: 'Start voice mode' }).click();
  const voice = page.getByRole('dialog', { name: 'Voice mode' });
  await expect(voice).toHaveAttribute('data-phase', 'listening');
  await expect(voice.getByText('Listening')).toBeVisible();

  // Speak, then pause: the turn ends by itself, is transcribed and sent in a new conversation.
  await speak(page);
  await page.waitForTimeout(700);
  await silence(page);
  await expect(page).toHaveURL(/\/app\/c\/[0-9a-f-]{36}/, { timeout: 20_000 });
  const id = page.url().split('/app/c/')[1]!.split(/[?#]/)[0]!;

  // Voice mode carries on in the conversation and reads the reply aloud, sentence by sentence.
  await expect(voice).toBeVisible();
  await expect.poll(async () => phases(), { timeout: 20_000 }).toContain('speaking');
  await expect.poll(() => speech.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  expect(speech[0]).toContain('Mock model server reply (not AI).');
  expect(speech.join(' ')).not.toMatch(/[*#`]/);
  await expect(voice).toHaveAttribute('data-phase', 'listening', { timeout: 20_000 });

  // The transcript shows both sides.
  await voice.getByRole('button', { name: 'Show transcript' }).click();
  const transcript = voice.getByRole('list', { name: 'Transcript' });
  await expect(transcript).toContainText(TRANSCRIPT);
  await expect(transcript).toContainText('Mock model server reply');

  // Send by button this time, with a slow reply, and interrupt it mid-way.
  await speak(page);
  await page.waitForTimeout(400);
  await voice.getByRole('button', { name: 'Send', exact: true }).click();
  await silence(page);
  await expect(voice.getByRole('button', { name: 'Interrupt' })).toBeVisible({ timeout: 20_000 });
  await voice.getByRole('button', { name: 'Interrupt' }).click();
  await expect(voice).toHaveAttribute('data-phase', 'listening');

  // Mute and unmute.
  await voice.getByRole('button', { name: 'Turn microphone off' }).click();
  await expect(voice).toHaveAttribute('data-phase', 'muted');
  await expect(voice.getByText('Microphone off')).toBeVisible();
  await voice.getByRole('button', { name: 'Turn microphone on' }).click();
  await expect(voice).toHaveAttribute('data-phase', 'listening');

  // End: the same conversation continues in text, with the spoken turns in it.
  await voice.getByRole('button', { name: 'End voice mode' }).click();
  await expect(voice).toBeHidden();
  await expect(page.getByRole('article', { name: 'Your message' })).toHaveCount(2);
  await composer(page).fill('Now in writing.');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(replies(page).last()).toContainText('Now in writing.', { timeout: 20_000 });
  const { data: rows } = await service.from('messages').select('role, content').eq('conversation_id', id).eq('role', 'user').order('created_at');
  expect(rows!.map((r) => r.content)).toEqual([TRANSCRIPT, TRANSCRIPT, 'Now in writing.']);

  // Nothing keeps the microphone open after voice mode ends.
  const open = await page.evaluate(() => (window as unknown as { __streams: MediaStream[] }).__streams.flatMap((s) => s.getTracks()).filter((t) => t.readyState === 'live').length);
  expect(open).toBe(0);
  expect(errors).toEqual([]);
});

test('voice mode is offered only when speech services are configured', async ({ page }) => {
  await seedAi({ tts_voices: [] });
  await userWithWorkspace(page, 'novoice', 'No Voice Co');
  await expect(page.getByRole('button', { name: 'Dictate' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start voice mode' })).toHaveCount(0);
});

test('the site’s permissions policy lets its own pages use the microphone, and nothing else', async ({ page }) => {
  const res = await page.goto('/');
  const policy = res?.headers()['permissions-policy'] ?? '';
  expect(policy).toContain('microphone=(self)');
  expect(policy).toContain('camera=()');
  expect(policy).toContain('geolocation=()');
  // What Chromium itself decides from that header (the fake microphone in other tests doesn't go through it).
  const allowed = await page.evaluate(() => {
    const d = document as unknown as { featurePolicy?: { allowsFeature(f: string): boolean } };
    return d.featurePolicy ? d.featurePolicy.allowsFeature('microphone') : null;
  });
  expect(allowed).not.toBe(false);
});
