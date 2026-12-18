'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DazuvoMark, type MarkState } from '@/ui/DazuvoMark';
import { IconClose, IconMic, IconMicOff, IconTranscript } from '@/ui/Icons';
import { RECORDER_MESSAGES, transcribe, useRecorder, Waveform } from './recorder';

/**
 * Voice mode: a spoken conversation with DAZUVO, in the same conversation as
 * the text, so you can switch between typing and talking at any point.
 *
 * It is turn-based, not full-duplex: DAZUVO listens until you pause (or you
 * press Send), transcribes what you said with the speech-to-text service,
 * sends it as a normal message, and reads the reply aloud with the
 * text-to-speech service sentence by sentence while it is being written.
 * You can interrupt by pressing Interrupt or by starting to speak.
 */
export type VoiceTurn = { id: string; role: 'user' | 'assistant'; content: string; status: string };

type Phase = 'starting' | 'listening' | 'muted' | 'transcribing' | 'thinking' | 'speaking' | 'error';

const LABEL: Record<Phase, string> = {
  starting: 'Starting…',
  listening: 'Listening',
  muted: 'Microphone off',
  transcribing: 'Transcribing…',
  thinking: 'Thinking…',
  speaking: 'Speaking',
  error: 'Something went wrong',
};

/** Plain text for speaking: no Markdown symbols, tables or links. */
export function speakable(md: string) {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^\s*\|.*\|\s*$/gm, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>]+/g, '')
    .replace(/^\s*[-+]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Splits finished sentences off the front of `text`; returns them and what's left. */
export function takeSentences(text: string, final: boolean): { ready: string[]; rest: string } {
  const ready: string[] = [];
  let rest = text;
  const re = /^([\s\S]*?[.!?…:](?=\s)|[\s\S]*?\n\n)/;
  for (;;) {
    const m = rest.match(re);
    if (!m || m[0].trim().length === 0) break;
    // Group very short sentences with the next one, so speech doesn't stutter.
    if (m[0].trim().length < 24 && rest.length > m[0].length + 1 && !final) {
      const next = rest.slice(m[0].length).match(re);
      if (!next) break;
      ready.push(rest.slice(0, m[0].length + next[0].length));
      rest = rest.slice(m[0].length + next[0].length);
      continue;
    }
    ready.push(m[0]);
    rest = rest.slice(m[0].length);
  }
  if (final && rest.trim()) {
    ready.push(rest);
    rest = '';
  }
  return { ready: ready.map((s) => s.trim()).filter(Boolean), rest };
}

export function VoiceMode({
  turns,
  streaming,
  voice,
  speakReplies,
  autoEnd,
  onSend,
  onInterrupt,
  onClose,
  awaitingReply = false,
}: {
  turns: VoiceTurn[];
  /** A reply is being written. */
  streaming: boolean;
  voice: string | null;
  speakReplies: boolean;
  /** Stop listening after a pause (otherwise press Send). */
  autoEnd: boolean;
  /** Sends what was said as a message. Resolves true, or with a reason it wasn't sent. */
  onSend: (text: string) => Promise<true | string>;
  /** Stops the reply being written. */
  onInterrupt: () => void;
  onClose: () => void;
  /** Opened just after a spoken message was sent (from the welcome screen): speak its reply first. */
  awaitingReply?: boolean;
}) {
  const [phase, setPhase] = useState<Phase>(awaitingReply ? 'thinking' : 'starting');
  const [message, setMessage] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const [speakLevels, setSpeakLevels] = useState<number[]>(() => Array(28).fill(0));
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  // Speech playback: a queue of sentences, fetched one ahead and played in order.
  const speech = useRef<{
    queue: string[];
    playing: HTMLAudioElement | null;
    fetching: AbortController | null;
    next: Promise<Blob | null> | null;
    replyId: string | null;
    spokenUpTo: number;
    buffer: string;
    ctx?: AudioContext;
    raf?: number;
  }>({ queue: [], playing: null, fetching: null, next: null, replyId: null, spokenUpTo: 0, buffer: '', ctx: undefined });

  const listen = useRef<() => void>(() => {});

  const recorder = useRecorder({
    silenceMs: autoEnd ? 1300 : undefined,
    onSilence: () => void finishTurn(),
    maxMs: 2 * 60_000,
    onMax: () => void finishTurn(),
  });

  const stopSpeaking = useCallback(() => {
    const s = speech.current;
    s.queue = [];
    s.next = null;
    s.fetching?.abort();
    s.fetching = null;
    if (s.playing) {
      s.playing.pause();
      s.playing.src = '';
      s.playing = null;
    }
    if (s.raf) cancelAnimationFrame(s.raf);
    setSpeakLevels(Array(28).fill(0));
  }, []);

  const fetchSpeech = useCallback(
    async (text: string): Promise<Blob | null> => {
      const ctrl = new AbortController();
      speech.current.fetching = ctrl;
      try {
        const res = await fetch('/api/voice/speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, voice }), signal: ctrl.signal });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { message?: string };
          setMessage(body.message ?? 'The reply couldn’t be spoken. It’s in the transcript.');
          return null;
        }
        return await res.blob();
      } catch {
        return null;
      }
    },
    [voice],
  );

  const playNext = useCallback(async () => {
    const s = speech.current;
    if (s.playing) return;
    const text = s.queue.shift();
    if (!text) {
      // Nothing left to say: once the reply is finished, listen again.
      if (!streamingRef.current && (phaseRef.current === 'speaking' || phaseRef.current === 'thinking')) listen.current();
      return;
    }
    const blob = await (s.next ?? fetchSpeech(text));
    s.next = s.queue[0] ? fetchSpeech(s.queue[0]) : null;
    if (phaseRef.current !== 'speaking' && phaseRef.current !== 'thinking') return;
    if (!blob) return void playNext();
    const audio = new Audio(URL.createObjectURL(blob));
    s.playing = audio;
    setPhase('speaking');
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      s.ctx ??= new AC();
      const analyser = s.ctx.createAnalyser();
      analyser.fftSize = 512;
      s.ctx.createMediaElementSource(audio).connect(analyser);
      analyser.connect(s.ctx.destination);
      const buf = new Float32Array(analyser.fftSize);
      let last = 0;
      const tick = (t: number) => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        if (t - last > 60) {
          last = t;
          const level = Math.min(1, Math.sqrt(sum / buf.length) * 5);
          setSpeakLevels((prev) => [...prev.slice(1), level]);
        }
        s.raf = requestAnimationFrame(tick);
      };
      s.raf = requestAnimationFrame(tick);
    } catch {
      // Level display is optional.
    }
    audio.onended = () => {
      URL.revokeObjectURL(audio.src);
      if (s.raf) cancelAnimationFrame(s.raf);
      s.playing = null;
      void playNext();
    };
    audio.onerror = () => audio.onended?.(new Event("ended"));
    await audio.play().catch(() => {
      s.playing = null;
      setMessage('Your browser blocked audio playback. The reply is in the transcript.');
    });
  }, [fetchSpeech]);

  const streamingRef = useRef(streaming);
  streamingRef.current = streaming;

  const startListening = useCallback(async () => {
    stopSpeaking();
    setMessage(null);
    const ok = await recorder.start();
    setPhase(ok ? 'listening' : 'error');
  }, [recorder, stopSpeaking]);
  listen.current = () => void startListening();

  // Start listening when voice mode opens; release everything when it closes.
  useEffect(() => {
    if (!awaitingReply) void startListening();
    return () => {
      stopSpeaking();
      recorder.cancel();
      void speech.current.ctx?.close().catch(() => {});
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function finishTurn() {
    if (phaseRef.current !== 'listening') return;
    setPhase('transcribing');
    const rec = await recorder.stop();
    if (!rec) return void startListening();
    try {
      const text = (await transcribe(rec)).trim();
      if (!text) {
        setMessage('I didn’t catch that. Try again.');
        return void startListening();
      }
      setPhase('thinking');
      const s = speech.current;
      s.replyId = null;
      s.spokenUpTo = 0;
      s.buffer = '';
      const sent = await onSend(text);
      if (sent !== true) {
        setMessage(sent);
        return void startListening();
      }
    } catch (e) {
      setMessage((e as Error).message);
      setPhase('error');
    }
  }

  // Follow the reply as it is written and queue its sentences for speech.
  const reply = [...turns].reverse().find((t) => t.role === 'assistant');
  const lastTurn = turns.at(-1);
  useEffect(() => {
    if (phaseRef.current !== 'thinking' && phaseRef.current !== 'speaking') return;
    if (!reply || lastTurn?.role !== 'assistant') return;
    const s = speech.current;
    if (s.replyId !== reply.id) {
      // 'pending' becomes the real id once the server starts the reply.
      if (s.replyId && !(s.replyId === 'pending' && reply.id !== 'pending')) return;
      s.replyId = reply.id;
    }
    if (reply.status === 'error') {
      setMessage('DAZUVO couldn’t reply. Try again.');
      return void startListening();
    }
    if (!speakReplies) {
      if (!streaming && reply.status !== 'streaming') void startListening();
      return;
    }
    const plain = speakable(reply.content);
    const fresh = plain.slice(s.spokenUpTo);
    const final = !streaming && reply.status !== 'streaming';
    const { ready, rest } = takeSentences(fresh, final);
    s.spokenUpTo = plain.length - rest.length;
    if (ready.length) {
      s.queue.push(...ready);
      void playNext();
    } else if (final && !s.playing && !s.queue.length) void startListening();
  }, [reply?.id, reply?.content, reply?.status, streaming]); // eslint-disable-line react-hooks/exhaustive-deps

  function interrupt() {
    stopSpeaking();
    if (streamingRef.current) onInterrupt();
    void startListening();
  }

  function toggleMute() {
    if (phase === 'muted') return void startListening();
    recorder.cancel();
    stopSpeaking();
    setPhase('muted');
  }

  // Speaking over DAZUVO interrupts it (the microphone uses echo cancellation).
  const bargeIn = useRecorder({});
  useEffect(() => {
    if (phase !== 'speaking') {
      bargeIn.cancel();
      return;
    }
    void bargeIn.start();
    return () => bargeIn.cancel();
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps
  const loud = bargeIn.levels.slice(-4).every((l) => l > 0.45);
  useEffect(() => {
    if (loud && phase === 'speaking') interrupt();
  }, [loud]); // eslint-disable-line react-hooks/exhaustive-deps

  const markState: MarkState = phase === 'error' ? 'error' : phase === 'transcribing' || phase === 'thinking' ? 'thinking' : phase === 'speaking' ? 'generating' : 'idle';
  const levels = phase === 'speaking' ? speakLevels : recorder.levels;
  const status = phase === 'error' && recorder.error ? RECORDER_MESSAGES[recorder.error] : message;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="dz-voice" role="dialog" aria-modal="true" aria-label="Voice mode" data-phase={phase}>
      <div className="dz-voice__top">
        <span className="dz-voice__title">Voice mode</span>
        <button type="button" className="dz-voice__icon" onClick={() => setShowTranscript((v) => !v)} aria-pressed={showTranscript} aria-label={showTranscript ? 'Hide transcript' : 'Show transcript'}>
          <IconTranscript />
        </button>
      </div>

      <div className="dz-voice__stage">
        <DazuvoMark state={markState} size={88} tone="dark" />
        <p className="dz-voice__phase" aria-live="polite">
          {LABEL[phase]}
        </p>
        <Waveform levels={levels} className="dz-wave--voice" />
        {status && (
          <p className="dz-voice__message" role="alert">
            {status}
          </p>
        )}
      </div>

      {showTranscript && (
        <ol className="dz-voice__transcript" aria-label="Transcript">
          {turns.slice(-8).map((t) => (
            <li key={t.id} data-role={t.role}>
              <span className="dz-voice__who">{t.role === 'user' ? 'You' : 'DAZUVO'}</span>
              <span>{speakable(t.content) || (t.status === 'streaming' ? '…' : '')}</span>
            </li>
          ))}
        </ol>
      )}

      <div className="dz-voice__controls">
        <button type="button" className="dz-voice__ctl" onClick={toggleMute} aria-pressed={phase === 'muted'} aria-label={phase === 'muted' ? 'Turn microphone on' : 'Turn microphone off'}>
          {phase === 'muted' ? <IconMicOff /> : <IconMic />}
        </button>
        {phase === 'listening' && (
          <button type="button" className="dz-voice__main" onClick={() => void finishTurn()}>
            Send
          </button>
        )}
        {(phase === 'speaking' || phase === 'thinking') && (
          <button type="button" className="dz-voice__main" onClick={interrupt}>
            Interrupt
          </button>
        )}
        {phase === 'error' && (
          <button type="button" className="dz-voice__main" onClick={() => void startListening()}>
            Try again
          </button>
        )}
        <button type="button" className="dz-voice__ctl dz-voice__ctl--end" onClick={onClose} aria-label="End voice mode">
          <IconClose />
        </button>
      </div>
    </div>
  );
}
