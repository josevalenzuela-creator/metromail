'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  SlidersHorizontal, CaretDown, ArrowRight, ChartBar, Tray, Kanban, PaperPlaneTilt, ClockCountdown, Signpost, CaretRight, HandArrowUp, ChartPieSlice,
  ListChecks, BellRinging, Timer, Hourglass, ArrowsClockwise, Check,
} from '@phosphor-icons/react';
import { useApp } from './App';
import { api, CAT_VAR, CATS, dueOf, errMsg, firstName, fmtHours, longToday, localHour, plural, Q, taskDue, type InboxItem, type Task } from './lib';
import { AiMark, Avatar, Btn, Gauge, IconBtn, Meter, Seg, Skeleton, spring, Tag, type Icon } from './ui';
import { flagsOf } from './taskKpi';

type Sla = {
  measured: number; ok: number; pct: number | null; prevPct: number | null; medianH: number | null; p90H: number | null; lateNow: number; riskNow: number;
  lateThreads: { threadId: string; elapsedH: number; target: number; senderType: string; late: boolean; subject: string; fromName: string }[];
  byCat: { cat: string; n: number; ok: number; medianH: number | null; target: number }[];
  trend: { label: string; n: number; ok: number; pct: number | null }[];
  targets: { Clientes: number; Equipo: number; Proveedores: number }; biz: boolean;
  sync: { status: string; processed: number; total: number; lastRunAt: string | null } | null;
};
const SLA_GOAL = 90;
const COLLAPSE_KEY = 'metromail.home.v1';

function useCollapsed() {
  const [c, setC] = useState<Record<string, boolean>>({ late: true });
  useEffect(() => { try { setC({ late: true, ...JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '{}') }); } catch { /* */ } }, []);
  const toggle = (k: string) => setC((p) => { const n = { ...p, [k]: !p[k] }; try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify(n)); } catch { /* */ } return n; });
  return [c, toggle] as const;
}

function Mod({ id, icon: I, ai, title, count, summary, collapsed, onToggle, children, extra }: { id: string; icon?: Icon; ai?: boolean; title: string; count?: number; summary?: string; collapsed: boolean; onToggle: () => void; children: ReactNode; extra?: ReactNode }) {
  return (
    <section className={Q('card mod', `mod-${id}`, collapsed && 'is-collapsed')} aria-labelledby={`mod-${id}-title`}>
      <header className="mod-head">
        <h2 className="mod-title" id={`mod-${id}-title`}>
          <button type="button" className="mod-toggle" aria-expanded={!collapsed} aria-controls={`mod-${id}`} onClick={onToggle}>
            <span className="mod-icon">{ai ? <AiMark size={16} /> : I && <I size={16} />}</span>
            <span className="mod-name">{title}</span>
            {count !== undefined && <span className="mod-count num">{count}</span>}
            <motion.span style={{ display: 'inline-grid' }} animate={{ rotate: collapsed ? -90 : 0 }} transition={spring}><CaretDown size={13} className="mod-chev" aria-hidden="true" /></motion.span>
          </button>
        </h2>
        {collapsed && summary && <p className="mod-summary">{summary}</p>}
        <span className="grow" />
        {extra}
      </header>
      <AnimatePresence initial={false}>
        {!collapsed && (
          <motion.div id={`mod-${id}`} className="mod-wrap" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring} style={{ overflow: 'hidden' }}>
            <div className="mod-body">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

export default function Home() {
  const { me, inbox, go, toast, setCounts, createTask } = useApp();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [fus, setFus] = useState<{ id: string; followUpAt: string | null; followUpNote: string | null; subject: string; fromName: string; state: string }[] | null>(null);
  const [collapsed, toggle] = useCollapsed();

  useEffect(() => {
    api<{ tasks: Task[] }>('/api/tasks').then((r) => {
      setTasks(r.tasks);
      setCounts({ tasks: r.tasks.filter((t) => t.status !== 'hecho' && (t.assigneeEmail === me.user.email || t.collaborators.includes(me.user.email))).length });
    }).catch(() => setTasks([]));
    api<{ items: NonNullable<typeof fus> }>('/api/followups').then((r) => setFus(r.items)).catch(() => setFus([]));
  }, [me.user.email, setCounts]);

  const items = inbox.items || [];
  const active = items.filter((i) => i.state === 'pendiente' || i.state === 'gestion');
  const pend = items.filter((i) => i.state === 'pendiente').length;
  const gest = items.filter((i) => i.state === 'gestion').length;
  const wait = items.filter((i) => i.state === 'esperando').length;
  const fuList = (fus || []).filter((f) => f.followUpAt && f.state !== 'finalizado');
  const overdue = fuList.filter((f) => dueOf(f.followUpAt)?.group === 'vencido').length;
  const todayFu = fuList.filter((f) => dueOf(f.followUpAt)?.group !== 'proximo').length;
  const openTasks = (tasks || []).filter((t) => t.status !== 'hecho');

  // Ruta del día: seguimientos con fecha (vencidos, hoy, próximos 2 días) y prioritarios sin fecha.
  const stops = useMemo(() => {
    const limit = Date.now() + 2 * 86_400_000;
    const withDate = fuList.filter((f) => new Date(f.followUpAt!).getTime() < limit).sort((a, b) => a.followUpAt!.localeCompare(b.followUpAt!))
      .map((f) => ({ id: f.id, label: f.followUpNote || f.subject, who: f.fromName, due: dueOf(f.followUpAt)! }));
    const vip = active.filter((i) => (i.vip || i.ai?.priority?.startsWith('Alta')) && !withDate.some((s) => s.id === i.id)).slice(0, 3)
      .map((i) => ({ id: i.id, label: i.ai?.nextAction || i.subject, who: i.fromName, due: { label: 'Prioritario', group: 'hoy' as const, tone: 'warn' } }));
    return [...withDate, ...vip].slice(0, 6);
  }, [fuList, active]);
  const nToday = stops.filter((s) => s.due.group !== 'proximo').length, nNext = stops.length - nToday;
  const hello = localHour() < 12 ? 'Buenos días' : localHour() < 20 ? 'Buenas tardes' : 'Buenas noches';

  const decisions = active.filter((i) => i.vip || i.followUpAt || i.ai?.priority?.startsWith('Alta')).slice(0, 6);
  const commitments = items.filter((i) => i.state !== 'finalizado' && i.ai?.commitments?.length).flatMap((i) => i.ai!.commitments.map((c, n) => ({ id: `${i.id}:${n}`, text: c, thread: i }))).slice(0, 6);
  const cats = CATS.map((c) => ({ c, n: active.filter((i) => i.category === c).length }));
  const catTotal = cats.reduce((a, x) => a + x.n, 0);

  return (
    <div className="page home">
      <header className="home-head">
        <div className="home-head-text">
          <p className="home-date">{longToday()}</p>
          <h1 className="home-hello">{hello}, {firstName(me.user.name || me.user.email)}</h1>
          <p className="page-sub">{inbox.items ? `Tienes ${active.length} ${plural(active.length, 'conversación activa', 'conversaciones activas')}, ${todayFu} ${plural(todayFu, 'seguimiento', 'seguimientos')} para hoy o vencidos y ${wait} esperando respuesta.` : 'Leyendo tus cuentas…'}</p>
        </div>
        <Btn size="sm" icon={SlidersHorizontal} className="home-edit-btn" onClick={() => go('settings', 'reglas')}>Personalizar</Btn>
      </header>
      <div className="home-stack">
        <Mod id="brief" ai title="Resumen del día" collapsed={!!collapsed.brief} onToggle={() => toggle('brief')} summary={stops.length ? `${stops.length} pendientes con fecha` : 'Sin urgencias'}>
          {!inbox.items || !fus ? <Skeleton lines={4} /> : stops.length ? (
            <>
              <h3 className="brief-title">{nToday} {plural(nToday, 'decisión para hoy', 'decisiones para hoy')}{nNext ? ` y ${nNext} ${plural(nNext, 'próxima', 'próximas')}` : ''}</h3>
              <p className="brief-text">Lo más urgente es <strong>{stops[0].label.charAt(0).toLowerCase() + stops[0].label.slice(1)}</strong>{stops[0].due.group === 'vencido' ? `, que ${stops[0].due.label.toLowerCase()}` : `, ${stops[0].due.label.toLowerCase()}`}.{stops[1] ? ` Después, ${stops[1].who.split(' ')[0]} (${stops[1].due.label.toLowerCase()}).` : ''}</p>
              <ol className="route" aria-label="Decisiones en orden de urgencia">
                {stops.map((s) => (
                  <li key={s.id} className={Q('stop', `is-${s.due.group}`)}>
                    <span className="stop-rail"><span className="stop-dot" /></span>
                    <div className="stop-main">
                      <button type="button" className="stop-head" onClick={() => go('inbox', s.id)}>
                        <span className="stop-text"><span className="stop-label">{s.label}</span><span className="stop-who ellipsis">{s.who}</span></span>
                        <span className="stop-due">{s.due.label}</span>
                        <CaretRight size={13} className="stop-chev" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="mod-foot">Basado en {active.length} {plural(active.length, 'conversación activa', 'conversaciones activas')}, tus seguimientos y {openTasks.length} {plural(openTasks.length, 'tarea abierta', 'tareas abiertas')}.</p>
            </>
          ) : <p className="mod-empty">Nada vence hoy. Usa «Recordarme» en un correo para que aparezca aquí.</p>}
        </Mod>

        <Mod id="kpis" icon={ChartBar} title="Indicadores" collapsed={!!collapsed.kpis} onToggle={() => toggle('kpis')} summary={`${pend} pendientes, ${overdue} vencidos`}>
          <ul className="kpi-list">
            {([[Tray, 'accent', 'Pendientes', 'Sin gestionar', pend, () => go('inbox')], [Kanban, 'violet', 'En gestión', 'Trabajando en ellos', gest, () => go('inbox')], [PaperPlaneTilt, 'warn', 'Esperando respuesta', 'Enviados sin respuesta', wait, () => go('followups')], [ClockCountdown, 'danger', 'Seguimientos vencidos', 'Requieren acción ya', overdue, () => go('followups')]] as [Icon, string, string, string, number, () => void][]).map(([I, tone, label, note, n, on]) => (
              <li key={label}>
                <button type="button" className="kpi-row" onClick={on}>
                  <span className={Q('kpi-ico', `tone-${tone}`)}><I size={15} aria-hidden="true" /></span>
                  <span className="kpi-text"><span className="kpi-label">{label}</span><span className="kpi-note">{note}</span></span>
                  <span className="kpi-val"><span className="num kpi-num">{inbox.items ? n : '…'}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </Mod>

        <Mod id="decisions" icon={Signpost} title="Requiere tu decisión" count={decisions.length} collapsed={!!collapsed.decisions} onToggle={() => toggle('decisions')} summary={decisions[0]?.subject}>
          {decisions.length ? (
            <ul className="drows">
              {decisions.map((i) => { const d = dueOf(i.followUpAt); return (
                <li key={i.id}>
                  <button type="button" className="drow" onClick={() => go('inbox', i.id)}>
                    <Avatar name={i.fromName} color={CAT_VAR[i.category]} />
                    <span className="drow-main"><span className="drow-title ellipsis">{i.subject}</span><span className="drow-meta ellipsis">{i.fromName}{d && <span className={Q('drow-due', d.group === 'vencido' && 'is-late')}>{d.label}</span>}</span></span>
                    <CaretRight size={14} className="drow-chev" aria-hidden="true" />
                  </button>
                </li>
              ); })}
            </ul>
          ) : <p className="mod-empty">Nada prioritario sin gestionar. Marca remitentes VIP en Configuración › Reglas.</p>}
        </Mod>

        {me.aiEnabled && (
          <Mod id="commitments" icon={HandArrowUp} title="Compromisos asumidos" count={commitments.length} collapsed={!!collapsed.commitments} onToggle={() => toggle('commitments')} summary={commitments[0]?.text}>
            <p className="mod-sub">Lo que prometiste en tus correos, detectado por la IA al analizar cada conversación.</p>
            {commitments.length ? (
              <ul className="commit-list">
                {commitments.map((c) => (
                  <li key={c.id}><button type="button" className="commit" onClick={() => go('inbox', c.thread.id)}><Check size={18} weight="bold" className="commit-icon" aria-hidden="true" /><span className="commit-text"><span>{c.text}</span><span className="commit-who ellipsis">{c.thread.fromName}, {c.thread.subject}</span></span></button></li>
                ))}
              </ul>
            ) : <p className="mod-empty">Aún no hay compromisos detectados. Pulsa «Analizar con IA» en un correo.</p>}
          </Mod>
        )}

        <Mod id="categories" icon={ChartPieSlice} title="Carga por categoría" collapsed={!!collapsed.categories} onToggle={() => toggle('categories')} summary={cats.filter((x) => x.n).map((x) => `${x.c} ${x.n}`).join(', ')}>
          <div className="cat-bar" aria-label={cats.map((x) => `${x.c}: ${x.n}`).join(', ')}>
            {cats.filter((x) => x.n).map((x) => <motion.span key={x.c} className="cat-seg" style={{ width: `${(x.n / Math.max(1, catTotal)) * 100}%`, background: CAT_VAR[x.c], transformOrigin: 'left' }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={spring} />)}
          </div>
          <ul className="cat-legend">
            {cats.map((x) => <li key={x.c}><button type="button" className="cat-key" onClick={() => go('inbox')}><span className="cat-swatch" style={{ background: CAT_VAR[x.c] }} /><span className="grow">{x.c}</span><span className="num cat-n">{x.n}</span></button></li>)}
          </ul>
        </Mod>

        <TasksMod tasks={tasks} collapsed={!!collapsed.tasks} onToggle={() => toggle('tasks')} onNew={() => createTask({})} />
        <SlaMod collapsed={!!collapsed.sla} onToggle={() => toggle('sla')} lateCollapsed={!!collapsed.late} onToggleLate={() => toggle('late')} />
      </div>
    </div>
  );
}

function TasksMod({ tasks, collapsed, onToggle, onNew }: { tasks: Task[] | null; collapsed: boolean; onToggle: () => void; onNew: () => void }) {
  const { me, go, toast } = useApp();
  const open = (tasks || []).filter((t) => t.status !== 'hecho');
  const fl = open.map((t) => ({ t, f: flagsOf(t, me.user.email) }));
  const overdue = fl.filter((x) => x.f.overdue), noResp = fl.filter((x) => x.f.noResp), stale = fl.filter((x) => x.f.stale);
  const done30 = (tasks || []).filter((t) => t.status === 'hecho' && Date.now() - new Date(t.updatedAt).getTime() < 30 * 86_400_000);
  const onTime = done30.length ? Math.round((done30.filter((t) => !t.dueDate || t.updatedAt.slice(0, 10) <= t.dueDate).length / done30.length) * 100) : null;
  const urgent = fl.filter((x) => x.f.urgent || x.f.noResp).sort((a, b) => (a.t.dueDate || '9').localeCompare(b.t.dueDate || '9')).slice(0, 6);
  const name = (e: string) => me.members.find((m) => m.email === e)?.name || e;
  const nudge = async (t: Task) => {
    try { await api(`/api/tasks/${t.id}/nudge`, { body: {} }); toast(`Recordatorio enviado a ${firstName(name(t.assigneeEmail))}`, { tone: 'ok' }); }
    catch (e) { toast(errMsg(e), { tone: 'warn' }); }
  };
  return (
    <Mod id="tasks" icon={ListChecks} title="Tareas del equipo" count={open.length} collapsed={collapsed} onToggle={onToggle} summary={`${overdue.length} vencidas, ${noResp.length} sin respuesta`}
      extra={<IconBtn icon={ArrowRight} label="Abrir tareas" size="sm" onClick={() => go('tasks')} />}>
      {!tasks ? <Skeleton lines={3} /> : (
        <>
          <div className="stat-strip">
            <button type="button" className="stat" onClick={() => go('tasks', null, { flag: 'overdue' })}><span className="stat-label">Vencidas</span><span className={Q('stat-value num', overdue.length > 0 && 'is-danger')}>{overdue.length}</span><span className="stat-sub">{overdue.filter((x) => x.t.assigneeEmail === me.user.email).length} tuyas</span></button>
            <button type="button" className="stat" onClick={() => go('tasks', null, { flag: 'noResp' })}><span className="stat-label">Sin respuesta</span><span className={Q('stat-value num', noResp.length > 0 && 'is-warn')}>{noResp.length}</span><span className="stat-sub">Más de 24&nbsp;h</span></button>
            <button type="button" className="stat" onClick={() => go('tasks', null, { flag: 'stale' })}><span className="stat-label">Sin avance</span><span className="stat-value num">{stale.length}</span><span className="stat-sub">3 días o más</span></button>
            <div className="stat"><span className="stat-label">A tiempo, 30 días</span><span className="stat-value num">{onTime ?? '—'}{onTime !== null && <small>%</small>}</span>{onTime !== null && <Meter value={onTime} target={85} color={onTime >= 85 ? 'var(--ok)' : 'var(--warn)'} height={6} label={`${onTime}% a tiempo, meta 85%`} />}</div>
          </div>
          <h3 className="section-label tt-head">Lo más urgente</h3>
          {urgent.length ? (
            <ul className="urows">
              {urgent.map(({ t, f }) => { const d = taskDue(t.dueDate); const mine = t.assigneeEmail === me.user.email; return (
                <li key={t.id} className="urow">
                  <Avatar name={name(t.assigneeEmail)} color={undefined} label={name(t.assigneeEmail)} />
                  <button type="button" className="urow-main" onClick={() => go('tasks', t.id)}>
                    <span className="urow-title">{t.title}</span>
                    <span className="urow-meta ellipsis">{mine ? 'Tú' : name(t.assigneeEmail)}{t.threadSubject ? `, ${t.threadSubject}` : ''}</span>
                    <span className="urow-tags">
                      {d && <Tag tone={d.tone === 'slate' ? 'warn' : d.tone}>{d.overdue ? d.label : `Vence ${d.label.toLowerCase()}`}</Tag>}
                      {f.waitComment && <Tag tone="warn">{firstName(name(t.assigneeEmail))} no contesta tu comentario</Tag>}
                      {f.notStarted && <Tag tone="warn">{firstName(name(t.assigneeEmail))} no la inicia</Tag>}
                      {f.stale && !f.noResp && <Tag tone="slate">Sin cambios hace 3 días</Tag>}
                    </span>
                  </button>
                  {!mine && <IconBtn icon={BellRinging} label={`Recordar a ${firstName(name(t.assigneeEmail))}`} size="sm" className="urow-nudge" onClick={() => nudge(t)} />}
                </li>
              ); })}
            </ul>
          ) : <p className="mod-empty">Todo el equipo al día. <button type="button" className="link-btn" onClick={onNew}>Crear una tarea</button></p>}
        </>
      )}
    </Mod>
  );
}

function SlaMod({ collapsed, onToggle, lateCollapsed, onToggleLate }: { collapsed: boolean; onToggle: () => void; lateCollapsed: boolean; onToggleLate: () => void }) {
  const { go } = useApp();
  const [days, setDays] = useState(30);
  const [sla, setSla] = useState<Sla | null>(null);
  const [prog, setProg] = useState<{ processed: number; total: number } | null>(null);
  const running = useRef(false);
  const load = useCallback(() => { api<Sla>(`/api/sla/summary?days=${days}`).then(setSla).catch(() => null); }, [days]);
  const sync = useCallback(async (force = false) => {
    if (running.current) return;
    running.current = true;
    try {
      for (let i = 0; i < 80; i++) {
        const r = await api<{ status: string; processed: number; total: number }>(`/api/sla/sync${i === 0 && force ? '?force=1' : ''}`, { body: {} });
        setProg({ processed: r.processed, total: r.total });
        if (r.status !== 'running') break;
      }
    } catch { /* reintenta en la próxima visita */ }
    finally { running.current = false; setProg(null); load(); }
  }, [load]);
  useEffect(() => { load(); }, [load]);
  const started = useRef(false);
  useEffect(() => {
    if (!sla || started.current) return;
    const stale = !sla.sync?.lastRunAt || Date.now() - new Date(sla.sync.lastRunAt).getTime() > 6 * 3_600_000;
    if (!sla.sync || sla.sync.status === 'running' || stale) { started.current = true; sync(); }
  }, [sla, sync]);
  const delta = sla && sla.pct !== null && sla.prevPct !== null ? sla.pct - sla.prevPct : null;
  const late = sla?.lateThreads || [];
  return (
    <>
      <Mod id="sla" icon={Timer} title="Mi SLA de respuesta" collapsed={collapsed} onToggle={onToggle} summary={sla?.pct !== null && sla?.pct !== undefined ? `${sla.pct}% dentro del SLA` : undefined}
        extra={prog ? <span className="mod-sub num">Analizando {prog.processed}/{prog.total || '…'}</span> : <IconBtn icon={ArrowsClockwise} label="Recalcular" size="sm" onClick={() => sync(true)} />}>
        <div className="sla-top">
          <Seg size="sm" label="Período" value={days} onChange={setDays} options={[[7, '7 días'], [30, '30 días'], [90, '90 días']]} />
          <span className="mod-sub">Primera respuesta a correos dirigidos a ti{sla?.biz ? ', en horario hábil' : ''}, en todas tus cuentas.</span>
        </div>
        {!sla ? <Skeleton lines={4} /> : sla.measured === 0 && !sla.lateNow ? (
          <p className="mod-empty">{prog ? 'Estamos leyendo los metadatos de tus correos de los últimos 90 días. La primera vez toma uno o dos minutos.' : 'Aún no hay correos dirigidos a ti con respuesta medible en este período.'}</p>
        ) : (
          <>
            <div className="stat-strip sla-strip">
              <div className="stat stat-gauge">
                <Gauge pct={sla.pct} target={SLA_GOAL}><span className="gauge-mini num"><span className="num">{sla.pct ?? '—'}</span>{sla.pct !== null && <small>%</small>}</span></Gauge>
                <span className="stat-copy"><span className="stat-label">Dentro del SLA</span><span className="stat-sub">{sla.ok} de {sla.measured}. Meta {SLA_GOAL}&nbsp;%.</span>{delta !== null && <span className={Q('delta-line', delta >= 0 ? 'is-good' : 'is-bad')}>{delta >= 0 ? '+' : '−'}{Math.abs(delta)} pts</span>}</span>
              </div>
              <div className="stat"><span className="stat-label">Mediana</span><span className="stat-value num">{fmtHours(sla.medianH)}</span><span className="stat-sub">El 90&nbsp;% en menos de {fmtHours(sla.p90H)}</span></div>
              <button type="button" className="stat" onClick={onToggleLate}><span className="stat-label">Fuera de SLA</span><span className={Q('stat-value num', sla.lateNow > 0 && 'is-danger')}>{sla.lateNow}</span><span className="stat-sub">Responder cuanto antes</span></button>
              <div className="stat"><span className="stat-label">Por vencer</span><span className={Q('stat-value num', sla.riskNow > 0 && 'is-warn')}>{sla.riskNow}</span><span className="stat-sub">Queda menos de un cuarto</span></div>
            </div>
            <div className="sla-cols">
              <div className="sla-chart"><h3 className="section-label">Cumplimiento por semana</h3><LineChart data={sla.trend} goal={SLA_GOAL} /></div>
              <div className="sla-cats">
                <h3 className="section-label">Mediana frente a la meta</h3>
                {sla.byCat.map((c) => (
                  <div key={c.cat} className="sla-cat">
                    <div className="load-top"><span className="load-name">{c.cat}</span><span className="load-n num">{c.n ? `${fmtHours(c.medianH)} de ${c.target} h` : 'Sin datos'}</span></div>
                    <Meter value={c.medianH ? Math.min(c.medianH, c.target * 1.25) : 0} max={c.target * 1.25} target={80} color={c.medianH !== null && c.medianH > c.target ? 'var(--warn)' : 'var(--ink-2)'} label={`${c.cat}: mediana ${fmtHours(c.medianH)}, meta ${c.target} h`} />
                  </div>
                ))}
                <p className="tt-sub">La línea vertical marca la meta de cada tipo de remitente.</p>
              </div>
            </div>
          </>
        )}
      </Mod>
      <Mod id="late" icon={Hourglass} title="Atrasados y por vencer" count={late.length} collapsed={lateCollapsed} onToggle={onToggleLate} summary={sla ? `${sla.lateNow} atrasados y ${sla.riskNow} por vencer` : undefined}>
        {late.length ? (
          <ul className="late-list">
            {late.map((x) => (
              <li key={x.threadId}>
                <button type="button" className="late-row" onClick={() => go('inbox', x.threadId)}>
                  <span className={Q('late-dot', x.late ? 'is-late' : 'is-risk')} aria-hidden="true" />
                  <span className="late-main"><span className="late-title ellipsis">{x.subject}</span><span className="late-meta ellipsis">{x.fromName}, {x.senderType}</span></span>
                  <span className="late-time num">{fmtHours(x.elapsedH)} de {x.target}&nbsp;h</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="mod-empty">Nada fuera de plazo. Bien.</p>}
      </Mod>
    </>
  );
}

function LineChart({ data, goal }: { data: { label: string; pct: number | null; n: number }[]; goal: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  useEffect(() => { const el = ref.current; if (!el) return; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth); return () => ro.disconnect(); }, []);
  const h = 210, left = 44, right = 16, top = 34, bottom = 30;
  const pts = data.filter((d) => d.pct !== null);
  const min = Math.min(60, ...pts.map((d) => d.pct!)) - 0, max = 100;
  const x = (i: number) => left + (data.length <= 1 ? 0 : (i * (w - left - right)) / (data.length - 1));
  const y = (v: number) => top + ((max - v) / (max - min)) * (h - top - bottom);
  const line = data.map((d, i) => (d.pct === null ? null : `${x(i)},${y(d.pct)}`)).filter(Boolean).join(' ');
  const ticks = [100, 90, 80, 70, 60].filter((t) => t >= min);
  const lastI = data.map((d) => d.pct).lastIndexOf(pts[pts.length - 1]?.pct ?? null);
  if (!pts.length) return <p className="mod-empty">Sin semanas con datos todavía.</p>;
  return (
    <div ref={ref} className="linechart" style={{ height: h }} aria-label={`Cumplimiento del SLA por semana: ${data.map((d) => `${d.label} ${d.pct ?? '—'} %`).join(', ')}`} role="img">
      <svg width={w} height={h} aria-hidden="true">
        <defs><linearGradient id="lc-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--accent)" stopOpacity="0.18" /><stop offset="100%" stopColor="var(--accent)" stopOpacity="0" /></linearGradient></defs>
        {ticks.map((t) => <line key={t} x1={left} x2={w - right} y1={y(t)} y2={y(t)} className="lc-guide" />)}
        <line x1={left} x2={w - right} y1={y(goal)} y2={y(goal)} className="lc-target" />
        {pts.length > 1 && <polygon points={`${x(data.findIndex((d) => d.pct !== null))},${h - bottom} ${line} ${x(lastI)},${h - bottom}`} fill="url(#lc-area)" />}
        <motion.polyline points={line} fill="none" className="lc-line" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.8 }} />
        {data.map((d, i) => d.pct !== null && <circle key={i} cx={x(i)} cy={y(d.pct)} r={i === lastI ? 5 : 3.5} className="lc-dot" />)}
      </svg>
      {ticks.map((t) => <span key={t} className="lc-ytick num" style={{ top: y(t) - 6 }}>{t}&nbsp;%</span>)}
      <span className="lc-legend" style={{ left }}><svg width="18" height="2" viewBox="0 0 18 2"><line x1="0" x2="18" y1="1" y2="1" className="lc-target" /></svg>Meta {goal}&nbsp;%</span>
      {data.map((d, i) => <span key={i} className={Q('lc-xtick', i === 0 && 'is-first', i === data.length - 1 && 'is-last')} style={{ left: x(i), top: h - bottom + 10 }}>{d.label}</span>)}
      {lastI >= 0 && <span className="lc-last num" style={{ left: x(lastI), top: y(data[lastI].pct!) - 26 }}>{data[lastI].pct}&nbsp;%</span>}
    </div>
  );
}

export type { InboxItem };
