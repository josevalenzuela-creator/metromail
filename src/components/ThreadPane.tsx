'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Clock, CheckSquareOffset, DotsThree, Check, CaretDown, FileText, PaperPlaneRight, Kanban, BellRinging, Archive, PushPin, SpeakerSlash,
  ArrowSquareOut, ArrowLeft, Prohibit, Image as ImageIcon, ArrowBendUpLeft, Users,
} from '@phosphor-icons/react';
import { useApp } from './App';
import { api, CAT_TONE, CAT_VAR, dueOf, errMsg, fmtBytes, isMac, Q, quickTimes, STATE_META, todayISO, whenLabel, zonedISO, addDaysISO, type AiInsight, type InboxItem, type State, type Task } from './lib';
import { AiMark, Avatar, Btn, Chip, EmailFrame, IconBtn, Kbd, MenuItem, MenuLabel, MenuSep, Popover, Seg, Skeleton, spring, Tag } from './ui';

type Msg = { id: string; from: { name: string; email: string }; to: { name: string; email: string }[]; cc: { name: string; email: string }[]; date: string; subject: string; html: string; text: string; mine: boolean; attachments: { filename: string; mimeType: string; size: number; attachmentId: string; messageId: string }[] };
type View = { id: string; subject: string; messages: Msg[]; accountId: string; accountEmail: string; state: { state: State; followUpAt: string | null; followUpNote: string | null; pinned: boolean; muted: boolean; noReply: boolean; snoozeUntil: string | null } | null; ai: AiInsight | null };
type SigFull = { id: string; name: string; preview: string };

let sigCache: SigFull[] | null = null;
async function loadSigs(): Promise<SigFull[]> { if (!sigCache) sigCache = (await api<{ signatures: SigFull[] }>('/api/signatures')).signatures; return sigCache; }
export function invalidateSigs() { sigCache = null; }

const TONES: [string, string][] = [['ejecutivo', 'Ejecutivo'], ['formal', 'Formal'], ['cercano', 'Cercano'], ['breve', 'Breve']];

export default function ThreadPane({ id, narrow }: { id: string; narrow: boolean }) {
  const { inbox, patchItem, toast, go, me, accountOf, createTask, refreshInbox } = useApp();
  const item = inbox.items?.find((i) => i.id === id);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState('');
  const [images, setImages] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const acct = accountOf(id.slice(0, id.lastIndexOf('_')));

  useEffect(() => {
    let alive = true;
    setView(null); setError('');
    api<View>(`/api/threads/${encodeURIComponent(id)}`).then((v) => {
      if (!alive) return;
      setView(v);
      const c: Record<string, boolean> = {};
      v.messages.forEach((m, i) => { if (i < v.messages.length - 2) c[m.id] = true; });
      setCollapsed(c);
    }).catch((e) => alive && setError(errMsg(e)));
    api<{ tasks: Task[] }>('/api/tasks').then((r) => alive && setTasks(r.tasks.filter((t) => t.threadId === id))).catch(() => null);
    return () => { alive = false; };
  }, [id]);

  const state: State = item?.state || view?.state?.state || 'pendiente';
  const followUpAt = item ? item.followUpAt : view?.state?.followUpAt || null;
  const followUpNote = item ? item.followUpNote : view?.state?.followUpNote || null;
  const pinned = item ? item.pinned : !!view?.state?.pinned;
  const muted = item ? item.muted : !!view?.state?.muted;
  const ai = item?.ai || view?.ai || null;
  const last = view?.messages[view.messages.length - 1];
  const other = view ? [...view.messages].reverse().find((m) => !m.mine) || view.messages[0] : null;

  const post = async (body: Record<string, unknown>) => api(`/api/threads/${encodeURIComponent(id)}/state`, { body });

  const setState = async (s: State, extra: Record<string, unknown> = {}, msg?: string) => {
    const prev = { state, snoozeUntil: item?.snoozeUntil || null };
    patchItem(id, { state: s, ...(extra.snoozeUntil ? { snoozeUntil: String(extra.snoozeUntil) } : {}) });
    try {
      await post({ state: s, ...extra });
      if (msg) toast(msg, { tone: 'ok', undo: () => { patchItem(id, prev); post({ state: prev.state === 'pospuesto' ? 'pendiente' : prev.state }).catch(() => null); } });
    } catch (e) { patchItem(id, prev); toast(errMsg(e), { tone: 'warn' }); }
  };

  const nextId = () => {
    const ids = Array.from(document.querySelectorAll<HTMLElement>('[data-thread-row]')).map((x) => x.dataset.threadRow!);
    const i = ids.indexOf(id);
    return i < 0 ? null : ids[i + 1] ?? ids[i - 1] ?? null;
  };
  const finish = () => { const n = nextId(); setState('finalizado', {}, 'Conversación finalizada'); go('inbox', narrow ? null : n); };
  const snooze = (iso: string, label: string) => { setSnoozeOpen(false); const n = nextId(); setState('pospuesto', { snoozeUntil: iso }, `Pospuesto hasta ${label.toLowerCase()}`); go('inbox', narrow ? null : n); };
  const patch = async (p: Partial<InboxItem>, body: Record<string, unknown>, msg?: string) => {
    patchItem(id, p);
    try { await post(body); if (msg) toast(msg, { tone: 'ok' }); } catch (e) { toast(errMsg(e), { tone: 'warn' }); refreshInbox({ quiet: true }); }
  };
  const setFollow = (iso: string | null, note?: string) => patch({ followUpAt: iso, followUpNote: note ?? followUpNote }, { followUpAt: iso, followUpNote: note ?? followUpNote }, iso ? `Te recordaremos ${whenLabel(iso).toLowerCase()}` : 'Seguimiento resuelto');

  // Atajos del hilo.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') || e.metaKey || e.ctrlKey || document.querySelector('.overlay-root')) return;
      if (e.key === 'e') { e.preventDefault(); finish(); }
      if (e.key === 'h') { e.preventDefault(); setSnoozeOpen(true); }
      if (e.key === 't') { e.preventDefault(); openTask(); }
      if (e.key === 'r') { e.preventDefault(); document.getElementById('reply-text')?.focus(); }
      if (e.key === 'Escape' && narrow) go('inbox');
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const openTask = (mode: 'tarea' | 'proyecto' = 'tarea') => createTask({ threadId: id, subject: view?.subject || item?.subject, from: other ? `${other.from.name} <${other.from.email}>` : item?.fromName, ai, mode, onCreated: (t) => setTasks((x) => [...t, ...x]) });

  const custom = useRef<HTMLInputElement>(null);
  const subject = view?.subject || item?.subject || '';
  const fu = dueOf(followUpAt);

  return (
    <section className="thread" aria-label="Detalle de la conversación">
      <div className="thread-toolbar" role="toolbar" aria-label="Acciones de la conversación">
        {narrow && <IconBtn icon={ArrowLeft} label="Volver" onClick={() => go('inbox')} />}
        <Seg size="sm" className="tb-status" label="Estado" value={(['pendiente', 'gestion', 'esperando'] as State[]).includes(state) ? state : ('' as State)}
          onChange={(s) => setState(s, {}, `Marcada como ${STATE_META[s].label.toLowerCase()}`)}
          options={[['pendiente', 'Pendiente'], ['gestion', 'En gestión'], ['esperando', 'Esperando']]} />
        <span className="tb-sep" aria-hidden="true" />
        <div className="pop-anchor">
          <IconBtn icon={Clock} label="Posponer" kbd="H" data-pop-trigger aria-expanded={snoozeOpen} aria-haspopup="menu" onClick={() => setSnoozeOpen((o) => !o)} />
          <Popover open={snoozeOpen} onClose={() => setSnoozeOpen(false)} width={250} label="Posponer">
            <MenuLabel>Posponer hasta</MenuLabel>
            {quickTimes().map((q) => <MenuItem key={q.label} onSelect={() => snooze(q.iso, q.label)} hint={q.hint}>{q.label}</MenuItem>)}
            <MenuSep />
            <div style={{ padding: '6px 8px 8px' }}>
              <label className="field-label" htmlFor="snooze-date">Otra fecha</label>
              <input ref={custom} id="snooze-date" type="date" className="input" min={addDaysISO(todayISO(), 1)} onChange={(e) => { if (e.target.value) snooze(zonedISO(e.target.value, 9), e.target.value.split('-').reverse().join('/')); }} />
            </div>
          </Popover>
        </div>
        <IconBtn icon={CheckSquareOffset} label="Crear tarea" kbd="T" onClick={() => openTask()} />
        <div className="pop-anchor">
          <IconBtn icon={DotsThree} label="Más acciones" data-pop-trigger aria-expanded={moreOpen} aria-haspopup="menu" onClick={() => setMoreOpen((o) => !o)} />
          <Popover open={moreOpen} onClose={() => setMoreOpen(false)} width={260} label="Más acciones">
            <MenuItem icon={Archive} onSelect={() => { setMoreOpen(false); const n = nextId(); setState('apartado', {}, 'Conversación apartada'); go('inbox', narrow ? null : n); }}>Apartar</MenuItem>
            <MenuItem icon={PushPin} onSelect={() => { setMoreOpen(false); patch({ pinned: !pinned }, { pinned: !pinned }, pinned ? 'Ya no está fijada' : 'Fijada arriba de la bandeja'); }}>{pinned ? 'Quitar de fijados' : 'Fijar arriba'}</MenuItem>
            <MenuItem icon={SpeakerSlash} onSelect={() => { setMoreOpen(false); patch({ muted: !muted }, { muted: !muted }, muted ? 'Notificaciones activadas' : 'Silenciada: las respuestas nuevas se archivan solas'); }}>{muted ? 'Dejar de silenciar' : 'Silenciar conversación'}</MenuItem>
            <MenuItem icon={Prohibit} onSelect={() => { setMoreOpen(false); post({ noReply: !view?.state?.noReply }).then(() => toast(view?.state?.noReply ? 'Vuelve a contar en tu SLA' : 'No cuenta en tu SLA de respuesta', { tone: 'ok' })).catch((e) => toast(errMsg(e), { tone: 'warn' })); }}>{view?.state?.noReply ? 'Requiere respuesta' : 'No requiere respuesta'}</MenuItem>
            <MenuItem icon={Kanban} onSelect={() => { setMoreOpen(false); openTask('proyecto'); }}>Crear proyecto</MenuItem>
            <MenuSep />
            <MenuItem icon={ArrowSquareOut} onSelect={() => { setMoreOpen(false); window.open(`https://mail.google.com/mail/u/${encodeURIComponent(acct?.email || '')}/#all/${id.slice(id.lastIndexOf('_') + 1)}`, '_blank', 'noopener'); }}>Abrir en Gmail</MenuItem>
          </Popover>
        </div>
        <span className="grow" />
        <Btn variant="dark" className="tb-finish" icon={Check} iconWeight="bold" kbd="E" onClick={finish}>{state === 'finalizado' ? 'Finalizada' : 'Finalizar'}</Btn>
      </div>
      <div className="thread-scroll">
        <motion.div className="thread-inner" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
          <header className="thread-head">
            <h1 className="thread-subject">{subject || (error ? 'No se pudo abrir' : '…')}</h1>
            <div className="thread-meta">
              {other && <span className="thread-from"><strong>{other.from.name}</strong> <span className="faint">&lt;{other.from.email}&gt;</span></span>}
              {acct && <span className="acct-tag"><span className="acct-dot" aria-hidden="true" style={{ background: acct.color }} />Recibido en {acct.email}</span>}
              <Tag tone={STATE_META[state].tone}>{STATE_META[state].label}</Tag>
              {item && <Tag tone={CAT_TONE[item.category]}>{item.category}</Tag>}
              {item?.vip && <Tag tone="gold">Prioritario</Tag>}
              {muted && <Tag tone="outline">Silenciada</Tag>}
            </div>
          </header>
          {error ? <div className="banner" role="alert"><div className="banner-in"><span className="grow">{error}</span><Btn size="sm" onClick={() => go('inbox', id)}>Reintentar</Btn></div></div> : (
            <div className="thread-grid">
              <div className="thread-main">
                {ai && <div className="thread-ai-top"><AiCompact ai={ai} /></div>}
                {!view ? <div className="card card-pad"><Skeleton lines={5} /></div> : (
                  <div className="msgs">
                    {view.messages.some((m) => /<img[^>]+src=["']https?:/i.test(m.html)) && !images && (
                      <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setImages(true)}><ImageIcon size={16} aria-hidden="true" /><span className="btn-label">Mostrar imágenes remotas</span></button>
                    )}
                    {view.messages.map((m) => (
                      <motion.article key={m.id} className={Q('msg', m.mine && 'is-mine', collapsed[m.id] && 'is-collapsed')} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
                        <header className="msg-head" onClick={() => setCollapsed((c) => ({ ...c, [m.id]: !c[m.id] }))} style={{ cursor: 'pointer' }}>
                          <Avatar name={m.from.name} color={m.mine ? 'var(--accent)' : item ? CAT_VAR[item.category] : undefined} />
                          <span className="msg-from">
                            <strong>{m.mine ? 'Tú' : m.from.name}</strong>
                            <span className="msg-to faint">{collapsed[m.id] ? (m.text || '').slice(0, 120) : `Para: ${m.to.map((t) => t.name || t.email).join(', ')}${m.cc.length ? `  ·  CC: ${m.cc.map((t) => t.name || t.email).join(', ')}` : ''}`}</span>
                          </span>
                          <span className="msg-when">{whenLabel(m.date)}</span>
                        </header>
                        {!collapsed[m.id] && (
                          <>
                            {m.html ? <EmailFrame html={m.html} allowImages={images} /> : <div className="msg-body">{m.text}</div>}
                            {m.attachments.length > 0 && (
                              <div className="msg-files">
                                {m.attachments.map((f) => (
                                  <a key={f.attachmentId} className="file-pill" href={`/api/threads/${encodeURIComponent(id)}/attachment?m=${f.messageId}&a=${encodeURIComponent(f.attachmentId)}&name=${encodeURIComponent(f.filename)}&type=${encodeURIComponent(f.mimeType)}`}>
                                    <FileText size={18} weight="duotone" aria-hidden="true" /><span className="ellipsis">{f.filename}</span><span className="faint num">{fmtBytes(f.size)}</span>
                                  </a>
                                ))}
                              </div>
                            )}
                          </>
                        )}
                      </motion.article>
                    ))}
                  </div>
                )}
                {view && last && <Reply view={view} threadKey={id} replyTo={other} onSent={(after) => { patchItem(id, { state: after, lastFromMe: true }); }} />}
              </div>
              <aside className="thread-aside" aria-label="Asistente de la conversación">
                <AiAside threadKey={id} ai={ai} onAi={(x) => patchItem(id, { ai: x })} onTask={() => openTask()} />
                <div className="card card-pad aside-card">
                  <h3 className="aside-title">Tareas de este correo</h3>
                  {tasks.length ? (
                    <ul className="linked">
                      {tasks.map((t) => (
                        <li key={t.id}>
                          <button type="button" className="linked-task" onClick={() => go('tasks', t.id)}>
                            <span className={Q('lt-check', t.status === 'hecho' && 'is-done')} aria-hidden="true">{t.status === 'hecho' && <Check size={11} weight="bold" />}</span>
                            <span className="lt-text"><span className="lt-title">{t.title}</span><span className="lt-meta">{({ hacer: 'Por hacer', curso: 'En curso', revision: 'En revisión', hecho: 'Hecha' } as Record<string, string>)[t.status]}, {t.assigneeEmail === me.user.email ? 'tú' : (me.members.find((x) => x.email === t.assigneeEmail)?.name || t.assigneeEmail).split(' ')[0]}{t.dueDate ? `, ${t.dueDate === todayISO() ? 'hoy' : t.dueDate.split('-').reverse().slice(0, 2).join('/')}` : ''}</span></span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="aside-text">Convierte el correo en trabajo para ti o tu equipo.</p>}
                  <div className="aside-actions">
                    <Btn size="sm" icon={CheckSquareOffset} onClick={() => openTask()}>Crear tarea</Btn>
                    <Btn size="sm" variant="ghost" icon={Kanban} onClick={() => openTask('proyecto')}>Crear proyecto</Btn>
                  </div>
                </div>
                <div className="card card-pad aside-card">
                  <h3 className="aside-title">Seguimiento</h3>
                  <AnimatePresence mode="wait" initial={false}>
                    {fu ? (
                      <motion.div key="has" className="fu-has" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring}>
                        <Tag tone={fu.tone === 'outline' ? 'slate' : fu.tone} icon={BellRinging}>{fu.label}</Tag>
                        <p className="aside-text strong">{followUpNote || `Retomar con ${other?.from.name || 'esta conversación'}`}</p>
                        <Btn size="sm" icon={Check} onClick={() => setFollow(null, '')}>Marcar resuelto</Btn>
                      </motion.div>
                    ) : (
                      <motion.div key="none" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring}>
                        <p className="aside-text">Recuérdame retomar esta conversación:</p>
                        <div className="fu-opts">
                          {quickTimes().map((q) => <Chip key={q.label} onClick={() => setFollow(q.iso)}>{q.label}{q.label === 'Mañana' || q.label === 'El lunes' ? `, ${q.hint}` : ''}</Chip>)}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </aside>
            </div>
          )}
        </motion.div>
      </div>
    </section>
  );
}

function AiCompact({ ai }: { ai: AiInsight }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="card ai-card ai-card-compact">
      <button type="button" className="ai-card-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <AiMark size={16} /><span className="grow ai-title">Resumen IA</span>
        <motion.span style={{ display: 'inline-grid' }} animate={{ rotate: open ? 180 : 0 }} transition={spring}><CaretDown size={14} weight="bold" aria-hidden="true" /></motion.span>
      </button>
      <p className={Q('ai-summary', !open && 'ai-summary-clamp')}>{ai.summary}</p>
      <AnimatePresence initial={false}>{open && <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring} style={{ overflow: 'hidden' }}><AiDetails ai={ai} /></motion.div>}</AnimatePresence>
    </div>
  );
}

function AiDetails({ ai }: { ai: AiInsight }) {
  return (
    <div className="ai-details">
      {ai.requests.length > 0 && <div><p className="ai-label">Lo que te piden</p><ul className="ai-list">{ai.requests.map((r, i) => <li key={i}><span className="ai-bullet" aria-hidden="true" />{r}</li>)}</ul></div>}
      {ai.commitments.length > 0 && <div><p className="ai-label">Compromisos</p><ul className="ai-list">{ai.commitments.map((r, i) => <li key={i}><span className="ai-bullet" aria-hidden="true" />{r}</li>)}</ul></div>}
      {ai.nextAction && <div><p className="ai-label">Siguiente paso</p><p className="ai-summary">{ai.nextAction}</p></div>}
    </div>
  );
}

function AiAside({ threadKey, ai, onAi, onTask }: { threadKey: string; ai: AiInsight | null; onAi: (a: AiInsight) => void; onTask: () => void }) {
  const { me, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try { const r = await api<{ ai: AiInsight }>(`/api/threads/${encodeURIComponent(threadKey)}/ai`, { body: {} }); onAi(r.ai); }
    catch (e) { toast(errMsg(e), { tone: 'warn' }); }
    finally { setBusy(false); }
  };
  if (!me.aiEnabled) return null;
  return (
    <div className="aside-ai">
      <div className="card ai-card">
        <div className="ai-card-head is-static">
          <AiMark size={16} thinking={busy} /><span className="grow ai-title">Resumen IA</span>
          {busy ? <span className="ai-status">Analizando el hilo</span> : ai && <span className="ai-prio">{ai.priority}</span>}
        </div>
        {busy ? <div className="ai-skeleton"><span className="skeleton" style={{ width: '92%' }} /><span className="skeleton" style={{ width: '80%' }} /><span className="skeleton" style={{ width: '64%' }} /></div>
          : ai ? <><p className="ai-summary">{ai.summary}</p><AiDetails ai={ai} />{(ai.requests.length > 0) && <div className="aside-actions"><Btn size="sm" variant="tint" icon={CheckSquareOffset} onClick={onTask}>Convertir en tareas</Btn></div>}</>
            : <><p className="aside-text">Resume el hilo, detecta lo que te piden y los compromisos asumidos.</p><div className="aside-actions"><Btn size="sm" variant="tint" onClick={run}><AiMark size={15} tone="current" /> Analizar con IA</Btn></div></>}
      </div>
    </div>
  );
}

function Reply({ view, threadKey, replyTo, onSent }: { view: View; threadKey: string; replyTo: Msg | null; onSent: (after: State) => void }) {
  const { me, toast, accountOf } = useApp();
  const acct = accountOf(view.accountId);
  const [text, setText] = useState('');
  const [tone, setTone] = useState('ejecutivo');
  const [all, setAll] = useState(false);
  const [sigs, setSigs] = useState<SigFull[]>([]);
  const [sigId, setSigId] = useState<string | null>(acct?.sigReplyId ?? null);
  const [sigOpen, setSigOpen] = useState(false);
  const [showSig, setShowSig] = useState(false);
  const [busy, setBusy] = useState<'' | 'ai' | 'send'>('');
  const [after, setAfter] = useState<State>('esperando');
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { loadSigs().then(setSigs).catch(() => null); }, []);
  useEffect(() => { const t = ta.current; if (t) { t.style.height = 'auto'; t.style.height = Math.min(480, Math.max(110, t.scrollHeight)) + 'px'; } }, [text]);

  const mine = (acct?.email || me.user.email).toLowerCase();
  const others = useMemo(() => {
    const last = view.messages[view.messages.length - 1];
    const set = new Map<string, string>();
    [last.from, ...last.to, ...last.cc].forEach((p) => { if (p.email && p.email.toLowerCase() !== mine) set.set(p.email.toLowerCase(), p.name ? `${p.name} <${p.email}>` : p.email); });
    return [...set.values()];
  }, [view, mine]);
  const to = replyTo && !replyTo.mine ? `${replyTo.from.name} <${replyTo.from.email}>` : (view.messages[view.messages.length - 1].to[0] ? `${view.messages[view.messages.length - 1].to[0].name} <${view.messages[view.messages.length - 1].to[0].email}>` : '');
  const toFinal = all ? others.join(', ') : to;
  const sig = sigs.find((s) => s.id === sigId);

  const draft = async () => {
    setBusy('ai');
    try { const r = await api<{ draft: string }>('/api/ai/draft', { body: { threadId: threadKey, tone, instructions: text } }); setText(r.draft); }
    catch (e) { toast(errMsg(e), { tone: 'warn' }); }
    finally { setBusy(''); }
  };
  const send = async () => {
    if (!text.trim()) { ta.current?.focus(); toast('Escribe tu respuesta primero', { tone: 'warn' }); return; }
    setBusy('send');
    try {
      await api('/api/send', { body: { to: toFinal, body: text, signatureId: sigId, threadId: threadKey, after } });
      setText(''); onSent(after);
      toast(`Respuesta enviada desde ${acct?.email || 'tu cuenta'}`, { tone: 'ok' });
    } catch (e) { toast(errMsg(e), { tone: 'warn' }); }
    finally { setBusy(''); }
  };

  return (
    <div className="reply">
      <div className="reply-top">
        <span className="reply-label">Responder desde</span>
        <span className="select-btn" style={{ cursor: 'default' }} title="Las respuestas salen de la cuenta que recibió el correo">
          <span className="acct-dot" aria-hidden="true" style={{ background: acct?.color }} /><span className="ellipsis">{acct?.email}</span>
        </span>
        {others.length > 1 && <Chip pressed={all} onClick={() => setAll((a) => !a)}><Users size={13} weight="bold" aria-hidden="true" /> A todos ({others.length})</Chip>}
        <span className="grow" />
        <Seg size="sm" label="Tono de la respuesta" value={tone} onChange={setTone} options={TONES} />
      </div>
      <p className="reply-note" style={{ padding: '6px 16px 0', margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}><ArrowBendUpLeft size={13} aria-hidden="true" /><span className="ellipsis">Para: {toFinal || '—'}</span></p>
      <label htmlFor="reply-text" className="sr-only">Texto de la respuesta</label>
      <textarea ref={ta} id="reply-text" className="reply-text" rows={4} value={text} onChange={(e) => setText(e.target.value)}
        placeholder={`Escribe tu respuesta a ${(replyTo && !replyTo.mine ? replyTo.from.name : 'la conversación').split(' ')[0]}${me.aiEnabled ? ' o genera un borrador con IA' : ''}`}
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); send(); } }} />
      <div className="reply-sig">
        <span className="reply-label">Firma</span>
        <div className="pop-anchor">
          <button type="button" className="select-btn select-btn-sm" data-pop-trigger aria-haspopup="menu" aria-expanded={sigOpen} onClick={() => setSigOpen((o) => !o)}>
            <span className="ellipsis">{sig?.name || 'Sin firma'}</span><CaretDown size={12} weight="bold" aria-hidden="true" />
          </button>
          <Popover open={sigOpen} onClose={() => setSigOpen(false)} side="top" width={240} label="Firma">
            <MenuItem role="menuitemradio" checked={!sigId} onSelect={() => { setSigId(null); setSigOpen(false); }}>Sin firma</MenuItem>
            {sigs.map((s) => <MenuItem key={s.id} role="menuitemradio" checked={s.id === sigId} onSelect={() => { setSigId(s.id); setSigOpen(false); }}>{s.name}</MenuItem>)}
          </Popover>
        </div>
        {sig && <button type="button" className="link-btn" aria-expanded={showSig} onClick={() => setShowSig((v) => !v)}>{showSig ? 'Ocultar firma' : 'Ver firma'}</button>}
        <span className="grow" />
        <span className="reply-label">Después</span>
        <Seg size="sm" label="Estado después de enviar" value={after} onChange={setAfter} options={[['esperando', 'Esperar respuesta'], ['finalizado', 'Finalizar']]} />
      </div>
      <AnimatePresence initial={false}>{showSig && sig && <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring} style={{ overflow: 'hidden', padding: '0 16px' }}><div className="reply-sig-box"><EmailFrame html={sig.preview} allowImages minHeight={40} /></div></motion.div>}</AnimatePresence>
      <div className="reply-actions">
        {me.aiEnabled && <Btn variant="tint" disabled={!!busy} onClick={draft}><AiMark size={17} tone="current" thinking={busy === 'ai'} /> {busy === 'ai' ? 'Redactando…' : text.trim() ? 'Mejorar con IA' : 'Borrador IA'}</Btn>}
        <span className="reply-note">{me.aiEnabled ? 'La IA sugiere; el envío siempre lo apruebas tú.' : ' '}</span>
        <Btn variant="primary" className="reply-send" icon={PaperPlaneRight} kbd={isMac() ? '⌘↵' : 'Ctrl↵'} disabled={!!busy} onClick={send}>{busy === 'send' ? 'Enviando…' : 'Aprobar y enviar'}</Btn>
      </div>
    </div>
  );
}

