/** Shared AI provider types (no server-only import, so tests and adapters can use them). */
export type AiRole = 'user' | 'assistant';
export type AiMessage = { role: AiRole; content: string };
export type AiAttachment = { name: string; mimeType: string; data: Uint8Array };

export type AiCapabilities = {
  /** Files and images can be sent with a message. */
  attachments: boolean;
  /** The provider can search the web and return its sources. */
  webSearch: boolean;
};

export type AiStreamEvent = { type: 'text'; text: string } | { type: 'source'; title: string; url: string };

export type AiStreamInput = {
  system: string;
  messages: AiMessage[];
  /** Files attached to the latest user message. Only sent when `attachments` is supported. */
  attachments?: AiAttachment[];
  /** Ask the provider to research on the web. Only sent when `webSearch` is supported. */
  webSearch?: boolean;
  signal: AbortSignal;
};

export interface AiProvider {
  readonly id: string;
  /** Shown in the interface, e.g. "Claude" or "Test provider (not AI)". */
  readonly label: string;
  readonly model: string;
  readonly configured: boolean;
  readonly capabilities: AiCapabilities;
  /** Streams the reply. Throws AiProviderError on failure; stops quietly when `signal` aborts. */
  stream(input: AiStreamInput): AsyncIterable<AiStreamEvent>;
}

export class AiProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiProviderError';
  }
}

