'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Kanban, ListBullets, Plus, WarningCircle, ChatCircleDots, Hourglass, Fire, EnvelopeSimple, ArrowRight, Check, ChatCircle, ListChecks, BellRinging,
  UserPlus, X, Trash, CaretRight, PaperPlaneTilt,
} from '@phosphor-icons/react';
import { useApp } from './App';
import { api, colorFor, dayLabel, dueChoices, errMsg, firstName, plural, Q, taskDue, whenLabel, type Project, type Task } from './lib';
import { Avatar, AvatarStack, Btn, Chip, Drawer, EmailFrame, Empty, Meter, Seg, SegIco, Skeleton, spring, springFast, Switch, Tag } from './ui';
import { flagsOf, TS, tsLabel } from './taskKpi';

const FLAG_LABEL: Record<string, string> = { overdue: 'Vencidas', noResp: 'Sin respuesta del equipo', stale: 'Sin avance hace 3 días o más', urgent: 'Urgentes' };
const COL_TONE: Record<string, string> = { hacer: 'slate', curso: 'accent', revision: 'violet', hecho: 'ok' };
const NEXT: Record<string, string> = { hacer: 'curso', curso: 'revision', revision: 'hecho' };

export default function Tasks() {
  const { me, route, go, toast, createTask, setCounts } = useApp();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [view, setView] = useState<'tablero' | 'lista'>('tablero');
  const [scope, setScope] = useState<'todas' | 'mias'>('todas');
  const [proj, setProj] = useState('todos');
  const flag = route.params.get('flag');
  const openId = route.id;

  const load = useCallback(async () => {
    try {
      const r = await api<{ tasks: Task[]; projects: Project[] }>('/api/tasks');
      setTasks(r.tasks); setProjects(r.projects);
      setCounts({ tasks: r.tasks.filter((t) => t.status !== 'hecho' && (t.assigneeEmail === me.user.email || t.collaborators.includes(me.user.email))).length });
    } catch (e) { toast(errMsg(e), { tone: 'warn' }); setTasks([]); }
  }, [me.user.email, setCounts, toast]);
  useEffect(() => { load(); }, [load]);

  const name = (email: string) => (me.members.find((m) => m.email === email)?.name || email);
  const mine = (t: Task) => t.assigneeEmail === me.user.email || t.collaborators.includes(me.user.email);
  const all = tasks || [];
  const fl = (t: Task) => flagsOf(t, me.user.email);
  const signals = { overdue: all.filter((t) => fl(t).overdue).length, noResp: all.filter((t) => fl(t).noResp).length, stale: all.filter((t) => t.status !== 'hecho' && fl(t).stale).length, urgent: all.filter((t) => fl(t).urgent).length };
  const visible = useMemo(() => all.filter((t) => (scope === 'todas' || mine(t)) && (proj === 'todos' || (proj === 'ninguno' ? !t.projectId : t.projectId === proj)) && (!flag || fl(t)[flag as keyof ReturnType<typeof flagsOf>])), [all, scope, proj, flag]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = async (id: string, body: Record<string, unknown>, msg?: string) => {
    setTasks((ts) => ts?.map((t) => (t.id === id ? ({ ...t, ...body, updatedAt: new Date().toISOString() } as Task) : t)) || ts);
    try { const r = await api<{ task: Task }>(`/api/tasks/${id}`, { method: 'PATCH', body }); setTasks((ts) => ts?.map((t) => (t.id === id ? r.task : t)) || ts); if (msg) toast(msg, { tone: 'ok' }); }
    catch (e) { toast(errMsg(e), { tone: 'warn' }); load(); }
  };
  const remove = async (t: Task) => {
    try { await api(`/api/tasks/${t.id}`, { method: 'DELETE' }); setTasks((ts) => ts?.filter((x) => x.id !== t.id) || ts); go('tasks'); toast('Tarea eliminada', { tone: 'ok' }); }
    catch (e) { toast(errMsg(e), { tone: 'warn' }); }
  };
  const projOf = (id: string | null) => projects.find((p) => p.id === id);
  const open = all.find((t) => t.id === openId) || null;
  const setFlag = (f: string | null) => go('tasks', null, f ? { flag: f } : {});

  return (
    <div className="page tasks">
      <header className="page-head">
        <div><h1 className="page-title">Tareas y proyectos</h1><p className="page-sub">El trabajo que nace de tus correos, con responsables, fechas y avance a la vista.</p></div>
        <div className="page-actions">
          <Seg label="Vista" value={view} onChange={setView} options={[['tablero', <SegIco key="t" icon={Kanban}>Tablero</SegIco>], ['lista', <SegIco key="l" icon={ListBullets}>Lista</SegIco>]]} />
          <Btn variant="primary" icon={Plus} data-new-task="true" onClick={() => createTask({ onCreated: (t) => setTasks((x) => [...t, ...(x || [])]) })}>Nueva tarea</Btn>
        </div>
      </header>
      <div className="tasks-signals" aria-label="Señales del equipo">
        {([['overdue', WarningCircle], ['noResp', ChatCircleDots], ['stale', Hourglass], ['urgent', Fire]] as const).map(([k, I]) => (
          <button key={k} type="button" className="signal" aria-pressed={flag === k} onClick={() => setFlag(flag === k ? null : k)}>
            <I size={17} aria-hidden="true" /><span className="signal-n num">{signals[k]}</span><span className="signal-label">{FLAG_LABEL[k]}</span>
          </button>
        ))}
      </div>
      <div className="tasks-filters">
        <Seg size="sm" label="Alcance" value={scope} onChange={setScope} options={[['todas', me.user.role === 'admin' ? 'Todo el equipo' : 'Todas las visibles'], ['mias', 'Mis tareas']]} />
        <span className="filters-sep" />
        <div className="proj-chips" aria-label="Proyecto" data-fade="">
          <Chip pressed={proj === 'todos'} onClick={() => setProj('todos')}>Todos los proyectos</Chip>
          {projects.map((p) => <Chip key={p.id} pressed={proj === p.id} dot={p.color} onClick={() => setProj(p.id)}>{p.name}</Chip>)}
          <Chip pressed={proj === 'ninguno'} onClick={() => setProj('ninguno')}>Sin proyecto</Chip>
        </div>
      </div>
      {!tasks ? <div className="card card-pad"><Skeleton lines={5} /></div> : !all.length ? (
        <div className="card"><Empty icon={Kanban} title="Sin tareas todavía" text="Crea una desde cualquier correo con «Crear tarea» o con el botón de arriba." tone="slate"><Btn variant="primary" icon={Plus} onClick={() => createTask({})}>Nueva tarea</Btn></Empty></div>
      ) : view === 'tablero' ? (
        <div className="board">
          {TS.map(([k, label]) => {
            const col = visible.filter((t) => t.status === k);
            return (
              <section key={k} className="bcol" aria-label={label}>
                <h2 className="bcol-head"><span className={`bcol-dot tone-${COL_TONE[k]}`} /><span className="grow">{label}</span><span className="bcol-count num">{col.length}</span></h2>
                <div className="bcol-cards">
                  <AnimatePresence initial={false}>
                    {col.map((t) => <Card key={t.id} t={t} p={projOf(t.projectId)} name={name} onOpen={() => go('tasks', t.id, flag ? { flag } : {})} onAdvance={() => NEXT[t.status] && update(t.id, { status: NEXT[t.status] }, `Movida a ${tsLabel(NEXT[t.status])}`)} />)}
                  </AnimatePresence>
                  {!col.length && <p className="bcol-empty">{k === 'hecho' ? 'Lo terminado aparece aquí.' : 'Nada por aquí.'}</p>}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="card tlist-card">
          <div className="trow-head tl-row"><span>Tarea</span><span>Estado</span><span>Responsable</span><span>Fecha límite</span><span className="r">Avance</span></div>
          {visible.map((t) => {
            const f = fl(t), d = taskDue(t.dueDate, t.status === 'hecho'), p = projOf(t.projectId), done = t.checklist.filter((c) => c.done).length;
            return (
              <button key={t.id} type="button" className="tl-row" onClick={() => go('tasks', t.id)}>
                <span className="tl-title">
                  <span className={Q('tl-name', t.status === 'hecho' && 'is-done')}>{t.title}</span>
                  <span className="tl-sub">{p && <span className="tcard-proj"><span className="proj-dot" style={{ background: p.color }} />{p.name}</span>}{f.noResp && <Tag tone="warn">Sin respuesta del equipo</Tag>}{f.stale && t.status !== 'hecho' && <Tag tone="outline">Sin avance</Tag>}</span>
                </span>
                <span className="tl-cell"><Tag tone={COL_TONE[t.status]}>{tsLabel(t.status)}</Tag></span>
                <span className="tl-cell tl-person"><Avatar name={name(t.assigneeEmail)} color={colorFor(t.assigneeEmail)} size={24} /><span className="ellipsis">{t.assigneeEmail === me.user.email ? 'Tú' : name(t.assigneeEmail)}</span></span>
                <span className="tl-cell">{d ? <Tag tone={d.tone}>{d.label}</Tag> : <span className="faint">Sin fecha</span>}</span>
                <span className="tl-cell r num">{t.checklist.length ? `${done}/${t.checklist.length}` : '—'}</span>
              </button>
            );
          })}
          {!visible.length && <p className="td-muted" style={{ padding: 16 }}>Ninguna tarea coincide con los filtros.</p>}
        </div>
      )}
      <Drawer open={!!open} onClose={() => go('tasks', null, flag ? { flag } : {})} label={open ? `Tarea: ${open.title}` : 'Tarea'} width={560}
        header={open && <div className="td-head">{projOf(open.projectId) ? <span className="tcard-proj"><span className="proj-dot" style={{ background: projOf(open.projectId)!.color }} aria-hidden="true" />{projOf(open.projectId)!.name}</span> : <span className="tcard-proj faint">Sin proyecto</span>}</div>}>
        {open && <TaskDetail key={open.id} t={open} projects={projects} update={update} reload={load} onDelete={() => remove(open)} />}
      </Drawer>
    </div>
  );
}

function Card({ t, p, name, onOpen, onAdvance }: { t: Task; p?: Project; name: (e: string) => string; onOpen: () => void; onAdvance: () => void }) {
  const { me } = useApp();
  const f = flagsOf(t, me.user.email), d = taskDue(t.dueDate, t.status === 'hecho');
  const people = [t.assigneeEmail, ...t.collaborators].map((e) => ({ key: e, name: name(e), color: colorFor(e) }));
  const done = t.checklist.filter((c) => c.done).length;
  return (
    <motion.div className="tcard-slot" layout initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={springFast}>
      <article className={Q('tcard', t.status === 'hecho' && 'is-done')}>
        <button type="button" className="tcard-open" data-task={t.id} onClick={onOpen}>
          {p && <span className="tcard-proj"><span className="proj-dot" style={{ background: p.color }} /><span className="ellipsis">{p.name}</span></span>}
          <span className="tcard-title">{t.title}</span>
          <span className="tcard-tags">
            {d && <Tag tone={d.tone}>{d.label}</Tag>}
            {t.priority === 'Alta' && t.status !== 'hecho' && <Tag tone="danger">Prioridad alta</Tag>}
            {f.noResp && <Tag tone="warn">Sin respuesta</Tag>}
            {f.stale && !f.noResp && t.status !== 'hecho' && <Tag tone="outline">Sin avance</Tag>}
          </span>
        </button>
        <div className="tcard-foot">
          <AvatarStack people={people} />
          <span className="grow" />
          {t.checklist.length > 0 && <span className="tcard-meta" title={`${done} de ${t.checklist.length} pasos`}><ListChecks size={14} aria-hidden="true" /><span className="num">{done}/{t.checklist.length}</span></span>}
          {t.threadId && <span className="tcard-meta" title="Creada desde un correo"><EnvelopeSimple size={14} aria-label="Creada desde un correo" role="img" /></span>}
          {t.comments.length > 0 && <span className="tcard-meta" title={`${t.comments.length} comentarios`}><ChatCircle size={14} aria-hidden="true" /><span className="num">{t.comments.length}</span></span>}
          {NEXT[t.status] && <button type="button" className="tcard-adv" aria-label={`Mover a ${tsLabel(NEXT[t.status])}`} data-tip={`Mover a ${tsLabel(NEXT[t.status])}`} onClick={onAdvance}>{NEXT[t.status] === 'hecho' ? <Check size={16} weight="bold" aria-hidden="true" /> : <ArrowRight size={15} weight="bold" aria-hidden="true" />}</button>}
        </div>
      </article>
    </motion.div>
  );
}

function Sec({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return <section className="td-sec"><div className="td-sec-head"><h3 className="td-sec-title">{title}</h3>{aside}</div>{children}</section>;
}

function TaskDetail({ t, projects, update, reload, onDelete }: { t: Task; projects: Project[]; update: (id: string, b: Record<string, unknown>, msg?: string) => Promise<void>; reload: () => void; onDelete: () => void }) {
  const { me, toast, go } = useApp();
  const [title, setTitle] = useState(t.title);
  const [inviting, setInviting] = useState(false);
  const [email, setEmail] = useState('');
  const [step, setStep] = useState('');
  const [comment, setComment] = useState('');
  const [mail, setMail] = useState<{ subject: string; messages: { id: string; from: { name: string }; date: string; html: string; text: string }[] } | null>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setTitle(t.title), [t.title]);
  useEffect(() => { const el = titleRef.current; if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; } }, [title]);
  const name = (e: string) => me.members.find((m) => m.email === e)?.name || e;
  const f = flagsOf(t, me.user.email);
  const done = t.checklist.filter((c) => c.done).length;
  const others = me.members.filter((m) => m.email !== t.assigneeEmail && !t.collaborators.includes(m.email));
  const isOwner = t.threadOwnerId === me.user.id;
  const assignee = t.assigneeEmail;

  const nudge = async () => { try { await api(`/api/tasks/${t.id}/nudge`, { body: {} }); toast(`Recordatorio enviado a ${firstName(name(assignee))}`, { tone: 'ok' }); reload(); } catch (e) { toast(errMsg(e), { tone: 'warn' }); } };
  const addComment = async () => {
    const text = comment.trim(); if (!text) return;
    try { const r = await api<{ mentioned: string[] }>(`/api/tasks/${t.id}/comments`, { body: { text } }); setComment(''); reload(); if (r.mentioned.length) toast(`Avisamos a ${r.mentioned.join(', ')}`, { tone: 'ok' }); }
    catch (e) { toast(errMsg(e), { tone: 'warn' }); }
  };
  const loadMail = async () => { try { setMail(await api(`/api/tasks/${t.id}/email`)); } catch (e) { toast(errMsg(e), { tone: 'warn' }); } };
  const mentions = me.members.filter((m) => m.email !== me.user.email).slice(0, 2).map((m) => '@' + firstName(m.name || m.email));

  return (
    <div className="td">
      <label className="sr-only" htmlFor="td-title">Título de la tarea</label>
      <textarea id="td-title" ref={titleRef} className="td-title" rows={1} value={title} onChange={(e) => setTitle(e.target.value)}
        onBlur={() => { const v = title.trim(); if (!v) return setTitle(t.title); if (v !== t.title) update(t.id, { title: v }, 'Título actualizado'); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />
      <div className="td-status"><Seg label="Estado" value={t.status} onChange={(s) => update(t.id, { status: s }, `Movida a ${tsLabel(s)}`)} options={TS} /></div>
      <AnimatePresence initial={false}>
        {f.noResp && (
          <motion.div className="td-alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={spring}>
            <div className="td-alert-in">
              <BellRinging size={18} weight="duotone" aria-hidden="true" />
              <span className="grow">{f.waitComment ? `${firstName(name(assignee))} no ha respondido tu comentario en más de un día.` : `${firstName(name(assignee))} no la ha empezado y lleva más de un día asignada.`}</span>
              {t.nudgedAt && Date.now() - new Date(t.nudgedAt).getTime() < 12 * 3_600_000 ? <span className="td-nudged"><Check size={14} weight="bold" aria-hidden="true" /> Recordatorio enviado</span> : <Btn variant="warn" size="sm" icon={BellRinging} onClick={nudge}>Recordar</Btn>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <Sec title="Responsable">
        <div className="td-people">
          {me.members.map((m) => <Chip key={m.email} pressed={assignee === m.email} onClick={() => assignee !== m.email && update(t.id, { assigneeEmail: m.email }, `Responsable: ${m.name || m.email}`)}><Avatar name={m.name || m.email} color={colorFor(m.email)} size={20} />{m.email === me.user.email ? 'Tú' : firstName(m.name || m.email)}</Chip>)}
          {!me.members.some((m) => m.email === assignee) && <Chip pressed><Avatar name={assignee} size={20} />{assignee}</Chip>}
        </div>
      </Sec>
      <Sec title="Colaboradores" aside={<Btn variant="ghost" size="sm" icon={inviting ? X : UserPlus} aria-expanded={inviting} onClick={() => setInviting((v) => !v)}>{inviting ? 'Cerrar' : 'Invitar'}</Btn>}>
        {t.collaborators.length ? (
          <ul className="td-collabs">
            <AnimatePresence initial={false}>
              {t.collaborators.map((e) => (
                <motion.li key={e} layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={springFast} className="td-collab">
                  <Avatar name={name(e)} color={colorFor(e)} size={24} /><span>{e === me.user.email ? 'Tú' : name(e)}</span>
                  {!me.members.some((m) => m.email === e) && <Tag tone="outline">Invitado</Tag>}
                  <button type="button" className="td-x" aria-label={`Quitar a ${name(e)}`} onClick={() => update(t.id, { removeCollaborators: [e] }, 'Colaborador quitado')}><X size={12} weight="bold" aria-hidden="true" /></button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        ) : <p className="td-muted">Nadie más trabaja en esta tarea todavía.</p>}
        <AnimatePresence initial={false}>
          {inviting && (
            <motion.div className="td-invite" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={spring}>
              <div className="td-invite-in">
                {others.length > 0 && <><p className="td-label">De tu equipo</p><div className="td-people">{others.map((m) => <Chip key={m.email} onClick={() => update(t.id, { addCollaborators: [m.email] }, `${m.name || m.email} se sumó a la tarea`)}><Plus size={13} weight="bold" aria-hidden="true" />{m.email === me.user.email ? 'Tú' : m.name || m.email}</Chip>)}</div></>}
                {me.user.role !== 'miembro' && (
                  <>
                    <p className="td-label">Alguien de fuera, por correo</p>
                    <form className="td-inline-form" onSubmit={(e) => { e.preventDefault(); if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { update(t.id, { addCollaborators: [email] }, `Invitamos a ${email}`); setEmail(''); } else toast('Escribe un correo válido', { tone: 'warn' }); }}>
                      <label className="sr-only" htmlFor="td-invite-email">Correo de la persona a invitar</label>
                      <input id="td-invite-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@empresa.cl" autoComplete="off" />
                      <Btn type="submit" icon={PaperPlaneTilt}>Invitar</Btn>
                    </form>
                    <p className="td-hint">Los invitados externos ven solo esta tarea, nunca tu bandeja.</p>
                  </>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </Sec>
      <div className="td-grid2">
        <Sec title="Fecha límite"><div className="td-people">{dueChoices().map(([l, v]) => <Chip key={l} pressed={(t.dueDate || null) === v} onClick={() => (t.dueDate || null) !== v && update(t.id, { dueDate: v }, `Fecha límite: ${l}`)}>{l}</Chip>)}{t.dueDate && !dueChoices().some(([, v]) => v === t.dueDate) && <Chip pressed>{dayLabel(t.dueDate)}</Chip>}</div></Sec>
        <Sec title="Prioridad"><Seg size="sm" label="Prioridad" value={t.priority || 'Media'} onChange={(p) => update(t.id, { priority: p }, `Prioridad ${p.toLowerCase()}`)} options={[['Alta', 'Alta'], ['Media', 'Media'], ['Baja', 'Baja']]} /></Sec>
      </div>
      <Sec title="Proyecto">
        <div className="td-people">
          <Chip pressed={!t.projectId} onClick={() => t.projectId && update(t.id, { projectId: null }, 'Sin proyecto')}>Sin proyecto</Chip>
          {projects.map((p) => <Chip key={p.id} pressed={t.projectId === p.id} dot={p.color} onClick={() => t.projectId !== p.id && update(t.id, { projectId: p.id }, `Proyecto: ${p.name}`)}>{p.name}</Chip>)}
        </div>
      </Sec>
      <Sec title="Pasos" aside={t.checklist.length > 0 && <span className="td-progress num">{done} de {t.checklist.length}</span>}>
        {t.checklist.length > 0 && <Meter value={done} max={t.checklist.length} color={done === t.checklist.length ? 'var(--ok)' : 'var(--accent)'} height={6} label={`${done} de ${t.checklist.length} pasos`} />}
        <ul className="td-checks">
          {t.checklist.map((c, n) => (
            <li key={c.t + n}>
              <div className="td-check">
                <button type="button" className={Q('td-check-btn', c.done && 'is-done')} aria-pressed={c.done} onClick={() => update(t.id, { checklist: t.checklist.map((x, j) => (j === n ? { ...x, done: !x.done } : x)) })}>
                  <span className="td-box" aria-hidden="true">{c.done && <Check size={12} weight="bold" />}</span><span className="td-check-text">{c.t}</span>
                </button>
                <button type="button" className="td-x" aria-label={`Quitar el paso: ${c.t}`} onClick={() => update(t.id, { checklist: t.checklist.filter((_, j) => j !== n) })}><X size={12} weight="bold" aria-hidden="true" /></button>
              </div>
            </li>
          ))}
        </ul>
        <form className="td-inline-form" onSubmit={(e) => { e.preventDefault(); if (step.trim()) { update(t.id, { checklist: [...t.checklist, { t: step.trim(), done: false }] }); setStep(''); } }}>
          <label className="sr-only" htmlFor="td-step">Nuevo paso</label>
          <input id="td-step" className="input" value={step} onChange={(e) => setStep(e.target.value)} placeholder="Agregar un paso" autoComplete="off" />
          <Btn type="submit" icon={Plus} disabled={!step.trim()}>Agregar</Btn>
        </form>
      </Sec>
      {t.threadId && (
        <Sec title="Correo de origen">
          <button type="button" className="td-mail" onClick={() => (isOwner ? go('inbox', t.threadId) : t.shareEmail ? loadMail() : undefined)}>
            <span className="td-mail-icon"><EnvelopeSimple size={18} aria-hidden="true" /></span>
            <span className="td-mail-text"><span className="td-mail-subject">{t.threadSubject}</span><span className="td-mail-from">{t.threadFrom}</span>{t.threadSummary && <span className="td-mail-sum">{t.threadSummary}</span>}</span>
            {(isOwner || t.shareEmail) && <CaretRight size={16} className="td-mail-go" aria-hidden="true" />}
          </button>
          {isOwner ? (
            <div className="td-switch-row">
              <span className="grow"><span className="td-switch-label">Compartir el correo original con los colaboradores</span><span className="td-hint">{t.shareEmail ? 'Ven el hilo completo, en solo lectura.' : 'Ven solo el asunto y el resumen.'}</span></span>
              <Switch checked={t.shareEmail} onChange={(v) => update(t.id, { shareEmail: v }, v ? 'Correo compartido con los colaboradores' : 'Ahora ven solo el resumen')} label="Compartir el correo original con los colaboradores" />
            </div>
          ) : !t.shareEmail && <p className="td-hint">Quien creó la tarea no compartió el correo original.</p>}
          {mail && <div className="card card-pad" style={{ marginTop: 10 }}>{mail.messages.map((m) => <div key={m.id} style={{ marginBottom: 14 }}><p className="td-comment-head"><strong>{m.from.name}</strong> <span>{whenLabel(m.date)}</span></p><EmailFrame html={m.html} text={m.text} /></div>)}</div>}
        </Sec>
      )}
      <Sec title="Comentarios" aside={t.comments.length > 0 && <span className="td-progress num">{t.comments.length}</span>}>
        {t.comments.length ? (
          <ul className="td-comments">
            {t.comments.map((c) => (
              <motion.li key={c.id} className="td-comment" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
                <Avatar name={name(c.authorEmail)} color={colorFor(c.authorEmail)} size={28} />
                <div className="td-comment-body"><p className="td-comment-head"><strong>{c.authorEmail === me.user.email ? 'Tú' : name(c.authorEmail)}</strong><span>{whenLabel(c.createdAt)}</span></p><p className="td-comment-text">{c.body}</p></div>
              </motion.li>
            ))}
          </ul>
        ) : <p className="td-muted">Sin comentarios todavía.</p>}
        <form className="td-comment-form" onSubmit={(e) => { e.preventDefault(); addComment(); }}>
          <label className="sr-only" htmlFor="td-comment">Escribe un comentario</label>
          <textarea id="td-comment" className="textarea" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); addComment(); } }} placeholder={`Escribe un comentario.${mentions.length ? ` Usa @ para avisar, por ejemplo ${mentions.join(' o ')}` : ''}`} />
          <Btn variant="primary" type="submit" disabled={!comment.trim()}>Comentar</Btn>
        </form>
      </Sec>
      <Sec title="Actividad">
        <ol className="td-activity">{t.activity.slice().reverse().map((a) => <li key={a.id}><span className="td-act-dot" aria-hidden="true" /><span className="td-act-text">{a.text}</span><span className="td-act-when">{whenLabel(a.createdAt)}</span></li>)}</ol>
        <p className="td-hint">{t.collaborators.length + 1} {plural(t.collaborators.length + 1, 'persona trabaja', 'personas trabajan')} en esta tarea. Cada cambio queda registrado.</p>
      </Sec>
      {(t.createdById === me.user.id || me.user.role === 'admin') && <div className="td-danger"><Btn variant="danger" size="sm" icon={Trash} onClick={() => { if (confirm('¿Eliminar esta tarea? No se puede deshacer.')) onDelete(); }}>Eliminar tarea</Btn><span className="td-hint">Se elimina para todos los que participan.</span></div>}
    </div>
  );
}
