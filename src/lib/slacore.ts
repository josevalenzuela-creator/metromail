import { bizHours, isoWeek, localDate } from './biz';
import type { SlaTargets } from '@/db/schema';

export const SLA_CATS = ['Clientes', 'Equipo', 'Proveedores'] as const;

export type SlaEventFull = { receivedAt: Date; handledAt: Date | null; senderType: string; toMe: boolean; threadId: string };

/** Carga eventos del usuario con la fecha de atención (respuesta o finalización) y excluye «no requiere respuesta». */
export type SlaSummary = {
  measured: number; ok: number; pct: number | null; prevPct: number | null;
  medianH: number | null; p90H: number | null; lateNow: number; riskNow: number;
  lateThreads: { threadId: string; elapsedH: number; target: number; senderType: string; late: boolean }[];
  byCat: { cat: string; n: number; ok: number; medianH: number | null; target: number }[];
  trend: { label: string; n: number; ok: number; pct: number | null }[];
  unit: string;
};

function quant(xs: number[], q: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const i = Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1));
  return s[i];
}

/** Calcula los indicadores de SLA a partir de eventos (función pura, testeable). */
export function computeSla(all: SlaEventFull[], targets: SlaTargets, biz: boolean, days: number, includeCc: boolean, now = new Date()): SlaSummary {
  const t = (c: string) => (targets as Record<string, number>)[c] ?? 8;
  const inWin = (e: SlaEventFull, from: number, to: number) => e.receivedAt.getTime() >= from && e.receivedAt.getTime() < to;
  const nowMs = now.getTime(), start = nowMs - days * 86_400_000, prevStart = start - days * 86_400_000;
  const pool = all.filter((e) => includeCc || e.toMe);

  const judge = (e: SlaEventFull) => {
    if (e.handledAt) { const h = bizHours(e.receivedAt, e.handledAt, biz); return { measured: true, ok: h <= t(e.senderType), h }; }
    const el = bizHours(e.receivedAt, now, biz);
    return { measured: el > t(e.senderType), ok: false, h: null as number | null, el };
  };

  const cur = pool.filter((e) => inWin(e, start, nowMs + 1));
  const prev = pool.filter((e) => inWin(e, prevStart, start));
  let measured = 0, ok = 0;
  const hs: number[] = [];
  const byCat = new Map<string, { n: number; ok: number; hs: number[] }>();
  for (const e of cur) {
    const j = judge(e);
    const c = byCat.get(e.senderType) || { n: 0, ok: 0, hs: [] };
    if (j.measured) { measured++; c.n++; if (j.ok) { ok++; c.ok++; } }
    if (j.h !== null) { hs.push(j.h); c.hs.push(j.h); }
    byCat.set(e.senderType, c);
  }
  let pm = 0, pok = 0;
  for (const e of prev) { const j = judge(e); if (j.measured) { pm++; if (j.ok) pok++; } }

  const lateThreads: SlaSummary['lateThreads'] = [];
  const seen = new Set<string>();
  for (const e of pool.filter((x) => !x.handledAt && x.receivedAt.getTime() > nowMs - 60 * 86_400_000)) {
    if (seen.has(e.threadId)) continue;
    const el = bizHours(e.receivedAt, now, biz), tg = t(e.senderType);
    if (el > tg || el >= tg * 0.75) { lateThreads.push({ threadId: e.threadId, elapsedH: el, target: tg, senderType: e.senderType, late: el > tg }); seen.add(e.threadId); }
  }
  lateThreads.sort((a, b) => b.elapsedH / b.target - a.elapsedH / a.target);

  // Tendencia: por día (7 días) o por semana ISO (30 y 90 días).
  const unit = days <= 7 ? 'día' : 'semana';
  const buckets = new Map<string, { label: string; n: number; ok: number; order: string }>();
  for (const e of cur) {
    const j = judge(e);
    if (!j.measured) continue;
    let key: string, label: string;
    if (unit === 'día') { key = localDate(e.receivedAt); const d = new Date(key + 'T12:00:00Z'); label = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'][d.getUTCDay()] + ' ' + d.getUTCDate(); }
    else { const w = isoWeek(e.receivedAt); key = w.monday; label = 'Sem ' + w.week; }
    const b = buckets.get(key) || { label, n: 0, ok: 0, order: key };
    b.n++; if (j.ok) b.ok++;
    buckets.set(key, b);
  }
  const trend = [...buckets.values()].sort((a, b) => a.order.localeCompare(b.order)).map((b) => ({ label: b.label, n: b.n, ok: b.ok, pct: b.n ? Math.round((b.ok / b.n) * 100) : null }));

  return {
    measured, ok, pct: measured ? Math.round((ok / measured) * 100) : null, prevPct: pm ? Math.round((pok / pm) * 100) : null,
    medianH: quant(hs, 0.5), p90H: quant(hs, 0.9),
    lateNow: lateThreads.filter((x) => x.late).length, riskNow: lateThreads.filter((x) => !x.late).length, lateThreads,
    byCat: SLA_CATS.map((c) => { const v = byCat.get(c) || { n: 0, ok: 0, hs: [] }; return { cat: c, n: v.n, ok: v.ok, medianH: quant(v.hs, 0.5), target: t(c) }; }),
    trend, unit,
  };
}

