'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { browserClient } from '@/lib/supabase/browser';
import { acceptFor, ALLOWED_TYPES, MAX_UPLOAD_BYTES, type AssetKind } from '@/lib/files';
import { confirmUploadAction, startUploadAction } from './actions';
import { IconUpload } from '@/ui/Icons';

type Props = {
  kind: AssetKind;
  label?: string;
  projectId?: string;
  knowledge?: { category: string };
  multiple?: boolean;
  compact?: boolean;
  onUploaded?: () => void;
};

/** Uploads straight to private storage with a server-issued, single-use URL. */
export function Uploader({ kind, label = 'Upload a file', projectId, knowledge, multiple, compact, onUploaded }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function upload(file: File) {
    if (!ALLOWED_TYPES[kind].includes(file.type)) throw new Error(`${file.name}: this file type isn’t supported here.`);
    if (file.size > MAX_UPLOAD_BYTES) throw new Error(`${file.name}: files can be up to 25 MB.`);
    const start = await startUploadAction({ kind, fileName: file.name, mimeType: file.type, size: file.size, projectId });
    if (!start.ok) throw new Error(start.message);
    const { error: upError } = await browserClient(start.supabaseUrl, start.supabaseKey).storage.from('workspace-files').uploadToSignedUrl(start.path, start.token, file, { contentType: file.type });
    if (upError) throw new Error(`${file.name} didn’t upload. Check your connection and try again.`);
    const confirm = await confirmUploadAction(start.assetId, knowledge ? { knowledgeTitle: file.name, category: knowledge.category } : undefined);
    if (!confirm.ok) throw new Error(confirm.message);
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    setDone(null);
    const list = Array.from(files).slice(0, 10);
    try {
      for (const [i, f] of list.entries()) {
        setBusy(list.length > 1 ? `Uploading ${i + 1} of ${list.length}…` : `Uploading ${f.name}…`);
        await upload(f);
      }
      setDone(list.length > 1 ? `${list.length} files uploaded.` : `${list[0]!.name} uploaded.`);
      onUploaded?.();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setBusy(null);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div className="uploader" data-compact={compact ? '' : undefined}>
      <input ref={input} type="file" className="sr-only" accept={acceptFor(kind)} multiple={multiple} onChange={(e) => onFiles(e.target.files)} tabIndex={-1} aria-hidden="true" />
      <button type="button" className={compact ? 'btn btn--secondary btn--sm' : 'btn btn--secondary'} onClick={() => input.current?.click()} disabled={Boolean(busy)}>
        {busy ? <span className="spin" aria-hidden="true" /> : <IconUpload />} {busy ?? label}
      </button>
      <p className="uploader__msg" aria-live="polite">
        {error ? <span className="field__error">{error}</span> : done ? <span className="faint small">{done}</span> : !compact ? <span className="faint small">Up to 25 MB. Files are private to this workspace.</span> : null}
      </p>
    </div>
  );
}
