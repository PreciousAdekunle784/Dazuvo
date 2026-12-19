/**
 * Where a person's picture is served from: an authenticated route that checks
 * the viewer may see this person, never a public storage URL. The version in
 * the query changes with every new picture, so caches never show an old one.
 */
export function avatarSrc(p: { id: string; avatar_path?: string | null } | null | undefined): string | null {
  if (!p?.avatar_path) return null;
  const v = p.avatar_path.split('/').pop()?.replace(/\.webp$/, '') ?? '';
  return `/api/avatar/${p.id}?v=${encodeURIComponent(v)}`;
}
