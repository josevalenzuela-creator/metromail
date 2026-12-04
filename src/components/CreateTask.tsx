'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { CheckSquareOffset, Kanban, Plus, Check, EnvelopeSimple } from '@phosphor-icons/react';
import { useApp } from './App';
import { api, colorFor, dueChoices, errMsg, firstName, plural, Q, type AiInsight, type Project, type Task } from './lib';
import { Avatar, Btn, Chip, Field, Modal, Seg, Switch, spring, springFast } from './ui';

export type TaskSeed = { threadId?: string; subject?: string; from?: string; ai?: AiInsight | null; mode?: 'tarea' | 'proyecto'; onCreated?: (t: Task[]) => void };

export default function CreateTask({ seed, onClose }: { seed: TaskSeed | null; onClose: () => void }) {
  return (
    <Modal open={!!seed} onClose={onClose} title={seed?.mode === 'proyecto' ? 'Crear proyecto' : seed?.threadId ? 'Crear tarea desde el correo' : 'Nueva tarea'} size="md" initialFocus="#cv-title"
      icon={seed?.mode === 'proyecto' ? <Kanban size={20} aria-hidden="true" /> : <CheckSquareOffset size={20} aria-hidden="true" />}
      footer={seed ? <span id="cv-foot" style={{ display: 'contents' }} /> : undefined}>
      {seed && <Body seed={seed} onClose={onClose} />}
    </Modal>
  );
}

function Body({ seed, onClose }: { seed: TaskSeed; onClose: () => void }) {
  const { me, toast, go } = useApp();
  const fromMail = !!seed.threadId;
  const reqs = seed.ai ? (seed.ai.requests.length ? seed.ai.requests : seed.ai.commitments) : [];
  const clean = (s?: string) => (s || '').replace(/^(re|rv|fw|fwd):\s*/i, '');
  const [mode, setMode] = useState<'tarea' | 'proyecto'>(seed.mode || 'tarea');
  const [title, setTitle] = useState(clean(seed.subject));
  const [projName, setProjName] = useState(clean(seed.subject).split(/[—:]/)[0].trim());
  const [items, setItems] = useState(reqs.map((r) => ({ text: r, on: true, ai: true })));
  const [draft, setDraft] = useState('');
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState('ninguno');
  const [newProj, setNewProj] = useState('');
  const [assignee, setAssignee] = useState(me.user.email);
  const [collabs, setCollabs] = useState<string[]>([]);
  const [due, setDue] = useState<string | null>(null);
  const [prio, setPrio] = useState(seed.ai?.priority?.startsWith('Alta') ? 'Alta' : seed.ai?.priority?.startsWith('Baja') ? 'Baja' : 'Media');
  const [share, setShare] = useState(false);
  const [gestion, setGestion] = useState(true);
  const [busy, setBusy] = useState(false);
  const [foot, setFoot] = useState<HTMLElement | null>(null);

  useEffect(() => { api<{ projects: Project[] }>('/api/projects').then((r) => setProjects(r.projects)).catch(() => api<{ projects: Project[] }>('/api/tasks').then((r) => setProjects(r.projects)).catch(() => null)); }, []);
  useEffect(() => { setFoot(document.getElementById('cv-foot')?.parentElement || null); }, []);

  const isProj = mode === 'proyecto';
  const nOn = items.filter((i) => i.on).length;
  const name = (e: string) => me.members.find((m) => m.email === e)?.name || e;
  const add = () => { const t = draft.trim(); if (t) { setItems((x) => [...x, { text: t, on: true, ai: false }]); setDraft(''); } };

  const create = async () => {
    const titles = isProj ? items.filter((i) => i.on).map((i) => i.text) : [title];
    if (isProj && !projName.trim()) { toast('Ponle nombre al proyecto', { tone: 'warn' }); return; }
    if (!titles.filter((x) => x.trim()).length) { toast(isProj ? 'Agrega al menos una tarea al proyecto' : 'Escribe un título', { tone: 'warn' }); return; }
    setBusy(true);
    try {
      const r = await api<{ tasks: Task[] }>('/api/tasks', { body: {
        titles, checklist: isProj ? [] : items.filter((i) => i.on).map((i) => i.text),
        projectId: !isProj && project !== 'ninguno' && project !== 'nuevo' ? project : null,
        newProjectName: isProj ? projName : project === 'nuevo' ? newProj : null,
        assigneeEmail: assignee, collaborators: collabs, dueDate: due, priority: prio,
        threadId: seed.threadId || null, threadSubject: seed.subject || null, threadFrom: seed.from || null, threadSummary: seed.ai?.summary || null,
        shareEmail: share, toGestion: fromMail && gestion, notify: true,
      } });
      const n = r.tasks.length;
      seed.onCreated?.(r.tasks);
      onClose();
      toast(isProj ? `Proyecto creado con ${n} ${plural(n, 'tarea', 'tareas')}` : 'Tarea creada', { tone: 'ok', action: { label: 'Ver', run: () => go('tasks', isProj ? null : r.tasks[0].id) } });
    } catch (e) { toast(errMsg(e), { tone: 'warn' }); }
    finally { setBusy(false); }
  };
  const keyCreate = (e: React.KeyboardEvent) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); create(); } };

  const footer = (
    <>
      <span className="cv-foot-note grow">{collabs.length || assignee !== me.user.email ? `Avisaremos por correo a ${collabs.length + (assignee !== me.user.email ? 1 : 0)} ${plural(collabs.length + (assignee !== me.user.email ? 1 : 0), 'persona', 'personas')}.` : ' '}</span>
      <Btn variant="ghost" onClick={onClose}>Cancelar</Btn>
      <Btn variant="primary" icon={Check} iconWeight="bold" onClick={create} disabled={busy}>{busy ? 'Creando…' : isProj ? `Crear proyecto con ${nOn} ${plural(nOn, 'tarea', 'tareas')}` : 'Crear tarea'}</Btn>
    </>
  );

  return (
    <div className="cv">
      {foot && <FootPortal el={foot}>{footer}</FootPortal>}
      {fromMail && (
        <div className="cv-mail">
          <span className="cv-mail-icon"><EnvelopeSimple size={18} aria-hidden="true" /></span>
          <span className="cv-mail-text"><span className="cv-mail-subject ellipsis">{seed.subject}</span><span className="cv-mail-from">{seed.from}</span></span>
          <Seg size="sm" label="Qué crear" value={mode} onChange={setMode} options={[['tarea', 'Una tarea'], ['proyecto', 'Un proyecto']]} />
        </div>
      )}
      <AnimatePresence mode="wait" initial={false}>
        {isProj ? (
          <motion.div key="p" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }} transition={springFast}>
            <Field label="Nombre del proyecto" htmlFor="cv-title"><input id="cv-title" className="input input-lg" value={projName} onChange={(e) => setProjName(e.target.value)} onKeyDown={keyCreate} placeholder="Ej.: Renovación de enlaces" autoComplete="off" /></Field>
          </motion.div>
        ) : (
          <motion.div key="t" className="cv-stack" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }} transition={springFast}>
            <Field label="Título de la tarea" htmlFor="cv-title"><input id="cv-title" className="input input-lg" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={keyCreate} placeholder="Qué hay que hacer" autoComplete="off" /></Field>
            <div className="cv-group" role="group" aria-label="Proyecto">
              <span className="field-label">Proyecto</span>
              <div className="cv-chips">
                <Chip pressed={project === 'ninguno'} onClick={() => setProject('ninguno')}>Ninguno</Chip>
                {projects.map((p) => <Chip key={p.id} pressed={project === p.id} dot={p.color} onClick={() => setProject(p.id)}>{p.name}</Chip>)}
                <Chip pressed={project === 'nuevo'} onClick={() => setProject('nuevo')}><Plus size={13} weight="bold" aria-hidden="true" /> Nuevo proyecto</Chip>
              </div>
              <AnimatePresence initial={false}>
                {project === 'nuevo' && (
                  <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={spring} style={{ overflow: 'hidden' }}>
                    <label className="sr-only" htmlFor="cv-newproj">Nombre del proyecto nuevo</label>
                    <input id="cv-newproj" className="input cv-newproj" value={newProj} onChange={(e) => setNewProj(e.target.value)} placeholder="Nombre del proyecto nuevo" autoComplete="off" />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="cv-group">
        <span className="field-label">{isProj ? 'Tareas del proyecto' : 'Pasos'}</span>
        {items.length > 0 && (
          <ul className="cv-items">
            {items.map((it, n) => (
              <li key={n}>
                <button type="button" className={Q('cv-item', it.on && 'is-on')} aria-pressed={it.on} onClick={() => setItems((x) => x.map((y, j) => (j === n ? { ...y, on: !y.on } : y)))}>
                  <span className="td-box" aria-hidden="true">{it.on && <Check size={12} weight="bold" />}</span>
                  <span className="cv-item-text">{it.text}</span>
                  {it.ai && <span className="cv-ai">Detectado por la IA</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="td-inline-form">
          <label className="sr-only" htmlFor="cv-item">{isProj ? 'Agregar una tarea' : 'Agregar un paso'}</label>
          <input id="cv-item" className="input" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} placeholder={isProj ? 'Agregar una tarea' : 'Agregar un paso'} autoComplete="off" />
          <Btn icon={Plus} onClick={add} disabled={!draft.trim()}>Agregar</Btn>
        </div>
      </div>
      <div className="cv-group" role="group" aria-label="Responsable">
        <span className="field-label">Responsable</span>
        <div className="cv-chips">
          {me.members.map((m) => (
            <Chip key={m.email} pressed={assignee === m.email} onClick={() => { setAssignee(m.email); setCollabs((c) => c.filter((x) => x !== m.email)); }}>
              <Avatar name={m.name || m.email} color={colorFor(m.email)} size={20} />{m.email === me.user.email ? 'Yo' : firstName(m.name || m.email)}
            </Chip>
          ))}
        </div>
      </div>
      {me.members.length > 1 && (
        <div className="cv-group" role="group" aria-label="Invitar a colaborar">
          <span className="field-label">Invitar a colaborar</span>
          <div className="cv-chips">
            {me.members.filter((m) => m.email !== assignee).map((m) => {
              const on = collabs.includes(m.email);
              return <Chip key={m.email} pressed={on} onClick={() => setCollabs((c) => (on ? c.filter((x) => x !== m.email) : [...c, m.email]))}>{on ? <Check size={13} weight="bold" aria-hidden="true" /> : <Plus size={13} weight="bold" aria-hidden="true" />}{m.email === me.user.email ? 'Yo' : firstName(name(m.email))}</Chip>;
            })}
          </div>
          <p className="field-hint">Reciben un aviso por correo y ven solo esta tarea, no tu bandeja. Aparecen aquí quienes ya entraron a MetroMail con su cuenta de {me.user.domain}.</p>
        </div>
      )}
      <div className="cv-row2">
        <div className="cv-group" role="group" aria-label="Fecha límite">
          <span className="field-label">Fecha límite</span>
          <div className="cv-chips">{dueChoices().map(([l, v]) => <Chip key={l} pressed={due === v} onClick={() => setDue(v)}>{l}</Chip>)}</div>
        </div>
        <div className="cv-group" role="group" aria-label="Prioridad">
          <span className="field-label">Prioridad</span>
          <Seg size="sm" label="Prioridad" value={prio} onChange={setPrio} options={[['Alta', 'Alta'], ['Media', 'Media'], ['Baja', 'Baja']]} />
        </div>
      </div>
      {fromMail && (
        <div className="cv-switches sw-list">
          <div className="sw-row"><div className="sw-text"><p className="sw-title">Compartir el correo original</p><p className="sw-desc">Si está apagado, los colaboradores ven solo el asunto y el resumen.</p></div><Switch checked={share} onChange={setShare} label="Compartir el correo original" /></div>
          <div className="sw-row"><div className="sw-text"><p className="sw-title">Pasar el correo a «En gestión»</p><p className="sw-desc">Queda en tu bandeja como trabajo en curso.</p></div><Switch checked={gestion} onChange={setGestion} label="Pasar a En gestión" /></div>
        </div>
      )}
    </div>
  );
}

function FootPortal({ el, children }: { el: HTMLElement; children: React.ReactNode }) { return createPortal(children, el); }
