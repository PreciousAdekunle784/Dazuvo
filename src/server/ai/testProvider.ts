import 'server-only';
import { AiProviderError, type ChatAdapter, type AiStreamEvent, type AiStreamInput } from './types';

/**
 * Development and test only (see testConnectionAllowed in connections.ts).
 * It is not AI: it echoes the request back in labelled, deterministic text so
 * streaming, stop, retry, attachments and sources can be exercised in tests.
 *
 * Control words in the latest message:
 *   [fail]   the provider throws, to test error handling
 *   [slow]   chunks arrive slowly, to test stopping mid-reply
 *   [long]   a long, structured reply, to test the document view
 */
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(t);
      resolve();
    });
  });

function replyFor(input: AiStreamInput): string {
  const last = input.messages.filter((m) => m.role === 'user').at(-1)?.content ?? '';
  const lines = [
    '**Test provider: this reply is not AI.**',
    '',
    `You wrote: “${last.replace(/\[(fail|slow|long)\]/g, '').trim().slice(0, 400)}”`,
    '',
    `Model: ${input.model}.`,
    `Earlier turns in this conversation: ${input.messages.length - 1}.`,
    `Business Brain context sent: ${input.system.includes('# Business context') ? 'yes' : 'no'}.`,
  ];
  if (input.attachments?.length) lines.push(`Attachments received: ${input.attachments.map((a) => a.name).join(', ')}.`);
  const sent = input.messages.flatMap((m) => m.attachments ?? []);
  if (sent.length) lines.push(`Images received with messages: ${sent.length}.`);
  if (input.webSearch) lines.push('Research mode: on.');
  if (last.includes('[long]')) {
    lines.push('', '## Findings', '', 'First test finding.', '', '## Recommendations', '', '1. First test recommendation.', '2. Second test recommendation.', '');
    lines.push('| Item | Value |', '| --- | --- |', '| Test row | 1 |', '| Test row | 2 |', '');
    for (let i = 0; i < 12; i++) lines.push(`Test paragraph ${i + 1} to make this reply long enough for the document view.`);
  }
  return lines.join('\n');
}

export function createTestChat(): ChatAdapter {
  return {
    async *stream(input): AsyncIterable<AiStreamEvent> {
      const last = input.messages.filter((m) => m.role === 'user').at(-1)?.content ?? '';
      if (last.includes('[fail]')) throw new AiProviderError('The test provider was asked to fail.');
      const delay = last.includes('[slow]') ? 250 : 15;
      if (input.webSearch) {
        yield { type: 'source', title: 'Test source one', url: 'https://example.com/test-source-1' };
        yield { type: 'source', title: 'Test source two', url: 'https://example.com/test-source-2' };
      }
      const words = replyFor(input).split(/(?<=\s)/);
      for (const w of words) {
        if (input.signal.aborted) return;
        await sleep(delay, input.signal);
        if (input.signal.aborted) return;
        yield { type: 'text', text: w };
      }
      yield { type: 'usage', inputTokens: 0, outputTokens: words.length };
    },
  };
}
