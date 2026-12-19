'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Avatar } from '@/ui/Settings';

/** Change or remove your own picture. The server checks, resizes and stores it privately. */
export function AvatarEditor({ name, src }: { name: string; src: string | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(src);
  const [status, setStatus] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null);
  const [busy, startBusy] = useTransition();

  function upload(file: File) {
    setStatus(null);
    if (file.size > 4 * 1024 * 1024) {
      setStatus({ tone: 'error', text: 'That picture is over 4 MB. Choose a smaller one.' });
      return;
    }
    startBusy(async () => {
      const body = new FormData();
      body.set('avatar', file);
      const res = await fetch('/api/account/avatar', { method: 'POST', body }).catch(() => null);
      const json = (await res?.json().catch(() => null)) as { src?: string; error?: string } | null;
      if (!res?.ok || !json?.src) {
        setStatus({ tone: 'error', text: json?.error ?? 'Your picture couldn’t be saved. Try again.' });
        return;
      }
      setPreview(json.src);
      setStatus({ tone: 'ok', text: 'Picture updated.' });
      router.refresh();
    });
  }

  function remove() {
    setStatus(null);
    startBusy(async () => {
      const res = await fetch('/api/account/avatar', { method: 'DELETE' }).catch(() => null);
      if (!res?.ok) {
        const json = (await res?.json().catch(() => null)) as { error?: string } | null;
        setStatus({ tone: 'error', text: json?.error ?? 'Your picture couldn’t be removed. Try again.' });
        return;
      }
      setPreview(null);
      setStatus({ tone: 'ok', text: 'Picture removed.' });
      router.refresh();
    });
  }

  return (
    <div className="avatar-editor" data-testid="avatar-editor" aria-busy={busy || undefined}>
      <Avatar name={name} src={preview} size={72} />
      <div className="avatar-editor__actions">
        <input
          ref={input}
          id="avatar-file"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) upload(f);
          }}
        />
        <button type="button" className="btn btn--secondary btn--sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? 'Saving…' : preview ? 'Change picture' : 'Upload picture'}
        </button>
        {preview && (
          <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={remove}>
            Remove
          </button>
        )}
        <p className={`avatar-editor__status${status?.tone === 'error' ? ' is-error' : ''}`} role="status" aria-live="polite">
          {status?.text ?? 'JPEG, PNG, WebP or GIF, up to 4 MB. Shown to people in your workspaces.'}
        </p>
      </div>
    </div>
  );
}
