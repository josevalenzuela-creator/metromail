import { and, eq, inArray, isNotNull, or } from 'drizzle-orm';
import { api, requireUser } from '@/lib/session';
import { db, schema } from '@/lib/db';
import { threadKey } from '@/lib/accounts';

export const GET = api(async () => {
  const user = await requireUser();
  const states = await db().select().from(schema.threadStates).where(and(
    eq(schema.threadStates.userId, user.id),
    or(isNotNull(schema.threadStates.followUpAt), inArray(schema.threadStates.state, ['esperando', 'pospuesto', 'apartado'])),
  ));
  const keys = states.map((s) => threadKey(s.accountId, s.threadId));
  const caches = states.length ? await db().select().from(schema.threadCache).where(and(eq(schema.threadCache.userId, user.id), inArray(schema.threadCache.threadId, states.map((s) => s.threadId)))) : [];
  const cm = new Map(caches.map((c) => [threadKey(c.accountId, c.threadId), c]));
  const items = states.filter((s) => s.state !== 'finalizado' || s.followUpAt).map((s, i) => {
    const c = cm.get(keys[i]);
    return {
      id: keys[i], accountId: s.accountId, state: s.state, subject: c?.subject || '(conversación)', fromName: c?.fromName || '', fromEmail: c?.fromEmail || '', snippet: c?.snippet || '',
      followUpAt: s.followUpAt?.toISOString() || null, followUpNote: s.followUpNote, waitingSince: s.waitingSince?.toISOString() || null,
      snoozeUntil: s.snoozeUntil?.toISOString() || null, stateAt: s.stateAt.toISOString(),
    };
  });
  return Response.json({ items });
});
