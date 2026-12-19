'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { announceLimit, limitFromBody } from '@/lib/usage';

/**
 * Microphone recording for dictation and voice mode.
 *
 * Records with MediaRecorder and measures the input level with the Web Audio
 * API, for the waveform and for noticing when someone has stopped speaking.
 * The audio stays in the browser until it is sent for transcription; nothing
 * is uploaded while recording, and the microphone is released when recording ends.
 */
export type RecorderError = 'denied' | 'unsupported' | 'no_device' | 'failed';

export const RECORDER_MESSAGES: Record<RecorderError, string> = {
  denied: 'Microphone access is blocked. Allow it for this site in your browser’s settings, then try again.',
  unsupported: 'This browser can’t record audio. Try a current version of Chrome, Edge, Firefox or Safari.',
  no_device: 'No microphone was found. Connect one and try again.',
  failed: 'Recording didn’t work. Try again.',
};

const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'];

export function recordingSupported() {
  return typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof window.MediaRecorder !== 'undefined';
}

const noSubscribe = () => () => {};
/** Recording support, read after hydration (the server assumes support, so markup matches). */
export function useRecordingSupported() {
  return useSyncExternalStore(noSubscribe, recordingSupported, () => true);
}

function classify(e: unknown): RecorderError {
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'no_device';
  return 'failed';
}

export type Recording = { blob: Blob; durationMs: number; mimeType: string };

type Options = {
  /** Called when speech has been followed by this much silence (voice mode). */
  silenceMs?: number;
  onSilence?: () => void;
  /** Recording stops itself after this long. */
  maxMs?: number;
  onMax?: () => void;
};

const BARS = 28;
const SPEECH_LEVEL = 0.04;

export function useRecorder(options: Options = {}) {
  const [state, setState] = useState<'idle' | 'starting' | 'recording'>('idle');
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<RecorderError | null>(null);
  const opts = useRef(options);
  opts.current = options;

  const r = useRef<{
    stream?: MediaStream;
    recorder?: MediaRecorder;
    chunks: Blob[];
    ctx?: AudioContext;
    raf?: number;
    started: number;
    heard: boolean;
    quietSince: number;
    resolve?: (rec: Recording | null) => void;
    cancelled: boolean;
    /** Bumped by cancel and unmount, so a start still waiting for the microphone gives it back. */
    gen: number;
  }>({ chunks: [], started: 0, heard: false, quietSince: 0, cancelled: false, gen: 0 });

  const release = useCallback(() => {
    const s = r.current;
    if (s.raf) cancelAnimationFrame(s.raf);
    s.stream?.getTracks().forEach((t) => t.stop());
    void s.ctx?.close().catch(() => {});
    s.stream = undefined;
    s.ctx = undefined;
    s.recorder = undefined;
    s.raf = undefined;
  }, []);

  useEffect(
    () => () => {
      r.current.gen++;
      release();
    },
    [release],
  );

  const start = useCallback(async (): Promise<boolean> => {
    setError(null);
    if (!recordingSupported()) {
      setError('unsupported');
      return false;
    }
    const s = r.current;
    // Already recording: keep the current recording rather than opening a second microphone stream.
    if (s.recorder && s.recorder.state !== 'inactive') return true;
    setState('starting');
    const gen = ++s.gen;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (gen !== s.gen) {
        // Cancelled (or unmounted) while the browser was asking: release the microphone at once.
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
      s.stream = stream;
    } catch (e) {
      if (gen !== s.gen) return false;
      setError(classify(e));
      setState('idle');
      return false;
    }
    try {
      const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      s.recorder = new MediaRecorder(s.stream, mimeType ? { mimeType } : undefined);
      s.chunks = [];
      s.cancelled = false;
      s.heard = false;
      s.quietSince = 0;
      s.recorder.ondataavailable = (e) => e.data.size && s.chunks.push(e.data);
      s.recorder.onstop = () => {
        const durationMs = Date.now() - s.started;
        const type = s.recorder?.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(s.chunks, { type });
        const done = s.resolve;
        s.resolve = undefined;
        release();
        setState('idle');
        setLevels(Array(BARS).fill(0));
        done?.(s.cancelled || blob.size === 0 ? null : { blob, durationMs, mimeType: type });
      };
      s.recorder.start(250);
      s.started = Date.now();

      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      s.ctx = new AC();
      const analyser = s.ctx.createAnalyser();
      analyser.fftSize = 1024;
      s.ctx.createMediaStreamSource(s.stream).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      let last = 0;
      const tick = (t: number) => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        const rms = Math.sqrt(sum / buf.length);
        const now = Date.now();
        if (rms > SPEECH_LEVEL) {
          s.heard = true;
          s.quietSince = 0;
        } else if (s.heard && !s.quietSince) s.quietSince = now;
        const o = opts.current;
        if (o.onSilence && o.silenceMs && s.heard && s.quietSince && now - s.quietSince > o.silenceMs) {
          s.heard = false;
          s.quietSince = 0;
          o.onSilence();
        }
        if (o.maxMs && now - s.started > o.maxMs) o.onMax?.();
        if (t - last > 60) {
          last = t;
          setLevels((prev) => [...prev.slice(1), Math.min(1, rms * 6)]);
          setElapsed(now - s.started);
        }
        s.raf = requestAnimationFrame(tick);
      };
      s.raf = requestAnimationFrame(tick);
      setElapsed(0);
      setState('recording');
      return true;
    } catch (e) {
      release();
      setError(classify(e));
      setState('idle');
      return false;
    }
  }, [release]);

  /** Ends recording and returns the audio. */
  const stop = useCallback(
    () =>
      new Promise<Recording | null>((resolve) => {
        const s = r.current;
        if (!s.recorder || s.recorder.state === 'inactive') return resolve(null);
        s.resolve = resolve;
        s.cancelled = false;
        s.recorder.stop();
      }),
    [],
  );

  /** Ends recording and throws the audio away. */
  const cancel = useCallback(() => {
    const s = r.current;
    s.gen++;
    s.cancelled = true;
    if (s.recorder && s.recorder.state !== 'inactive') s.recorder.stop();
    else {
      release();
      setState('idle');
    }
  }, [release]);

  return { state, levels, elapsed, error, setError, start, stop, cancel };
}

/** Sends a recording to DAZUVO's transcription service and returns the text. */
export async function transcribe(rec: Recording, signal?: AbortSignal): Promise<string> {
  const form = new FormData();
  const ext = rec.mimeType.includes('mp4') ? 'mp4' : rec.mimeType.includes('ogg') ? 'ogg' : 'webm';
  form.append('audio', rec.blob, `recording.${ext}`);
  form.append('durationMs', String(rec.durationMs));
  let res: Response;
  try {
    res = await fetch('/api/voice/transcribe', { method: 'POST', body: form, signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new Error('DAZUVO couldn’t be reached. Check your connection and try again.');
  }
  const body = (await res.json().catch(() => ({}))) as { text?: string; message?: string };
  if (!res.ok) {
    const limit = limitFromBody(body);
    if (limit) announceLimit(limit);
    throw new Error(body.message ?? 'Transcription failed. Try again.');
  }
  return body.text ?? '';
}

export function formatDuration(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function Waveform({ levels, className = '' }: { levels: number[]; className?: string }) {
  return (
    <span className={`dz-wave ${className}`} aria-hidden="true">
      {levels.map((l, i) => (
        <span key={i} className="dz-wave__bar" style={{ transform: `scaleY(${Math.max(0.08, l)})` }} />
      ))}
    </span>
  );
}
