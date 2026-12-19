import 'server-only';
import type { createAdminClient } from '@/server/supabase/admin';

type Admin = NonNullable<ReturnType<typeof createAdminClient>>;

/**
 * Deletes a workspace and everything that belongs to it: its stored files
 * first, then the row (its content, members, invitations and billing records go
 * with it through the database's cascades). People's accounts are untouched.
 * Usage history keeps its rows without the workspace. Call only after the
 * caller's right to do this has been checked.
 */
export async function deleteWorkspaceCompletely(admin: Admin, workspaceId: string): Promise<boolean> {
  const { data: objects, error: listError } = await admin.rpc('workspace_storage_objects', { p_workspace: workspaceId });
  if (listError) {
    console.error('[workspace] files not listed for deletion', listError.message);
    return false;
  }
  const byBucket = new Map<string, string[]>();
  for (const o of objects ?? []) byBucket.set(o.bucket, [...(byBucket.get(o.bucket) ?? []), o.path]);
  for (const [bucket, paths] of byBucket) {
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
      if (error) {
        console.error('[workspace] files not removed', error.message);
        return false;
      }
    }
  }
  const { error } = await admin.from('workspaces').delete().eq('id', workspaceId);
  if (error) {
    console.error('[workspace] not deleted', error.message);
    return false;
  }
  return true;
}
