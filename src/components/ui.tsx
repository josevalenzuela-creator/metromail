'use client';
import { forwardRef, useEffect, useId, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { X, type IconProps } from '@phosphor-icons/react';
import { Q, initials } from './lib';

export type Icon = ComponentType<IconProps>;

export const spring = { type: 'spring' as const, bounce: 0, duration: 0.38 };
export const springFast = { type: 'spring' as const, bounce: 0, duration: 0.24 };

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'tint' | 'dark' | 'danger' | 'warn' | 'ok';
  size?: 'sm' | 'lg'; icon?: Icon; iconRight?: Icon; kbd?: string; iconWeight?: IconProps['weight'];
};
export const Btn = forwardRef<HTMLButtonElement, BtnProps>(function Btn({ variant = 'secondary', size, icon: I, iconRight: R, children, className, kbd, iconWeight = 'regular', ...rest }, ref) {
  const s = size === 'sm' ? 16 : size === 'lg' ? 19 : 18;
  return (
    <button ref={ref} type="button" className={Q('btn', `btn-${variant}`, size && `btn-${size}`, !children && 'btn-icon-only', className)} {...rest}>
      {I && <I size={s} weight={iconWeight} aria-hidden="true" />}
      {children && <span className="btn-label">{children}</span>}
      {kbd && <kbd className="kbd kbd-inline" aria-hidden="true">{kbd}</kbd>}
      {R && <R size={s - 2} weight="bold" aria-hidden="true" />}
    </button>
  );
});

type IconBtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: Icon; label: string; kbd?: string; size?: 'sm' | 'md' | 'lg'; tipSide?: string; weight?: IconProps['weight']; active?: boolean };
export const IconBtn = forwardRef<HTMLButtonElement, IconBtnProps>(function IconBtn({ icon: I, label, kbd, size = 'md', className, tipSide = 'bottom', weight = 'regular', active, ...rest }, ref) {
  return (
    <button ref={ref} type="button" aria-label={label} data-tip={kbd ? `${label}  ${kbd}` : label} data-tip-side={tipSide} className={Q('icon-btn', `icon-btn-${size}`, active && 'is-active', className)} {...rest}>
      <I size={size === 'sm' ? 16 : size === 'lg' ? 22 : 19} weight={weight} aria-hidden="true" />
    </button>
  );
});

export function Kbd({ children, className }: { children: ReactNode; className?: string }) { return <kbd className={Q('kbd', className)}>{children}</kbd>; }

export function Tag({ tone = 'slate', children, className, icon: I, solid, title }: { tone?: string; children: ReactNode; className?: string; icon?: Icon; solid?: boolean; title?: string }) {
  return <span className={Q('tag', `tone-${tone}`, solid && 'tag-solid', className)} title={title}>{I && <I size={12} weight="bold" aria-hidden="true" />}{children}</span>;
}

export function Count({ children, tone, className }: { children: ReactNode; tone?: string; className?: string }) {
  return <span className={Q('count', tone && `count-${tone}`, className)}>{children}</span>;
}

export function Chip({ pressed, onClick, children, count, dot, className, ...rest }: { pressed?: boolean; onClick?: () => void; children: ReactNode; count?: number; dot?: string; className?: string; title?: string; disabled?: boolean }) {
  return (
    <button type="button" aria-pressed={!!pressed} className={Q('chip', pressed && 'is-on', className)} onClick={onClick} {...rest}>
      {dot && <span className="chip-dot" style={{ background: dot }} aria-hidden="true" />}
      <span className="chip-label">{children}</span>
      {count !== undefined && <span className="chip-count num">{count}</span>}
    </button>
  );
}

export function Avatar({ name = '', color, size = 36, ring, className, label }: { name?: string; color?: string; size?: number; ring?: boolean; className?: string; label?: string }) {
  const style: React.CSSProperties = { width: size, height: size, fontSize: Math.round(size * 0.36) };
  if (color) { style.background = `color-mix(in srgb, ${color} 15%, var(--surface))`; style.color = `color-mix(in srgb, ${color} 82%, var(--ink))`; }
  return <span className={Q('avatar', ring && 'avatar-ring', className)} style={style} aria-hidden={label ? undefined : 'true'} aria-label={label} title={label} role={label ? 'img' : undefined}>{initials(name)}</span>;
}

export function AvatarStack({ people, size = 26, max = 4 }: { people: { name: string; color: string; key: string }[]; size?: number; max?: number }) {
  return (
    <span className="avatar-stack">
      {people.slice(0, max).map((p) => <Avatar key={p.key} name={p.name} color={p.color} size={size} ring label={p.name} />)}
      {people.length > max && <span className="avatar-more">+{people.length - max}</span>}
    </span>
  );
}

export function Switch({ checked, onChange, label, disabled, fixed }: { checked: boolean; onChange?: (v: boolean) => void; label: string; disabled?: boolean; fixed?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={!!checked} aria-label={label} disabled={disabled} className={Q('switch', checked && 'is-on', fixed && 'is-fixed')} onClick={() => { if (!disabled && !fixed && onChange) onChange(!checked); }}>
      <motion.span className="switch-knob" layout transition={springFast} />
    </button>
  );
}

export function Seg<T extends string | number>({ value, onChange, options, size, label, className }: { value: T; onChange: (v: T) => void; options: [T, ReactNode, (number | string)?][]; size?: 'sm'; label: string; className?: string }) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const idx = options.findIndex(([v]) => v === value);
  return (
    <div ref={ref} role="radiogroup" aria-label={label} className={Q('seg', size && `seg-${size}`, className)}
      onKeyDown={(e) => {
        const step = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[e.key];
        if (!step) return;
        e.preventDefault();
        const n = (Math.max(0, idx) + step + options.length) % options.length;
        onChange(options[n][0]);
        ref.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[n]?.focus();
      }}>
      {options.map(([v, l, extra], i) => {
        const on = v === value;
        return (
          <button key={String(v)} type="button" role="radio" aria-checked={on} tabIndex={on || (idx < 0 && i === 0) ? 0 : -1} className={Q('seg-item', on && 'is-on')} onClick={() => { if (!on) onChange(v); }}>
            {on && <motion.span layoutId={'seg' + id} className="seg-thumb" transition={springFast} />}
            <span className="seg-label">{l}</span>
            {extra !== undefined && <span className="seg-extra num">{extra}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function SegIco({ icon: I, children }: { icon: Icon; children?: ReactNode }) {
  return <span className="seg-ico"><I size={14} aria-hidden="true" />{children && <span className="seg-ico-text">{children}</span>}</span>;
}

export function Field({ label, hint, error, children, className, htmlFor }: { label?: string; hint?: ReactNode; error?: string; children: ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={Q('field', className)}>
      {label && <label className="field-label" htmlFor={htmlFor}>{label}</label>}
      {children}
      {error ? <p className="field-error" role="alert">{error}</p> : hint ? <p className="field-hint">{hint}</p> : null}
    </div>
  );
}

export function Empty({ icon: I, title, text, children, tone = 'ok', compact }: { icon?: Icon; title: string; text?: ReactNode; children?: ReactNode; tone?: string; compact?: boolean }) {
  return (
    <div className={Q('empty', compact && 'empty-compact')}>
      {I && <span className={Q('empty-icon', `tone-${tone}`)}><I size={compact ? 22 : 28} weight="duotone" aria-hidden="true" /></span>}
      <p className="empty-title">{title}</p>
      {text && <p className="empty-text">{text}</p>}
      {children}
    </div>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return <div className="stack" aria-hidden="true">{Array.from({ length: lines }).map((_, i) => <span key={i} className="skeleton" style={{ height: 14, width: `${90 - i * 12}%` }} />)}</div>;
}

export function DoneMark({ size = 56 }: { size?: number }) {
  return (
    <svg className="done-mark" width={size} height={size} viewBox="0 0 56 56" aria-hidden="true">
      <motion.circle cx="28" cy="28" r="25" fill="none" strokeWidth="2.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }} />
      <motion.path d="M18 28.5 25 35.5 38.5 21" fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, delay: 0.45, ease: [0.22, 1, 0.36, 1] }} />
    </svg>
  );
}

/** Menú flotante anclado a un .pop-anchor. */
export function Popover({ open, onClose, children, side = 'bottom', align = 'start', className, width, label, role = 'menu' }: { open: boolean; onClose: () => void; children: ReactNode; side?: 'bottom' | 'top'; align?: 'start' | 'end'; className?: string; width?: number; label?: string; role?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const down = (e: PointerEvent) => { const t = e.target as HTMLElement; if (ref.current && !ref.current.contains(t) && !t.closest('[data-pop-trigger]')) close.current(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && ref.current) {
        const items = Array.from(ref.current.querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemradio"]'));
        if (!items.length) return;
        e.preventDefault();
        const i = items.indexOf(document.activeElement as HTMLElement);
        items[e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length].focus();
      }
    };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key, true);
    const t = setTimeout(() => ref.current?.querySelector<HTMLElement>('[role="menuitem"],[role="menuitemradio"]')?.focus({ preventScroll: true }), 20);
    return () => { clearTimeout(t); document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key, true); if (prev?.isConnected) prev.focus({ preventScroll: true }); };
  }, [open]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div ref={ref} role={role} aria-label={label} className={Q('popover', `pop-${side}`, `pop-${align}`, className)}
          style={{ width, transformOrigin: `${side === 'bottom' ? 'top' : 'bottom'} ${align === 'end' ? 'right' : 'left'}` }}
          initial={{ opacity: 0, scale: 0.96, y: side === 'bottom' ? -4 : 4 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.12 } }} transition={springFast}>
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function MenuItem({ icon: I, children, hint, onSelect, danger, checked, role = 'menuitem' }: { icon?: Icon; children: ReactNode; hint?: ReactNode; onSelect: () => void; danger?: boolean; checked?: boolean; role?: string }) {
  return (
    <button type="button" role={role} aria-checked={role === 'menuitemradio' ? !!checked : undefined} className={Q('menu-item', danger && 'is-danger', checked && 'is-checked')} onClick={onSelect}>
      {I && <I size={17} aria-hidden="true" />}
      <span className="grow">{children}</span>
      {hint && <span className="menu-hint">{hint}</span>}
    </button>
  );
}
export function MenuLabel({ children }: { children: ReactNode }) { return <p className="menu-label">{children}</p>; }
export function MenuSep() { return <div className="menu-sep" />; }

function useIsMobile() {
  const [m, setM] = useState(false);
  useEffect(() => { const q = window.matchMedia('(max-width: 759px)'); const f = () => setM(q.matches); f(); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);
  return m;
}
export { useIsMobile };

function useOverlay(open: boolean, onClose: () => void, ref: React.RefObject<HTMLElement | null>, initialFocus?: string) {
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close.current(); }
      if (e.key === 'Tab' && ref.current) {
        const f = Array.from(ref.current.querySelectorAll<HTMLElement>('button:not([disabled]),[href],input:not([disabled]),textarea:not([disabled]),select,[tabindex]:not([tabindex="-1"])')).filter((x) => x.offsetParent !== null);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener('keydown', key);
    const t = setTimeout(() => {
      const el = (initialFocus && ref.current?.querySelector<HTMLElement>(initialFocus)) || ref.current?.querySelector<HTMLElement>('input,textarea,button:not(.icon-btn)') || ref.current;
      el?.focus({ preventScroll: true });
    }, 60);
    const main = document.querySelector('.app');
    main?.setAttribute('inert', '');
    return () => { clearTimeout(t); document.removeEventListener('keydown', key); main?.removeAttribute('inert'); if (prev?.isConnected) prev.focus({ preventScroll: true }); };
  }, [open, initialFocus, ref]);
}

export function Modal({ open, onClose, title, children, footer, size = 'md', className, icon, initialFocus }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg'; className?: string; icon?: ReactNode; initialFocus?: string }) {
  const ref = useRef<HTMLElement>(null);
  const mobile = useIsMobile();
  useOverlay(open, onClose, ref, initialFocus);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="overlay-root">
          <motion.div className="scrim" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
          <motion.section ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={Q('modal', `modal-${size}`, className)}
            initial={mobile ? { y: '100%' } : { opacity: 0, scale: 0.965, y: 12 }} animate={mobile ? { y: 0 } : { opacity: 1, scale: 1, y: 0 }}
            exit={mobile ? { y: '100%', transition: { duration: 0.22 } } : { opacity: 0, scale: 0.98, y: 6, transition: { duration: 0.14 } }} transition={spring}>
            <header className="modal-head">{icon}<h2 className="modal-title">{title}</h2><IconBtn icon={X} label="Cerrar" onClick={onClose} tipSide="left" /></header>
            <div className="modal-body">{children}</div>
            {footer && <footer className="modal-foot">{footer}</footer>}
          </motion.section>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function Drawer({ open, onClose, label, header, children, width = 560, className }: { open: boolean; onClose: () => void; label: string; header?: ReactNode; children: ReactNode; width?: number; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  const mobile = useIsMobile();
  useOverlay(open, onClose, ref);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="overlay-root overlay-drawer">
          <motion.div className="scrim" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }} />
          <motion.aside ref={ref} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} className={Q('drawer', className)} style={mobile ? undefined : { width }}
            initial={mobile ? { y: '100%' } : { x: '100%' }} animate={mobile ? { y: 0 } : { x: 0 }}
            exit={mobile ? { y: '100%', transition: { duration: 0.24 } } : { x: '100%', transition: { duration: 0.24, ease: [0.4, 0, 1, 1] } }} transition={spring}>
            <div className="drawer-head">
              {mobile && <span className="grabber" aria-hidden="true" />}
              <div className="drawer-head-row"><div className="grow">{header}</div><IconBtn icon={X} label="Cerrar" onClick={onClose} tipSide="left" /></div>
            </div>
            <div className="drawer-body">{children}</div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function BrandMark({ size = 30, title }: { size?: number; title?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className="brand-mark" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : 'true'}>
      <defs>
        <linearGradient id={`t${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1D1D23" /><stop offset="1" stopColor="#0A0A0C" /></linearGradient>
        <linearGradient id={`l${id}`} x1="16" y1="47" x2="48" y2="19" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#FF6600" /><stop offset="1" stopColor="#FF9800" /></linearGradient>
      </defs>
      <rect width="64" height="64" rx="14.3" fill={`url(#t${id})`} />
      <rect x="0.5" y="0.5" width="63" height="63" rx="13.8" fill="none" stroke="#FFFFFF" strokeOpacity="0.12" />
      <g transform="translate(0 -2.5)">
        <path d="M16 47L16 25Q16 19 20.24 23.24L27.76 30.76Q32 35 36.24 30.76L43.76 23.24Q48 19 48 25L48 43" fill="none" stroke={`url(#l${id})`} strokeWidth="6.4" strokeLinecap="round" strokeLinejoin="round" />
        {size >= 24 && <circle cx="16" cy="46.6" r="1.7" fill="#FFFFFF" />}
        <circle cx="48" cy="46.5" r="5.6" fill="#FFFFFF" stroke="#FF6600" strokeWidth="3.2" />
      </g>
    </svg>
  );
}

export function Wordmark() {
  return <span className="sb-wordmark" aria-label="MetroMail AI"><span aria-hidden="true"><span className="wm-metro">metro</span><span className="wm-mail">Mail</span></span><span className="ai-badge" aria-hidden="true">AI</span></span>;
}

export function AiMark({ size = 18, thinking, tone = 'accent', className }: { size?: number; thinking?: boolean; tone?: string; className?: string }) {
  return (
    <svg className={Q('ai-mark', `ai-mark-${tone}`, thinking && 'is-thinking', className)} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path className="ai-mark-star" d="M10.5 4 L12.4 11.6 L20 13.5 L12.4 15.4 L10.5 23 L8.6 15.4 L1 13.5 L8.6 11.6 Z" />
      <circle className="ai-mark-dot" cx="19.5" cy="4.5" r="2.5" />
    </svg>
  );
}
export const AiIcon: Icon = ({ size = 18, className }) => <AiMark size={Math.round(Number(size) * 0.94)} tone="current" className={className as string} />;

export function Meter({ value, max = 100, target, color, height = 8, label }: { value: number; max?: number; target?: number; color?: string; height?: number; label?: string }) {
  const pct = max ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="meter" aria-label={label} role={label ? 'img' : undefined} style={{ height }}>
      <span className="meter-fill" style={{ background: color || 'var(--ink-2)', width: `${pct}%` }} />
      {target !== undefined && <span className="meter-target" style={{ left: `${target}%` }} />}
    </div>
  );
}

/** Medidor semicircular. */
export function Gauge({ pct, target, size = 92, children }: { pct: number | null; target?: number; size?: number; children?: ReactNode }) {
  const w = size, h = Math.round(size * 0.6), stroke = Math.max(7, Math.round(size / 10)), r = (w - stroke) / 2, cy = h - stroke / 2 - 4;
  const p = Math.max(0, Math.min(100, pct ?? 0)) / 100;
  const arc = (frac: number) => {
    const a = Math.PI * (1 - frac);
    return `${w / 2 + r * Math.cos(a)} ${cy - r * Math.sin(a)}`;
  };
  const color = pct === null ? 'var(--line)' : target !== undefined && pct < target ? 'var(--warn)' : 'var(--ok)';
  return (
    <div className="gauge" style={{ width: w, height: h }}>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
        <path d={`M ${arc(0)} A ${r} ${r} 0 0 1 ${arc(1)}`} fill="none" stroke="var(--line)" strokeWidth={stroke} strokeLinecap="round" />
        {p > 0 && <motion.path d={`M ${arc(0)} A ${r} ${r} 0 0 1 ${arc(p)}`} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} />}
        {target !== undefined && (() => { const a = Math.PI * (1 - target / 100); const i = r - stroke / 2 - 1, o = r + stroke / 2 + 1; return <line x1={w / 2 + i * Math.cos(a)} y1={cy - i * Math.sin(a)} x2={w / 2 + o * Math.cos(a)} y2={cy - o * Math.sin(a)} stroke="var(--ink)" strokeWidth="2" strokeLinecap="round" />; })()}
      </svg>
      <div className="gauge-center">{children}</div>
    </div>
  );
}

/** Correo HTML aislado: iframe sin scripts, con CSP; imágenes remotas bloqueadas hasta permitirlas. */
export function EmailFrame({ html, text, allowImages, dark, minHeight = 60 }: { html: string; text?: string; allowImages?: boolean; dark?: boolean; minHeight?: number }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [h, setH] = useState(120);
  const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src data: ${allowImages ? 'https: http:' : ''}; font-src data:;`;
  const body = html || `<pre style="white-space:pre-wrap;font-family:inherit;margin:0">${(text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>`;
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>body{margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:${dark ? '#E8EAED' : '#202124'};background:${dark ? '#202124' : 'transparent'};overflow-wrap:anywhere}img{max-width:100%;height:auto}blockquote{margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex;color:#5f6368}table{max-width:100%}a{color:#1546C9}</style></head><body>${body}</body></html>`;
  useEffect(() => {
    const f = ref.current;
    if (!f) return;
    const measure = () => { try { const d = f.contentDocument; if (d?.body) setH(Math.min(6000, Math.max(minHeight, d.documentElement.scrollHeight + 2))); } catch { /* aislado */ } };
    f.addEventListener('load', measure);
    const t = setInterval(measure, 500);
    const stop = setTimeout(() => clearInterval(t), 5000);
    return () => { f.removeEventListener('load', measure); clearInterval(t); clearTimeout(stop); };
  }, [doc, minHeight]);
  return <iframe ref={ref} title="Contenido del correo" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" srcDoc={doc} style={{ width: '100%', border: 0, height: h, display: 'block', colorScheme: 'normal' }} />;
}

export function ProviderMark({ provider, size = 36 }: { provider: string; size?: number }) {
  const [l, c] = ({ google: ['G', '#2F5FD0'], microsoft: ['M', '#6A4BD8'], imap: ['@', '#0B7A7A'] } as Record<string, [string, string]>)[provider] || ['?', '#45464E'];
  return <span className="provider-mark" style={{ width: size, height: size, background: c, fontSize: Math.round(size * 0.44) }} aria-hidden="true">{l}</span>;
}
