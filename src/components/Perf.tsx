'use client';
import { useEffect, useState } from 'react';
import { LockSimple, ArrowsDownUp, CaretUp, CaretDown, ArrowRight, EyeSlash } from '@phosphor-icons/react';
import { useApp } from './App';
import { api, colorFor, errMsg, fmtHours, Q } from './lib';
import { Avatar, Chip, Empty, Gauge, Meter, Seg, Skeleton, Tag } from './ui';

type Agg = { count: number; n: number; ok: number; pct: number | null; medianH: number | null; lateNow: number };
type Person = { id: string; name: string; area: string; isMe: boolean; n: number; ok: number; pct: number | null; prevPct: number | null; medianH: number | null; p90H: number | null; lateNow: number; synced: boolean };
type Data = { role: string; myArea: string | null; days: number; org: Agg; scope: Agg; me: Person | null; areas: (Agg & { name: string; hidden: boolean })[]; people: Person[]; showNames: boolean; minGroup: boolean };
type SortKey = 'name' | 'area' | 'n' | 'pct' | 'medianH' | 'p90H' | 'lateNow' | 'trend';
const GOAL = 90;
const barColor = (p: number | null) => (p === null ? 'var(--line-2)' : p >= GOAL ? 'var(--ink-2)' : 'var(--warn)');

export default function Perf() {
  const { me, go, toast } = useApp();
  const [days, setDays] = useState(30);
  const [d, setD] = useState<Data | null>(null);
  const [area, setArea] = useState('todas');
  const [hide, setHide] = useState(false);
  const [sort, setSort] = useState<{ k: SortKey; asc: boolean }>({ k: 'pct', asc: true });

  useEffect(() => { setD(null); api<Data>(`/api/team/perf?days=${days}`).then(setD).catch((e) => toast(errMsg(e), { tone: 'warn' })); }, [days, toast]);

  const role = d?.role || me.user.role;
  const scope = d ? (role === 'miembro' ? d.org : d.scope) : null;
  const letters = new Map((d?.people || []).map((p, i) => [p.id, String.fromCharCode(65 + (i % 26))]));
  const nm = (p: Person) => (hide && !p.isMe ? `Persona ${letters.get(p.id)}` : p.name);
  const people = (d?.people || []).filter((p) => area === 'todas' || p.area === area);
  const val = (p: Person, k: SortKey): number | string => k === 'name' ? nm(p) : k === 'area' ? p.area : k === 'trend' ? (p.pct ?? 0) - (p.prevPct ?? p.pct ?? 0) : (p[k] ?? -1) as number;
  const sorted = [...people].sort((a, b) => { const x = val(a, sort.k), y = val(b, sort.k); const c = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number); return sort.asc ? c : -c; });
  const below = people.filter((p) => p.pct !== null && p.pct < GOAL).length;
  const perDay = scope ? scope.n / Math.max(1, Math.round((days * 5) / 7)) : 0;
  const th = (k: SortKey, label: string, num = true) => (
    <th aria-sort={sort.k === k ? (sort.asc ? 'ascending' : 'descending') : 'none'} className={num ? 'is-num' : undefined}>
      <button type="button" className={Q('th-btn', sort.k === k && 'is-on')} onClick={() => setSort((s) => ({ k, asc: s.k === k ? !s.asc : true }))}>{label}<span className="th-arrow">{sort.k === k && (sort.asc ? <CaretUp size={11} weight="bold" /> : <CaretDown size={11} weight="bold" />)}</span></button>
    </th>
  );

  return (
    <div className="page perf">
      <header className="page-head">
        <div><h1 className="page-title">Rendimiento del equipo</h1><p className="page-sub">{me.org?.name || me.user.domain}. {role === 'admin' ? 'Vista de administrador.' : role === 'jefe' ? `Jefatura de ${d?.myArea || me.user.area || 'tu área'}.` : 'Tus indicadores y los promedios del equipo.'}</p></div>
        <div className="page-actions"><Seg label="Período" value={days} onChange={setDays} options={[[7, '7 días'], [30, '30 días'], [90, '90 días']]} /></div>
      </header>
      {d && (role === 'admin' || role === 'jefe') && (
        <div className="perf-controls">
          <div className="perf-areas-filter">
            <div className="perf-chips" aria-label="Área">
              <Chip pressed={area === 'todas'} onClick={() => setArea('todas')}>Todas las áreas</Chip>
              {[...new Set(d.people.map((p) => p.area))].map((a) => <Chip key={a} pressed={area === a} onClick={() => setArea(a)}>{a}</Chip>)}
              <span className="perf-chips-sep" />
              <Chip pressed={hide} onClick={() => setHide((h) => !h)}><EyeSlash size={15} aria-hidden="true" /> Ocultar nombres</Chip>
            </div>
          </div>
        </div>
      )}
      <div className="perf-privacy">
        <LockSimple size={18} aria-hidden="true" />
        <span className="grow">Solo se usan metadatos: hora de llegada, hora de la primera respuesta y tipo de remitente. Nadie ve asuntos, contenido, adjuntos ni direcciones de los correos de otra persona.</span>
        <button type="button" className="link-btn" onClick={() => go('settings', 'organizacion')}>Qué se mide <ArrowRight size={13} aria-hidden="true" /></button>
      </div>
      {!d || !scope ? <div className="card card-pad"><Skeleton lines={5} /></div> : (
        <>
          <section className="perf-tiles" aria-label="Indicadores">
            <div className="card perf-tile is-hero">
              <span className="perf-tile-label">Cumplimiento del SLA{role === 'miembro' ? ', organización' : ''}</span>
              <div className="perf-gauge"><Gauge pct={scope.pct} target={GOAL} size={148}><span className="perf-gauge-value"><span className="num">{scope.pct ?? '—'}{scope.pct !== null && ' %'}</span></span></Gauge></div>
              <span className="perf-tile-sub">{scope.ok.toLocaleString('es-CL')} de {scope.n.toLocaleString('es-CL')} correos. Meta {GOAL}&nbsp;%.</span>
            </div>
            <div className="card perf-tile"><span className="perf-tile-label">Primera respuesta típica</span><span className="perf-tile-value">{fmtHours(scope.medianH)}</span><span className="perf-tile-sub">Mediana ponderada por volumen de correo.</span></div>
            <div className="card perf-tile"><span className="perf-tile-label">Correos atendidos</span><span className="perf-tile-value"><span className="num">{scope.n.toLocaleString('es-CL')}</span></span><span className="perf-tile-sub">{perDay.toFixed(1).replace('.', ',')} al día hábil.</span></div>
            <div className="card perf-tile"><span className="perf-tile-label">Fuera de SLA ahora</span><span className="perf-tile-value"><span className="num">{scope.lateNow}</span></span><span className="perf-tile-sub">Solo el conteo. Nadie ve cuáles son.</span></div>
            {d.me && role === 'miembro' ? (
              <div className="card perf-tile"><span className="perf-tile-label">Tú</span><span className="perf-tile-value"><span className="num">{d.me.pct ?? '—'}{d.me.pct !== null && ' %'}</span></span><span className="perf-tile-sub">{fmtHours(d.me.medianH)} típico, {d.me.lateNow} fuera de plazo.</span></div>
            ) : <div className="card perf-tile"><span className="perf-tile-label">Personas bajo la meta</span><span className="perf-tile-value"><span className="num">{below}</span></span><span className="perf-tile-sub">de {people.length} {people.length === 1 ? 'persona' : 'personas'} en esta vista.</span></div>}
          </section>
          {people.length > 0 && (
            <div className="perf-row">
              <section className="card card-pad perf-bars" aria-label="Cumplimiento por persona">
                <div className="card-head"><h2 className="card-title grow">Cumplimiento del SLA por persona</h2><span className="legend-target"><span className="legend-target-mark" />Meta {GOAL}&nbsp;%</span></div>
                <ul className="pbar-list">
                  {[...people].sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1)).map((p) => (
                    <li key={p.id}>
                      <div className="pbar">
                        <Avatar name={nm(p)} color={hide ? undefined : colorFor(p.id)} />
                        <span className="pbar-who"><span className="pbar-name ellipsis">{nm(p)}{p.isMe && !p.name.includes('(tú)') ? ' (tú)' : ''}</span><span className="pbar-area">{p.area}</span></span>
                        <span className="pbar-meter">{p.synced ? <Meter value={p.pct ?? 0} target={GOAL} color={barColor(p.pct)} height={10} label={`${p.pct ?? '—'} % dentro del SLA`} /> : <span className="faint">Aún no sincroniza</span>}</span>
                        <span className="pbar-pct num">{p.pct !== null ? `${p.pct} %` : '—'}</span>
                        <span className="pbar-flag">{p.pct !== null && p.pct < GOAL && <Tag tone="warn">Bajo la meta</Tag>}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
              <section className="card card-pad perf-areas" aria-label="Cumplimiento por área">
                <h2 className="card-title">Cumplimiento por área</h2>
                <ul className="parea-list">
                  {d.areas.map((a) => (
                    <li key={a.name} className="parea">
                      <div className="parea-top"><span className="parea-name">{a.name}</span><span className="parea-pct num">{a.hidden ? 'Oculto' : a.pct !== null ? `${a.pct} %` : '—'}</span></div>
                      {!a.hidden && <Meter value={a.pct ?? 0} target={GOAL} color={barColor(a.pct)} label={`${a.name}: ${a.pct ?? '—'} %`} />}
                      <p className="parea-text">{a.hidden ? 'Menos de 3 personas: el promedio se oculta para proteger la privacidad.' : `${a.count} ${a.count === 1 ? 'persona' : 'personas'}, ${a.n.toLocaleString('es-CL')} correos, ${fmtHours(a.medianH)} típico.`}</p>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          )}
          {people.length > 0 ? (
            <section className="card perf-table-card" aria-label="Detalle por persona">
              <div className="card-head perf-table-head"><h2 className="card-title grow">Detalle por persona</h2><span className="perf-ctl-hint"><ArrowsDownUp size={14} aria-hidden="true" /> Ordena con los encabezados</span></div>
              <div className="table-wrap">
                <table className="data-table perf-table">
                  <thead><tr>{th('name', 'Persona', false)}{th('area', 'Área', false)}{th('n', 'Correos')}{th('pct', 'Dentro del SLA')}{th('medianH', 'Mediana')}{th('p90H', 'El 90 % en')}{th('lateNow', 'Fuera de SLA ahora')}{th('trend', 'Tendencia')}</tr></thead>
                  <tbody>
                    {sorted.map((p) => {
                      const tr = p.pct !== null && p.prevPct !== null ? p.pct - p.prevPct : null;
                      return (
                        <tr key={p.id} className={p.isMe ? 'is-me' : undefined}>
                          <td><span className="td-person"><Avatar name={nm(p)} color={hide ? undefined : colorFor(p.id)} size={28} /><span className="ellipsis">{nm(p)}</span></span></td>
                          <td className="muted">{p.area}</td>
                          <td className="is-num num">{p.n}</td>
                          <td className={Q('is-num num', p.pct !== null && p.pct < GOAL && 'is-below')}>{p.pct !== null ? `${p.pct} %` : '—'}</td>
                          <td className="is-num num">{fmtHours(p.medianH)}</td>
                          <td className="is-num num">{fmtHours(p.p90H)}</td>
                          <td className="is-num num">{p.lateNow}</td>
                          <td className="is-num">{tr === null ? <span className="faint">—</span> : <span className={Q('trend', tr > 0 ? 'trend-ok' : tr < 0 ? 'trend-danger' : 'trend-slate')} aria-label={`${tr >= 0 ? 'Sube' : 'Baja'} ${Math.abs(tr)} puntos`}>{tr > 0 ? <CaretUp size={12} weight="bold" aria-hidden="true" /> : tr < 0 ? <CaretDown size={12} weight="bold" aria-hidden="true" /> : null}<span className="num">{Math.abs(tr)} {Math.abs(tr) === 1 ? 'pt' : 'pts'}</span></span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ) : <div className="card"><Empty title="Sin personas en esta vista" text="Las personas aparecen cuando entran a MetroMail con su cuenta de la organización." tone="slate" /></div>}
        </>
      )}
    </div>
  );
}
