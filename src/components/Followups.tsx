'use client';
import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { WarningCircle, CalendarCheck, CalendarBlank, PaperPlaneTilt, CaretRight, Check, ClockCountdown, Archive } from '@phosphor-icons/react';
import { useApp } from './App';
import { ago, api, dueOf, errMsg, quickTimes, rowTime, whenLabel } from './lib';
import { AiMark, Avatar, Btn, Empty, Seg, Skeleton, spring, Tag, type Icon } from './ui';

type Item = { id: string; accountId: string; state: string; subject: string; fromName: string; fromEmail: string; snippet: string; followUpAt: string | null; followUpNote: string | null; waitingSince: string | null; snoozeUntil: string | null; stateAt: string };
type F = 'todo' | 'vencido' | 'hoy' | 'proximo' | 'esperando' | 'pospuesto';

export default function Followups() {
  const { toast, go, setCounts, patchItem, accountOf, me } = useApp();
  const [items, setItems] = useState<Item[] | null>(null);
  const [f, setF] = useState<F>('todo');

  const load = useCallback(async () => {
    try {
      const r = await api<{ items: Item[] }>('/api/followups');
      setItems(r.items);
      setCounts({ followups: r.items.filter((x) => x.followUpAt && dueOf(x.followUpAt)!.group !== 'proximo').length });
    } catch (e) { toast(errMsg(e), { tone: 'warn' }); setItems([]); }
  }, [setCounts, toast]);
  useEffect(() => { load(); }, [load]);

  const post = async (it: Item, body: Record<string, unknown>, msg: string, optimistic: Partial<Item>) => {
    setItems((xs) => xs?.map((x) => (x.id === it.id ? { ...x, ...optimistic } : x)) || xs);
    try {
      await api(`/api/threads/${encodeURIComponent(it.id)}/state`, { body });
      patchItem(it.id, optimistic as never);
      toast(msg, { tone: 'ok', undo: () => { setItems((xs) => xs?.map((x) => (x.id === it.id ? it : x)) || xs); api(`/api/threads/${encodeURIComponent(it.id)}/state`, { body: { followUpAt: it.followUpAt, followUpNote: it.followUpNote } }).catch(() => null); } });
      load();
    } catch (e) { toast(errMsg(e), { tone: 'warn' }); load(); }
  };

  const all = items || [];
  const dated = all.filter((x) => x.followUpAt).sort((a, b) => a.followUpAt!.localeCompare(b.followUpAt!));
  const groups = {
    vencido: dated.filter((x) => dueOf(x.followUpAt)!.group === 'vencido'),
    hoy: dated.filter((x) => dueOf(x.followUpAt)!.group === 'hoy'),
    proximo: dated.filter((x) => dueOf(x.followUpAt)!.group === 'proximo'),
    esperando: all.filter((x) => !x.followUpAt && x.state === 'esperando').sort((a, b) => (a.waitingSince || a.stateAt).localeCompare(b.waitingSince || b.stateAt)),
    pospuesto: all.filter((x) => !x.followUpAt && (x.state === 'pospuesto' || x.state === 'apartado')),
  };
  const total = Object.values(groups).reduce((a, g) => a + g.length, 0);
  const SECS: [Exclude<F, 'todo'>, string, Icon, string][] = [
    ['vencido', 'Vencidos', WarningCircle, 'danger'], ['hoy', 'Hoy', CalendarCheck, 'warn'], ['proximo', 'Próximos', CalendarBlank, 'slate'],
    ['esperando', 'Esperando respuesta', PaperPlaneTilt, 'accent'], ['pospuesto', 'Pospuestos y apartados', ClockCountdown, 'teal'],
  ];

  return (
    <div className="page">
      <header className="page-head"><div><h1 className="page-title">Seguimientos</h1><p className="page-sub">Recordatorios con fecha y conversaciones enviadas que siguen sin respuesta. Lo vencido va primero.</p></div></header>
      <div className="fu-filter" data-fade="">
        <Seg label="Mostrar" value={f} onChange={setF} options={[['todo', 'Todo', total], ['vencido', 'Vencidos', groups.vencido.length], ['hoy', 'Hoy', groups.hoy.length], ['proximo', 'Próximos', groups.proximo.length], ['esperando', 'Esperando respuesta', groups.esperando.length]]} />
      </div>
      {!items ? <div className="card card-pad"><Skeleton lines={5} /></div> : !total ? (
        <div className="card"><Empty icon={ClockCountdown} title="Sin seguimientos" text="En un correo usa «Recordarme» o márcalo «Esperando respuesta» para verlo aquí." tone="slate" /></div>
      ) : (
        <div className="fu-grid">
          {SECS.filter(([k]) => (f === 'todo' || f === k) && groups[k].length).map(([k, label, I, tone]) => (
            <section key={k} className="card fu-sec" aria-label={label}>
              <h2 className="fu-sec-head"><span className={`fu-sec-icon tone-${tone}`}><I size={17} aria-hidden="true" /></span><span className="grow">{label}</span><span className="fu-sec-count num">{groups[k].length}</span></h2>
              <ul className="fu-list">
                <AnimatePresence initial={false}>
                  {groups[k].map((it) => {
                    const d = dueOf(it.followUpAt);
                    const a = accountOf(it.accountId);
                    return (
                      <motion.li key={it.id} data-fu={it.id} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={spring}>
                        <div className="fu-item">
                          <button type="button" className="fu-open" onClick={() => go('inbox', it.id)}>
                            <Avatar name={it.fromName} />
                            <span className="fu-text">
                              <span className="fu-label">{k === 'esperando' ? `Sin respuesta hace ${ago(it.waitingSince || it.stateAt)}` : k === 'pospuesto' ? it.subject : it.followUpNote || it.subject}</span>
                              <span className="fu-meta ellipsis">{it.fromName}, {it.subject}{a && me.accounts.length > 1 ? `  ·  ${a.label}` : ''}</span>
                            </span>
                            <span className="fu-due">
                              {d ? <Tag tone={d.tone}>{d.label}</Tag> : k === 'esperando' ? <Tag tone="outline">Enviado {rowTime(it.waitingSince || it.stateAt).toLowerCase()}</Tag>
                                : it.snoozeUntil ? <Tag tone="teal">Vuelve {whenLabel(it.snoozeUntil).toLowerCase()}</Tag> : <Tag tone="slate" icon={Archive}>Apartado</Tag>}
                            </span>
                            <CaretRight size={14} className="fu-chev" aria-hidden="true" />
                          </button>
                          {d ? <Btn size="sm" className="fu-act" icon={Check} onClick={() => post(it, { followUpAt: null, followUpNote: null }, 'Seguimiento resuelto', { followUpAt: null })}>Resuelto</Btn>
                            : k === 'esperando' ? <Btn size="sm" variant="tint" className="fu-act" onClick={() => { const q = quickTimes().find((x) => x.label === 'Mañana')!; post(it, { followUpAt: q.iso, followUpNote: `Insistir a ${it.fromName.split(' ')[0]}` }, 'Te recordaremos mañana a las 9:00', { followUpAt: q.iso }); }}><AiMark size={15} tone="current" /> Recordar</Btn>
                              : <Btn size="sm" className="fu-act" onClick={() => post(it, { state: 'pendiente' }, 'Devuelto a la bandeja', { state: 'pendiente' })}>A la bandeja</Btn>}
                        </div>
                      </motion.li>
                    );
                  })}
                </AnimatePresence>
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
