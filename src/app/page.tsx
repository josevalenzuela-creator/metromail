import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/session';
import Login from '@/components/Login';

export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await getSessionUser().catch(() => null);
  if (user) redirect('/app');
  const { error } = await searchParams;
  return <Login error={error} />;
}
