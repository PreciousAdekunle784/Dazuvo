'use client';

import { useState } from 'react';
import { fileLinkAction } from './actions';

/** Opens a private file through a short-lived signed URL fetched on click. */
export function FileLink({ assetId, label = 'Open', download, className = 'btn btn--quiet btn--sm' }: { assetId: string; label?: string; download?: boolean; className?: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle');
  return (
    <button
      type="button"
      className={className}
      disabled={state === 'busy'}
      onClick={async () => {
        setState('busy');
        const win = download ? null : window.open('about:blank', '_blank');
        if (win) win.opener = null;
        const r = await fileLinkAction(assetId, download);
        if (!r.ok) {
          win?.close();
          setState('error');
          return;
        }
        if (download) window.location.href = r.url;
        else if (win) win.location.href = r.url;
        else window.open(r.url, '_blank', 'noopener');
        setState('idle');
      }}
    >
      {state === 'busy' ? 'Opening…' : state === 'error' ? 'Unavailable' : label}
    </button>
  );
}
