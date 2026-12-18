'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useShell } from '@/features/workspace/Shell';
import { BRAIN_SECTION_HREF } from '@/features/workspace/modules';
import { IconArrowRight } from '@/ui/Icons';
import { Composer, type ComposerMode } from './Composer';
import { sendMessageAction } from './actions';
import { SECTION_LABEL, STARTS } from './suggestions';
import type { ContextSummary } from './context';

type Recent = {
  conversations: { id: string; title: string; when: string }[];
  projects: { id: string; name: string; when: string }[];
  files: { id: string; name: string; when: string }[];
};

type Props = {
  name: string;
  workspaceName: string;
  context: ContextSummary;
  recent: Recent;
  initialText?: string;
  initialMode?: ComposerMode;
  setup?: { step: number } | null;
  notice?: React.ReactNode;
};

export function Welcome({ name, workspaceName, context, recent, initialText, initialMode = 'chat', setup, notice }: Props) {
  const router = useRouter();
  const { ai } = useShell();
  const [mode, setMode] = useState<ComposerMode>(ai.capabilities.webSearch ? initialMode : 'chat');
  const [useBrain, setUseBrain] = useState(true);
  const [inject, setInject] = useState(initialText ? { text: initialText, nonce: 1 } : undefined);
  const filled = new Set(context.sections.filter((s) => s.filled).map((s) => s.key));

  async function send(text: string, attachmentIds: string[]): Promise<true | string> {
    const r = await sendMessageAction({ content: text, mode, useBrain, attachmentIds });
    if (!r.ok) return r.message;
    router.push(`/app/c/${r.conversationId}`);
    return true;
  }

  const business = context.businessName;
  const starts = ai.connected ? [...STARTS].sort((a, b) => b.uses.filter((u) => filled.has(u)).length / b.uses.length - a.uses.filter((u) => filled.has(u)).length / a.uses.length) : STARTS;
  const hasRecent = recent.conversations.length + recent.projects.length + recent.files.length > 0;

  return (
    <div className="dz-welcome" data-has-side={hasRecent ? '' : undefined}>
      <div className="dz-welcome__main">
        {notice}
        <p className="dz-welcome__eyebrow">
          {workspaceName} <span aria-hidden="true">/</span> Intelligence
        </p>
        <h1 className="dz-welcome__title">
          What are we working on{name ? `, ${name}` : ''}?
        </h1>
        <p className="dz-welcome__lead">
          {ai.connected
            ? `Research, plan and write with DAZUVO. It answers from what your Business Brain knows${business ? ` about ${business}` : ''}, and says when something’s missing.`
            : `This is where you’ll research, plan and write with DAZUVO, grounded in your Business Brain${business ? ` for ${business}` : ''}. The AI isn’t connected yet; the starting points below lead to work you can do today.`}
        </p>

        <Composer
          variant="welcome"
          context={context}
          useBrain={useBrain}
          onUseBrainChange={setUseBrain}
          mode={mode}
          onModeChange={setMode}
          onSend={send}
          inject={inject}
          autoFocus
        />

        {setup && (
          <p className="dz-welcome__setup">
            Workspace setup is on step {setup.step} of 5.{' '}
            <a className="link" href={`/onboarding?step=${setup.step}`}>
              Continue setup
            </a>
          </p>
        )}

        <section className="dz-starts" aria-labelledby="starts-title">
          <h2 id="starts-title" className="dz-section-label">
            Start from your business
          </h2>
          <ul role="list">
            {starts.map((s) => {
              const missing = s.uses.filter((u) => !filled.has(u));
              const usesLine = (
                <span className="dz-start__uses">
                  {s.uses.map((u) => (
                    <span key={u} className="dz-start__use" data-on={filled.has(u) ? '' : undefined}>
                      <span className="dz-tick" data-on={filled.has(u) ? '' : undefined} aria-hidden="true" />
                      {SECTION_LABEL[u]}
                    </span>
                  ))}
                </span>
              );
              if (ai.connected) {
                return (
                  <li key={s.key}>
                    <button
                      type="button"
                      className="dz-start"
                      onClick={() => {
                        if (s.research && ai.capabilities.webSearch) setMode('research');
                        setInject({ text: s.prompt, nonce: Date.now() });
                      }}
                    >
                      <span className="dz-start__title">{s.title}</span>
                      {usesLine}
                      <span className="dz-start__go">
                        {s.research && ai.capabilities.webSearch ? 'Research' : 'Start'} <IconArrowRight />
                      </span>
                    </button>
                  </li>
                );
              }
              const href = missing.length ? BRAIN_SECTION_HREF[missing[0]!] : `/app/projects?new=1&module=${s.module}&name=${encodeURIComponent(s.title.replace(/^(\w)/, (c) => c.toUpperCase()))}`;
              return (
                <li key={s.key}>
                  <a className="dz-start" href={href}>
                    <span className="dz-start__title">{s.title}</span>
                    {usesLine}
                    <span className="dz-start__go">
                      {missing.length ? `Add ${SECTION_LABEL[missing[0]!].toLowerCase()} first` : 'Plan it as a project'} <IconArrowRight />
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {hasRecent && (
        <aside className="dz-welcome__side" aria-label="Recent work">
          <h2 className="dz-section-label">Recent work</h2>
          {recent.conversations.length > 0 && (
            <div className="dz-recentwork">
              <h3>Conversations</h3>
              <ul role="list">
                {recent.conversations.map((c) => (
                  <li key={c.id}>
                    <a href={`/app/c/${c.id}`}>
                      <span className="dz-ellipsis">{c.title}</span>
                      <span className="dz-recentwork__when">{c.when}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {recent.projects.length > 0 && (
            <div className="dz-recentwork">
              <h3>Projects</h3>
              <ul role="list">
                {recent.projects.map((p) => (
                  <li key={p.id}>
                    <a href={`/app/projects/${p.id}`}>
                      <span className="dz-ellipsis">{p.name}</span>
                      <span className="dz-recentwork__when">{p.when}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {recent.files.length > 0 && (
            <div className="dz-recentwork">
              <h3>Files</h3>
              <ul role="list">
                {recent.files.map((f) => (
                  <li key={f.id}>
                    <a href={`/app/library#f-${f.id}`}>
                      <span className="dz-ellipsis">{f.name}</span>
                      <span className="dz-recentwork__when">{f.when}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      )}
    </div>
  );
}
