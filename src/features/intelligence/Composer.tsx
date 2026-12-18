'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useShell } from '@/features/workspace/Shell';
import { browserClient } from '@/lib/supabase/browser';
import { ALLOWED_TYPES, MAX_UPLOAD_BYTES, formatBytes } from '@/lib/files';
import { confirmUploadAction, deleteAssetAction, startUploadAction } from '@/features/assets/actions';
import { capabilitiesFor, findModel, selectionAvailable, AUTO } from '@/lib/ai';
import { IconCheck, IconClose, IconDocument, IconMic, IconPaperclip, IconSend, IconStop, IconVoice } from '@/ui/Icons';
import { DazuvoMark } from '@/ui/DazuvoMark';
import { RECORDER_MESSAGES, formatDuration, transcribe, useRecordingSupported, useRecorder, Waveform } from '@/features/voice/recorder';
import { ModelPicker } from './ModelPicker';
import type { ContextSummary } from './context';

export type ComposerMode = 'chat' | 'research';

type Attachment = {
  key: string;
  name: string;
  size: number;
  mimeType: string;
  preview?: string;
  assetId?: string;
  state: 'uploading' | 'ready' | 'error';
  error?: string;
};

type Props = {
  variant: 'welcome' | 'dock';
  context: ContextSummary;
  useBrain: boolean;
  onUseBrainChange: (v: boolean) => void;
  mode: ComposerMode;
  /** Omit to lock the mode (an existing conversation keeps its mode). */
  onModeChange?: (m: ComposerMode) => void;
  busy?: boolean;
  /** Resolves true when sent, or with a message explaining why it wasn't. */
  onSend: (text: string, attachmentIds: string[]) => Promise<true | string>;
  onStop?: () => void;
  /** Opens the context panel; without it the context line links to the Business Brain. */
  onContextClick?: () => void;
  /** Text placed in the composer from outside (suggestions, ?q=). Change `nonce` to apply it again. */
  inject?: { text: string; nonce: number };
  autoFocus?: boolean;
  /** The model: 'auto' or a registry model id. */
  selection: string;
  onSelectionChange: (s: string) => void;
  /** Opens voice mode. Shown only when voice mode is available. */
  onVoiceMode?: () => void;
};

const ACCEPT = ALLOWED_TYPES.chat_attachment;

export function Composer(props: Props) {
  const { variant, context, useBrain, onUseBrainChange, mode, onModeChange, busy = false, onSend, onStop, onContextClick, inject, autoFocus, selection, onSelectionChange, onVoiceMode } = props;
  const canRecord = useRecordingSupported();
  const { ai: catalog } = useShell();
  const ai = { connected: catalog.connected, capabilities: capabilitiesFor(catalog, selection) };
  const usable = selectionAvailable(catalog, selection);
  const chosen = findModel(catalog, selection);
  const testOnly = selection === AUTO ? catalog.models.filter((m) => m.available).every((m) => m.isTest) : !!chosen?.isTest;
  const fallback = catalog.auto ? AUTO : catalog.models.find((m) => m.available)?.id;
  const [transcribing, setTranscribing] = useState(false);
  const dictation = useRecorder({ maxMs: 5 * 60_000, onMax: () => void finishDictation() });
  const canDictate = catalog.voice.dictation;
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Attachment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const id = useId();

  useEffect(() => {
    if (!inject) return;
    setText(inject.text);
    requestAnimationFrame(() => {
      const el = area.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }, [inject]);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, Math.round(window.innerHeight * 0.4))}px`;
  }, [text]);

  useEffect(() => {
    if (autoFocus && ai.connected && window.matchMedia('(pointer: fine)').matches) area.current?.focus();
  }, [autoFocus, ai.connected]);

  useEffect(() => () => files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const uploading = files.some((f) => f.state === 'uploading');
  const recording = dictation.state !== 'idle' || transcribing;
  const canSend = ai.connected && usable && !busy && !sending && !uploading && !recording && text.trim().length > 0;

  async function startDictation() {
    setError(null);
    await dictation.start();
  }

  async function finishDictation() {
    const rec = await dictation.stop();
    if (!rec) return;
    setTranscribing(true);
    try {
      const heard = (await transcribe(rec)).trim();
      if (!heard) {
        setError('No speech was picked up. Try again, a little closer to the microphone.');
        return;
      }
      const next = text.trim() ? `${text.trimEnd()} ${heard}` : heard;
      setText(next);
      if (catalog.prefs.dictationAutosend) {
        await submit(next);
        return;
      }
      requestAnimationFrame(() => {
        const el = area.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setTranscribing(false);
    }
  }

  async function upload(file: File) {
    const key = `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`;
    const preview = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
    const base: Attachment = { key, name: file.name, size: file.size, mimeType: file.type, preview, state: 'uploading' };
    const set = (patch: Partial<Attachment>) => setFiles((list) => list.map((f) => (f.key === key ? { ...f, ...patch } : f)));
    if (!ACCEPT.includes(file.type)) return setFiles((l) => [...l, { ...base, state: 'error', error: 'This file type can’t be attached. Use an image, PDF, text or CSV file.' }]);
    if (file.size > MAX_UPLOAD_BYTES) return setFiles((l) => [...l, { ...base, state: 'error', error: 'Files can be up to 25 MB.' }]);
    setFiles((l) => [...l, base]);
    const start = await startUploadAction({ kind: 'chat_attachment', fileName: file.name, mimeType: file.type, size: file.size });
    if (!start.ok) return set({ state: 'error', error: start.message });
    const { error: upError } = await browserClient(start.supabaseUrl, start.supabaseKey)
      .storage.from('workspace-files')
      .uploadToSignedUrl(start.path, start.token, file, { contentType: file.type });
    if (upError) return set({ state: 'error', error: 'The upload didn’t finish. Remove it and try again.', assetId: start.assetId });
    const confirmed = await confirmUploadAction(start.assetId);
    if (!confirmed.ok) return set({ state: 'error', error: confirmed.message });
    set({ state: 'ready', assetId: start.assetId });
  }

  function addFiles(list: FileList | File[] | null) {
    if (!list || !ai.capabilities.attachments) return;
    const room = 10 - files.length;
    Array.from(list)
      .slice(0, Math.max(room, 0))
      .forEach((f) => void upload(f));
  }

  function remove(f: Attachment) {
    setFiles((l) => l.filter((x) => x.key !== f.key));
    if (f.preview) URL.revokeObjectURL(f.preview);
    if (f.assetId) void deleteAssetAction(f.assetId);
  }

  async function submit(override?: string) {
    const body = (override ?? text).trim();
    if (!(override ? ai.connected && usable && !busy && !uploading && body : canSend)) return;
    setSending(true);
    setError(null);
    const ids = files.filter((f) => f.state === 'ready' && f.assetId).map((f) => f.assetId!);
    try {
      const result = await onSend(body, ids);
      if (result === true) {
        setText('');
        files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview));
        setFiles([]);
      } else setError(result);
    } catch {
      setError('Your message couldn’t be sent. Check your connection and try again.');
    } finally {
      setSending(false);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Escape' && busy && onStop) {
      e.preventDefault();
      onStop();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(pointer: fine)').matches) {
      e.preventDefault();
      void submit();
    }
  }

  const filled = context.sections.filter((s) => s.filled).length;
  const facts = [context.businessName, context.offerings.length ? `${context.offerings.length} offering${context.offerings.length === 1 ? '' : 's'}` : null, context.primaryAudience ? `audience: ${context.primaryAudience}` : null].filter(Boolean);
  const contextLabel = useBrain ? (filled === 0 ? 'Business Brain is empty' : facts.join(' · ') || `${filled} of 5 sections filled`) : 'Not using your Business Brain';
  const ContextTrigger = onContextClick ? 'button' : 'a';
  const welcome = variant === 'welcome';
  const brainSwitch = (
    <label className="dz-switch" title={welcome ? contextLabel : undefined}>
      <input type="checkbox" checked={useBrain} onChange={(e) => onUseBrainChange(e.target.checked)} aria-label="Use Business Brain" />
      <span className="dz-switch__track" aria-hidden="true" />
      <span className="dz-switch__text">{welcome ? 'Business Brain' : 'Use Business Brain'}</span>
    </label>
  );
  const modelPicker = <ModelPicker catalog={catalog} value={selection} onChange={onSelectionChange} disabled={busy} />;

  if (!ai.connected) {
    return (
      <div className={`dz-composer dz-composer--${variant}`} data-disabled="">
        <label htmlFor={`${id}-ta`} className="sr-only">
          Message DAZUVO (unavailable until DAZUVO’s AI is connected)
        </label>
        <textarea id={`${id}-ta`} className="dz-composer__input" rows={variant === 'welcome' ? 2 : 1} disabled placeholder="Ask DAZUVO anything…" aria-describedby={`${id}-status`} />
        <div className="dz-composer__bar">
          <p className="dz-composer__status" id={`${id}-status`} role="note">
            <span className="dz-dot" aria-hidden="true" />
            AI isn’t connected yet
          </p>
          <button type="button" className="dz-send" disabled aria-label="Send message (unavailable)">
            <IconSend />
          </button>
        </div>
      </div>
    );
  }

  const box = (
    <div
      className={`dz-composer dz-composer--${variant}`}
      data-busy={busy ? '' : undefined}
      data-dragging={dragging ? '' : undefined}
      onDragOver={(e) => {
        if (!ai.capabilities.attachments || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        if (!ai.capabilities.attachments) return;
        e.preventDefault();
        setDragging(false);
        addFiles(e.dataTransfer.files);
      }}
    >
      {!welcome && (
        <div className="dz-context">
          <ContextTrigger
            {...(onContextClick ? { type: 'button' as const, onClick: onContextClick } : { href: '/app/brain' })}
            className="dz-context__trigger"
            aria-label={`Context: ${contextLabel}. ${onContextClick ? 'Open context panel' : 'Open Business Brain'}`}
          >
            <span className="dz-ticks" aria-hidden="true">
              {context.sections.map((s) => (
                <span key={s.key} className="dz-tick" data-on={useBrain && s.filled ? '' : undefined} title={`${s.label}: ${s.filled ? 'filled' : 'empty'}`} />
              ))}
            </span>
            <span className="dz-context__label">{contextLabel}</span>
          </ContextTrigger>
          {brainSwitch}
        </div>
      )}

      {files.length > 0 && (
        <ul className="dz-attachments" aria-label="Attachments">
          {files.map((f) => (
            <li key={f.key} className="dz-attachment" data-state={f.state}>
              {f.preview ? <img src={f.preview} alt="" className="dz-attachment__thumb" /> : <IconDocument className="dz-attachment__icon" />}
              <span className="dz-attachment__text">
                <span className="dz-ellipsis dz-attachment__name">{f.name}</span>
                <span className="dz-attachment__meta">{f.state === 'uploading' ? 'Uploading…' : f.state === 'error' ? f.error : formatBytes(f.size)}</span>
              </span>
              <button type="button" className="dz-icon-btn dz-icon-btn--sm" onClick={() => remove(f)} aria-label={`Remove ${f.name}`}>
                <IconClose />
              </button>
            </li>
          ))}
        </ul>
      )}

      <label htmlFor={`${id}-ta`} className="sr-only">
        Message DAZUVO
      </label>
      <textarea
        ref={area}
        id={`${id}-ta`}
        className="dz-composer__input"
        rows={variant === 'welcome' ? 3 : 1}
        value={text}
        maxLength={20000}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        onPaste={(e) => {
          if (ai.capabilities.attachments && e.clipboardData.files.length) {
            e.preventDefault();
            addFiles(e.clipboardData.files);
          }
        }}
        placeholder={mode === 'research' ? 'What should DAZUVO research?' : welcome ? 'Ask DAZUVO anything…' : 'Reply to DAZUVO…'}
      />

      {!usable && (
        <div className="dz-composer__notice" role="status">
          <span>
            {chosen ? `${chosen.name} isn’t available right now.` : selection === AUTO ? 'DAZUVO Auto is switched off.' : 'The model chosen for this conversation isn’t available any more.'} Choose another model to continue.
          </span>
          {fallback && (
            <button type="button" className="btn btn--sm" onClick={() => onSelectionChange(fallback)}>
              Use {fallback === AUTO ? 'DAZUVO Auto' : findModel(catalog, fallback)?.name}
            </button>
          )}
        </div>
      )}

      {recording ? (
        <div className="dz-rec" data-state={transcribing ? 'transcribing' : 'recording'}>
          {transcribing ? (
            <>
              <DazuvoMark state="thinking" size={14} />
              <span className="dz-rec__status">Transcribing…</span>
            </>
          ) : (
            <>
              <button type="button" className="dz-icon-btn" onClick={dictation.cancel} aria-label="Cancel recording" title="Cancel">
                <IconClose />
              </button>
              <span className="dz-rec__dot" aria-hidden="true" />
              <Waveform levels={dictation.levels} />
              <span className="dz-rec__time" aria-label={`Recording, ${formatDuration(dictation.elapsed)}`}>
                {formatDuration(dictation.elapsed)}
              </span>
              <button type="button" className="dz-send" onClick={() => void finishDictation()} aria-label="Stop recording and transcribe" title="Done">
                <IconCheck />
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="dz-composer__bar">
          <div className="dz-composer__tools">
            {ai.capabilities.attachments && (
              <>
                <input ref={picker} type="file" hidden multiple accept={ACCEPT.join(',')} onChange={(e) => (addFiles(e.target.files), (e.target.value = ''))} />
                <button type="button" className="dz-icon-btn" onClick={() => picker.current?.click()} aria-label="Attach files" title="Attach images, PDFs, text or CSV (up to 10)">
                  <IconPaperclip />
                </button>
              </>
            )}
            {ai.capabilities.webSearch && onModeChange && (
              <div className="dz-segment" role="radiogroup" aria-label="Mode">
                {(['chat', 'research'] as const).map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={mode === m} className="dz-segment__opt" onClick={() => onModeChange(m)}>
                    {m === 'chat' ? 'Chat' : 'Research'}
                  </button>
                ))}
              </div>
            )}
            {!onModeChange && mode === 'research' && <span className="dz-tag">Research</span>}
          </div>
          <div className="dz-composer__send">
            {testOnly && <span className="dz-composer__note">Test provider (not AI)</span>}
            {!welcome && modelPicker}
            {canDictate && (
              <button
                type="button"
                className="dz-icon-btn"
                onClick={() => void startDictation()}
                disabled={busy || sending || dictation.state === 'starting' || !canRecord}
                aria-label="Dictate"
                title={canRecord ? 'Dictate: speak, then review the text before sending' : RECORDER_MESSAGES.unsupported}
              >
                <IconMic />
              </button>
            )}
            {catalog.voice.voiceMode && onVoiceMode && !busy && !text.trim() ? (
              <button type="button" className="dz-voice-btn" onClick={onVoiceMode} aria-label="Start voice mode" title="Voice mode: talk with DAZUVO and hear its replies">
                <IconVoice />
                <span>Voice</span>
              </button>
            ) : busy ? (
              <button type="button" className="dz-send dz-send--stop" onClick={onStop} aria-label="Stop generating" aria-keyshortcuts="Escape">
                <IconStop />
              </button>
            ) : (
              <button type="button" className="dz-send" onClick={() => void submit()} disabled={!canSend} aria-label="Send message">
                {sending ? <span className="spin" aria-hidden="true" /> : <IconSend />}
              </button>
            )}
          </div>
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {busy ? 'DAZUVO is writing a reply.' : transcribing ? 'Transcribing your recording.' : dictation.state === 'recording' ? 'Recording.' : ''}
      </p>
      {(error || dictation.error) && (
        <p className="dz-composer__error" role="alert">
          {error ?? RECORDER_MESSAGES[dictation.error!]}
        </p>
      )}
    </div>
  );

  if (!welcome) return box;
  return (
    <div className="dz-composer-wrap">
      {box}
      <div className="dz-composer__foot">
        {brainSwitch}
        {modelPicker}
      </div>
    </div>
  );
}
