import { redirect } from 'next/navigation';

/** Assets now live in the Library. Kept so existing links keep working. */
export default async function AssetsRedirect({ searchParams }: { searchParams: Promise<{ kind?: string; upload?: string }> }) {
  const sp = await searchParams;
  const qs = new URLSearchParams();
  if (sp.kind) qs.set('kind', sp.kind);
  if (sp.upload) qs.set('upload', sp.upload);
  redirect(`/app/library${qs.size ? `?${qs}` : ''}`);
}
