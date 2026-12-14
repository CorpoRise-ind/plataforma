import { AdminShell } from '@/components/admin/AdminShell';
import { requireAdmin } from '@/lib/auth';

export const metadata = { title: { default: 'Administración', template: '%s · Administración' } };

export default async function AdminLayout({ children }) {
  const { profile } = await requireAdmin();
  return <AdminShell profile={profile}>{children}</AdminShell>;
}
