// "Servidor" de MetroMail dentro del artefacto: responde las mismas rutas /api/* que la app de Vercel,
// leyendo Gmail a través de Composio, la IA con `sample` y guardando los datos en la db del artefacto.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { HttpError, ai, gmailAccounts, gmailTool, store, safeId, type GmailAccount } from './runtime';
import { categorize, decodeEntities, escapeHtml, messageView, parseAddress, parseAddressList, sanitizeSignature, signatureHtml, textToHtml, threadText, toGMessage, validateSig } from './gm';
import { computeSla, type SlaEventFull } from '../lib/slacore';

type State = 'pendiente' | 'gestion' | 'esperando' | 'pospuesto' | 'apartado' | 'finalizado';
const STATES: State[] = ['pendiente', 'gestion', 'esperando', 'pospuesto', 'apartado', 'finalizado'];
const IN_INBOX: Record<State, boolean> = { pendiente: true, gestion: true, esperando: false, pospuesto: false, apartado: false, finalizado: false };
const STATE_LABELS: Record<string, string> = { gestion: 'MetroMail/En gestión', esperando: 'MetroMail/Esperando respuesta', apartado: 'MetroMail/Apartado', pospuesto: 'MetroMail/Pospuesto' };
const COLORS = ['#E8590C', '#6A4BD8', '#0B7A7A', '#1546C9', '#B0306A', '#1F9D55'];
const PCOL = ['#1546C9', '#6B3FD1', '#0B6E6E', '#B4560B', '#9F1F5A', '#1A6E37'];
const DEFAULT_SETTINGS = { slaTargets: { Clientes: 4, Equipo: 8, Proveedores: 24 }, slaBiz: true, vipEmails: [] as string[], supplierDomains: [] as string[], orgMetrics: true, reopenRule: true, groupBy: 'semana', sigNewId: null as string | null, sigReplyId: null as string | null };
const DEFAULT_AREAS = ['Gerencia', 'Comercial', 'Operaciones y Red', 'Finanzas', 'Atención al Cliente'];
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
const nowISO = () => new Date().toISOString();
const isEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const threadKey = (a: string, t: string) => `${a}_${t}`;
function parseKey(key: string) { const i = key.lastIndexOf('_'); if (i < 1) throw new HttpError(400, 'Conversación no válida'); return { accountId: key.slice(0, i), threadId: key.slice(i + 1) }; }

// ---------- Cuentas y usuario ----------
type AcctPrefs = { label?: string; color?: string; displayName?: string | null; sigNewId?: string | null; sigReplyId?: string | null; unified?: boolean; orgMetrics?: boolean; labelMap?: Record<string, string>; lastSyncAt?: string | null };
type Mailbox = GmailAccount & AcctPrefs & { label: string; color: string; unified: boolean; orgMetrics: boolean };
let acctsP: Promise<Mailbox[]> | null = null;

async function prefsAll(): Promise<Record<string, AcctPrefs>> { return ((await store.get('kv', 'accounts')) as any) || {}; }
async function savePrefs(id: string, p: AcctPrefs) { const all = await prefsAll(); all[id] = { ...(all[id] || {}), ...p }; await store.set('kv', 'accounts', all); acctsP = null; }

async function accounts(): Promise<Mailbox[]> {
  if (!acctsP) acctsP = (async () => {
    const [list, prefs] = await Promise.all([gmailAccounts(), prefsAll()]);
    list.sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0));
    return list.map((a, i) => {
      const p = prefs[a.id] || {};
      return { ...a, ...p, label: p.label || a.alias || a.email.split('@')[0], color: p.color || COLORS[i % COLORS.length], unified: p.unified ?? true, orgMetrics: p.orgMetrics ?? true } as Mailbox;
    });
  })().catch((e) => { acctsP = null; throw e; });
  return acctsP;
}
async function accountFor(id: string) { const a = (await accounts()).find((x) => x.id === id); if (!a) throw new HttpError(404, 'Cuenta no encontrada'); return a; }
async function primary() { const all = await accounts(); if (!all.length) throw new HttpError(404, 'No hay cuentas de Gmail activas en Composio.'); return all[0]; }
async function settings() { return { ...DEFAULT_SETTINGS, ...((await store.get('kv', 'settings')) || {}) }; }
async function org(domain: string) { return { domain, name: domain, showNames: true, minGroup: true, perfVisibility: 'admin', areas: DEFAULT_AREAS, ...((await store.get('kv', 'org')) || {}) }; }
async function user() {
  const p = await primary();
  const prof: any = (await store.get('kv', 'profile')) || {};
  return { id: 'me', email: p.email, name: p.name || prof.name || p.email, picture: null, role: 'admin', area: prof.area || 'Gerencia', domain: p.email.split('@')[1] || '' };
}
async function members() {
  const u = await user();
  const extra: any[] = ((await store.get('kv', 'members')) as any)?.list || [];
  return [{ id: u.id, email: u.email, name: u.name, role: 'admin', area: u.area, picture: null, lastSeenAt: nowISO() }, ...extra];
}

// ---------- Estados de gestión ----------
type StateRow = { key: string; accountId: string; threadId: string; state: State; stateAt: string; pinned?: boolean; muted?: boolean; noReply?: boolean; snoozeUntil?: string | null; followUpAt?: string | null; followUpNote?: string | null; waitingSince?: string | null; snap?: Snap };
type Snap = { subject: string; fromName: string; fromEmail: string; snippet: string; date: string; labelIds: string[]; messageCount: number; lastFromMe: boolean; toMe: boolean; hasFiles: boolean };
const snaps = new Map<string, Snap>();
const getState = (key: string) => store.get<StateRow>('states', safeId(key));

async function stateLabelIds(acct: Mailbox): Promise<Record<string, string>> {
  const map: Record<string, string> = { ...(acct.labelMap || {}) };
  const missing = Object.keys(STATE_LABELS).filter((k) => !map[k]);
  if (!missing.length) return map;
  const r = await gmailTool(acct.id, 'GMAIL_LIST_LABELS', {});
  const labels: { id: string; name: string }[] = r.labels || [];
  for (const k of missing) {
    let l = labels.find((x) => x.name === STATE_LABELS[k]);
    if (!l) { const c = await gmailTool(acct.id, 'GMAIL_CREATE_LABEL', { label_name: STATE_LABELS[k], label_list_visibility: 'labelShow', message_list_visibility: 'show' }); l = { id: c.id || c.label?.id || c.labelId, name: STATE_LABELS[k] }; }
    if (l?.id) map[k] = l.id;
  }
  await savePrefs(acct.id, { labelMap: map });
  return map;
}
async function modifyThread(acct: Mailbox, threadId: string, add: string[], remove: string[]) {
  const a = [...new Set(add)].filter(Boolean), r = [...new Set(remove)].filter((x) => x && !a.includes(x));
  if (!a.length && !r.length) return;
  await gmailTool(acct.id, 'GMAIL_MODIFY_THREAD_LABELS', { thread_id: threadId, add_label_ids: a, remove_label_ids: r });
}
async function setThreadState(acct: Mailbox, threadId: string, state: State, extra: Partial<StateRow> = {}) {
  const labels = await stateLabelIds(acct).catch(() => ({} as Record<string, string>));
  const add: string[] = [], remove = Object.values(labels).filter((l) => l !== labels[state]);
  if (labels[state]) add.push(labels[state]);
  if (IN_INBOX[state]) add.push('INBOX'); else remove.push('INBOX');
  if (state === 'finalizado') remove.push('UNREAD');
  await modifyThread(acct, threadId, add, remove);
  const key = threadKey(acct.id, threadId);
  const prev = (await getState(key)) || ({} as StateRow);
  const row: StateRow = { ...prev, key, accountId: acct.id, threadId, state, stateAt: nowISO(), ...extra, snap: snaps.get(key) || prev.snap };
  if (state !== 'pospuesto') row.snoozeUntil = null;
  if (state === 'esperando' && !extra.waitingSince) row.waitingSince = nowISO();
  await store.set('states', safeId(key), row as any);
  return row;
}
async function patchThreadState(acct: Mailbox, threadId: string, extra: Partial<StateRow>) {
  const key = threadKey(acct.id, threadId);
  const prev = (await getState(key)) || ({ key, accountId: acct.id, threadId, state: 'pendiente', stateAt: nowISO() } as StateRow);
  const row = { ...prev, ...extra, snap: snaps.get(key) || prev.snap };
  await store.set('states', safeId(key), row as any);
  return row;
}

// ---------- Bandeja ----------
type Raw = any; // mensaje de GMAIL_FETCH_EMAILS
const feeds = new Map<string, { msgs: Map<string, Raw>; token: string | null }>();

function summarize(msgs: Raw[], me: string): Snap & { threadId: string } {
  const s = [...msgs].sort((a, b) => Date.parse(a.messageTimestamp) - Date.parse(b.messageTimestamp));
  const fromMe = (m: Raw) => (m.labelIds || []).includes('SENT') || parseAddress(m.sender || '').email === me;
  const last = s[s.length - 1], first = s[0];
  const inbound = [...s].reverse().find((m) => !fromMe(m));
  let from = parseAddress((inbound || last).sender || '');
  if (!inbound) { const to = parseAddressList(first.to || '')[0]; if (to) from = to; }
  const labels = new Set<string>(); s.forEach((m) => (m.labelIds || []).forEach((l: string) => labels.add(l)));
  return {
    threadId: last.threadId,
    subject: first.subject || first.preview?.subject || '(sin asunto)',
    fromName: from.name || from.email || '(desconocido)', fromEmail: from.email || '',
    snippet: decodeEntities(last.preview?.body || '').slice(0, 220),
    date: new Date(Date.parse(last.messageTimestamp) || Date.now()).toISOString(),
    labelIds: [...labels], messageCount: s.length, lastFromMe: fromMe(last),
    toMe: s.some((m) => parseAddressList(m.to || '').some((a) => a.email === me)),
    hasFiles: s.some((m) => (m.attachmentList || []).length > 0),
  };
}

async function fetchPage(acct: Mailbox, q: string, token: string | null) {
  const args: Record<string, unknown> = { query: q, max_results: 30, verbose: false, include_payload: false };
  if (token) args.page_token = token;
  const d = await gmailTool(acct.id, 'GMAIL_FETCH_EMAILS', args);
  return { messages: (d.messages || []) as Raw[], token: (d.nextPageToken as string) || null };
}

async function syncAccount(acct: Mailbox, q: string, more: boolean, st: Awaited<ReturnType<typeof settings>>, u: Awaited<ReturnType<typeof user>>, states: StateRow[]) {
  const fk = acct.id + '|' + q;
  let feed = feeds.get(fk);
  if (!feed || !more) {
    feed = { msgs: new Map(), token: null };
    const p = await fetchPage(acct, q, null);
    p.messages.forEach((m) => feed!.msgs.set(m.messageId, m));
    feed.token = p.token;
    feeds.set(fk, feed);
  } else if (feed.token) {
    const p = await fetchPage(acct, q, feed.token);
    p.messages.forEach((m) => feed!.msgs.set(m.messageId, m));
    feed.token = p.token;
  }
  const byThread = new Map<string, Raw[]>();
  for (const m of feed.msgs.values()) byThread.set(m.threadId, [...(byThread.get(m.threadId) || []), m]);
  const sums = [...byThread.values()].map((ms) => summarize(ms, acct.email));
  const inbox = q === 'in:inbox';
  const mine = states.filter((s) => s.accountId === acct.id);
  const sm = new Map(mine.map((s) => [s.threadId, s]));

  // Despertar pospuestos vencidos.
  if (inbox) for (const s of mine) if (s.state === 'pospuesto' && s.snoozeUntil && Date.parse(s.snoozeUntil) <= Date.now()) {
    const r = await setThreadState(acct, s.threadId, 'pendiente').catch(() => null); if (r) sm.set(s.threadId, r);
  }
  // Regla de reapertura: llegó algo nuevo después del cambio de estado.
  for (const c of sums) {
    const s = sm.get(c.threadId);
    if (!s || s.state === 'pendiente' || s.state === 'gestion' || !inbox) continue;
    if (!c.lastFromMe && Date.parse(c.date) > Date.parse(s.stateAt) + 1000) {
      if (s.muted) { const r = await setThreadState(acct, c.threadId, 'finalizado', { muted: true }).catch(() => null); if (r) sm.set(c.threadId, r); continue; }
      if (s.state !== 'finalizado' || st.reopenRule) { const r = await setThreadState(acct, c.threadId, 'pendiente').catch(() => null); if (r) sm.set(c.threadId, r); }
    }
  }
  const seen = new Set(sums.map((c) => c.threadId));
  const extra: (Snap & { threadId: string })[] = [];
  if (inbox) {
    const done = mine.filter((s) => s.state === 'finalizado').sort((a, b) => b.stateAt.localeCompare(a.stateAt)).slice(0, 25);
    for (const s of [...mine.filter((x) => x.state !== 'pendiente' && x.state !== 'gestion' && x.state !== 'finalizado'), ...done]) {
      if (!seen.has(s.threadId) && s.snap) { extra.push({ ...s.snap, threadId: s.threadId }); seen.add(s.threadId); }
    }
  }
  await savePrefs(acct.id, { lastSyncAt: nowISO() }).catch(() => null);
  const vip = new Set(st.vipEmails.map((e: string) => e.toLowerCase()));
  const aiDocs = await Promise.all([...sums, ...extra].map((c) => store.get('ai', safeId(threadKey(acct.id, c.threadId))).catch(() => null)));
  return {
    more: !!feed.token,
    items: [...sums, ...extra].map((c, i) => {
      const key = threadKey(acct.id, c.threadId);
      const { threadId: _t, ...snap } = c; snaps.set(key, snap);
      const s = sm.get(c.threadId);
      return {
        id: key, accountId: acct.id, threadId: c.threadId, subject: c.subject, fromName: c.fromName, fromEmail: c.fromEmail, snippet: c.snippet, date: c.date,
        unread: c.labelIds.includes('UNREAD'), messageCount: c.messageCount, lastFromMe: c.lastFromMe, toMe: c.toMe, hasFiles: c.hasFiles,
        category: categorize(c.labelIds, c.fromEmail, u.domain, st.supplierDomains),
        vip: vip.has(c.fromEmail.toLowerCase()) || (c.labelIds.includes('IMPORTANT') && c.labelIds.includes('STARRED')),
        state: (s?.state || 'pendiente') as State, stateAt: s?.stateAt || null, pinned: !!s?.pinned, muted: !!s?.muted, snoozeUntil: s?.snoozeUntil || null,
        followUpAt: s?.followUpAt || null, followUpNote: s?.followUpNote || null, waitingSince: s?.waitingSince || null, ai: (aiDocs[i] as any)?.ai || null,
      };
    }),
  };
}

async function inbox(sp: URLSearchParams) {
  const [all, st, u, states] = await Promise.all([accounts(), settings(), user(), store.all<StateRow>('states')]);
  const acct = sp.get('acct') || 'todas';
  const qq = sp.get('q')?.trim();
  const more = sp.get('more') === '1';
  const accts = acct === 'todas' ? all.filter((a) => a.unified) : all.filter((a) => a.id === acct);
  const q = qq ? `${qq} -in:chats` : 'in:inbox';
  const errors: { accountId: string; email: string; message: string }[] = [];
  const res = await Promise.all(accts.map((a) => syncAccount(a, q, more, st, u, states).catch((e) => { errors.push({ accountId: a.id, email: a.email, message: e instanceof Error ? e.message : 'Error' }); return { items: [] as any[], more: false }; })));
  const items = res.flatMap((r) => r.items).sort((a, b) => b.date.localeCompare(a.date));
  return { items, errors, searched: !!qq, more: res.some((r) => r.more) };
}

// ---------- Hilo ----------
async function loadThread(acct: Mailbox, threadId: string) {
  const d = await gmailTool(acct.id, 'GMAIL_FETCH_MESSAGE_BY_THREAD_ID', { thread_id: threadId });
  const msgs = (d.messages || []).filter((m: any) => !(m.labelIds || []).includes('DRAFT')).map(toGMessage).sort((a: any, b: any) => Number(a.internalDate) - Number(b.internalDate));
  if (!msgs.length) throw new HttpError(404, 'No encontramos esta conversación');
  // Imágenes en línea (logos, firmas): se piden a Gmail, hasta 6 por hilo.
  const cids: { m: string; a: string; cid: string; name: string }[] = [];
  const raw = d.messages || [];
  for (const m of raw) {
    const walk = (p: any) => { const cid = p?.headers?.find((h: any) => h.name.toLowerCase() === 'content-id')?.value?.replace(/[<>]/g, ''); if (cid && p.body?.attachmentId) cids.push({ m: m.messageId, a: p.body.attachmentId, cid, name: p.filename || 'imagen' }); (p?.parts || []).forEach(walk); };
    walk(m.payload);
  }
  const cidMap: Record<string, string> = {};
  await Promise.all(cids.slice(0, 6).map(async (c) => {
    try { const r = await gmailTool(acct.id, 'GMAIL_GET_ATTACHMENT', { message_id: c.m, attachment_id: c.a, file_name: c.name }); const url = r.file?.s3url; if (typeof url === 'string' && url.startsWith('https://')) cidMap[c.cid] = url; } catch { /* queda como adjunto */ }
  }));
  const views: ReturnType<typeof messageView>[] = msgs.map((m: any) => messageView(m, acct.email, cidMap));
  const subject = views[0].subject || '(sin asunto)';
  const unread = msgs.some((m: any) => (m.labelIds || []).includes('UNREAD'));
  // Snapshot por si luego cambia de estado.
  const key = threadKey(acct.id, threadId);
  if (!snaps.has(key)) {
    const last = msgs[msgs.length - 1];
    const lastIn = [...views].reverse().find((v) => !v.mine);
    snaps.set(key, { subject, fromName: (lastIn || views[0]).from.name, fromEmail: (lastIn || views[0]).from.email, snippet: decodeEntities(last.snippet || '').slice(0, 220), date: views[views.length - 1].date, labelIds: [...new Set(msgs.flatMap((m: any) => m.labelIds || []))] as string[], messageCount: views.length, lastFromMe: views[views.length - 1].mine, toMe: true, hasFiles: views.some((v: any) => v.attachments.length > 0) });
  }
  return { id: threadId, subject, messages: views, unread };
}

// ---------- SLA ----------
type SlaEv = { m: string; t: string; r: number; h: number | null; s: string; to: boolean; a: string };
function senderType(email: string, myDomain: string, suppliers: string[]) {
  const d = email.split('@')[1] || '';
  if (d === myDomain || d.endsWith('.' + myDomain)) return 'Equipo';
  if (suppliers.some((s) => d === s || d.endsWith('.' + s))) return 'Proveedores';
  return 'Clientes';
}
const automated = (m: Raw) => /^(no-?reply|noreply|notifications?|mailer-daemon|postmaster|alerts?|bounce)/i.test(parseAddress(m.sender || '').email) || (m.labelIds || []).some((l: string) => ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS', 'CATEGORY_UPDATES', 'SPAM', 'TRASH', 'CHAT'].includes(l));

async function listAll(acct: Mailbox, q: string, maxPages: number) {
  const out: Raw[] = []; let token: string | null = null;
  for (let i = 0; i < maxPages; i++) {
    const args: Record<string, unknown> = { query: q, max_results: 50, verbose: false, include_payload: false };
    if (token) args.page_token = token;
    const d = await gmailTool(acct.id, 'GMAIL_FETCH_EMAILS', args);
    out.push(...(d.messages || [])); token = d.nextPageToken || null;
    if (!token) break;
  }
  return out;
}
async function slaSyncAccount(acct: Mailbox, force: boolean) {
  const prev: any = await store.get('kv', 'sla_' + safeId(acct.id));
  if (!force && prev && Date.now() - Date.parse(prev.lastRunAt) < 15 * 60_000) return prev;
  const [u, st] = await Promise.all([user(), settings()]);
  const recv = await listAll(acct, `-from:me -in:chats -in:sent newer_than:60d`, 6);
  const sent = await listAll(acct, `in:sent newer_than:60d`, 4);
  const byThread = new Map<string, Raw[]>();
  for (const m of [...recv, ...sent.map((x) => ({ ...x, labelIds: [...(x.labelIds || []), 'SENT'] }))]) byThread.set(m.threadId, [...(byThread.get(m.threadId) || []), m]);
  const evs: SlaEv[] = [];
  for (const ms of byThread.values()) {
    ms.sort((a, b) => Date.parse(a.messageTimestamp) - Date.parse(b.messageTimestamp));
    let open: SlaEv | null = null;
    for (const m of ms) {
      const when = Date.parse(m.messageTimestamp);
      const mine = (m.labelIds || []).includes('SENT') || parseAddress(m.sender || '').email === acct.email;
      if (mine) { if (open) { open.h = when; evs.push(open); open = null; } continue; }
      if (open || automated(m)) continue;
      const toMe = parseAddressList(m.to || '').some((a) => a.email === acct.email);
      open = { m: m.messageId, t: m.threadId, r: when, h: null, s: senderType(parseAddress(m.sender || '').email, u.domain, st.supplierDomains), to: toMe, a: acct.id };
    }
    if (open) evs.push(open);
  }
  const doc = { lastRunAt: nowISO(), events: evs.slice(-1500), total: byThread.size };
  await store.set('kv', 'sla_' + safeId(acct.id), doc);
  return doc;
}
async function loadEvents(days: number, orgOnly = false): Promise<SlaEventFull[]> {
  const accts = (await accounts()).filter((a) => !orgOnly || a.orgMetrics);
  const states = new Map((await store.all<StateRow>('states')).map((s) => [s.key, s]));
  const since = Date.now() - days * 86_400_000;
  const out: SlaEventFull[] = [];
  for (const a of accts) {
    const doc: any = await store.get('kv', 'sla_' + safeId(a.id));
    for (const e of (doc?.events || []) as SlaEv[]) {
      if (e.r < since) continue;
      const key = threadKey(a.id, e.t), s = states.get(key);
      if (s?.noReply) continue;
      let handled = e.h ? new Date(e.h) : null;
      if (!handled && s && s.state === 'finalizado' && Date.parse(s.stateAt) > e.r) handled = new Date(s.stateAt);
      out.push({ receivedAt: new Date(e.r), handledAt: handled, senderType: e.s, toMe: e.to, threadId: key });
    }
  }
  return out;
}

// ---------- Tareas ----------
async function projects() { return store.all('projects'); }
async function tasksAll() { return (await store.all<any>('tasks')).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); }
async function saveTask(t: any) { t.updatedAt = nowISO(); await store.set('tasks', t.id, t); return t; }
function act(t: any, text: string) { t.activity = [...(t.activity || []), { id: uid(), text, createdAt: nowISO() }]; }
async function notify(to: string, task: { title: string }, kind: 'asignada' | 'invitado' | 'recordatorio' | 'mencion', extra = '') {
  const u = await user();
  if (to.toLowerCase() === u.email.toLowerCase()) return;
  const who = u.name || u.email;
  const lines = { asignada: `${who} te asignó una tarea en MetroMail:`, invitado: `${who} te invitó a colaborar en una tarea en MetroMail:`, recordatorio: `${who} te recuerda esta tarea en MetroMail:`, mencion: `${who} te mencionó en una tarea en MetroMail:` };
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#202124"><p>${escapeHtml(lines[kind])}</p><p style="font-size:16px"><b>${escapeHtml(task.title)}</b></p>${extra ? `<p style="color:#536173">${escapeHtml(extra)}</p>` : ''}</div>`;
  const p = await primary();
  await gmailTool(p.id, 'GMAIL_SEND_EMAIL', { recipient_email: to, subject: kind === 'recordatorio' ? `Recordatorio: ${task.title}` : `Tarea: ${task.title}`, body: html, is_html: true, from_email: p.email }).catch(() => null);
}

// ---------- IA ----------
const SYSTEM = 'Eres el asistente de correo de un gerente general de una empresa de telecomunicaciones en Chile. Escribes en español de Chile, claro y profesional. Nunca inventas datos que no estén en el correo.';
const TONES: Record<string, string> = { ejecutivo: 'directo y ejecutivo, frases cortas', formal: 'formal y cortés, trato de usted', cercano: 'cercano y cordial, trato de tú', breve: 'muy breve, dos o tres líneas' };

// ---------- Router ----------
type Req = { method: string; path: string; sp: URLSearchParams; body: any };
type Handler = (r: Req, m: RegExpMatchArray) => Promise<unknown>;
const routes: [string, RegExp, Handler][] = [];
const on = (method: string, re: RegExp, h: Handler) => routes.push([method, re, h]);

on('GET', /^\/api\/me$/, async () => {
  const [u, all, st, sigs] = await Promise.all([user(), accounts(), settings(), store.all<any>('sigs')]);
  const o = await org(u.domain);
  const p = all[0];
  return {
    user: u, settings: st, org: o, members: (await members()).map((m: any) => ({ email: m.email, name: m.name, role: m.role, area: m.area })),
    signatures: sigs.map((s) => ({ id: s.id, name: s.name, type: s.type })),
    accounts: all.map((a) => ({ id: a.id, email: a.email, label: a.label, color: a.color, provider: 'google', displayName: a.displayName || null, sigNewId: a.sigNewId || null, sigReplyId: a.sigReplyId || null, unified: a.unified, orgMetrics: a.orgMetrics, lastSyncAt: a.lastSyncAt || null, primary: a.id === p?.id })),
    aiEnabled: true,
  };
});
on('GET', /^\/api\/inbox$/, (r) => inbox(r.sp));

on('GET', /^\/api\/threads\/([^/]+)$/, async (_r, m) => {
  const { accountId, threadId } = parseKey(decodeURIComponent(m[1]));
  const acct = await accountFor(accountId);
  const view = await loadThread(acct, threadId);
  if (view.unread) modifyThread(acct, threadId, [], ['UNREAD']).catch(() => null);
  const key = threadKey(accountId, threadId);
  const [state, aiDoc] = await Promise.all([getState(key), store.get<any>('ai', safeId(key))]);
  return { ...view, accountId, accountEmail: acct.email, state: state || null, ai: aiDoc?.ai || null };
});
on('POST', /^\/api\/threads\/([^/]+)\/state$/, async (r, m) => {
  const { accountId, threadId } = parseKey(decodeURIComponent(m[1]));
  const acct = await accountFor(accountId);
  const b = r.body || {};
  const extra: Partial<StateRow> = {};
  for (const k of ['pinned', 'muted', 'noReply'] as const) if (b[k] !== undefined) extra[k] = !!b[k];
  if (b.followUpAt !== undefined) extra.followUpAt = b.followUpAt ? new Date(b.followUpAt).toISOString() : null;
  if (b.followUpNote !== undefined) extra.followUpNote = b.followUpNote;
  let state: StateRow | null = null;
  if (b.state) {
    if (!STATES.includes(b.state)) throw new HttpError(400, 'Estado no válido');
    if (b.state === 'pospuesto') { if (!b.snoozeUntil) throw new HttpError(400, 'Indica hasta cuándo posponer'); extra.snoozeUntil = new Date(b.snoozeUntil).toISOString(); }
    state = await setThreadState(acct, threadId, b.state, extra);
  } else if (Object.keys(extra).length) state = await patchThreadState(acct, threadId, extra);
  return { state };
});
on('POST', /^\/api\/threads\/([^/]+)\/ai$/, async (_r, m) => {
  const key = decodeURIComponent(m[1]);
  const { accountId, threadId } = parseKey(key);
  const acct = await accountFor(accountId);
  const u = await user();
  const view = await loadThread(acct, threadId);
  const me = u.name || u.email;
  const out = await ai(SYSTEM, `Analiza este hilo de correo para ${me}. Responde SOLO con JSON válido con esta forma exacta:
{"summary": "2 o 3 frases", "requests": ["lo que le piden a ${me}"], "commitments": ["lo que ${me} prometió"], "priority": "Alta | Media | Baja, y una razón breve", "nextAction": "la acción concreta recomendada"}
Si no hay solicitudes o compromisos, usa listas vacías.

<hilo>
${threadText(view, me).slice(0, 16000)}
</hilo>`);
  let res;
  try {
    const j = JSON.parse((out.match(/\{[\s\S]*\}/) || [out])[0]);
    res = { summary: String(j.summary || ''), requests: Array.isArray(j.requests) ? j.requests.map(String).slice(0, 6) : [], commitments: Array.isArray(j.commitments) ? j.commitments.map(String).slice(0, 6) : [], priority: String(j.priority || ''), nextAction: String(j.nextAction || ''), model: 'Claude' };
  } catch { res = { summary: out.slice(0, 600), requests: [], commitments: [], priority: '', nextAction: '', model: 'Claude' }; }
  await store.set('ai', safeId(key), { ai: res });
  return { ai: res };
});
on('GET', /^\/api\/threads\/([^/]+)\/attachment$/, async (r, m) => {
  const { accountId } = parseKey(decodeURIComponent(m[1]));
  const d = await gmailTool(accountId, 'GMAIL_GET_ATTACHMENT', { message_id: r.sp.get('m'), attachment_id: r.sp.get('a'), file_name: r.sp.get('name') || 'adjunto' });
  const url = d.file?.s3url;
  if (typeof url !== 'string' || !url.startsWith('https://')) throw new HttpError(502, 'No se pudo descargar el adjunto');
  return { url };
});

on('POST', /^\/api\/send$/, async (r) => {
  const b = r.body || {};
  const EMAIL_RE = /[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+/;
  const recipients = String(b.to || '').split(',').map((s: string) => s.trim()).filter(Boolean).map((s: string) => parseAddress(s).email);
  if (!recipients.length || !recipients.every((x: string) => EMAIL_RE.test(x))) throw new HttpError(400, 'Revisa los destinatarios: hay una dirección no válida.');
  const cc = String(b.cc || '').split(',').map((s: string) => s.trim()).filter(Boolean).map((s: string) => parseAddress(s).email);
  if (!cc.every((x: string) => EMAIL_RE.test(x))) throw new HttpError(400, 'Revisa las direcciones en copia.');
  if ((b.attachments || []).length) throw new HttpError(400, 'Esta versión aún no envía adjuntos a través de Composio. Envía el archivo desde Gmail o comparte un enlace.');
  const sig = b.signatureId ? await store.get<any>('sigs', b.signatureId) : null;
  const s = signatureHtml(sig);
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#202124">${textToHtml(b.body || '')}${s.html ? `<br><br>${s.html}` : ''}</div>`;
  let acct = b.accountId ? await accountFor(b.accountId) : await primary();
  let threadId: string | null = null;
  if (b.threadId) { const k = parseKey(b.threadId); acct = await accountFor(k.accountId); threadId = k.threadId; }
  let sent: any;
  if (threadId) {
    sent = await gmailTool(acct.id, 'GMAIL_REPLY_TO_THREAD', { thread_id: threadId, recipient_email: recipients[0], extra_recipients: recipients.slice(1), cc, message_body: html, is_html: true, timezone: 'America/Santiago' });
  } else {
    const subject = String(b.subject || '').trim();
    if (!subject) throw new HttpError(400, 'Escribe un asunto.');
    sent = await gmailTool(acct.id, 'GMAIL_SEND_EMAIL', { recipient_email: recipients[0], extra_recipients: recipients.slice(1), cc, subject, body: html, is_html: true, from_email: acct.email });
  }
  const sentThread = threadId || sent?.threadId || sent?.response_data?.threadId || sent?.thread_id || null;
  if (b.after && b.after !== 'none' && STATES.includes(b.after) && sentThread) await setThreadState(acct, sentThread, b.after).catch(() => null);
  return { ok: true, threadId: sentThread ? threadKey(acct.id, sentThread) : null, messageId: sent?.id || null };
});

on('GET', /^\/api\/followups$/, async () => {
  const states = await store.all<StateRow>('states');
  const items = states.filter((s) => s.followUpAt || ['esperando', 'pospuesto', 'apartado'].includes(s.state)).filter((s) => s.state !== 'finalizado' || s.followUpAt).map((s) => ({
    id: s.key, accountId: s.accountId, state: s.state, subject: s.snap?.subject || '(conversación)', fromName: s.snap?.fromName || '', fromEmail: s.snap?.fromEmail || '', snippet: s.snap?.snippet || '',
    followUpAt: s.followUpAt || null, followUpNote: s.followUpNote || null, waitingSince: s.waitingSince || null, snoozeUntil: s.snoozeUntil || null, stateAt: s.stateAt,
  }));
  return { items };
});

on('GET', /^\/api\/tasks$/, async () => ({ tasks: await tasksAll(), projects: await projects() }));
on('GET', /^\/api\/projects$/, async () => ({ projects: await projects() }));
on('POST', /^\/api\/projects$/, async (r) => {
  const name = String(r.body?.name || '').trim(); if (!name) throw new HttpError(400, 'Ponle nombre al proyecto');
  const p = { id: uid(), name: name.slice(0, 80), color: PCOL[(await projects()).length % PCOL.length] };
  await store.set('projects', p.id, p); return { project: p };
});
on('POST', /^\/api\/tasks$/, async (r) => {
  const b = r.body || {}; const u = await user();
  const titles = (b.titles || []).map((t: string) => String(t).trim()).filter(Boolean).slice(0, 20);
  if (!titles.length) throw new HttpError(400, 'Escribe al menos una tarea');
  const assignee = String(b.assigneeEmail || u.email).toLowerCase();
  if (!isEmail(assignee)) throw new HttpError(400, 'Responsable no válido');
  const collabs = [...new Set((b.collaborators || []).map((e: string) => String(e).toLowerCase().trim()).filter((e: string) => isEmail(e) && e !== assignee))] as string[];
  let projectId = b.projectId || null;
  if (b.newProjectName?.trim()) { const p = { id: uid(), name: b.newProjectName.trim().slice(0, 80), color: PCOL[(await projects()).length % PCOL.length] }; await store.set('projects', p.id, p); projectId = p.id; }
  const created = [];
  for (const title of titles) {
    const t: any = {
      id: uid(), title: title.slice(0, 200), status: 'hacer', priority: ['Alta', 'Media', 'Baja'].includes(b.priority) ? b.priority : 'Media',
      dueDate: b.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(b.dueDate) ? b.dueDate : null, projectId, assigneeEmail: assignee, createdById: u.id,
      threadId: b.threadId || null, threadOwnerId: b.threadId ? u.id : null, threadSubject: b.threadSubject || null, threadFrom: b.threadFrom || null, threadSummary: b.threadSummary || null, shareEmail: !!b.shareEmail,
      checklist: titles.length === 1 ? (b.checklist || []).filter(Boolean).slice(0, 30).map((x: string) => ({ t: String(x).slice(0, 200), done: false })) : [],
      nudgedAt: null, createdAt: nowISO(), updatedAt: nowISO(), collaborators: collabs, comments: [], activity: [],
    };
    act(t, `${u.name || u.email} la creó${b.threadSubject ? ` desde el correo «${b.threadSubject}»` : ''}`);
    await saveTask(t);
    if (b.notify !== false) { await notify(assignee, t, 'asignada'); for (const c of collabs) await notify(c, t, 'invitado'); }
    created.push(t);
  }
  if (b.threadId && b.toGestion) { const k = parseKey(b.threadId); await setThreadState(await accountFor(k.accountId), k.threadId, 'gestion').catch(() => null); }
  return { tasks: created };
});
const LABEL: Record<string, string> = { hacer: 'Por hacer', curso: 'En curso', revision: 'En revisión', hecho: 'Hecho' };
async function taskOr404(id: string) { const t = await store.get<any>('tasks', id); if (!t) throw new HttpError(404, 'Tarea no encontrada'); return t; }
on('PATCH', /^\/api\/tasks\/([^/]+)$/, async (r, m) => {
  const t = await taskOr404(m[1]); const b = r.body || {}; const u = await user(); const who = u.name || u.email;
  if (typeof b.title === 'string' && b.title.trim()) t.title = b.title.trim().slice(0, 200);
  if (b.status && LABEL[b.status] && b.status !== t.status) { t.status = b.status; act(t, `${who} la movió a ${LABEL[b.status]}`); }
  if (b.priority && ['Alta', 'Media', 'Baja'].includes(b.priority)) t.priority = b.priority;
  if ('dueDate' in b) t.dueDate = b.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(b.dueDate) ? b.dueDate : null;
  if ('projectId' in b) t.projectId = b.projectId || null;
  if ('shareEmail' in b) { t.shareEmail = !!b.shareEmail; act(t, b.shareEmail ? `${who} compartió el correo original` : `${who} dejó de compartir el correo original`); }
  if (Array.isArray(b.checklist)) t.checklist = b.checklist.slice(0, 50).map((c: any) => ({ t: String(c.t).slice(0, 200), done: !!c.done }));
  if (b.assigneeEmail && isEmail(b.assigneeEmail) && b.assigneeEmail.toLowerCase() !== t.assigneeEmail) { t.assigneeEmail = b.assigneeEmail.toLowerCase(); act(t, `Responsable: ${t.assigneeEmail}`); await notify(t.assigneeEmail, t, 'asignada'); }
  for (const e of (b.addCollaborators || []).map((x: string) => String(x).toLowerCase().trim()).filter(isEmail)) {
    if (t.collaborators.includes(e) || e === t.assigneeEmail) continue;
    t.collaborators.push(e); act(t, `${who} invitó a ${e}`); await notify(e, t, 'invitado');
  }
  for (const e of b.removeCollaborators || []) { t.collaborators = t.collaborators.filter((x: string) => x !== String(e).toLowerCase()); act(t, `${who} quitó a ${e}`); }
  return { task: await saveTask(t) };
});
on('DELETE', /^\/api\/tasks\/([^/]+)$/, async (_r, m) => { await store.del('tasks', m[1]); return { ok: true }; });
on('POST', /^\/api\/tasks\/([^/]+)\/comments$/, async (r, m) => {
  const t = await taskOr404(m[1]); const u = await user();
  const text = String(r.body?.body ?? r.body?.text ?? '').trim().slice(0, 4000);
  if (!text) throw new HttpError(400, 'Escribe un comentario');
  t.comments = [...(t.comments || []), { id: uid(), authorEmail: u.email, body: text, createdAt: nowISO() }];
  await saveTask(t);
  return { comment: t.comments[t.comments.length - 1], mentioned: [] };
});
on('POST', /^\/api\/tasks\/([^/]+)\/nudge$/, async (_r, m) => {
  const t = await taskOr404(m[1]); const u = await user();
  if (t.assigneeEmail === u.email) throw new HttpError(400, 'Esta tarea es tuya');
  if (t.nudgedAt && Date.now() - Date.parse(t.nudgedAt) < 12 * 3_600_000) throw new HttpError(429, 'Ya enviaste un recordatorio hace menos de 12 horas');
  await notify(t.assigneeEmail, t, 'recordatorio', t.dueDate ? `Fecha límite: ${t.dueDate}` : '');
  t.nudgedAt = nowISO(); act(t, `${u.name || u.email} envió un recordatorio a ${t.assigneeEmail}`); await saveTask(t);
  return { ok: true };
});
on('GET', /^\/api\/tasks\/([^/]+)\/email$/, async (_r, m) => {
  const t = await taskOr404(m[1]);
  if (!t.threadId) throw new HttpError(404, 'Esta tarea no viene de un correo');
  const k = parseKey(t.threadId);
  const view = await loadThread(await accountFor(k.accountId), k.threadId);
  return { subject: view.subject, messages: view.messages.map((x: any) => ({ ...x, attachments: [] })) };
});

on('PUT', /^\/api\/settings$/, async (r) => {
  const b = r.body || {}; const cur = await settings(); const set: any = {};
  if ('sigNewId' in b) set.sigNewId = b.sigNewId || null;
  if ('sigReplyId' in b) set.sigReplyId = b.sigReplyId || null;
  if (b.slaTargets) { const n = (v: unknown, d: number) => Math.max(1, Math.min(72, Math.round(Number(v) || d))); set.slaTargets = { Clientes: n(b.slaTargets.Clientes, 4), Equipo: n(b.slaTargets.Equipo, 8), Proveedores: n(b.slaTargets.Proveedores, 24) }; }
  for (const k of ['slaBiz', 'orgMetrics', 'reopenRule']) if (k in b) set[k] = !!b[k];
  if ('groupBy' in b) set.groupBy = b.groupBy === 'prioridad' ? 'prioridad' : 'semana';
  const clean = (xs: unknown, re: RegExp) => Array.isArray(xs) ? [...new Set(xs.map((x) => String(x).trim().toLowerCase()).filter((x) => re.test(x)))].slice(0, 200) : undefined;
  const vip = clean(b.vipEmails, /^[^\s@]+@[^\s@]+\.[^\s@]+$/); if (vip) set.vipEmails = vip;
  const sup = clean(b.supplierDomains, /^[a-z0-9.-]+\.[a-z]{2,}$/); if (sup) set.supplierDomains = sup;
  const next = { ...cur, ...set }; await store.set('kv', 'settings', next);
  return { settings: next };
});

const withPreview = (s: any) => ({ ...s, preview: signatureHtml(s).html });
on('GET', /^\/api\/signatures$/, async () => { const st = await settings(); return { signatures: (await store.all<any>('sigs')).map(withPreview), sigNewId: st.sigNewId, sigReplyId: st.sigReplyId }; });
on('POST', /^\/api\/signatures\/preview$/, async (r) => {
  let v: any; try { v = validateSig({ ...r.body, name: r.body?.name || 'Vista previa' }); } catch (e: any) { throw new HttpError(e.status || 400, e.message); }
  const warnings = v.type === 'html' ? sanitizeSignature(v.html).warnings : [];
  if (v.type === 'imagen') warnings.push('Las imágenes de firma se envían incrustadas: algunos clientes, como Gmail web, podrían no mostrarlas. Para asegurar que se vean, usa una firma HTML con la imagen en una dirección https.');
  return { html: signatureHtml(v).html, warnings };
});
on('POST', /^\/api\/signatures$/, async (r) => {
  let v: any; try { v = validateSig(r.body || {}); } catch (e: any) { throw new HttpError(e.status || 400, e.message); }
  const sig = { id: uid(), ...v, createdAt: nowISO() };
  await store.set('sigs', sig.id, sig);
  const st = await settings();
  if (!st.sigNewId || !st.sigReplyId) await store.set('kv', 'settings', { ...st, sigNewId: st.sigNewId || sig.id, sigReplyId: st.sigReplyId || sig.id });
  for (const a of await accounts()) { const p: AcctPrefs = {}; if (!a.sigNewId) p.sigNewId = sig.id; if (!a.sigReplyId) p.sigReplyId = sig.id; if (Object.keys(p).length) await savePrefs(a.id, p); }
  return { signature: sig };
});
on('PUT', /^\/api\/signatures\/([^/]+)$/, async (r, m) => {
  const cur = await store.get<any>('sigs', m[1]); if (!cur) throw new HttpError(404, 'Firma no encontrada');
  let v: any; try { v = validateSig(r.body || {}); } catch (e: any) { throw new HttpError(e.status || 400, e.message); }
  const sig = { ...cur, ...v }; await store.set('sigs', sig.id, sig); return { signature: sig };
});
on('DELETE', /^\/api\/signatures\/([^/]+)$/, async (_r, m) => {
  const id = m[1]; await store.del('sigs', id);
  const st = await settings();
  if (st.sigNewId === id || st.sigReplyId === id) await store.set('kv', 'settings', { ...st, sigNewId: st.sigNewId === id ? null : st.sigNewId, sigReplyId: st.sigReplyId === id ? null : st.sigReplyId });
  for (const a of await accounts()) { const p: AcctPrefs = {}; if (a.sigNewId === id) p.sigNewId = null; if (a.sigReplyId === id) p.sigReplyId = null; if (Object.keys(p).length) await savePrefs(a.id, p); }
  return { ok: true };
});

on('POST', /^\/api\/sla\/sync$/, async (r) => {
  const force = r.sp.get('force') === '1';
  let total = 0;
  for (const a of await accounts()) { try { const d = await slaSyncAccount(a, force); total += d.total || 0; } catch { /* cuenta con error */ } }
  return { status: 'idle', processed: total, total };
});
on('GET', /^\/api\/sla\/summary$/, async (r) => {
  const days = [7, 30, 90].includes(Number(r.sp.get('days'))) ? Number(r.sp.get('days')) : 30;
  const st = await settings();
  const events = await loadEvents(days * 2 + 60);
  const sum = computeSla(events, st.slaTargets, st.slaBiz, days, r.sp.get('cc') === '1');
  const states = new Map((await store.all<StateRow>('states')).map((s) => [s.key, s]));
  const syncDocs = await Promise.all((await accounts()).map((a) => store.get<any>('kv', 'sla_' + safeId(a.id))));
  const last = syncDocs.filter(Boolean).map((d: any) => d.lastRunAt).sort().pop();
  return {
    ...sum,
    lateThreads: sum.lateThreads.slice(0, 12).map((x) => ({ ...x, subject: states.get(x.threadId)?.snap?.subject || snaps.get(x.threadId)?.subject || 'Conversación', fromName: states.get(x.threadId)?.snap?.fromName || snaps.get(x.threadId)?.fromName || '' })),
    targets: st.slaTargets, biz: st.slaBiz,
    sync: last ? { status: 'idle', processed: 0, total: 0, lastRunAt: last } : null,
  };
});
on('GET', /^\/api\/team\/perf$/, async (r) => {
  const days = [7, 30, 90].includes(Number(r.sp.get('days'))) ? Number(r.sp.get('days')) : 30;
  const [u, st] = await Promise.all([user(), settings()]);
  const events = await loadEvents(days * 2 + 60, true);
  const s = computeSla(events, st.slaTargets, st.slaBiz, days, false);
  const row = { id: u.id, name: `${u.name} (tú)`, area: u.area || 'Sin área', isMe: true, n: s.measured, ok: s.ok, pct: s.pct, prevPct: s.prevPct, medianH: s.medianH, p90H: s.p90H, lateNow: s.lateNow, byCat: s.byCat, trend: s.trend, synced: events.length > 0 };
  const agg = { count: 1, n: s.measured, ok: s.ok, pct: s.pct, medianH: s.medianH, lateNow: s.lateNow };
  return { role: 'admin', myArea: u.area, days, org: agg, scope: agg, me: row, areas: [{ name: row.area, ...agg, hidden: false }], people: [row], showNames: true, minGroup: true };
});

on('GET', /^\/api\/org$/, async () => { const u = await user(); return { org: await org(u.domain), members: await members(), canEdit: true }; });
on('PUT', /^\/api\/org$/, async (r) => {
  const b = r.body || {}; const u = await user(); const cur = await org(u.domain); const set: any = {};
  if (typeof b.name === 'string' && b.name.trim()) set.name = b.name.trim().slice(0, 80);
  if ('showNames' in b) set.showNames = !!b.showNames;
  if ('minGroup' in b) set.minGroup = !!b.minGroup;
  if (['admin', 'jefes', 'todos'].includes(b.perfVisibility)) set.perfVisibility = b.perfVisibility;
  if (Array.isArray(b.areas)) set.areas = [...new Set(b.areas.map((a: unknown) => String(a).trim()).filter(Boolean))].slice(0, 30);
  const next = { ...cur, ...set }; await store.set('kv', 'org', next); return { org: next };
});
on('PUT', /^\/api\/org\/members$/, async (r) => {
  const b = r.body || {}; const u = await user();
  if (String(b.email).toLowerCase() === u.email) { if (b.role && b.role !== 'admin') throw new HttpError(400, 'No puedes quitarte tu propio rol de administrador.'); if ('area' in b) await store.set('kv', 'profile', { ...((await store.get('kv', 'profile')) || {}), area: b.area || null }); return { ok: true }; }
  const doc: any = (await store.get('kv', 'members')) || { list: [] };
  const m = doc.list.find((x: any) => x.email === String(b.email).toLowerCase());
  if (!m) throw new HttpError(404, 'Esa persona todavía no ha ingresado a MetroMail');
  if (['admin', 'jefe', 'miembro'].includes(b.role)) m.role = b.role;
  if ('area' in b) m.area = b.area || null;
  await store.set('kv', 'members', doc); return { ok: true };
});
on('POST', /^\/api\/org\/invite$/, async (r) => {
  const to = String(r.body?.email || '').trim().toLowerCase();
  if (!isEmail(to)) throw new HttpError(400, 'Escribe un correo válido');
  const u = await user(); const p = await primary(); const who = u.name || u.email;
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.55;color:#202124"><p>${escapeHtml(who)} te invita a <b>MetroMail</b>, el correo del equipo con seguimientos, tareas y SLA de respuesta.</p><p style="font-size:12px;color:#5e5f67">Tu bandeja nunca se comparte: solo ves las tareas donde te agreguen.</p></div>`;
  await gmailTool(p.id, 'GMAIL_SEND_EMAIL', { recipient_email: to, subject: `${who} te invita a MetroMail`, body: html, is_html: true, from_email: p.email });
  const doc: any = (await store.get('kv', 'members')) || { list: [] };
  if (!doc.list.some((x: any) => x.email === to)) doc.list.push({ id: uid(), email: to, name: to, role: 'miembro', area: null, picture: null, lastSeenAt: null });
  await store.set('kv', 'members', doc);
  return { ok: true };
});

on('POST', /^\/api\/ai\/draft$/, async (r) => {
  const { threadId, tone, instructions } = r.body || {};
  if (!threadId) throw new HttpError(400, 'Falta el hilo');
  const k = parseKey(threadId); const u = await user();
  const view = await loadThread(await accountFor(k.accountId), k.threadId);
  const me = (u.name || u.email).split(' ')[0];
  const draft = await ai(SYSTEM, `Redacta la respuesta de ${me} al último mensaje de este hilo.
Tono: ${TONES[tone] || TONES.ejecutivo}.
${instructions ? `Indicaciones de ${me}: ${instructions}\n` : ''}Reglas: empieza con un saludo al remitente por su nombre; no incluyas firma, nombre ni cargo al final (se agregan aparte); termina con una despedida breve como "Saludos," o "Quedo atento."; no inventes cifras, fechas ni compromisos que no estén en el hilo o en las indicaciones; si falta un dato usa [COMPLETAR].
Devuelve solo el texto del correo.

<hilo>
${threadText(view, u.name || u.email).slice(0, 16000)}
</hilo>`);
  return { draft };
});
on('POST', /^\/api\/ai\/improve$/, async (r) => {
  const { text, tone } = r.body || {};
  if (!String(text || '').trim()) throw new HttpError(400, 'Escribe algo primero');
  return { text: await ai(SYSTEM, `Mejora la redacción de este correo con tono ${TONES[tone] || TONES.ejecutivo}. Mantén el contenido y los datos; no agregues firma. Devuelve solo el texto.\n\n<correo>\n${String(text).slice(0, 8000)}\n</correo>`) };
});

on('PUT', /^\/api\/accounts\/([^/]+)$/, async (r, m) => {
  const a = await accountFor(decodeURIComponent(m[1])); const b = r.body || {}; const set: AcctPrefs = {};
  if (typeof b.label === 'string' && b.label.trim()) set.label = b.label.trim().slice(0, 40);
  if (typeof b.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(b.color)) set.color = b.color;
  if ('displayName' in b) set.displayName = b.displayName ? String(b.displayName).trim().slice(0, 80) : null;
  for (const k of ['sigNewId', 'sigReplyId'] as const) if (k in b) set[k] = b[k] || null;
  if ('unified' in b) set.unified = !!b.unified;
  if ('orgMetrics' in b) set.orgMetrics = !!b.orgMetrics;
  await savePrefs(a.id, set); return { ok: true };
});
on('DELETE', /^\/api\/accounts\/([^/]+)$/, async () => { throw new HttpError(400, 'Las cuentas se conectan y desconectan desde Composio. Quita la cuenta allí y recarga MetroMail.'); });
on('POST', /^\/api\/auth\/logout$/, async () => ({ redirect: '#/inicio' }));

export async function handle(method: string, url: string, body: unknown): Promise<{ status: number; json: unknown }> {
  const u = new URL(url, 'https://metromail.local');
  for (const [mth, re, h] of routes) {
    if (mth !== method) continue;
    const m = u.pathname.match(re);
    if (!m) continue;
    try { return { status: 200, json: await h({ method, path: u.pathname, sp: u.searchParams, body }, m) }; }
    catch (e: any) { return { status: e instanceof HttpError ? e.status : e?.status || 500, json: { error: e?.message || 'Algo salió mal' } }; }
  }
  return { status: 404, json: { error: 'Ruta no disponible en esta versión' } };
}
export { accounts };
