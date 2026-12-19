'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useShell } from '@/features/workspace/Shell';
import { capabilitiesFor } from '@/lib/ai';
import { greetingFor } from '@/lib/greeting';
import { DazuvoMark } from '@/ui/DazuvoMark';
import { VoiceMode } from '@/features/voice/VoiceMode';
import { Composer, type ComposerMode } from './Composer';
import { refused } from '@/features/usage/refused';
import { sendMessageAction, setConversationModelAction } from './actions';
import type { ContextSummary } from './context';

/** Survives client-side navigation within one page load, so the full intro plays once. */
let introPlayed = false;

type Props = {
  name: string;
  /** Greeting computed on the server from the person's time zone cookie, corrected on the client. */
  greeting: string;
  /** Already saw the welcome intro in this browser session. */
  returning?: boolean;
  context: ContextSummary;
  initialText?: string;
  initialMode?: ComposerMode;
  notice?: React.ReactNode;
};

/**
 * The welcome screen: the mark, a greeting, one question and the composer.
 * Everything else (recent work, setup, the Business Brain) lives in the
 * sidebar and its own pages.
 */
export function Welcome({ name, greeting: serverGreeting, returning = false, context, initialText, initialMode = 'chat', notice }: Props) {
  const router = useRouter();
  const { ai } = useShell();
  const [selection, setSelection] = useState(ai.initialSelection);
  const caps = capabilitiesFor(ai, selection);
  const [mode, setMode] = useState<ComposerMode>(caps.webSearch ? initialMode : 'chat');
  const [useBrain, setUseBrain] = useState(ai.prefs.brainDefault);
  const [inject] = useState(initialText ? { text: initialText, nonce: 1 } : undefined);
  const [greeting, setGreeting] = useState(serverGreeting);
  const [voiceOpen, setVoiceOpen] = useState(false);
  // Returning to the welcome screen in the same visit: a short fade instead of the full intro.
  const [intro] = useState<'quick' | undefined>(() => (returning || introPlayed ? 'quick' : undefined));

  // The browser knows the local time for sure; remember the arrival so the full intro plays once per visit.
  useEffect(() => {
    setGreeting(greetingFor(new Date().getHours(), name));
    introPlayed = true;
    // A browser-session cookie: later visits in this session (reloads included) get the short version.
    document.cookie = 'dz_welcomed=1; path=/; samesite=lax';
  }, [name]);

  async function send(text: string, attachmentIds: string[]): Promise<true | string> {
    const r = await sendMessageAction({ content: text, mode, useBrain, attachmentIds, selection });
    if (!r.ok) return refused(r, { quiet: true });
    router.push(`/app/c/${r.conversationId}`);
    return true;
  }

  async function sendSpoken(text: string): Promise<true | string> {
    const r = await sendMessageAction({ content: text, mode: 'chat', useBrain, selection });
    if (!r.ok) return refused(r);
    router.push(`/app/c/${r.conversationId}?voice=1`);
    return true;
  }

  const changeModel = (next: string) => {
    setSelection(next);
    if (!capabilitiesFor(ai, next).webSearch) setMode('chat');
    void setConversationModelAction(null, next);
  };

  return (
    <div className="dz-welcome" data-intro={intro}>
      <div className="dz-welcome__main">
        {notice && <div className="dz-welcome__notice">{notice}</div>}
        <DazuvoMark size={36} className="dz-welcome__mark" label="DAZUVO" />
        <h1 className="dz-welcome__title dz-intro dz-intro--1">{greeting}</h1>
        <p className="dz-welcome__lead dz-intro dz-intro--2">What would you like to work on today?</p>

        <div className="dz-welcome__composer dz-intro dz-intro--3">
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
      </div>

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
