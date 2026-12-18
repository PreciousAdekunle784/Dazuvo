import type { Metadata } from 'next';
import { requireAdmin } from '@/server/auth/session';
import { AdminShell } from '@/features/admin/AdminShell';

export const metadata: Metadata = { title: { template: '%s · Admin — DAZUVO', default: 'Admin — DAZUVO' } };

/** Every admin page is server-guarded here and again in each page and action. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { profile } = await requireAdmin();
  return <AdminShell email={profile.email}>{children}</AdminShell>;
}
