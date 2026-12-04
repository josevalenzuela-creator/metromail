import { and, desc, eq, inArray, lte, ne } from 'drizzle-orm';
import { db, schema } from './db';
import { getThread, listThreads, modifyThread, pool, stateLabelIds, summarizeThread } from './gmail';
import type { SessionUser } from './session';
import { getSettings } from './settings';
import { threadKey, type Mailbox } from './accounts';

export type State = 'pendiente' | 'gestion' | 'esperando' | 'pospuesto' | 'apartado' | 'finalizado';
export const STATES: State[] = ['pendiente', 'gestion', 'esperando', 'pospuesto', 'apartado', 'finalizado'];

const IN_INBOX: Record<State, boolean> = { pendiente: true, gestion: true, esperando: false, pospuesto: false, apartado: false, finalizado: false };

export function categorize(labelIds: string[], fromEmail: string, myDomain: string, supplierDomains: string[]): string {
  if (labelIds.some((l) => ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS'].includes(l))) return 'Boletines';
  if (labelIds.includes('CATEGORY_UPDATES')) return 'Notificaciones';
  const d = fromEmail.split('@')[1] || '';
  if (d === myDomain || d.endsWith('.' + myDomain)) return 'Equipo';
  if (supplierDomains.some((s) => d === s || d.endsWith('.' + s))) return 'Proveedores';
  if (/^(no-?reply|noreply|notifications?|mailer-daemon|postmaster|alerts?)@/i.test(fromEmail)) return 'Notificaciones';
  return 'Clientes';
}

type CacheRow = typeof schema.threadCache.$inferSelect;
type StateRow = typeof schema.threadStates.$inferSelect;

async function refreshCache(acct: Mailbox, ids: { id: string; historyId: string }[]) {
  if (!ids.length) return;
  const cached = await db().select({ threadId: schema.threadCache.threadId, historyId: schema.threadCache.historyId })
    .from(schema.threadCache).where(and(eq(schema.threadCache.accountId, acct.id), inArray(schema.threadCache.threadId, ids.map((x) => x.id))));
  const known = new Map(cached.map((c) => [c.threadId, c.historyId]));
  const stale = ids.filter((x) => known.get(x.id) !== x.historyId);
  await pool(stale, 8, async (x) => {
    try {
      const t = await getThread(acct.id, x.id, 'metadata');
      const s = summarizeThread(t, acct.email);
      const row = { userId: acct.userId, accountId: acct.id, ...s, updatedAt: new Date() };
      await db().insert(schema.threadCache).values(row).onConflictDoUpdate({ target: [schema.threadCache.accountId, schema.threadCache.threadId], set: { ...row, ai: null } });
    } catch (e) {
      console.warn('No se pudo leer el hilo', x.id, e);
    }
  });
}

/** Cambia el estado de gestión de un hilo y lo refleja en Gmail (bandeja + etiqueta). */
export async function setThreadState(acct: Mailbox, threadId: string, state: State, extra: Partial<StateRow> = {}) {
  const labels = await stateLabelIds(acct.id).catch(() => ({} as Record<string, string>));
  const all = Object.values(labels);
  const add: string[] = [], remove: string[] = all.filter((l) => l !== labels[state]);
  if (labels[state]) add.push(labels[state]);
  if (IN_INBOX[state]) add.push('INBOX'); else remove.push('INBOX');
  if (state === 'finalizado') remove.push('UNREAD');
  await modifyThread(acct.id, threadId, add, remove);
  const values = { userId: acct.userId, accountId: acct.id, threadId, state, stateAt: new Date(), ...extra };
  if (state !== 'pospuesto') values.snoozeUntil = null;
  if (state === 'esperando' && !extra.waitingSince) values.waitingSince = new Date();
  await db().insert(schema.threadStates).values(values)
    .onConflictDoUpdate({ target: [schema.threadStates.accountId, schema.threadStates.threadId], set: values });
}

/** Guarda datos del hilo que no cambian su estado (fijado, recordatorio, etc.). */
export async function patchThreadState(acct: Mailbox, threadId: string, extra: Partial<StateRow>) {
  const values = { userId: acct.userId, accountId: acct.id, threadId, ...extra };
  await db().insert(schema.threadStates).values(values)
    .onConflictDoUpdate({ target: [schema.threadStates.accountId, schema.threadStates.threadId], set: extra });
}

export type InboxItem = {
  id: string; accountId: string; threadId: string;
  subject: string; fromName: string; fromEmail: string; snippet: string; date: string; unread: boolean;
  messageCount: number; lastFromMe: boolean; toMe: boolean; hasFiles: boolean; category: string; vip: boolean;
  state: State; stateAt: string | null; pinned: boolean; muted: boolean; snoozeUntil: string | null;
  followUpAt: string | null; followUpNote: string | null; waitingSince: string | null; ai: CacheRow['ai'];
};

/** Sincroniza una cuenta: despierta pospuestos, refresca la caché y aplica la regla de reapertura. */
async function syncAccount(user: SessionUser, acct: Mailbox, q: string, settings: Awaited<ReturnType<typeof getSettings>>): Promise<InboxItem[]> {
  const now = new Date();
  const due = await db().select().from(schema.threadStates)
    .where(and(eq(schema.threadStates.accountId, acct.id), eq(schema.threadStates.state, 'pospuesto'), lte(schema.threadStates.snoozeUntil, now)));
  for (const d of due) await setThreadState(acct, d.threadId, 'pendiente').catch(() => null);

  const list = await listThreads(acct.id, q, 60);
  const inboxIds = (list.threads || []).map((t) => ({ id: t.id, historyId: t.historyId }));
  const managed = q === 'in:inbox' ? await db().select().from(schema.threadStates)
    .where(and(eq(schema.threadStates.accountId, acct.id), ne(schema.threadStates.state, 'pendiente'))) : [];
  const managedOut = managed.filter((m) => !inboxIds.some((i) => i.id === m.threadId) && m.state !== 'finalizado');
  await refreshCache(acct, inboxIds);
  const outCached = managedOut.length ? await db().select({ id: schema.threadCache.threadId }).from(schema.threadCache)
    .where(and(eq(schema.threadCache.accountId, acct.id), inArray(schema.threadCache.threadId, managedOut.map((m) => m.threadId)))) : [];
  await refreshCache(acct, managedOut.filter((m) => !outCached.some((c) => c.id === m.threadId)).map((m) => ({ id: m.threadId, historyId: 'x' })));

  // Finalizadas recientes (ya en caché), para la pestaña «Finalizados».
  const done = q === 'in:inbox' ? await db().select().from(schema.threadStates)
    .where(and(eq(schema.threadStates.accountId, acct.id), eq(schema.threadStates.state, 'finalizado')))
    .orderBy(desc(schema.threadStates.stateAt)).limit(25) : [];
  done.forEach((d) => { if (!managed.some((m) => m.threadId === d.threadId)) managed.push(d); });
  const doneIds = done.map((d) => d.threadId).filter((id) => !inboxIds.some((i) => i.id === id));
  const ids = [...inboxIds.map((i) => i.id), ...managedOut.map((m) => m.threadId), ...doneIds];
  const caches: CacheRow[] = ids.length ? await db().select().from(schema.threadCache)
    .where(and(eq(schema.threadCache.accountId, acct.id), inArray(schema.threadCache.threadId, ids))) : [];
  const stateMap = new Map(managed.map((m) => [m.threadId, m]));
  const pendIds = inboxIds.map((i) => i.id).filter((id) => !stateMap.has(id));
  const pendRows = pendIds.length ? await db().select().from(schema.threadStates)
    .where(and(eq(schema.threadStates.accountId, acct.id), inArray(schema.threadStates.threadId, pendIds))) : [];
  pendRows.forEach((p) => stateMap.set(p.threadId, p));

  for (const c of caches) {
    const st = stateMap.get(c.threadId);
    if (!st || st.state === 'pendiente' || st.state === 'gestion') continue;
    const newer = !c.lastFromMe && c.date.getTime() > st.stateAt.getTime() + 1000;
    const inInbox = c.labelIds.includes('INBOX') || inboxIds.some((i) => i.id === c.threadId);
    if (newer && inInbox) {
      if (st.muted) { await setThreadState(acct, c.threadId, 'finalizado', { muted: true }).catch(() => null); stateMap.set(c.threadId, { ...st, state: 'finalizado' }); continue; }
      if (st.state !== 'finalizado' || settings.reopenRule) {
        await setThreadState(acct, c.threadId, 'pendiente').catch(() => null);
        stateMap.set(c.threadId, { ...st, state: 'pendiente', stateAt: new Date() });
      }
    }
  }
  await db().update(schema.accounts).set({ lastSyncAt: new Date() }).where(eq(schema.accounts.id, acct.id));

  const vip = new Set(settings.vipEmails.map((e) => e.toLowerCase()));
  return caches
    .map((c) => {
      const st = stateMap.get(c.threadId);
      return {
        id: threadKey(acct.id, c.threadId),
        accountId: acct.id,
        threadId: c.threadId,
        subject: c.subject,
        fromName: c.fromName,
        fromEmail: c.fromEmail,
        snippet: c.snippet,
        date: c.date.toISOString(),
        unread: c.labelIds.includes('UNREAD'),
        messageCount: c.messageCount,
        lastFromMe: c.lastFromMe,
        toMe: c.toMe,
        hasFiles: c.hasFiles,
        category: categorize(c.labelIds, c.fromEmail, user.domain, settings.supplierDomains),
        vip: vip.has(c.fromEmail.toLowerCase()) || c.labelIds.includes('IMPORTANT') && c.labelIds.includes('STARRED'),
        state: (st?.state || 'pendiente') as State,
        stateAt: st?.stateAt?.toISOString() || null,
        pinned: !!st?.pinned,
        muted: !!st?.muted,
        snoozeUntil: st?.snoozeUntil?.toISOString() || null,
        followUpAt: st?.followUpAt?.toISOString() || null,
        followUpNote: st?.followUpNote || null,
        waitingSince: st?.waitingSince?.toISOString() || null,
        ai: c.ai || null,
      };
    });
}

/** Bandeja de una o varias cuentas. Una cuenta con error no bloquea a las demás. */
export async function syncInbox(user: SessionUser, accts: Mailbox[], q = 'in:inbox') {
  const settings = await getSettings(user.id);
  const errors: { accountId: string; email: string; message: string }[] = [];
  const results = await Promise.all(accts.map((a) => syncAccount(user, a, q, settings).catch((e) => {
    errors.push({ accountId: a.id, email: a.email, message: e instanceof Error ? e.message : 'Error' });
    return [] as InboxItem[];
  })));
  const items = results.flat().sort((a, b) => b.date.localeCompare(a.date));
  return { items, errors };
}
