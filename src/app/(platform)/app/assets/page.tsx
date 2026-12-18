import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { EmptyState, PageHead } from '@/ui/Feedback';
import { Uploader } from '@/features/assets/Uploader';
import { FileLink } from '@/features/assets/FileLink';
import { DeleteAsset } from '@/features/assets/DeleteAsset';
import { ASSET_KINDS, KIND_LABEL, formatBytes, type AssetKind } from '@/lib/files';
import { relativeTime } from '@/lib/format';

export const metadata: Metadata = { title: 'Assets' };

export default async function AssetsPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const sp = await searchParams;
  const kind = ASSET_KINDS.includes(sp.kind as AssetKind) ? (sp.kind as AssetKind) : null;
  const { supabase, workspace } = await requireWorkspace();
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
      <PageHead eyebrow="Management" title="Assets" actions={<Uploader kind={kind && kind !== 'brand_logo' && kind !== 'brand_guideline' ? kind : 'reference'} label="Upload files" multiple compact />}>
        Every file in this workspace: logos, guidelines, documents, references and project files. Files are private and open through short-lived links.
      </PageHead>
      <div className="stack-lg">
        <nav className="tabs" aria-label="File types">
          <a href="/app/assets" aria-current={!kind ? 'page' : undefined}>
            All
          </a>
          {ASSET_KINDS.map((k) => (
            <a key={k} href={`/app/assets?kind=${k}`} aria-current={kind === k ? 'page' : undefined}>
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
