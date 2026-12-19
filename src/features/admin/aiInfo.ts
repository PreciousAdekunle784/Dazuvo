import 'server-only';
import type { AiConnection } from '@/server/ai/provider';
import type { ConnectionInfo } from './AiForms';

/** What the admin pages show about a provider: its state, never its key. */
export function connectionInfo(c: AiConnection): ConnectionInfo {
  return {
    id: c.id,
    label: c.label,
    kind: c.kind,
    builtin: c.builtin,
    configured: c.configured,
    ready: c.configured && c.enabled && c.authorised,
    problem: c.problem ?? null,
    enabled: c.enabled,
    authorised: c.authorised,
    supportsWebSearch: c.supportsWebSearch,
    chat: c.offers.includes('chat'),
    stt: c.offers.includes('stt'),
    tts: c.offers.includes('tts'),
    images: c.offers.includes('images'),
    video: c.offers.includes('video'),
    canList: !!(c.listModels || c.probe),
  };
}
