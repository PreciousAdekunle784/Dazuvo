/** Shared AI types (no server-only import, so tests and adapters can use them). */
export type AiRole = 'user' | 'assistant';
export type AiAttachment = { name: string; mimeType: string; data: Uint8Array };
/** A turn of the conversation. `attachments` (images, from API callers) are only sent to models that accept them. */
export type AiMessage = { role: AiRole; content: string; attachments?: AiAttachment[] };

export type AiStreamEvent =
  | { type: 'text'; text: string }
  | { type: 'source'; title: string; url: string }
  | { type: 'usage'; inputTokens?: number; outputTokens?: number };

export type AiStreamInput = {
  /** The provider's own identifier for the model, from the model registry. */
  model: string;
  system: string;
  messages: AiMessage[];
  /** Files attached to the latest user message. Only sent to models that accept attachments. */
  attachments?: AiAttachment[];
  /** Ask for web research. Only sent to models whose connection can search. */
  webSearch?: boolean;
  /** Generation settings from API callers. Adapters pass on the ones their server supports. */
  options?: { temperature?: number; topP?: number; maxTokens?: number; stop?: string[] };
  /**
   * No other deployment is left to try, so a slow start isn't abandoned: the
   * reply is waited for up to the request time limit.
   */
  lastChance?: boolean;
  signal: AbortSignal;
};

/** Text generation. */
export interface ChatAdapter {
  /** Streams the reply. Throws AiProviderError on failure; stops quietly when `signal` aborts. */
  stream(input: AiStreamInput): AsyncIterable<AiStreamEvent>;
}

/** Speech to text. Audio is processed in memory and never stored by DAZUVO. */
export interface SpeechToTextAdapter {
  transcribe(input: { audio: Uint8Array; mimeType: string; fileName: string; model: string; language?: string; signal: AbortSignal }): Promise<{ text: string; durationMs?: number }>;
}

/** Text to speech. Returns encoded audio as a stream, in the format asked for (MP3 when not given) if the server supports it. */
export interface TextToSpeechAdapter {
  speak(input: { text: string; voice: string; model: string; format?: 'mp3' | 'wav'; signal: AbortSignal }): Promise<{ audio: ReadableStream<Uint8Array>; mimeType: string }>;
}

/** An image a model produced, as bytes. Core checks the bytes before keeping it. */
export type GeneratedImage = { data: Uint8Array };

export type ImageRequest = {
  /** The provider's own identifier for the model. */
  model: string;
  prompt: string;
  /** How many images, 1–4. */
  n: number;
  /** "1024x1024"; omitted to use the server's default. */
  size?: string;
  signal: AbortSignal;
};

/** Image generation and editing. Images come back as bytes: an adapter never fetches a URL a server returns. */
export interface ImageAdapter {
  generate(input: ImageRequest): Promise<GeneratedImage[]>;
  /** Changes `image` as the prompt says; with a mask, only where the mask is transparent. */
  edit(input: ImageRequest & { image: AiAttachment; mask?: AiAttachment }): Promise<GeneratedImage[]>;
}

export type VideoRequest = {
  /** The provider's own identifier for the model. */
  model: string;
  prompt: string;
  /** Length in seconds; omitted to use the server's default. */
  seconds?: number;
  /** "1280x720"; omitted to use the server's default. */
  size?: string;
  /** A still to start from, for models that animate an image. */
  image?: AiAttachment;
  signal: AbortSignal;
};

/** Where a model server's video job stands. `progress` is 0–100 when the server reports it. */
export type VideoJobStatus = { status: 'queued' | 'running' | 'succeeded' | 'failed'; progress?: number; error?: string };

/**
 * Video generation, which servers run as jobs of their own: DAZUVO sends the
 * request, checks on it, then collects the video. The video comes back as
 * bytes: an adapter never fetches a URL a server returns.
 */
export interface VideoAdapter {
  /** Starts a video and returns the server's ID for it. */
  submit(input: VideoRequest): Promise<{ id: string }>;
  status(id: string, signal: AbortSignal): Promise<VideoJobStatus>;
  /** The finished video. */
  content(id: string, signal: AbortSignal): Promise<{ data: ReadableStream<Uint8Array>; mimeType: string }>;
  /** Asks the server to stop or delete it. Best effort. */
  cancel(id: string, signal: AbortSignal): Promise<void>;
}

/**
 * Realtime, full-duplex conversational audio (speech in and out over one live
 * session, with the model hearing interruptions as they happen).
 *
 * No connection implements this yet. DAZUVO's voice mode is turn-based: it
 * listens, transcribes, replies and speaks, and you can interrupt it. When a
 * model server offers a realtime API, an adapter implements this interface and
 * voice mode can switch to it without changing conversations.
 */
export interface RealtimeVoiceAdapter {
  createSession(input: { model: string; voice: string; system: string; history: AiMessage[]; signal: AbortSignal }): Promise<{
    /** Short-lived credentials the browser uses to join the session directly. */
    clientSecret: string;
    url: string;
    expiresAt: string;
  }>;
}

/** Where a provider runs: DAZUVO's own servers, an approved external provider, or the development-only test echo. */
export type ProviderKind = 'self_hosted' | 'external' | 'test';

/** The software a provider runs. vLLM and RunPod Serverless also report their health and load. */
export type ProviderAdapter = 'openai_compatible' | 'vllm' | 'runpod_serverless';

/** A server's own report of its load (vLLM's Prometheus metrics). */
export type ServerLoad = {
  /** Requests being generated now. */
  running: number | null;
  /** Requests queued on the server. */
  waiting: number | null;
  /** Share of the KV cache in use, 0–1. */
  kvCache: number | null;
  at: string;
};

/** Last known health of a provider: from an administrator's check, a scheduled poll, or real requests. */
export type ProviderHealth = {
  status: 'healthy' | 'down';
  checkedAt: string;
  source: 'check' | 'poll' | 'request';
  latencyMs: number | null;
  error: string | null;
  /** Model IDs the provider reported at its last check. */
  models: string[] | null;
  load: ServerLoad | null;
};

/** What an administrator entered about the machine behind a self-hosted provider. Nothing here is measured. */
export type InferenceServer = {
  hosting: string;
  gpuType: string;
  gpuCount: number | null;
  region: string;
  /** Most requests DAZUVO sends at once; null for no limit. */
  maxConcurrency: number | null;
  /** Rental cost as entered, US dollars per hour; null when not entered. */
  hourlyCostUsd: number | null;
  notes: string;
};

/** Reads a self-hosted server's liveness and load. Addresses and keys stay inside the adapter. */
export type ServerProbe = {
  /** Resolves when the server reports itself alive; throws AiProviderError otherwise. */
  health(signal: AbortSignal): Promise<void>;
  metrics(signal: AbortSignal): Promise<Omit<ServerLoad, 'at'>>;
};

/** A provider connection the server knows how to reach. Keys live in environment variables. */
export type AiConnection = {
  id: string;
  /** Shown to administrators. */
  label: string;
  kind: ProviderKind;
  /** Built into the deployment (configured by fixed environment variables) rather than registered by an administrator. */
  builtin: boolean;
  adapter: ProviderAdapter;
  /** Longest a chat request may take, and longest before it must start replying, in milliseconds. */
  timeoutMs: number;
  startTimeoutMs: number;
  /** Hardware and limits of a self-hosted server, when an administrator entered them. */
  server: InferenceServer | null;
  /** Health and load readings (vLLM). */
  probe?: ServerProbe;
  /** Its address and key are set on this server. */
  configured: boolean;
  /** Why it isn't configured, for administrators. Never contains a secret. */
  problem?: string;
  /** Switched on by an administrator. */
  enabled: boolean;
  /** Approved for use. Required for external providers; DAZUVO's own servers are always approved. */
  authorised: boolean;
  health: ProviderHealth | null;
  /** Whether chat models on this connection can do web research and return sources. */
  supportsWebSearch: boolean;
  /** Development-only connections that are not AI and say so. */
  isTest: boolean;
  /** What this kind of connection can provide once configured (for administrators' choices). */
  offers: ('chat' | 'stt' | 'tts' | 'images' | 'video')[];
  chat?: ChatAdapter;
  stt?: SpeechToTextAdapter;
  tts?: TextToSpeechAdapter;
  images?: ImageAdapter;
  video?: VideoAdapter;
  realtime?: RealtimeVoiceAdapter;
  /** Lists model identifiers the server offers, for the administrator's connection check. */
  listModels?: (signal: AbortSignal) => Promise<string[]>;
};

/** What an adapter provides; the provider registry adds kind, approval and health. */
export type ConnectionBase = Omit<AiConnection, 'kind' | 'builtin' | 'enabled' | 'authorised' | 'health' | 'problem' | 'adapter' | 'timeoutMs' | 'startTimeoutMs' | 'server'>;

export class AiProviderError extends Error {
  constructor(
    message: string,
    readonly code: 'unavailable' | 'auth' | 'not_found' | 'rate_limited' | 'bad_request' | 'failed' = 'failed',
    /** The server answered, but too slowly (it is up, so it isn't recorded as not responding). */
    readonly slow = false,
  ) {
    super(message);
    this.name = 'AiProviderError';
  }
}
