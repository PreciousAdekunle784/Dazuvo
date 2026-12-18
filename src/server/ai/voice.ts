import 'server-only';
import { getSession, type Session } from '@/server/auth/session';
import { loadConnections } from './connections';
import { loadAiSettings, providerReady, type AiSettings } from './catalog';
import type { AiConnection, SpeechToTextAdapter, TextToSpeechAdapter } from './types';

type Refusal = { error: { status: number; body: Record<string, string> } };
type Ready<A> = { error?: undefined; session: Session; settings: AiSettings; connection: AiConnection; adapter: A; model: string };

/** Shared checks for the voice endpoints: a signed-in, active person and a configured service. */
async function base(): Promise<Refusal | { session: Session; settings: AiSettings }> {
  const session = await getSession();
  if (!session) return { error: { status: 401, body: { error: 'unauthorized' } } };
  if (session.profile.account_status !== 'active') return { error: { status: 403, body: { error: 'forbidden' } } };
  const settings = await loadAiSettings();
  if (!settings) return { error: { status: 503, body: { error: 'not_configured', message: 'Voice isn’t set up on this server.' } } };
  return { session, settings };
}

export async function transcriptionContext(): Promise<Refusal | Ready<SpeechToTextAdapter>> {
  const b = await base();
  if ('error' in b) return b;
  const connection = (await loadConnections()).get(b.settings.stt_provider);
  if (!b.settings.dictation_enabled || !providerReady(connection) || !connection.stt || !b.settings.stt_model) {
    return { error: { status: 503, body: { error: 'not_configured', message: 'Voice input isn’t available right now.' } } };
  }
  return { ...b, connection, adapter: connection.stt, model: b.settings.stt_model };
}

export async function speechContext(): Promise<Refusal | Ready<TextToSpeechAdapter>> {
  const b = await base();
  if ('error' in b) return b;
  const connection = (await loadConnections()).get(b.settings.tts_provider);
  if (!b.settings.voice_mode_enabled || !providerReady(connection) || !connection.tts || !b.settings.tts_model || !b.settings.tts_voices.length) {
    return { error: { status: 503, body: { error: 'not_configured', message: 'Spoken replies aren’t available right now.' } } };
  }
  return { ...b, connection, adapter: connection.tts, model: b.settings.tts_model };
}
