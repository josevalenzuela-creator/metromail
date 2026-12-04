import { and, eq, gte, inArray, isNull } from 'drizzle-orm';
import { db, schema } from './db';
import { getThread, header, isFromMe, listMessages, parseAddress, parseAddressList, pool, type GMessage } from './gmail';
import type { SessionUser } from './session';
import { getSettings } from './settings';
import { userAccounts, type Mailbox } from './accounts';

export { SLA_CATS, computeSla, type SlaEventFull, type SlaSummary } from './slacore';
import { computeSla, type SlaEventFull } from './slacore';

export function senderType(email: string, myDomain: string, suppliers: string[]): string {
  const d = email.split('@')[1] || '';
  if (d === myDomain || d.endsWith('.' + myDomain)) return 'Equipo';
  if (suppliers.some((s) => d === s || d.endsWith('.' + s))) return 'Proveedores';
  return 'Clientes';
}

export function isAutomated(m: GMessage): boolean {
  const from = parseAddress(header(m, 'From')).email;
  if (/^(no-?reply|noreply|notifications?|mailer-daemon|postmaster|alerts?|bounce)/i.test(from)) return true;
  if (header(m, 'List-Unsubscribe')) return true;
  const auto = header(m, 'Auto-Submitted').toLowerCase();
  if (auto && auto !== 'no') return true;
  if (/bulk|list|junk/i.test(header(m, 'Precedence'))) return true;
  const labels = m.labelIds || [];
  return labels.some((l) => ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS', 'SPAM', 'TRASH', 'CHAT'].includes(l));
}

export type RawEvent = { messageId: string; threadId: string; receivedAt: Date; repliedAt: Date | null; senderType: string; toMe: boolean };

/** Calcula los periodos de espera de un hilo: cada vez que alguien te escribe y tú aún no respondes. */
export function eventsFromThread(msgs: GMessage[], me: string, myDomain: string, suppliers: string[]): RawEvent[] {
  const sorted = [...msgs].sort((a, b) => Number(a.internalDate) - Number(b.internalDate));
  const out: RawEvent[] = [];
  let open: RawEvent | null = null;
  for (const m of sorted) {
    const when = new Date(Number(m.internalDate));
    if (isFromMe(m, me)) {
      if (open) { open.repliedAt = when; out.push(open); open = null; }
      continue;
    }
    if (open || isAutomated(m)) continue;
    const meL = me.toLowerCase();
    const inTo = parseAddressList(header(m, 'To')).some((a) => a.email === meL);
    const inCc = parseAddressList(header(m, 'Cc')).some((a) => a.email === meL);
    if (!inTo && !inCc) continue;
    open = { messageId: m.id, threadId: m.threadId, receivedAt: when, repliedAt: null, senderType: senderType(parseAddress(header(m, 'From')).email, myDomain, suppliers), toMe: inTo };
  }
  if (open) out.push(open);
  return out;
}

/** Avanza la sincronización del SLA de una cuenta por lotes (para no exceder el tiempo de una función). */
async function slaSyncAccount(user: SessionUser, acct: Mailbox, budget: number, force: boolean, supplierDomains: string[]) {
  let [st] = await db().select().from(schema.slaSync).where(eq(schema.slaSync.accountId, acct.id)).limit(1);
  const stale = !st || (st.status !== 'running' && (force || Date.now() - st.lastRunAt.getTime() > 15 * 60_000));
  if (stale) {
    const hasEvents = (await db().select({ id: schema.slaEvents.id }).from(schema.slaEvents).where(eq(schema.slaEvents.accountId, acct.id)).limit(1)).length > 0;
    const since = hasEvents && st ? Math.floor((st.lastRunAt.getTime() - 48 * 3_600_000) / 1000) : null;
    const q = `{to:${acct.email} cc:${acct.email}} -from:me -in:chats -category:promotions -category:social -category:forums ${since ? `after:${since}` : 'newer_than:90d'}`;
    const ids = new Set<string>();
    let token: string | undefined;
    for (let page = 0; page < 10; page++) {
      const r = await listMessages(acct.id, q, 100, token);
      (r.messages || []).forEach((m) => ids.add(m.threadId));
      token = r.nextPageToken;
      if (!token || ids.size >= 600) break;
    }
    const open = await db().select({ threadId: schema.slaEvents.threadId }).from(schema.slaEvents)
      .where(and(eq(schema.slaEvents.accountId, acct.id), isNull(schema.slaEvents.repliedAt), gte(schema.slaEvents.receivedAt, new Date(Date.now() - 60 * 86_400_000))));
    open.forEach((o) => ids.add(o.threadId));
    const pending = [...ids];
    const values = { accountId: acct.id, userId: user.id, pending, processed: 0, total: pending.length, status: 'running', lastRunAt: new Date() };
    await db().insert(schema.slaSync).values(values).onConflictDoUpdate({ target: schema.slaSync.accountId, set: values });
    st = { ...values } as typeof st;
  }
  if (st.status !== 'running') return { status: 'idle', processed: st.processed, total: st.total };
  const batch = st.pending.slice(0, budget), rest = st.pending.slice(budget);
  await pool(batch, 6, async (threadId) => {
    try {
      const t = await getThread(acct.id, threadId, 'metadata');
      const evs = eventsFromThread(t.messages || [], acct.email, user.domain, supplierDomains);
      for (const e of evs) {
        await db().insert(schema.slaEvents).values({ userId: user.id, accountId: acct.id, ...e })
          .onConflictDoUpdate({ target: [schema.slaEvents.accountId, schema.slaEvents.messageId], set: { repliedAt: e.repliedAt, senderType: e.senderType, toMe: e.toMe } });
      }
    } catch (e) {
      console.warn('SLA: no se pudo leer el hilo', threadId, e);
    }
  });
  const done = rest.length === 0;
  await db().update(schema.slaSync).set({ pending: rest, processed: st.processed + batch.length, status: done ? 'idle' : 'running', lastRunAt: new Date() }).where(eq(schema.slaSync.accountId, acct.id));
  return { status: done ? 'idle' : 'running', processed: st.processed + batch.length, total: st.total };
}

/** Sincroniza el SLA de todas las cuentas de la persona, un tramo por llamada. */
export async function slaSyncStep(user: SessionUser, opts: { budget?: number; force?: boolean } = {}) {
  const budget = opts.budget ?? 25;
  const settings = await getSettings(user.id);
  const accts = await userAccounts(user.id);
  let processed = 0, total = 0, running = false;
  for (const a of accts) {
    if (running) break;
    try {
      const r = await slaSyncAccount(user, a, budget, !!opts.force, settings.supplierDomains);
      processed += r.processed; total += r.total;
      if (r.status === 'running') running = true;
    } catch (e) {
      console.warn('SLA: cuenta con error', a.email, e);
    }
  }
  return { status: running ? 'running' : 'idle', processed, total };
}

export async function loadEvents(userId: string, sinceDays: number, opts: { orgOnly?: boolean } = {}): Promise<SlaEventFull[]> {
  const since = new Date(Date.now() - sinceDays * 86_400_000);
  let evs = await db().select().from(schema.slaEvents).where(and(eq(schema.slaEvents.userId, userId), gte(schema.slaEvents.receivedAt, since)));
  if (opts.orgOnly) {
    const ok = new Set((await userAccounts(userId)).filter((a) => a.orgMetrics).map((a) => a.id));
    evs = evs.filter((e) => ok.has(e.accountId));
  }
  const threadIds = [...new Set(evs.map((e) => e.threadId))];
  const states = threadIds.length ? await db().select().from(schema.threadStates).where(and(eq(schema.threadStates.userId, userId), inArray(schema.threadStates.threadId, threadIds))) : [];
  const sm = new Map(states.map((s) => [`${s.accountId}_${s.threadId}`, s]));
  return evs.filter((e) => !sm.get(`${e.accountId}_${e.threadId}`)?.noReply).map((e) => {
    const s = sm.get(`${e.accountId}_${e.threadId}`);
    let handled = e.repliedAt;
    if (!handled && s && s.state === 'finalizado' && s.stateAt > e.receivedAt) handled = s.stateAt;
    return { receivedAt: e.receivedAt, handledAt: handled, senderType: e.senderType, toMe: e.toMe, threadId: `${e.accountId}_${e.threadId}` };
  });
}

export async function slaSummaryFor(userId: string, days: number, includeCc: boolean) {
  const s = await getSettings(userId);
  const events = await loadEvents(userId, days * 2 + 60);
  return computeSla(events, s.slaTargets, s.slaBiz, days, includeCc);
}
