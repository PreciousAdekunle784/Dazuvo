import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { EmptyState, PageHead } from '@/ui/Feedback';
import { Uploader } from '@/features/assets/Uploader';
import { FileLink } from '@/features/assets/FileLink';
import { DeleteAsset } from '@/features/assets/DeleteAsset';
import { ASSET_KINDS, KIND_LABEL, formatBytes, type AssetKind } from '@/lib/files';
import { relativeTime } from '@/lib/format';
import { listConversations } from '@/features/intelligence/queries';
import { LibraryTabs } from './LibraryTabs';

export const metadata: Metadata = { title: 'Library' };

type Tab = 'files' | 'saved' | 'knowledge';

export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ kind?: string; tab?: string }> }) {
  const sp = await searchParams;
  const tab: Tab = sp.tab === 'saved' || sp.tab === 'knowledge' ? sp.tab : 'files';
  const kind = ASSET_KINDS.includes(sp.kind as AssetKind) ? (sp.kind as AssetKind) : null;
  const { supabase, workspace } = await requireWorkspace();
  const head = (
    <PageHead eyebrow="Workspace" title="Library" actions={tab === 'files' ? <Uploader kind={kind && kind !== 'brand_logo' && kind !== 'brand_guideline' && kind !== 'chat_attachment' ? kind : 'reference'} label="Upload files" multiple compact /> : undefined}>
      Everything you keep: files, conversations you’ve saved, and the knowledge in your Business Brain. Files are private and open through short-lived links.
    </PageHead>
  );

  if (tab === 'saved') {
    const saved = await listConversations(supabase, workspace.id, { filter: 'saved', limit: 100 });
    return (
      <>
        {head}
        <div className="stack-lg">
          <LibraryTabs tab={tab} />
          {saved.length === 0 ? (
            <EmptyState title="Nothing saved yet">Save a conversation from its menu to keep it here.</EmptyState>
          ) : (
            <ul className="dz-list" role="list">
              {saved.map((c) => (
                <li key={c.id}>
                  <a className="dz-list__item" href={`/app/c/${c.id}`}>
                    <span className="dz-list__title">{c.title}</span>
                    <span className="dz-list__meta">
                      {c.mode === 'research' ? 'Research · ' : ''}
                      {relativeTime(c.lastMessageAt)}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </>
    );
  }

  if (tab === 'knowledge') {
    const { data: items } = await supabase
      .from('knowledge_items')
      .select('id, kind, title, category, url, updated_at')
      .eq('workspace_id', workspace.id)
      .order('updated_at', { ascending: false })
      .limit(200);
    return (
      <>
        {head}
        <div className="stack-lg">
          <LibraryTabs tab={tab} />
          {(items?.length ?? 0) === 0 ? (
            <EmptyState title="No knowledge yet" action={<a className="btn btn--secondary" href="/app/brain?tab=knowledge&new=note">Add a note</a>}>
              Notes, links and documents you add to the Business Brain appear here.
            </EmptyState>
          ) : (
            <ul className="dz-list" role="list">
              {items!.map((k) => (
                <li key={k.id}>
                  <a className="dz-list__item" href={`/app/brain?tab=knowledge#k-${k.id}`}>
                    <span className="dz-list__title">{k.title}</span>
                    <span className="dz-list__meta">
                      {k.kind === 'link' ? 'Link' : k.kind === 'document' ? 'Document' : 'Note'} · {k.category} · {relativeTime(k.updated_at)}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </>
    );
  }

  let q = supabase
    .from('assets')
    .select('id, file_name, kind, mime_type, size_bytes, created_at, project:projects(id, name), uploader:profiles(full_name, email)')
    .eq('workspace_id', workspace.id)
    .eq('status', 'ready')
    .order('created_at', { ascending: false })
    .limit(200);
  if (kind) q = q.eq('kind', kind);
  const { data: files } = await q;
  const total = (files ?? []).reduce((n, f) => n + f.size_bytes, 0);

  return (
    <>
      {head}
      <div className="stack-lg">
        <LibraryTabs tab={tab} />
        <nav className="dz-filter" aria-label="File types">
          <a href="/app/library" aria-current={!kind ? 'page' : undefined}>
            All
          </a>
          {ASSET_KINDS.map((k) => (
            <a key={k} href={`/app/library?kind=${k}`} aria-current={kind === k ? 'page' : undefined}>
              {KIND_LABEL[k]}
            </a>
          ))}
        </nav>
        {(files?.length ?? 0) === 0 ? (
          <EmptyState title="No files here yet">Upload references and documents here, logos from Brand, and project files from a project.</EmptyState>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">File</th>
                    <th scope="col">Type</th>
                    <th scope="col">Project</th>
                    <th scope="col" className="num">
                      Size
                    </th>
                    <th scope="col">Added</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {files!.map((f) => {
                    const project = f.project as { id: string; name: string } | null;
                    const who = f.uploader as { full_name: string; email: string } | null;
                    return (
                      <tr key={f.id} id={`f-${f.id}`}>
                        <td className="cell-strong" style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {f.file_name}
                        </td>
                        <td className="muted">{KIND_LABEL[f.kind as AssetKind]}</td>
                        <td className="muted">{project ? <a href={`/app/projects/${project.id}`}>{project.name}</a> : '—'}</td>
                        <td className="num muted">{formatBytes(f.size_bytes)}</td>
                        <td className="muted">
                          {relativeTime(f.created_at)}
                          {who ? ` · ${who.full_name || who.email}` : ''}
                        </td>
                        <td>
                          <div className="row" style={{ flexWrap: 'nowrap', gap: 4, justifyContent: 'flex-end' }}>
                            <FileLink assetId={f.id} />
                            <FileLink assetId={f.id} label="Download" download />
                            <DeleteAsset assetId={f.id} name={f.file_name} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="small faint">
              {files!.length} file{files!.length === 1 ? '' : 's'} · {formatBytes(total)}
            </p>
          </>
        )}
      </div>
    </>
  );
}
