import { redirect } from 'next/navigation';
import { getSessionProfile } from '@/lib/auth';

export default async function Home() {
  const { user, profile } = await getSessionProfile();
  if (!user || !profile) redirect('/login');
  redirect(profile.role === 'admin' ? '/admin' : '/dashboard');
}
