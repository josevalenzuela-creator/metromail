'use client';

export type State = 'pendiente' | 'gestion' | 'esperando' | 'pospuesto' | 'apartado' | 'finalizado';

export type AiInsight = { summary: string; requests: string[]; commitments: string[]; priority: string; nextAction: string; model: string };

export type InboxItem = {
  id: string; accountId: string; threadId: string;
  subject: string; fromName: string; fromEmail: string; snippet: string; date: string; unread: boolean;
  messageCount: number; lastFromMe: boolean; toMe: boolean; hasFiles: boolean; category: string; vip: boolean;
  state: State; stateAt: string | null; pinned: boolean; muted: boolean; snoozeUntil: string | null;
  followUpAt: string | null; followUpNote: string | null; waitingSince: string | null; ai: AiInsight | null;
};

export type Member = { email: string; name: string | null; role: string; area: string | null };
export type SigLite = { id: string; name: string; type: string };
export type Account = {
  id: string; email: string; label: string; color: string; provider: string; displayName: string | null;
  sigNewId: string | null; sigReplyId: string | null; unified: boolean; orgMetrics: boolean; lastSyncAt: string | null; primary: boolean;
};
export type Settings = { slaTargets: { Clientes: number; Equipo: number; Proveedores: number }; slaBiz: boolean; vipEmails: string[]; supplierDomains: string[]; orgMetrics: boolean; reopenRule: boolean; groupBy: string };
export type Org = { domain: string; name: string; showNames: boolean; minGroup: boolean; perfVisibility: string; areas: string[] };
export type Me = {
  user: { id: string; email: string; name: string | null; picture: string | null; role: string; area: string | null; domain: string };
  settings: Settings; org: Org | null; members: Member[]; signatures: SigLite[]; accounts: Account[]; aiEnabled: boolean;
};

export type Task = {
  id: string; title: string; status: string; priority: string; dueDate: string | null; projectId: string | null; assigneeEmail: string; createdById: string;
  threadId: string | null; threadOwnerId: string | null; threadSubject: string | null; threadFrom: string | null; threadSummary: string | null; shareEmail: boolean;
  checklist: { t: string; done: boolean }[]; nudgedAt: string | null; createdAt: string; updatedAt: string;
  collaborators: string[]; comments: { id: string; authorEmail: string; body: string; createdAt: string }[]; activity: { id: string; text: string; createdAt: string }[];
};
export type Project = { id: string; name: string; color: string };

export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

export async function api<T = any>(url: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(url, { method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'), headers: opts.body !== undefined ? { 'content-type': 'application/json' } : undefined, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined, cache: 'no-store' });
  const text = await r.text();
  let j: any = {};
  try { j = text ? JSON.parse(text) : {}; } catch { j = { error: text.slice(0, 200) }; }
  if (r.status === 401) { window.location.href = '/?error=' + encodeURIComponent(j.error || 'Tu sesión expiró'); throw new ApiError(401, j.error || 'Sesión expirada'); }
  if (!r.ok) throw new ApiError(r.status, j.error || `Error ${r.status}`);
  return j as T;
}

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Algo salió mal');

export const Q = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function plural(n: number, one: string, many: string) { return n === 1 ? one : many; }

export const STATE_META: Record<State, { label: string; tone: string }> = {
  pendiente: { label: 'Pendiente', tone: 'outline' },
  gestion: { label: 'En gestión', tone: 'violet' },
  esperando: { label: 'Esperando respuesta', tone: 'warn' },
  pospuesto: { label: 'Pospuesto', tone: 'teal' },
  apartado: { label: 'Apartado', tone: 'slate' },
  finalizado: { label: 'Finalizado', tone: 'ok' },
};

export const CATS = ['Clientes', 'Equipo', 'Proveedores', 'Notificaciones', 'Boletines'] as const;
export const CAT_TONE: Record<string, string> = { Clientes: 'accent', Equipo: 'violet', Proveedores: 'warn', Notificaciones: 'slate', Boletines: 'teal' };
export const CAT_VAR: Record<string, string> = { Clientes: 'var(--accent)', Equipo: 'var(--violet)', Proveedores: 'var(--warn)', Notificaciones: 'var(--ink-4)', Boletines: 'var(--teal)' };

// ---------- Fechas (zona de Santiago) ----------
export const TZ = 'America/Santiago';
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const DAYS_LONG = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function localISODate(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
export function todayISO() { return localISODate(new Date()); }
export function addDaysISO(iso: string, n: number) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
const dayOf = (iso: string) => new Date(iso + 'T12:00:00Z');
export function hhmm(d: Date) { return new Intl.DateTimeFormat('es-CL', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d); }
export function localHour() { return Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hour12: false }).format(new Date())); }

/** Hora para la lista: 08:42, Ayer, Lun, 8 oct. */
export function rowTime(iso: string): string {
  const d = new Date(iso), di = localISODate(d), t = todayISO();
  if (di === t) return hhmm(d);
  if (di === addDaysISO(t, -1)) return 'Ayer';
  const diff = (dayOf(t).getTime() - dayOf(di).getTime()) / 86_400_000;
  if (diff < 6) return cap(DAYS[dayOf(di).getUTCDay()]);
  const x = dayOf(di);
  return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}${di.slice(0, 4) !== t.slice(0, 4) ? ' ' + di.slice(0, 4) : ''}`;
}

/** Hoy, 08:42 · Ayer, 16:10 · Lun 12 oct, 16:10 */
export function whenLabel(iso: string): string {
  const d = new Date(iso), di = localISODate(d), t = todayISO();
  if (di === t) return `Hoy, ${hhmm(d)}`;
  if (di === addDaysISO(t, -1)) return `Ayer, ${hhmm(d)}`;
  if (di === addDaysISO(t, 1)) return `Mañana, ${hhmm(d)}`;
  const x = dayOf(di);
  return `${cap(DAYS[x.getUTCDay()])} ${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}, ${hhmm(d)}`;
}

/** Fecha corta de un día: Hoy, Mañana, Lun 19 oct. */
export function dayLabel(iso: string): string {
  const t = todayISO();
  if (iso === t) return 'Hoy';
  if (iso === addDaysISO(t, 1)) return 'Mañana';
  if (iso === addDaysISO(t, -1)) return 'Ayer';
  const x = dayOf(iso);
  return `${cap(DAYS[x.getUTCDay()])} ${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`;
}

export function longToday(): string {
  const x = dayOf(todayISO());
  return `${cap(DAYS_LONG[x.getUTCDay()])} ${x.getUTCDate()} de ${MONTHS_LONG[x.getUTCMonth()]}`;
}

export type Due = { label: string; group: 'vencido' | 'hoy' | 'proximo'; tone: string };
/** Vencimiento de un instante (seguimientos). */
export function dueOf(iso: string | null): Due | null {
  if (!iso) return null;
  const d = new Date(iso), di = localISODate(d), t = todayISO();
  if (d.getTime() < Date.now()) {
    const lbl = di === t ? `Venció hoy, ${hhmm(d)}` : di === addDaysISO(t, -1) ? 'Venció ayer' : `Venció el ${dayLabel(di).toLowerCase()}`;
    return { label: lbl, group: 'vencido', tone: 'danger' };
  }
  if (di === t) return { label: `Hoy, ${hhmm(d)}`, group: 'hoy', tone: 'warn' };
  return { label: whenLabel(iso), group: 'proximo', tone: 'outline' };
}

/** Vencimiento de una fecha (tareas, YYYY-MM-DD). */
export function taskDue(iso: string | null, done = false): { label: string; tone: string; overdue: boolean } | null {
  if (!iso) return null;
  const t = todayISO();
  if (done) return { label: 'Hecha', tone: 'ok', overdue: false };
  if (iso < t) return { label: `Venció el ${dayLabel(iso).toLowerCase()}`, tone: 'danger', overdue: true };
  if (iso === t) return { label: 'Hoy', tone: 'warn', overdue: false };
  return { label: dayLabel(iso), tone: 'slate', overdue: false };
}

export function fmtHours(h: number | null | undefined): string {
  if (h === null || h === undefined || !isFinite(h)) return '—';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  const r = h < 10 ? Math.round(h * 10) / 10 : Math.round(h);
  return `${String(r).replace('.', ',')} h`;
}

export function ago(iso: string): string {
  const h = (Date.now() - new Date(iso).getTime()) / 3_600_000;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 24) return `${Math.round(h)} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? '1 día' : `${d} días`;
}

export function initials(name: string): string {
  return (name || '?').replace(/[<>"(),]/g, '').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
}
export function firstName(s: string | null | undefined) { return (s || '').split(/[\s@]/)[0]; }

const PALETTE = ['#E8590C', '#6A4BD8', '#0B7A7A', '#1546C9', '#B0306A', '#1F9D55', '#8F4A00', '#45464E'];
export function colorFor(s: string): string {
  let h = 0; for (const c of s || '') h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

/** Semana ISO y rango (en Santiago). */
export function weekOf(iso: string): { key: string; num: number; monday: string; sunday: string } {
  const d = dayOf(localISODate(new Date(iso)));
  const day = (d.getUTCDay() + 6) % 7;
  const monday = new Date(d.getTime() - day * 86_400_000);
  const thu = new Date(monday.getTime() + 3 * 86_400_000);
  const jan1 = Date.UTC(thu.getUTCFullYear(), 0, 1);
  const num = Math.ceil(((thu.getTime() - jan1) / 86_400_000 + 1) / 7);
  const m = monday.toISOString().slice(0, 10);
  return { key: m, num, monday: m, sunday: addDaysISO(m, 6) };
}
export function weekRange(monday: string, sunday: string) {
  const a = dayOf(monday), b = dayOf(sunday);
  return a.getUTCMonth() === b.getUTCMonth()
    ? `del ${a.getUTCDate()} al ${b.getUTCDate()} de ${MONTHS_LONG[b.getUTCMonth()]}`
    : `del ${a.getUTCDate()} de ${MONTHS_LONG[a.getUTCMonth()]} al ${b.getUTCDate()} de ${MONTHS_LONG[b.getUTCMonth()]}`;
}

function tzOffsetMin(d: Date): number {
  const s = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value || 'GMT';
  const m = s.match(/GMT([+-])(\d{1,2}):?(\d{2})?/);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0)) : 0;
}
/** Instante ISO para una fecha y hora de pared en Santiago. */
export function zonedISO(dateISO: string, hh: number, mm = 0): string {
  const guess = new Date(`${dateISO}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00Z`);
  return new Date(guess.getTime() - tzOffsetMin(guess) * 60_000).toISOString();
}
export function nextWeekdayISO(target: number): string {
  let d = addDaysISO(todayISO(), 1);
  for (let i = 0; i < 8; i++) { if (dayOf(d).getUTCDay() === target) return d; d = addDaysISO(d, 1); }
  return d;
}
/** Opciones rápidas para posponer o recordar. */
export function quickTimes(): { label: string; hint: string; iso: string }[] {
  const t = todayISO(), h = localHour();
  const out: { label: string; hint: string; iso: string }[] = [];
  if (h < 17) out.push({ label: 'Más tarde hoy', hint: '18:00', iso: zonedISO(t, 18) });
  out.push({ label: 'Mañana', hint: '9:00', iso: zonedISO(addDaysISO(t, 1), 9) });
  out.push({ label: 'El lunes', hint: '9:00', iso: zonedISO(nextWeekdayISO(1), 9) });
  out.push({ label: 'En una semana', hint: dayLabel(addDaysISO(t, 7)), iso: zonedISO(addDaysISO(t, 7), 9) });
  return out;
}
/** Fechas límite rápidas para tareas. */
export function dueChoices(): [string, string | null][] {
  const t = todayISO();
  return [['Hoy', t], ['Mañana', addDaysISO(t, 1)], ['Este viernes', nextWeekdayISO(5)], ['Próxima semana', nextWeekdayISO(1)], ['Sin fecha', null]];
}

export function fileToBase64(f: File): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
}
export function fileToDataUrl(f: File): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
}
export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}
export const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
