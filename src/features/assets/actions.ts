'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireWorkspace } from '@/server/auth/session';
import { supabaseConfig } from '@/server/env';
import { consume } from '@/server/security/rateLimit';
import { ALLOWED_TYPES, ASSET_KINDS, MAX_UPLOAD_BYTES, safeFileName, type AssetKind } from '@/lib/files';

const BUCKET = 'workspace-files';

const startSchema = z.object({
  kind: z.enum(ASSET_KINDS as [AssetKind, ...AssetKind[]]),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(120),
  size: z.number().int().positive(),
  projectId: z.uuid().optional(),
});

export type StartUploadResult =
  | { ok: true; assetId: string; path: string; token: string; supabaseUrl: string; supabaseKey: string }
  | { ok: false; message: string };

/**
 * Step 1 of an upload: validate, register a pending asset under the user's
 * current workspace, and issue a one-time signed upload URL for that exact path.
 */
export async function startUploadAction(input: z.input<typeof startSchema>): Promise<StartUploadResult> {
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: 'That file can’t be uploaded.' };
  const { kind, fileName, mimeType, size, projectId } = parsed.data;
  if (!ALLOWED_TYPES[kind].includes(mimeType)) return { ok: false, message: 'This file type isn’t supported here.' };
  if (size > MAX_UPLOAD_BYTES) return { ok: false, message: 'Files can be up to 25 MB.' };

  const { supabase, workspace, profile } = await requireWorkspace();
  if (!(await consume('upload', profile.id))) return { ok: false, message: 'Too many uploads in a short time. Wait a few minutes.' };

  if (projectId) {
    const { data: project } = await supabase.from('projects').select('id').eq('id', projectId).eq('workspace_id', workspace.id).maybeSingle();
    if (!project) return { ok: false, message: 'That project wasn’t found.' };
  }

  const assetId = crypto.randomUUID();
  const path = `${workspace.id}/${kind}/${assetId}/${safeFileName(fileName)}`;
  const { error } = await supabase.from('assets').insert({
    id: assetId,
    workspace_id: workspace.id,
    project_id: projectId ?? null,
    kind,
    storage_path: path,
    file_name: fileName.slice(0, 200),
    mime_type: mimeType,
    size_bytes: size,
  });
  if (error) return { ok: false, message: 'The upload couldn’t be started. Try again.' };

  const { data, error: signError } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
  if (signError || !data) {
    await supabase.from('assets').delete().eq('id', assetId);
    return { ok: false, message: 'The upload couldn’t be started. Try again.' };
  }
  // The publishable key is public by design (RLS and the one-time token decide access).
  const { url, key } = supabaseConfig();
  return { ok: true, assetId, path, token: data.token, supabaseUrl: url, supabaseKey: key };
}

/** Step 2: the server checks the stored object matches what was registered. */
export async function confirmUploadAction(assetId: string, attach?: { knowledgeTitle?: string; category?: string }) {
  if (!z.uuid().safeParse(assetId).success) return { ok: false as const, message: 'Upload not found.' };
  const { supabase, workspace } = await requireWorkspace();
  const { data, error } = await supabase.rpc('confirm_asset_upload', { p_asset: assetId });
  if (error || !data) {
    const { data: asset } = await supabase.from('assets').select('storage_path').eq('id', assetId).maybeSingle();
    if (asset) {
      await supabase.storage.from(BUCKET).remove([asset.storage_path]);
      await supabase.from('assets').delete().eq('id', assetId);
    }
    return { ok: false as const, message: 'The file didn’t upload completely. Try again.' };
  }
  if (attach?.knowledgeTitle) {
    const categories = ['general', 'business', 'offerings', 'audience', 'brand', 'marketing'];
    await supabase.from('knowledge_items').insert({
      workspace_id: workspace.id,
      kind: 'document',
      title: attach.knowledgeTitle.slice(0, 160),
      category: categories.includes(attach.category ?? '') ? attach.category! : 'general',
      asset_id: assetId,
    });
  }
  revalidatePath('/app', 'layout');
  return { ok: true as const };
}

/** Short-lived signed link for a private file the user's workspace owns. */
export async function fileLinkAction(assetId: string, download = false) {
  if (!z.uuid().safeParse(assetId).success) return { ok: false as const };
  const { supabase, workspace } = await requireWorkspace();
  const { data: asset } = await supabase
    .from('assets')
    .select('storage_path, file_name')
    .eq('id', assetId)
    .eq('workspace_id', workspace.id)
    .eq('status', 'ready')
    .maybeSingle();
  if (!asset) return { ok: false as const };
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(asset.storage_path, 120, download ? { download: asset.file_name } : undefined);
  return data ? { ok: true as const, url: data.signedUrl } : { ok: false as const };
}

export async function deleteAssetAction(assetId: string) {
  if (!z.uuid().safeParse(assetId).success) return { ok: false as const };
  const { supabase, workspace } = await requireWorkspace();
  const { data: asset } = await supabase.from('assets').select('storage_path').eq('id', assetId).eq('workspace_id', workspace.id).maybeSingle();
  if (!asset) return { ok: false as const };
  const { error } = await supabase.storage.from(BUCKET).remove([asset.storage_path]);
  if (error) return { ok: false as const };
  await supabase.from('knowledge_items').delete().eq('asset_id', assetId).eq('kind', 'document');
  await supabase.from('assets').delete().eq('id', assetId);
  revalidatePath('/app', 'layout');
  return { ok: true as const };
}
