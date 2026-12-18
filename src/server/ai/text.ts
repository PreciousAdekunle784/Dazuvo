import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { formatContextForPrompt, getBusinessContext, WorkspaceNotFound } from '@/server/context/businessContext';
import { recordAiEvent, type AiEvent, type Resolved } from './catalog';
import { streamChat, type Outcome } from './routing';
import type { AiAttachment, AiMessage, AiStreamEvent, AiStreamInput } from './types';

/**
 * Core text generation: the one path the dashboard and the developer API both
 * use. It runs a resolved model through hybrid routing, counts what came back,
 * and records the request the same way whichever surface asked.
 *
 * The callers own what differs: who the caller is, how the conversation is
 * stored, and the response format.
 */

/** DAZUVO's own instructions, used in the dashboard. API callers write their own. */
export const DAZUVO_SYSTEM = [
  'You are DAZUVO, an AI strategist for marketing and business growth.',
  'Be specific and practical. Ground advice in the business context provided, and say when information is missing rather than inventing it.',
  'Never invent statistics, customers, results or sources.',
].join(' ');

/** Longest Business Brain block sent with one request, in characters. */
const CONTEXT_MAX = 24_000;

/**
 * A workspace's Business Brain as prompt text, or null when nothing has been
 * filled in. Only stored facts are included; nothing is inferred. The client
 * decides who may read it: the person's RLS-bound client in the dashboard, or
 * the server's client for an API key already checked to belong to the workspace.
 */
export async function businessContextBlock(client: SupabaseClient<Database>, workspaceId: string): Promise<string | null> {
  let context;
  try {
    context = await getBusinessContext(client, workspaceId);
  } catch (e) {
    if (e instanceof WorkspaceNotFound) return null;
    throw e;
  }
  const text = formatContextForPrompt(context);
  // Only the heading: the Business Brain is empty.
  if (!text.includes('\n')) return null;
  const framed = `The following is stored information about the business you are helping. Use it where relevant; it may be incomplete.\n\n${text}`;
  return framed.length > CONTEXT_MAX ? `${framed.slice(0, CONTEXT_MAX)}\n\n(The rest of the business context was left out to fit.)` : framed;
}

/** Joins system instructions, leaving out empty parts. */
export function systemPrompt(...parts: (string | null | undefined)[]) {
  return parts.filter((p): p is string => !!p && !!p.trim()).join('\n\n');
}

type ResolvedOk = Extract<Resolved, { ok: true }>;

/** Who asked, for the request log. Everything about the model and deployment is filled in here. */
export type RequestLog = Pick<
  AiEvent,
  'userId' | 'workspaceId' | 'conversationId' | 'requestId' | 'source' | 'apiKeyId' | 'endpoint' | 'requestedModel' | 'businessContext'
>;

export type TextRun = {
  /** The reply as it streams. Usage and length are counted as it passes. */
  events: AsyncIterable<AiStreamEvent>;
  /** Which deployment answered, after how many attempts. */
  outcome: Outcome;
  /** Records the request in ai_requests. Call once, when the reply has ended. */
  record(status: 'ok' | 'error' | 'stopped', extra?: { httpStatus?: number; error?: string; errorCode?: string }): Promise<void>;
  usage(): { inputTokens?: number; outputTokens?: number };
};

export function runText(
  resolved: ResolvedOk,
  input: { system: string; messages: AiMessage[]; attachments?: AiAttachment[]; webSearch?: boolean; options?: AiStreamInput['options']; signal: AbortSignal },
  log: RequestLog,
): TextRun {
  const { model, deployments, routing, failover } = resolved;
  const outcome: Outcome = { deployment: deployments[0]!, attempts: 1, fallback: false };
  const started = Date.now();
  let usage: { inputTokens?: number; outputTokens?: number } = {};
  let characters = 0;

  async function* events(): AsyncIterable<AiStreamEvent> {
    for await (const ev of streamChat(deployments, input, { failover, outcome })) {
      if (ev.type === 'usage') usage = { inputTokens: ev.inputTokens, outputTokens: ev.outputTokens };
      else if (ev.type === 'text') characters += ev.text.length;
      yield ev;
    }
  }

  return {
    events: events(),
    outcome,
    usage: () => usage,
    record: (status, extra = {}) =>
      recordAiEvent({
        ...log,
        kind: 'chat',
        provider: outcome.deployment.connection.id,
        model: outcome.deployment.providerModelId,
        modelRef: model.id,
        selection: routing,
        routeId: outcome.deployment.routeId,
        providerKind: outcome.deployment.kind,
        deploymentFallback: outcome.fallback,
        attempts: outcome.attempts,
        status,
        ...usage,
        characters,
        latencyMs: Date.now() - started,
        costs: { input: model.input_cost_per_mtok, output: model.output_cost_per_mtok },
        ...extra,
      }),
  };
}
