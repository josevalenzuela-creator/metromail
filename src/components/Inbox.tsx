'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MagnifyingGlass, CalendarBlank, SortDescending, FunnelSimple, CaretDown, Star, Paperclip, PushPin, Tray, PaperPlaneTilt, Archive, ClockCountdown, CheckCircle, ArrowClockwise, X } from '@phosphor-icons/react';
import { useApp } from './App';
import { api, CAT_TONE, CAT_VAR, CATS, dueOf, errMsg, plural, Q, rowTime, weekOf, weekRange, type InboxItem } from './lib';
import { Avatar, Btn, Chip, DoneMark, Empty, IconBtn, Kbd, MenuItem, MenuLabel, Popover, Seg, SegIco, Skeleton, spring, Tag, type Icon } from './ui';
import ThreadPane from './ThreadPane';

type Filter = 'bandeja' | 'esperando' | 'apartado' | 'pospuesto' | 'finalizado';
const FILTERS: [Filter, string][] = [['bandeja', 'Bandeja'], ['esperando', 'Esperando'], ['apartado', 'Apartados'], ['pospuesto', 'Pospuestos'], ['finalizado', 'Finalizados']];
const EMPTY: Record<Filter, [string, string, Icon]> = {
  bandeja: ['Bandeja en cero', 'Todo está gestionado. Lo que espera respuesta sigue en Seguimientos.', Tray],
  esperando: ['Nada esperando', 'No hay conversaciones enviadas sin respuesta.', PaperPlaneTilt],
  apartado: ['Nada apartado', 'Usa Apartar para dejar a mano algo sin fecha.', Archive],
  pospuesto: ['Nada pospuesto', 'Lo pospuesto vuelve solo a la bandeja en su fecha.', ClockCountdown],
  finalizado: ['Sin finalizados', 'Lo que finalices queda aquí con su historial.', CheckCircle],
};
const inFilter = (i: InboxItem, f: Filter) => (f === 'bandeja' ? i.state === 'pendiente' || i.state === 'gestion' : i.state === f);

type Section = { key: string; title?: string; week?: { num: number; label: string; range: string; current: boolean }; items: InboxItem[]; collapsible?: boolean; bulk?: boolean };

export default function Inbox() {
  const { inbox, refreshInbox, loadMore, route, go, me, acct, accountOf, patchItem, toast } = useApp();
  const [filter, setFilter] = useState<Filter>('bandeja');
  const [cat, setCat] = useState('todas');
  const [catOpen, setCatOpen] = useState(false);
  const [groupBy, setGroupBy] = useState<'semana' | 'prioridad'>(me.settings.groupBy === 'prioridad' ? 'prioridad' : 'semana');
  const [query, setQuery] = useState(route.params.get('q') || '');
  const [search, setSearch] = useState<{ q: string; items: InboxItem[] | null } | null>(null);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [narrow, setNarrow] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const selected = route.id;

  useEffect(() => { const q = window.matchMedia('(max-width: 899px)'); const f = () => setNarrow(q.matches); f(); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);

  // Búsqueda en todo Gmail (desde la paleta o con Enter).
  const runSearch = async (q: string) => {
    if (!q.trim()) { setSearch(null); return; }
    setSearch({ q, items: null });
    try { const r = await api<{ items: InboxItem[] }>(`/api/inbox?acct=${encodeURIComponent(acct)}&q=${encodeURIComponent(q)}`); setSearch({ q, items: r.items }); }
    catch (e) { toast(errMsg(e), { tone: 'warn' }); setSearch(null); }
  };
  useEffect(() => { const q = route.params.get('q'); if (q) { setQuery(q); runSearch(q); } }, [route.params.get('q')]); // eslint-disable-line react-hooks/exhaustive-deps

  // Atajos de la lista.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') || e.metaKey || e.ctrlKey || document.querySelector('.overlay-root')) return;
      if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === 'j' || e.key === 'k' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const ids = Array.from(document.querySelectorAll<HTMLElement>('[data-thread-row]')).map((x) => x.dataset.threadRow!);
        if (!ids.length) return;
        const i = selected ? ids.indexOf(selected) : -1;
        const n = e.key === 'j' || e.key === 'ArrowDown' ? Math.min(ids.length - 1, i + 1) : Math.max(0, i - 1);
        e.preventDefault();
        go('inbox', ids[n]);
        document.querySelector(`[data-thread-row="${CSS.escape(ids[n])}"]`)?.scrollIntoView({ block: 'nearest' });
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [selected, go]);

  const base = search ? search.items : inbox.items;
  const nq = query.trim().toLowerCase();
  const visible = useMemo(() => (base || []).filter((i) => (search || inFilter(i, filter)) && (cat === 'todas' || i.category === cat)
    && (!nq || search || `${i.subject} ${i.fromName} ${i.fromEmail} ${i.snippet}`.toLowerCase().includes(nq))), [base, search, filter, cat, nq]);
  const counts = useMemo(() => Object.fromEntries(FILTERS.map(([f]) => [f, (inbox.items || []).filter((i) => inFilter(i, f)).length])), [inbox.items]);
  const catCounts = useMemo(() => Object.fromEntries(CATS.map((c) => [c, (inbox.items || []).filter((i) => inFilter(i, filter) && i.category === c).length])), [inbox.items, filter]);

  const sections: Section[] = useMemo(() => {
    const items = [...visible].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.date.localeCompare(a.date));
    if (search) return items.length ? [{ key: 'res', title: `Resultados en todo el correo`, items }] : [];
    if (groupBy === 'semana') {
      const by = new Map<string, InboxItem[]>();
      items.forEach((i) => { const k = weekOf(i.date).key; by.set(k, [...(by.get(k) || []), i]); });
      const cur = weekOf(new Date().toISOString());
      return [...by.keys()].sort().reverse().map((k) => {
        const w = weekOf(k + 'T12:00:00Z');
        const diff = Math.round((new Date(cur.monday).getTime() - new Date(w.monday).getTime()) / (7 * 86_400_000));
        const label = diff === 0 ? 'Esta semana' : diff === 1 ? 'Semana pasada' : `Hace ${diff} semanas`;
        return { key: 'w' + k, week: { num: w.num, label, range: weekRange(w.monday, w.sunday), current: diff === 0 }, items: by.get(k)!, collapsible: true };
      });
    }
    if (filter === 'bandeja' && cat === 'todas') {
      const news = (i: InboxItem) => i.category === 'Notificaciones' || i.category === 'Boletines';
      return [
        { key: 'pin', title: 'Fijados', items: items.filter((i) => i.pinned) },
        { key: 'vip', title: 'Prioritarios', items: items.filter((i) => !i.pinned && (i.vip || (i.followUpAt && dueOf(i.followUpAt)?.group !== 'proximo'))) },
        { key: 'people', title: 'Personas', items: items.filter((i) => !i.pinned && !i.vip && !(i.followUpAt && dueOf(i.followUpAt)?.group !== 'proximo') && !news(i)) },
        { key: 'Notificaciones', title: 'Notificaciones', items: items.filter((i) => !i.pinned && !i.vip && i.category === 'Notificaciones'), collapsible: true, bulk: true },
        { key: 'Boletines', title: 'Boletines', items: items.filter((i) => !i.pinned && !i.vip && i.category === 'Boletines'), collapsible: true, bulk: true },
      ].filter((s) => s.items.length);
    }
    const title = { bandeja: 'Activas', esperando: 'Esperando respuesta', apartado: 'Apartadas', pospuesto: 'Pospuestas', finalizado: 'Finalizadas' }[filter];
    return items.length ? [{ key: 'all', title, items }] : [];
  }, [visible, search, groupBy, filter, cat]);

  const setGroup = (g: 'semana' | 'prioridad') => { setGroupBy(g); api('/api/settings', { method: 'PUT', body: { groupBy: g } }).catch(() => null); };

  const finishAll = async (items: InboxItem[], title: string) => {
    items.forEach((i) => patchItem(i.id, { state: 'finalizado' }));
    toast(`${items.length} ${plural(items.length, 'conversación finalizada', 'conversaciones finalizadas')} en ${title}`, { tone: 'ok', undo: () => items.forEach((i) => { patchItem(i.id, { state: i.state }); api(`/api/threads/${encodeURIComponent(i.id)}/state`, { body: { state: i.state === 'pospuesto' ? 'pendiente' : i.state } }).catch(() => null); }) });
    for (const i of items) await api(`/api/threads/${encodeURIComponent(i.id)}/state`, { body: { state: 'finalizado' } }).catch(() => null);
  };

  const acctObj = acct !== 'todas' ? accountOf(acct) : undefined;
  const loading = !base;
  const thread = selected ? <ThreadPane key={selected} id={selected} narrow={narrow} /> : null;

  return (
    <div className="inbox">
      <header className="inbox-head">
        <div className="inbox-head-row">
          <div className="inbox-title-wrap">
            <h1 className="inbox-title">{acctObj ? <><span className="acct-dot" style={{ background: acctObj.color, width: 10, height: 10, display: 'inline-block', marginRight: 10, verticalAlign: 'middle' }} aria-hidden="true" />{acctObj.label}</> : 'Smart Inbox'}</h1>
          </div>
          <label className="search">
            <MagnifyingGlass size={17} aria-hidden="true" />
            <span className="sr-only">Buscar en el Smart Inbox</span>
            <input ref={searchRef} id="inbox-search" placeholder="Buscar remitente, asunto o contenido" autoComplete="off" type="search" value={query}
              onChange={(e) => { setQuery(e.target.value); if (!e.target.value) setSearch(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') runSearch(query); if (e.key === 'Escape') { setQuery(''); setSearch(null); (e.target as HTMLInputElement).blur(); } }} />
            {query ? <button type="button" className="search-clear" aria-label="Limpiar búsqueda" onClick={() => { setQuery(''); setSearch(null); go('inbox', selected); }}><X size={14} weight="bold" aria-hidden="true" /></button> : <Kbd>/</Kbd>}
          </label>
          <Seg size="sm" label="Agrupar conversaciones" value={groupBy} onChange={setGroup} options={[['semana', <SegIco key="s" icon={CalendarBlank}>Por semana</SegIco>], ['prioridad', <SegIco key="p" icon={SortDescending}>Por prioridad</SegIco>]]} />
          <IconBtn icon={ArrowClockwise} label="Actualizar" onClick={() => refreshInbox()} className={inbox.loading ? 'is-spinning' : undefined} />
        </div>
        <div className="inbox-filters">
          <div className="filter-scroll" data-fade="">
            <Seg label="Estado de gestión" value={filter} onChange={(f) => { setFilter(f); setSearch(null); }} options={FILTERS.map(([f, l]) => [f, l, counts[f]])} />
          </div>
          <span className="filters-sep" aria-hidden="true" />
          <div className="pop-anchor cat-menu">
            <button type="button" className={Q('chip cat-trigger', cat !== 'todas' && 'is-on')} data-pop-trigger aria-haspopup="menu" aria-expanded={catOpen} onClick={() => setCatOpen((o) => !o)}>
              <FunnelSimple size={14} aria-hidden="true" />
              <span className="chip-label">{cat === 'todas' ? 'Todas las categorías' : cat}</span>
              <span className="chip-count num">{cat === 'todas' ? counts[filter] : catCounts[cat]}</span>
              <CaretDown size={12} className="cat-caret" aria-hidden="true" />
            </button>
            <Popover open={catOpen} onClose={() => setCatOpen(false)} width={240} label="Categorías">
              <MenuLabel>Categoría</MenuLabel>
              <MenuItem role="menuitemradio" checked={cat === 'todas'} onSelect={() => { setCat('todas'); setCatOpen(false); }} hint={counts[filter]}>Todas las categorías</MenuItem>
              {CATS.map((c) => (
                <MenuItem key={c} role="menuitemradio" checked={cat === c} onSelect={() => { setCat(c); setCatOpen(false); }} hint={catCounts[c]}>
                  <span className="menu-cat"><span className="cat-swatch" style={{ background: CAT_VAR[c] }} />{c}</span>
                </MenuItem>
              ))}
            </Popover>
          </div>
        </div>
        {inbox.errors.length > 0 && (
          <div className="banner" role="alert" style={{ marginTop: 10 }}>
            <div className="banner-in">
              <span className="grow">No pudimos leer {inbox.errors.map((e) => e.email).join(', ')}: {inbox.errors[0].message}</span>
              <Btn size="sm" variant="secondary" onClick={() => go('settings', 'cuentas')}>Revisar cuentas</Btn>
            </div>
          </div>
        )}
      </header>
      <div className="inbox-body">
        <section className="tlist" aria-label="Conversaciones">
          {loading ? <div style={{ padding: 20 }}><Skeleton lines={6} /></div> : !sections.length ? (
            search ? <Empty icon={MagnifyingGlass} title="Sin resultados" text={`No encontramos «${search.q}» en ${acctObj ? acctObj.label : 'tus cuentas'}.`} tone="slate" />
              : filter === 'bandeja' && cat === 'todas' && !nq ? <div className="empty inbox-zero"><DoneMark /><p className="empty-title">{EMPTY.bandeja[0]}</p><p className="empty-text">{EMPTY.bandeja[1]}</p></div>
                : <Empty icon={EMPTY[filter][2]} title={cat === 'todas' ? EMPTY[filter][0] : `Nada en ${cat}`} text={nq ? <>Nada coincide en esta vista. <button type="button" className="link-btn" onClick={() => runSearch(query)}>Buscar en todo el correo</button></> : EMPTY[filter][1]} tone="slate" />
          ) : sections.map((s) => {
            const open = !(s.collapsible && closed[s.key] === true) && !(s.bulk && closed[s.key] !== false);
            return (
              <div key={s.key} className="tsec">
                {s.week ? (
                  <div className="tsec-week">
                    <span className={Q('week-num num', s.week.current && 'is-current')} aria-hidden="true">{s.week.num}</span>
                    <span className="grow"><span className="week-label">{s.week.label}</span><span className="week-meta">Semana {s.week.num}, {s.week.range}. {s.items.length} {plural(s.items.length, 'conversación', 'conversaciones')}</span></span>
                    <SecToggle open={open} onClick={() => setClosed((c) => ({ ...c, [s.key]: open }))} />
                  </div>
                ) : (
                  <div className="tsec-head">
                    <span className="grow">{s.title} <span className="faint num">{s.items.length}</span></span>
                    {s.bulk && filter === 'bandeja' && <button type="button" className="link-btn link-ok" onClick={() => finishAll(s.items, s.title!)}>Finalizar todas</button>}
                    {s.collapsible && <SecToggle open={open} onClick={() => setClosed((c) => ({ ...c, [s.key]: open }))} />}
                  </div>
                )}
                <AnimatePresence initial={false}>
                  {open && (
                    <motion.ul className="trows" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring}>
                      {s.items.map((i) => <Row key={i.id} item={i} selected={i.id === selected} onOpen={() => { go('inbox', i.id); if (i.unread) patchItem(i.id, { unread: false }); }} />)}
                    </motion.ul>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
          {!loading && !search && inbox.more && <LoadMore busy={!!inbox.loadingMore} onMore={loadMore} />}
        </section>
        {narrow ? thread && <div className="thread-sheet">{thread}</div> : thread || (
          <section className="thread thread-empty" aria-label="Detalle de la conversación">
            <Empty icon={Tray} title="Elige una conversación" text="Su resumen, las tareas y los seguimientos aparecen aquí." tone="slate">
              <p className="hint-keys"><Kbd>J</Kbd><Kbd>K</Kbd> para moverte, <Kbd>E</Kbd> para finalizar, <Kbd>/</Kbd> para buscar</p>
            </Empty>
          </section>
        )}
      </div>
    </div>
  );
}

function SecToggle({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button type="button" className="sec-toggle" aria-expanded={open} onClick={onClick}>
      {open ? 'Ocultar' : 'Mostrar'}
      <motion.span style={{ display: 'inline-grid' }} animate={{ rotate: open ? 0 : -90 }} transition={spring}><CaretDown size={13} weight="bold" aria-hidden="true" /></motion.span>
    </button>
  );
}

function Row({ item: i, selected, onOpen }: { item: InboxItem; selected: boolean; onOpen: () => void }) {
  const { accountOf, me } = useApp();
  const a = accountOf(i.accountId);
  const fu = dueOf(i.followUpAt);
  const snooze = i.state === 'pospuesto' && i.snoozeUntil ? dueOf(i.snoozeUntil) : null;
  return (
    <li className="trow-wrap">
      <div className="trow-drag">
        <button type="button" className={Q('trow', selected && 'is-selected', i.unread && 'is-unread')} data-thread-row={i.id} aria-current={selected ? 'true' : undefined} onClick={onOpen}>
          {selected && <motion.span layoutId="trow-sel" className="trow-sel" transition={{ type: 'spring', bounce: 0, duration: 0.24 }} />}
          <span className="trow-av">
            <Avatar name={i.fromName} color={CAT_VAR[i.category]} />
            {i.unread && <span className="unread-dot" aria-label="No leído" role="img" />}
          </span>
          <span className="trow-main">
            <span className="trow-line1">
              <span className="trow-name ellipsis">{i.lastFromMe && !i.toMe ? `Para: ${i.fromName}` : i.fromName}{i.messageCount > 1 && <span className="faint num" style={{ marginLeft: 6, fontWeight: 500 }}>{i.messageCount}</span>}</span>
              {i.vip && <Star size={14} weight="fill" className="ico-vip" aria-label="Prioritario" role="img" />}
              {i.pinned && <PushPin size={14} weight="fill" className="ico-pin" aria-label="Fijado" role="img" />}
              {i.hasFiles && <Paperclip size={13} className="ico-clip" aria-label="Con adjuntos" role="img" />}
              <span className="trow-time num">{rowTime(i.date)}</span>
            </span>
            <span className="trow-subject ellipsis">{i.subject}</span>
            <span className="trow-snippet ellipsis">{i.ai?.summary || i.snippet}</span>
            <span className="trow-tags">
              <Tag tone={CAT_TONE[i.category] || 'slate'}>{i.category}</Tag>
              {a && me.accounts.length > 1 && <span className="acct-tag"><span className="acct-dot" aria-hidden="true" style={{ background: a.color }} />{a.label}</span>}
              {i.state === 'gestion' && <Tag tone="violet">En gestión</Tag>}
              {i.state === 'esperando' && i.waitingSince && <Tag tone="warn">Esperando desde {rowTime(i.waitingSince).toLowerCase()}</Tag>}
              {snooze && <Tag tone="teal">Vuelve {snooze.label.toLowerCase()}</Tag>}
              {fu && <Tag tone={fu.tone}>{fu.label}</Tag>}
              {i.muted && <Tag tone="outline">Silenciado</Tag>}
            </span>
          </span>
        </button>
      </div>
    </li>
  );
}


/** Al llegar al final de la lista, trae correos más antiguos. */
function LoadMore({ busy, onMore }: { busy: boolean; onMore: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) onMore(); }, { rootMargin: '240px' });
    io.observe(el);
    return () => io.disconnect();
  }, [onMore]);
  return (
    <div ref={ref} className="tlist-more">
      <Btn size="sm" variant="ghost" onClick={onMore} disabled={busy}>{busy ? 'Cargando correos anteriores…' : 'Cargar correos anteriores'}</Btn>
    </div>
  );
}
