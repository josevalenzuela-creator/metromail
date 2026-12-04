import { and, eq } from 'drizzle-orm';
import { api, requireUser } from '@/lib/session';
import { loadThreadView } from '@/lib/thread';
import { modifyThread } from '@/lib/gmail';
import { db, schema } from '@/lib/db';
import { resolveThread } from '@/lib/accounts';

export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };

export const GET = api(async (_req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { acct, threadId } = await resolveThread(user, (await ctx.params).id);
  const view = await loadThreadView(acct, threadId);
  // Abrir marca como leído, pero NO cambia el estado de gestión.
  if (view.unread) await modifyThread(acct.id, threadId, [], ['UNREAD']).catch(() => null);
  const [state] = await db().select().from(schema.threadStates).where(and(eq(schema.threadStates.accountId, acct.id), eq(schema.threadStates.threadId, threadId))).limit(1);
  const [cache] = await db().select({ ai: schema.threadCache.ai }).from(schema.threadCache).where(and(eq(schema.threadCache.accountId, acct.id), eq(schema.threadCache.threadId, threadId))).limit(1);
  return Response.json({ ...view, accountId: acct.id, accountEmail: acct.email, state: state || null, ai: cache?.ai || null });
});
