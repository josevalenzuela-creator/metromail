import { api, requireUser } from '@/lib/session';
import { loadThreadView, threadText } from '@/lib/thread';
import { analyzeThread } from '@/lib/ai';
import { db, schema } from '@/lib/db';
import { getThread, summarizeThread } from '@/lib/gmail';
import { resolveThread } from '@/lib/accounts';

export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };

export const POST = api(async (_req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { acct, threadId } = await resolveThread(user, (await ctx.params).id);
  const view = await loadThreadView(acct, threadId);
  const ai = await analyzeThread(threadText(view, user.name || user.email), user.name || user.email);
  const meta = summarizeThread(await getThread(acct.id, threadId, 'metadata'), acct.email);
  await db().insert(schema.threadCache).values({ userId: user.id, accountId: acct.id, ...meta, ai, updatedAt: new Date() })
    .onConflictDoUpdate({ target: [schema.threadCache.accountId, schema.threadCache.threadId], set: { ai } });
  return Response.json({ ai });
});
