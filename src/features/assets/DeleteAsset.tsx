'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { deleteAssetAction } from './actions';

export function DeleteAsset({ assetId, name }: { assetId: string; name: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <button
      type="button"
      className="btn btn--quiet btn--sm"
      disabled={pending}
      onClick={() => {
        if (!confirm(`Delete ${name}? This can’t be undone.`)) return;
        start(async () => {
          await deleteAssetAction(assetId);
          router.refresh();
        });
      }}
    >
      {pending ? 'Deleting…' : 'Delete'}
    </button>
  );
}
