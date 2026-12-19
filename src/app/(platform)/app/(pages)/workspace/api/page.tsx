import type { Metadata } from 'next';
import { requireWorkspace, canManageWorkspace } from '@/server/auth/session';
import { SetBlock, SetRow } from '@/ui/Settings';
import { ApiKeyList, CreateApiKeyForm } from '@/features/settings/ApiKeyForms';
import { apiKeyPepper } from '@/server/env';
import { siteUrl } from '@/lib/site';
import { loadKeys } from '@/features/settings/loaders';

export const metadata: Metadata = { title: 'API keys' };

export default async function ApiKeysPage() {
  const { supabase, workspace, role } = await requireWorkspace();
  const manage = canManageWorkspace(role);
  const api = manage ? await loadKeys(supabase, workspace.id) : null;
  const enabled = !!apiKeyPepper();

  return (
    <>
      <SetBlock
        id="api-keys"
        title="API keys"
        lead={
          manage
            ? `Keys let your own software call DAZUVO. Each key belongs to ${workspace.name}, and every request it makes is counted against it. Treat a key like a password.`
            : `Only workspace owners and admins can see and manage ${workspace.name}’s API keys.`
        }
        aside={api ? <span className="mono">{api.keys.filter((k) => k.status === 'active' || k.status === 'expiring').length} active</span> : undefined}
      >
        <SetRow title="API base URL">
          <p className="set-row__value mono" data-testid="api-base">{`${siteUrl()}/v1`}</p>
        </SetRow>
        {manage && !enabled && <p className="set-block__lead">DAZUVO’s developer API isn’t switched on for this platform yet, so keys can’t be created.</p>}
        {api && (
          <div style={{ paddingTop: 12 }}>
            <ApiKeyList keys={api.keys} />
          </div>
        )}
      </SetBlock>
      {api && enabled && (
        <SetBlock id="new-key" title="New key">
          <div style={{ paddingTop: 20 }}>
            <CreateApiKeyForm models={api.models} />
          </div>
        </SetBlock>
      )}
    </>
  );
}
