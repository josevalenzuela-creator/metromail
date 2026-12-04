import { api, requireUser } from '@/lib/session';
import { syncInbox } from '@/lib/inbox';
import { userAccounts } from '@/lib/accounts';

export const maxDuration = 60;

/** ?acct=todas (cuentas de la bandeja unificada) o el id de una cuenta. ?q= busca en Gmail. */
export const GET = api(async (req: Request) => {
  const user = await requireUser();
  const sp = new URL(req.url).searchParams;
  const q = sp.get('q')?.trim();
  const acct = sp.get('acct') || 'todas';
  const all = await userAccounts(user.id);
  const accts = acct === 'todas' ? all.filter((a) => a.unified) : all.filter((a) => a.id === acct);
  const { items, errors } = await syncInbox(user, accts, q ? `${q} -in:chats` : 'in:inbox');
  return Response.json({ items, errors, searched: !!q, more: false });
});
