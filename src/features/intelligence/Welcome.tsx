'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useShell } from '@/features/workspace/Shell';
import { capabilitiesFor } from '@/lib/ai';
import { greetingFor } from '@/lib/greeting';
import { DazuvoMark } from '@/ui/DazuvoMark';
import { VoiceMode } from '@/features/voice/VoiceMode';
import { BRAIN_SECTION_HREF } from '@/features/workspace/modules';
import { IconArrowRight } from '@/ui/Icons';
import { Composer, type ComposerMode } from './Composer';
import { sendMessageAction, setConversationModelAction } from './actions';
import { SECTION_LABEL, STARTS } from './suggestions';
import type { ContextSummary } from './context';

/** Survives client-side navigation within one page load, so the full intro plays once. */
let introPlayed = false;

type Recent = {
  conversations: { id: string; title: string; when: string }[];
  projects: { id: string; name: string; when: string }[];
  files: { id: string; name: string; when: string }[];
};

type Props = {
  name: string;
  /** Greeting computed on the server from the person's time zone cookie, corrected on the client. */
  greeting: string;
  /** Already saw the welcome intro in this browser session. */
  returning?: boolean;
  workspaceName: string;
  context: ContextSummary;
  recent: Recent;
  initialText?: string;
  initialMode?: ComposerMode;
  setup?: { step: number } | null;
  notice?: React.ReactNode;
};

export function Welcome({ name, greeting: serverGreeting, returning = false, workspaceName, context, recent, initialText, initialMode = 'chat', setup, notice }: Props) {
  const router = useRouter();
  const { ai } = useShell();
  const [selection, setSelection] = useState(ai.initialSelection);
  const caps = capabilitiesFor(ai, selection);
  const [mode, setMode] = useState<ComposerMode>(caps.webSearch ? initialMode : 'chat');
  const [useBrain, setUseBrain] = useState(true);
  const [inject, setInject] = useState(initialText ? { text: initialText, nonce: 1 } : undefined);
  const [greeting, setGreeting] = useState(serverGreeting);
  const [voiceOpen, setVoiceOpen] = useState(false);
  // Returning to the welcome screen in the same visit: a short fade instead of the full intro.
  const [intro] = useState<'quick' | undefined>(() => (returning || introPlayed ? 'quick' : undefined));
  const filled = new Set(context.sections.filter((s) => s.filled).map((s) => s.key));

  // The browser knows the local time for sure; remember the arrival so the full intro plays once per visit.
  useEffect(() => {
    setGreeting(greetingFor(new Date().getHours(), name));
    introPlayed = true;
    // A browser-session cookie: later visits in this session (reloads included) get the short version.
    document.cookie = 'dz_welcomed=1; path=/; samesite=lax';
  }, [name]);

  async function send(text: string, attachmentIds: string[]): Promise<true | string> {
    const r = await sendMessageAction({ content: text, mode, useBrain, attachmentIds, selection });
    if (!r.ok) return r.message;
    router.push(`/app/c/${r.conversationId}`);
    return true;
  }

  async function sendSpoken(text: string): Promise<true | string> {
    const r = await sendMessageAction({ content: text, mode: 'chat', useBrain, selection });
    if (!r.ok) return r.message;
    router.push(`/app/c/${r.conversationId}?voice=1`);
    return true;
  }

  const changeModel = (next: string) => {
    setSelection(next);
    if (!capabilitiesFor(ai, next).webSearch) setMode('chat');
    void setConversationModelAction(null, next);
  };

  const business = context.businessName;
  const starts = ai.connected ? [...STARTS].sort((a, b) => b.uses.filter((u) => filled.has(u)).length / b.uses.length - a.uses.filter((u) => filled.has(u)).length / a.uses.length) : STARTS;
  const hasRecent = recent.conversations.length + recent.projects.length + recent.files.length > 0;

  return (
    <div className="dz-welcome" data-has-side={hasRecent ? '' : undefined} data-intro={intro}>
      <div className="dz-welcome__main">
        {notice}
        <DazuvoMark size={34} className="dz-welcome__mark" label="DAZUVO" />
        <h1 className="dz-welcome__title dz-intro dz-intro--1">{greeting}</h1>
        <p className="dz-welcome__lead dz-intro dz-intro--2">
          What would you like to work on today?
          <span className="dz-welcome__where">
            {workspaceName}
            {business && business !== workspaceName ? ` · ${business}` : ''}
          </span>
        </p>

        <div className="dz-intro dz-intro--3">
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
            selection={selection}
            onSelectionChange={changeModel}
            onVoiceMode={() => setVoiceOpen(true)}
          />
        </div>
        {!ai.connected && (
          <p className="dz-welcome__offline dz-intro dz-intro--3">
            The starting points below lead to work you can do today{business ? ` for ${business}` : ''}: each one shows which parts of your Business Brain it draws on.
          </p>
        )}

        {setup && (
          <p className="dz-welcome__setup dz-intro dz-intro--4">
            Workspace setup is on step {setup.step} of 5.{' '}
            <a className="link" href={`/onboarding?step=${setup.step}`}>
              Continue setup
            </a>
          </p>
        )}

        <section className="dz-starts dz-intro dz-intro--5" aria-labelledby="starts-title">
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
                        if (s.research && caps.webSearch) setMode('research');
                        setInject({ text: s.prompt, nonce: Date.now() });
                      }}
                    >
                      <span className="dz-start__title">{s.title}</span>
                      {usesLine}
                      <span className="dz-start__go">
                        {s.research && caps.webSearch ? 'Research' : 'Start'} <IconArrowRight />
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
        <aside className="dz-welcome__side dz-intro dz-intro--5" aria-label="Recent work">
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

      {voiceOpen && (
        <VoiceMode
          turns={[]}
          streaming={false}
          voice={ai.prefs.voiceName}
          speakReplies={ai.prefs.speakReplies}
          autoEnd={ai.prefs.voiceAutoEnd}
          onSend={sendSpoken}
          onInterrupt={() => {}}
          onClose={() => setVoiceOpen(false)}
        />
      )}
    </div>
  );
}
