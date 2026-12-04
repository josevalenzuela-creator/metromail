'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  House, Tray, ClockCountdown, Kanban, ChartLineUp, GearSix, MagnifyingGlass, PencilSimpleLine, Plus, SidebarSimple,
  DotsThreeOutline, CheckCircle, Warning, Info, X, SignOut, Sun, Moon, Desktop, EnvelopeSimple, ArrowRight, CaretUpDown,
} from '@phosphor-icons/react';
import { api, errMsg, isMac, Q, type Account, type InboxItem, type Me } from './lib';
import { AiMark, Avatar, BrandMark, Count, IconBtn, Kbd, MenuItem, MenuLabel, MenuSep, Popover, spring, springFast, useIsMobile, Wordmark, type Icon } from './ui';
import Home from './Home';
import Inbox from './Inbox';
import Compose, { type ComposeSeed } from './Compose';
import Followups from './Followups';
import Tasks from './Tasks';
import Perf from './Perf';
import SettingsView from './Settings';
import CreateTask, { type TaskSeed } from './CreateTask';

export type View = 'home' | 'inbox' | 'followups' | 'tasks' | 'perf' | 'compose' | 'settings';
const SLUG: Record<View, string> = { home: 'inicio', inbox: 'inbox', followups: 'seguimientos', tasks: 'tareas', perf: 'equipo', compose: 'redactar', settings: 'configuracion' };
const FROM_SLUG = Object.fromEntries(Object.entries(SLUG).map(([k, v]) => [v, k])) as Record<string, View>;

export type Route = { view: View; id: string | null; params: URLSearchParams };
function parseHash(h: string): Route {
  const raw = (h || '').replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  return { view: FROM_SLUG[parts[0]] || 'home', id: parts[1] ? decodeURIComponent(parts[1]) : null, params: new URLSearchParams(qs || '') };
}

export type Toast = { id: number; text: string; tone?: 'ok' | 'warn' | 'neutral'; undo?: () => void; action?: { label: string; run: () => void } };
type Counts = { followups: number; tasks: number };

type Ctx = {
  me: Me; reloadMe: () => Promise<void>;
  route: Route; go: (v: View, id?: string | null, params?: Record<string, string>) => void;
  toast: (text: string, opts?: Omit<Toast, 'id' | 'text'>) => void;
  compose: (seed?: ComposeSeed) => void; composeSeed: ComposeSeed | undefined;
  createTask: (seed: TaskSeed) => void;
  inbox: { items: InboxItem[] | null; loading: boolean; errors: { accountId: string; email: string; message: string }[]; more?: boolean; loadingMore?: boolean };
  loadMore: () => Promise<void>;
  acct: string; setAcct: (a: string) => void;
  refreshInbox: (opts?: { quiet?: boolean }) => Promise<void>;
  patchItem: (id: string, p: Partial<InboxItem>) => void;
  counts: Counts; setCounts: (c: Partial<Counts>) => void;
  accountOf: (id: string) => Account | undefined;
};
const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => { const c = useContext(AppCtx); if (!c) throw new Error('Sin contexto'); return c; };

const NAV: [View, string, Icon][] = [
  ['home', 'Inicio', House], ['inbox', 'Smart Inbox', Tray], ['followups', 'Seguimientos', ClockCountdown],
  ['tasks', 'Tareas', Kanban], ['perf', 'Rendimiento del equipo', ChartLineUp], ['settings', 'Configuración', GearSix],
];
const MNAV: [View, string, Icon][] = [['home', 'Inicio', House], ['inbox', 'Inbox', Tray], ['followups', 'Seguimientos', ClockCountdown], ['tasks', 'Tareas', Kanban]];

function useMedia(q: string) {
  const [m, setM] = useState(false);
  useEffect(() => { const mq = window.matchMedia(q); const f = () => setM(mq.matches); f(); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); }, [q]);
  return m;
}
const PREFS = 'metromail.prefs.v1';
function readPrefs(): { theme?: string; collapsed?: boolean } { try { return JSON.parse(localStorage.getItem(PREFS) || '{}'); } catch { return {}; } }
function writePrefs(p: Record<string, unknown>) { try { localStorage.setItem(PREFS, JSON.stringify({ ...readPrefs(), ...p })); } catch { /* sin almacenamiento */ } }

export default function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [err, setErr] = useState('');
  const [route, setRoute] = useState<Route>({ view: 'home', id: null, params: new URLSearchParams() });
  const [toastState, setToast] = useState<Toast | null>(null);
  const [composeSeed, setComposeSeed] = useState<ComposeSeed | undefined>();
  const [taskSeed, setTaskSeed] = useState<TaskSeed | null>(null);
  const [inbox, setInbox] = useState<Ctx['inbox']>({ items: null, loading: false, errors: [] });
  const [acct, setAcctState] = useState('todas');
  const [counts, setCountsState] = useState<Counts>({ followups: 0, tasks: 0 });
  const [palette, setPalette] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [theme, setThemeState] = useState('system');
  const mobile = useIsMobile();
  const rail = useMedia('(max-width: 1099px)');
  const prefersDark = useMedia('(prefers-color-scheme: dark)');
  const mainRef = useRef<HTMLElement>(null);
  const loadSeq = useRef(0);

  const reloadMe = useCallback(async () => { setMe(await api<Me>('/api/me')); }, []);

  useEffect(() => {
    const p = readPrefs();
    setCollapsed(!!p.collapsed); setThemeState(p.theme || 'system');
    const on = () => setRoute(parseHash(window.location.hash));
    on();
    window.addEventListener('hashchange', on);
    reloadMe().catch((e) => setErr(errMsg(e)));
    return () => window.removeEventListener('hashchange', on);
  }, [reloadMe]);

  useEffect(() => {
    const t = theme === 'system' ? (prefersDark ? 'dark' : 'light') : theme;
    document.documentElement.dataset.theme = t;
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', t === 'dark' ? '#08080A' : '#F3F3F4'));
  }, [theme, prefersDark]);

  useEffect(() => { mainRef.current?.scrollTo({ top: 0 }); }, [route.view]);

  const go = useCallback((v: View, id?: string | null, params?: Record<string, string>) => {
    const qs = params && Object.keys(params).length ? '?' + new URLSearchParams(params) : '';
    const h = `#/${SLUG[v]}${id ? '/' + encodeURIComponent(id) : ''}${qs}`;
    if (window.location.hash !== h) window.location.hash = h; else setRoute(parseHash(h));
  }, []);

  const toastSeq = useRef(0);
  const toast = useCallback((text: string, opts: Omit<Toast, 'id' | 'text'> = {}) => { setToast({ id: ++toastSeq.current, text, ...opts }); }, []);

  const refreshInbox = useCallback(async (opts: { quiet?: boolean } = {}) => {
    const seq = ++loadSeq.current;
    if (!opts.quiet) setInbox((s) => ({ ...s, loading: true }));
    try {
      const r = await api<{ items: InboxItem[]; errors: Ctx['inbox']['errors']; more?: boolean }>(`/api/inbox?acct=${encodeURIComponent(acct)}`);
      if (seq === loadSeq.current) setInbox({ items: r.items, loading: false, errors: r.errors, more: !!r.more });
    } catch (e) {
      if (seq === loadSeq.current) { setInbox((s) => ({ ...s, loading: false, items: s.items || [] })); toast(errMsg(e), { tone: 'warn' }); }
    }
  }, [acct, toast]);

  // Correos más antiguos (la bandeja carga por páginas).
  const moreBusy = useRef(false);
  const loadMore = useCallback(async () => {
    if (moreBusy.current) return;
    moreBusy.current = true;
    const seq = loadSeq.current;
    setInbox((s) => ({ ...s, loadingMore: true }));
    try {
      const r = await api<{ items: InboxItem[]; errors: Ctx['inbox']['errors']; more?: boolean }>(`/api/inbox?acct=${encodeURIComponent(acct)}&more=1`);
      if (seq === loadSeq.current) setInbox((s) => {
        const seen = new Set(r.items.map((i) => i.id));
        const keep = (s.items || []).filter((i) => !seen.has(i.id));
        return { items: [...r.items, ...keep].sort((a, b) => b.date.localeCompare(a.date)), loading: false, loadingMore: false, errors: r.errors, more: !!r.more };
      });
    } catch (e) {
      setInbox((s) => ({ ...s, loadingMore: false })); toast(errMsg(e), { tone: 'warn' });
    } finally { moreBusy.current = false; }
  }, [acct, toast]);

  useEffect(() => { if (me) refreshInbox(); }, [me?.user.id, acct, refreshInbox]); // eslint-disable-line react-hooks/exhaustive-deps

  // Insignias: seguimientos para hoy o vencidos, y tareas con señales.
  useEffect(() => {
    if (!me) return;
    api<{ items: { followUpAt: string | null; state: string }[] }>('/api/followups').then((r) => {
      const end = new Date(); end.setHours(23, 59, 59, 999);
      setCountsState((c) => ({ ...c, followups: r.items.filter((f) => f.followUpAt && new Date(f.followUpAt) <= end && f.state !== 'finalizado').length }));
    }).catch(() => null);
  }, [me?.user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const patchItem = useCallback((id: string, p: Partial<InboxItem>) => {
    setInbox((s) => ({ ...s, items: s.items?.map((x) => (x.id === id ? { ...x, ...p } : x)) || s.items }));
  }, []);

  const setAcct = useCallback((a: string) => { setAcctState(a); setInbox((s) => ({ ...s, items: null })); }, []);
  const compose = useCallback((s?: ComposeSeed) => { setComposeSeed(s); go('compose'); }, [go]);
  const setCounts = useCallback((c: Partial<Counts>) => setCountsState((p) => ({ ...p, ...c })), []);
  const accountOf = useCallback((id: string) => me?.accounts.find((a) => a.id === id), [me]);

  // Atajos globales.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); return; }
      if (typing || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.overlay-root')) return;
      if (e.key === 'c') { e.preventDefault(); compose(); }
      if (e.key === 'g') { /* reservado */ }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [compose]);

  const ctx = useMemo<Ctx | null>(() => me ? { me, reloadMe, route, go, toast, compose, composeSeed, createTask: setTaskSeed, inbox, acct, setAcct, refreshInbox, loadMore, patchItem, counts, setCounts, accountOf } : null,
    [me, reloadMe, route, go, toast, compose, composeSeed, inbox, acct, setAcct, refreshInbox, loadMore, patchItem, counts, setCounts, accountOf]);

  if (err) return <Splash><p className="empty-title">No se pudo cargar MetroMail</p><p className="empty-text">{err}</p><a className="btn btn-primary" href="/api/auth/login"><span className="btn-label">Volver a entrar</span></a></Splash>;
  if (!ctx || !me) return <Splash><span className="skeleton" style={{ width: 160, height: 12 }} /></Splash>;

  const full = route.view === 'inbox';
  const setTheme = (t: string) => { setThemeState(t); writePrefs({ theme: t }); };
  const toggleCollapsed = () => { setCollapsed((c) => { writePrefs({ collapsed: !c }); return !c; }); };

  return (
    <AppCtx.Provider value={ctx}>
      <MotionConfig reducedMotion="user">
        <div className={Q('app', mobile && 'is-mobile', full && 'is-full')}>
          <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); mainRef.current?.focus(); }}>Saltar al contenido</a>
          {!mobile && <Sidebar rail={rail} collapsed={rail || collapsed} onToggle={rail ? undefined : toggleCollapsed} onPalette={() => setPalette(true)} theme={theme} setTheme={setTheme} />}
          <main ref={mainRef} className={Q('main', full && 'main-full')} id="main" tabIndex={-1}>
            {mobile && !(route.view === 'inbox' && route.id) && <MobileTop onPalette={() => setPalette(true)} theme={theme} setTheme={setTheme} />}
            <motion.div key={route.view} className={Q('view', `view-${route.view}`)} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', bounce: 0, duration: 0.42, opacity: { duration: 0.2 } }}>
              {route.view === 'home' && <Home />}
              {route.view === 'inbox' && <Inbox />}
              {route.view === 'compose' && <Compose seed={composeSeed} />}
              {route.view === 'followups' && <Followups />}
              {route.view === 'tasks' && <Tasks />}
              {route.view === 'perf' && <Perf />}
              {route.view === 'settings' && <SettingsView />}
            </motion.div>
          </main>
          {mobile && <MobileTabs />}
          {mobile && route.view !== 'compose' && route.view !== 'settings' && !(route.view === 'inbox' && route.id) && (
            <button type="button" className="fab" aria-label="Redactar" onClick={() => compose()}><PencilSimpleLine size={24} weight="bold" aria-hidden="true" /></button>
          )}
        </div>
        <CreateTask seed={taskSeed} onClose={() => setTaskSeed(null)} />
        <Palette open={palette} onClose={() => setPalette(false)} />
        <ToastRegion toast={toastState} onDismiss={() => setToast(null)} />
      </MotionConfig>
    </AppCtx.Provider>
  );
}

function Splash({ children }: { children: ReactNode }) {
  return <div className="app" style={{ alignItems: 'center', justifyContent: 'center' }}><div className="empty"><BrandMark size={44} />{children}</div></div>;
}

function useCounts() {
  const { inbox, counts, me } = useApp();
  const unifiedIds = new Set(me.accounts.filter((a) => a.unified).map((a) => a.id));
  const active = (inbox.items || []).filter((i) => (i.state === 'pendiente' || i.state === 'gestion'));
  return {
    inbox: active.filter((i) => unifiedIds.has(i.accountId)).length,
    byAccount: (id: string) => active.filter((i) => i.accountId === id).length,
    followups: counts.followups,
    tasks: counts.tasks,
  };
}

function badgeFor(v: View, c: ReturnType<typeof useCounts>) {
  if (v === 'inbox' && c.inbox) return <Count>{c.inbox}</Count>;
  if (v === 'followups' && c.followups) return <Count tone="danger">{c.followups}</Count>;
  if (v === 'tasks' && c.tasks) return <Count>{c.tasks}</Count>;
  return null;
}

function Sidebar({ rail, collapsed: u, onToggle, onPalette, theme, setTheme }: { rail: boolean; collapsed: boolean; onToggle?: () => void; onPalette: () => void; theme: string; setTheme: (t: string) => void }) {
  const { route, go, compose, me, acct, setAcct } = useApp();
  const c = useCounts();
  const mod = isMac() ? '⌘' : 'Ctrl ';
  const accounts = [{ id: 'todas', name: 'Todas las cuentas', color: null as string | null, count: c.inbox }, ...me.accounts.map((a) => ({ id: a.id, name: a.label, color: a.color, count: c.byAccount(a.id) }))];
  return (
    <nav className={Q('sidebar', u && 'is-collapsed')} aria-label="Navegación principal">
      <div className="sb-top">
        <div className="sb-brand">
          <BrandMark size={30} />
          {!u && <Wordmark />}
          {onToggle && <IconBtn icon={SidebarSimple} label={u ? 'Expandir la barra lateral' : 'Contraer la barra lateral'} size="sm" className="sb-collapse" tipSide={u ? 'right' : 'bottom'} onClick={onToggle} />}
        </div>
        <button type="button" className="sb-search" onClick={onPalette} aria-label="Buscar o ejecutar una acción" data-tip={u ? `Buscar  ${mod}K` : undefined} data-tip-side="right">
          <MagnifyingGlass size={17} aria-hidden="true" />
          {!u && <><span className="grow">Buscar</span><Kbd>{mod}K</Kbd></>}
        </button>
        <button type="button" className="sb-compose" onClick={() => compose()} data-tip={u ? 'Redactar  C' : undefined} data-tip-side="right" aria-label="Redactar">
          <PencilSimpleLine size={18} weight="bold" aria-hidden="true" />
          {!u && <><span className="grow">Redactar</span><Kbd className="kbd-on-accent">C</Kbd></>}
        </button>
      </div>
      <div className="sb-scroll">
        <ul className="sb-nav">
          {NAV.map(([v, label, I]) => {
            const on = route.view === v && (v !== 'inbox' || acct === 'todas');
            return (
              <li key={v}>
                <button type="button" className={Q('sb-item', on && 'is-on')} aria-current={on ? 'page' : undefined} data-tip={u ? label : undefined} data-tip-side="right"
                  onClick={() => { if (v === 'inbox') setAcct('todas'); go(v); }}>
                  {on && <motion.span layoutId="sb-active" className="sb-active" transition={springFast} />}
                  <I size={19} weight={on ? 'fill' : 'regular'} aria-hidden="true" className="sb-icon" />
                  {!u && <span className="sb-label">{label}</span>}
                  <span className={Q('sb-badge', u && 'is-dot')}>{badgeFor(v, c)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="sb-accounts">
          {!u && <p className="sb-caption">Cuentas</p>}
          <ul>
            {accounts.map((a) => {
              const on = route.view === 'inbox' && acct === a.id && a.id !== 'todas';
              return (
                <li key={a.id}>
                  <button type="button" className={Q('sb-acct', on && 'is-on')} aria-pressed={on} data-tip={u ? a.name : undefined} data-tip-side="right" onClick={() => { setAcct(a.id); go('inbox'); }}>
                    <span className={Q('acct-dot', !a.color && 'is-all')} style={a.color ? { background: a.color } : undefined} aria-hidden="true" />
                    {!u && <span className="grow ellipsis">{a.name}</span>}
                    {!u && <span className="sb-acct-count num">{a.count}</span>}
                  </button>
                </li>
              );
            })}
            <li>
              <a className="sb-acct sb-add" href="/api/auth/login?add=1" data-tip={u ? 'Agregar cuenta' : undefined} data-tip-side="right">
                <Plus size={14} weight="bold" aria-hidden="true" />{!u && <span>Agregar cuenta</span>}
              </a>
            </li>
          </ul>
        </div>
      </div>
      <UserMenu collapsed={u} theme={theme} setTheme={setTheme} rail={rail} />
    </nav>
  );
}

function UserMenu({ collapsed, theme, setTheme, mobile }: { collapsed?: boolean; theme: string; setTheme: (t: string) => void; rail?: boolean; mobile?: boolean }) {
  const { me, go } = useApp();
  const [open, setOpen] = useState(false);
  const name = me.user.name || me.user.email;
  const logout = async () => { const r = await api<{ redirect: string }>('/api/auth/logout', { body: {} }); window.location.href = r.redirect; };
  return (
    <div className={Q(!mobile && 'sb-user', 'pop-anchor')}>
      {mobile ? (
        <button type="button" className="avatar avatar-me m-avatar" aria-label="Más opciones" data-pop-trigger onClick={() => setOpen((o) => !o)} aria-expanded={open}>{name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</button>
      ) : (
        <button type="button" className="sb-user-btn" data-pop-trigger onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" aria-label={`Preferencias de ${name}`}>
          <span className="avatar avatar-me" aria-hidden="true">{name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
          {!collapsed && <span className="sb-user-text"><span className="sb-user-name">{name}</span><span className="sb-user-sub">{me.org?.name || me.user.domain}</span></span>}
          {!collapsed && <CaretUpDown size={20} weight="bold" aria-hidden="true" className="faint" />}
        </button>
      )}
      <Popover open={open} onClose={() => setOpen(false)} side={mobile ? 'bottom' : 'top'} align={mobile ? 'end' : 'start'} width={260} label="Preferencias">
        <MenuLabel>{me.user.email}</MenuLabel>
        <MenuItem icon={GearSix} onSelect={() => { setOpen(false); go('settings', 'cuentas'); }}>Cuentas y firmas</MenuItem>
        <MenuSep />
        <MenuLabel>Apariencia</MenuLabel>
        <MenuItem role="menuitemradio" checked={theme === 'system'} icon={Desktop} onSelect={() => setTheme('system')}>Como el sistema</MenuItem>
        <MenuItem role="menuitemradio" checked={theme === 'light'} icon={Sun} onSelect={() => setTheme('light')}>Claro</MenuItem>
        <MenuItem role="menuitemradio" checked={theme === 'dark'} icon={Moon} onSelect={() => setTheme('dark')}>Oscuro</MenuItem>
        <MenuSep />
        <MenuItem icon={SignOut} onSelect={logout}>Cerrar sesión</MenuItem>
      </Popover>
    </div>
  );
}

function MobileTop({ onPalette, theme, setTheme }: { onPalette: () => void; theme: string; setTheme: (t: string) => void }) {
  return (
    <header className="m-topbar">
      <BrandMark size={28} /><Wordmark /><span className="grow" />
      <IconBtn icon={MagnifyingGlass} label="Buscar" onClick={onPalette} />
      <UserMenu mobile theme={theme} setTheme={setTheme} />
    </header>
  );
}

function MobileTabs() {
  const { route, go, setAcct } = useApp();
  const c = useCounts();
  const [more, setMore] = useState(false);
  const isMore = ['perf', 'settings', 'compose'].includes(route.view);
  const badge: Partial<Record<View, number>> = { inbox: c.inbox, followups: c.followups, tasks: c.tasks };
  return (
    <nav className="m-tabbar" aria-label="Navegación principal">
      {MNAV.map(([v, label, I]) => {
        const on = route.view === v;
        return (
          <button key={v} type="button" className={Q('m-tab', on && 'is-on')} aria-current={on ? 'page' : undefined} onClick={() => { if (v === 'inbox') setAcct('todas'); go(v); }}>
            {on && <motion.span layoutId="m-tab-active" className="m-tab-pill" transition={springFast} />}
            <span className="m-tab-icon"><I size={22} weight={on ? 'fill' : 'regular'} aria-hidden="true" />{!!badge[v] && <Count tone={v === 'followups' ? 'danger' : undefined} className="m-tab-badge">{badge[v]}</Count>}</span>
            <span className="m-tab-label">{label}</span>
          </button>
        );
      })}
      <div className="pop-anchor" style={{ display: 'contents' }}>
        <button type="button" className={Q('m-tab', isMore && 'is-on')} data-pop-trigger onClick={() => setMore((m) => !m)} aria-expanded={more}>
          {isMore && <motion.span layoutId="m-tab-active" className="m-tab-pill" transition={springFast} />}
          <span className="m-tab-icon"><DotsThreeOutline size={22} weight={isMore ? 'fill' : 'regular'} aria-hidden="true" /></span>
          <span className="m-tab-label">Más</span>
        </button>
      </div>
      <AnimatePresence>
        {more && (
          <div className="overlay-root">
            <motion.div className="scrim" onClick={() => setMore(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
            <motion.section className="modal modal-sm" role="dialog" aria-label="Más" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={spring}>
              <header className="modal-head"><h2 className="modal-title">Más</h2><IconBtn icon={X} label="Cerrar" onClick={() => setMore(false)} /></header>
              <div className="modal-body">
                <ul className="more-list">
                  {([['perf', 'Rendimiento del equipo', ChartLineUp], ['settings', 'Configuración', GearSix], ['compose', 'Redactar', PencilSimpleLine]] as [View, string, Icon][]).map(([v, l, I]) => (
                    <li key={v}><button type="button" className="more-item" onClick={() => { setMore(false); go(v); }}><I size={20} aria-hidden="true" /><span className="grow">{l}</span><ArrowRight size={16} aria-hidden="true" /></button></li>
                  ))}
                </ul>
              </div>
            </motion.section>
          </div>
        )}
      </AnimatePresence>
    </nav>
  );
}

type PItem = { id: string; label: string; meta?: string; icon?: Icon; avatar?: { name: string }; run: () => void };
function Palette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { inbox, go, compose, setAcct, me } = useApp();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) { setQ(''); setSel(0); setTimeout(() => ref.current?.querySelector('input')?.focus(), 30); } }, [open]);
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const nq = norm(q.trim());
  const groups: { title: string; items: PItem[] }[] = [];
  const actions: PItem[] = ([
    { id: 'a-compose', label: 'Redactar un mensaje', icon: PencilSimpleLine, run: () => compose() },
    ...NAV.map(([v, l, I]) => ({ id: 'n-' + v, label: `Ir a ${l}`, icon: I, run: () => { if (v === 'inbox') setAcct('todas'); go(v); } })),
    { id: 'a-add', label: 'Agregar una cuenta de Google', icon: Plus, run: () => { window.location.href = '/api/auth/login?add=1'; } },
    ...me.accounts.map((a) => ({ id: 'acc-' + a.id, label: `Bandeja de ${a.label}`, meta: a.email, icon: Tray, run: () => { setAcct(a.id); go('inbox'); } })),
  ] as PItem[]).filter((a) => !nq || norm(a.label + ' ' + (a.meta || '')).includes(nq));
  const threads: PItem[] = nq ? (inbox.items || []).filter((t) => norm(`${t.subject} ${t.fromName} ${t.fromEmail} ${t.snippet}`).includes(nq)).slice(0, 8)
    .map((t) => ({ id: 't-' + t.id, label: t.subject, meta: `${t.fromName}  ·  ${t.snippet.slice(0, 60)}`, avatar: { name: t.fromName }, run: () => go('inbox', t.id) })) : [];
  if (threads.length) groups.push({ title: 'Conversaciones', items: threads });
  if (nq) groups.push({ title: 'En todo el correo', items: [{ id: 's-all', label: `Buscar «${q.trim()}» en Gmail`, icon: EnvelopeSimple, run: () => go('inbox', null, { q: q.trim() }) }] });
  if (actions.length) groups.push({ title: 'Acciones', items: actions.slice(0, nq ? 6 : 10) });
  const flat = groups.flatMap((g) => g.items);
  const run = (it?: PItem) => { if (!it) return; onClose(); it.run(); };
  let idx = -1;
  if (typeof document === 'undefined') return null;
  return (
    <AnimatePresence>
      {open && (
        <div className="overlay-root overlay-palette">
          <motion.div className="scrim scrim-light" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} />
          <motion.div ref={ref} role="dialog" aria-modal="true" aria-label="Buscar o ejecutar una acción" className="palette"
            onKeyDown={(e) => {
              if (e.key === 'Escape') { e.preventDefault(); onClose(); }
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(flat.length - 1, s + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
              if (e.key === 'Enter') { e.preventDefault(); run(flat[sel]); }
            }}
            initial={{ opacity: 0, scale: 0.97, y: -10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.12 } }} transition={springFast}>
            <div className="palette-input">
              <MagnifyingGlass size={19} aria-hidden="true" />
              <input value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} placeholder="Busca conversaciones, cuentas o acciones" aria-label="Buscar" aria-controls="palette-list" role="combobox" aria-expanded="true" aria-activedescendant={flat[sel] ? 'pi-' + flat[sel].id : undefined} autoComplete="off" spellCheck={false} />
              <Kbd>esc</Kbd>
            </div>
            <div className="palette-list" id="palette-list" role="listbox">
              {!flat.length && <p className="palette-empty">Sin resultados para «{q}».</p>}
              {groups.map((g) => (
                <div key={g.title} className="palette-group" role="group" aria-label={g.title}>
                  <p className="palette-group-title">{g.title}</p>
                  {g.items.map((it) => {
                    idx++;
                    const on = idx === sel, myIdx = idx;
                    const I = it.icon;
                    return (
                      <div key={it.id} id={'pi-' + it.id} role="option" aria-selected={on} className={Q('palette-item', on && 'is-on')} onMouseMove={() => setSel(myIdx)} onClick={() => run(it)}>
                        {on && <motion.span layoutId="palette-hl" className="palette-hl" transition={springFast} aria-hidden="true" />}
                        {it.avatar ? <Avatar name={it.avatar.name} size={26} /> : I && <span className="palette-icon"><I size={17} aria-hidden="true" /></span>}
                        <span className="palette-text"><span className="ellipsis">{it.label}</span>{it.meta && <span className="palette-meta ellipsis">{it.meta}</span>}</span>
                        {on && <Kbd className="palette-enter">↵</Kbd>}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="palette-foot">
              <span className="kbd-hint"><Kbd>↑</Kbd><Kbd>↓</Kbd> para moverte</span>
              <span className="kbd-hint"><Kbd>↵</Kbd> para abrir</span>
              <span className="grow" />
              <span className="palette-brand"><AiMark size={14} tone="current" /> MetroMail AI</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

function ToastRegion({ toast, onDismiss }: { toast: Toast | null; onDismiss: () => void }) {
  return (
    <div className="toast-region" aria-live="polite" aria-atomic="true">
      <AnimatePresence mode="popLayout">{toast && <ToastView key={toast.id} toast={toast} onDismiss={onDismiss} />}</AnimatePresence>
    </div>
  );
}
function ToastView({ toast: t, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const [paused, setPaused] = useState(false);
  const left = useRef(5200), started = useRef(0);
  useEffect(() => {
    if (paused) return;
    started.current = performance.now();
    const id = setTimeout(onDismiss, left.current);
    return () => { clearTimeout(id); left.current -= performance.now() - started.current; };
  }, [paused, onDismiss]);
  const I = t.tone === 'ok' ? CheckCircle : t.tone === 'warn' ? Warning : Info;
  return (
    <motion.div layout className={Q('toast', `toast-${t.tone || 'neutral'}`)} role="status" initial={{ opacity: 0, y: 18, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.98, transition: { duration: 0.16 } }} transition={spring}
      onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <I size={19} weight="fill" className="toast-icon" aria-hidden="true" />
      <span className="toast-text">{t.text}</span>
      {t.action && <button type="button" className="toast-btn" onClick={() => { onDismiss(); t.action!.run(); }}>{t.action.label}</button>}
      {t.undo && <button type="button" className="toast-btn toast-undo" onClick={() => { onDismiss(); t.undo!(); }}>Deshacer</button>}
      <button type="button" className="toast-close" aria-label="Cerrar aviso" onClick={onDismiss}><X size={14} weight="bold" aria-hidden="true" /></button>
      <span className={Q('toast-progress', paused && 'is-paused')} style={{ animationDuration: '5200ms' }} aria-hidden="true" />
    </motion.div>
  );
}
