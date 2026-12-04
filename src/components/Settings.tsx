'use client';
import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Plus, PlugsConnected, ArrowsClockwise, PencilSimple, Copy, Trash, UploadSimple, SealCheck, CheckCircle, XCircle, Minus, Lock, ShieldCheck, PaperPlaneTilt, Desktop, DeviceMobile, Sun, Moon, UserMinus,
} from '@phosphor-icons/react';
import { useApp } from './App';
import { ago, api, CAT_VAR, CATS, colorFor, errMsg, fileToDataUrl, plural, Q, type Account, type Member, type Org } from './lib';
import { Avatar, Btn, Chip, EmailFrame, Empty, Field, ProviderMark, Seg, SegIco, Skeleton, Switch, springFast, Tag } from './ui';
import { invalidateSigs } from './ThreadPane';

type Tab = 'cuentas' | 'firmas' | 'organizacion' | 'equipo' | 'reglas';
const TABS: [Tab, string][] = [['cuentas', 'Cuentas'], ['firmas', 'Firmas'], ['organizacion', 'Organización'], ['equipo', 'Equipo'], ['reglas', 'Reglas y SLA']];
const COLORS = ['#E8590C', '#6A4BD8', '#0B7A7A', '#1546C9', '#B0306A', '#1F9D55', '#8F4A00'];
type Sig = { id: string; name: string; type: 'texto' | 'imagen' | 'html'; body: string; html: string; imageData: string | null; imageWidth: number; imagePos: string; preview: string };

export default function SettingsView() {
  const { route, go, toast } = useApp();
  const tab = (TABS.some(([k]) => k === route.id) ? route.id : 'cuentas') as Tab;
  useEffect(() => {
    const p = route.params;
    if (p.get('added')) toast(`Cuenta ${p.get('added')} conectada. Sus correos ya llegan al Smart Inbox.`, { tone: 'ok' });
    if (p.get('reconnected')) toast(`Cuenta ${p.get('reconnected')} reconectada`, { tone: 'ok' });
    if (p.get('error')) toast(p.get('error')!, { tone: 'warn' });
  }, [route.params, toast]);
  return (
    <div className="page settings">
      <header className="page-head"><div><h1 className="page-title">Configuración</h1><p className="page-sub">Cuentas, firmas, organización y las reglas con que MetroMail ordena tu correo.</p></div></header>
      <div className="set-tabs" role="tablist" aria-label="Secciones de configuración" data-fade="">
        {TABS.map(([k, l]) => (
          <button key={k} id={`tab-${k}`} type="button" role="tab" aria-selected={tab === k} aria-controls={`panel-${k}`} className={Q('set-tab', tab === k && 'is-on')} onClick={() => go('settings', k)}>
            {l}{tab === k && <motion.span layoutId="set-tab-line" className="set-tab-line" transition={springFast} />}
          </button>
        ))}
      </div>
      <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="set-panel">
        {tab === 'cuentas' && <Accounts />}
        {tab === 'firmas' && <Signatures />}
        {tab === 'organizacion' && <OrgTab />}
        {tab === 'equipo' && <Team />}
        {tab === 'reglas' && <Rules />}
      </div>
    </div>
  );
}

// ---------------- Cuentas ----------------
function Accounts() {
  const { me, reloadMe, toast, inbox, refreshInbox } = useApp();
  const [sigs, setSigs] = useState<{ id: string; name: string }[]>(me.signatures);
  useEffect(() => { reloadMe().catch(() => null); }, [reloadMe]);
  useEffect(() => setSigs(me.signatures), [me.signatures]);
  const save = async (a: Account, body: Partial<Account>, msg?: string) => {
    try { await api(`/api/accounts/${a.id}`, { method: 'PUT', body }); await reloadMe(); if (msg) toast(msg, { tone: 'ok' }); if ('unified' in body) refreshInbox({ quiet: true }); }
    catch (e) { toast(errMsg(e), { tone: 'warn' }); }
  };
  const disconnect = async (a: Account) => {
    if (!confirm(`¿Desconectar ${a.email}? Sus correos dejan de llegar a MetroMail. Nada se borra de Gmail.`)) return;
    try { await api(`/api/accounts/${a.id}`, { method: 'DELETE' }); await reloadMe(); refreshInbox({ quiet: true }); toast(`${a.email} desconectada`, { tone: 'ok' }); }
    catch (e) { toast(errMsg(e), { tone: 'warn' }); }
  };
  return (
    <div className="set-stack">
      <div className="set-intro">
        <p>Conecta tus cuentas de Google. Todas llegan al mismo Smart Inbox y cada una responde desde su propia dirección, con su firma.</p>
        <a className="btn btn-primary" href="/api/auth/login?add=1"><Plus size={18} aria-hidden="true" /><span className="btn-label">Agregar cuenta</span></a>
      </div>
      <div className="acct-list">
        {me.accounts.map((a) => {
          const n = (inbox.items || []).filter((i) => i.accountId === a.id && (i.state === 'pendiente' || i.state === 'gestion')).length;
          return (
            <article key={a.id} className="card acct-card">
              <div className="acct-head">
                <ProviderMark provider={a.provider} />
                <div className="acct-id">
                  <p className="acct-name"><span className="acct-dot" style={{ background: a.color }} />{a.label}<span className="acct-prov">{a.primary ? 'Google, inicio de sesión' : 'Google'}</span></p>
                  <p className="acct-mail">{a.email}</p>
                  <p className="acct-status"><span className="live-dot" />{a.lastSyncAt ? `Sincronizada hace ${ago(a.lastSyncAt)}.` : 'Esperando la primera sincronización.'} {n} {plural(n, 'conversación activa', 'conversaciones activas')}.</p>
                </div>
                <a className="btn btn-ghost btn-sm" href={`/api/auth/login?add=1&hint=${encodeURIComponent(a.email)}`} title="Volver a autorizar en Google"><ArrowsClockwise size={16} aria-hidden="true" /><span className="btn-label">Reconectar</span></a>
                {!a.primary && <Btn variant="danger" size="sm" className="acct-off" icon={PlugsConnected} onClick={() => disconnect(a)}><span className="acct-off-label">Desconectar</span></Btn>}
              </div>
              <div className="acct-body">
                <div className="set-grid2" style={{ gap: 14 }}>
                  <Field label="Nombre en MetroMail" htmlFor={`lb-${a.id}`}><input id={`lb-${a.id}`} className="input" defaultValue={a.label} onBlur={(e) => e.target.value.trim() && e.target.value !== a.label && save(a, { label: e.target.value }, 'Nombre actualizado')} /></Field>
                  <Field label="Nombre que verán los destinatarios" htmlFor={`dn-${a.id}`}><input id={`dn-${a.id}`} className="input" defaultValue={a.displayName || me.user.name || ''} placeholder={me.user.name || ''} onBlur={(e) => e.target.value !== (a.displayName || me.user.name || '') && save(a, { displayName: e.target.value }, 'Nombre visible actualizado')} /></Field>
                </div>
                <div className="cv-group" aria-label="Color">
                  <span className="field-label">Color</span>
                  <div className="cv-chips">{COLORS.map((c) => <button key={c} type="button" className="chip" aria-pressed={a.color === c} aria-label={`Color ${c}`} onClick={() => save(a, { color: c })} style={{ width: 32, padding: 0, justifyContent: 'center', boxShadow: a.color === c ? `0 0 0 2px var(--surface), 0 0 0 4px ${c}` : undefined }}><span className="acct-dot" style={{ background: c, width: 14, height: 14 }} /></button>)}</div>
                </div>
                <div className="acct-sigs">
                  {(['sigNewId', 'sigReplyId'] as const).map((k) => (
                    <div key={k} className="cv-group" aria-label={k === 'sigNewId' ? 'Firma para mensajes nuevos' : 'Firma para respuestas y reenvíos'}>
                      <span className="field-label">{k === 'sigNewId' ? 'Firma para mensajes nuevos' : 'Firma para respuestas y reenvíos'}</span>
                      <div className="cv-chips">
                        <Chip pressed={!a[k]} onClick={() => save(a, { [k]: null })}>Sin firma</Chip>
                        {sigs.map((s) => <Chip key={s.id} pressed={a[k] === s.id} onClick={() => save(a, { [k]: s.id })}>{s.name}</Chip>)}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="sw-list">
                  <div className="sw-row"><div className="sw-text"><p className="sw-title">Incluir en la bandeja unificada</p><p className="sw-desc">Si la desactivas, sus correos solo se ven al elegir la cuenta en el menú lateral.</p></div><Switch checked={a.unified} onChange={(v) => save(a, { unified: v })} label="Incluir en la bandeja unificada" /></div>
                  <div className="sw-row"><div className="sw-text"><p className="sw-title">Contar en los indicadores de {me.org?.name || 'la organización'}</p><p className="sw-desc">Comparte solo tiempos de respuesta de esta cuenta, nunca su contenido. Apágalo en cuentas personales.</p></div><Switch checked={a.orgMetrics} onChange={(v) => save(a, { orgMetrics: v })} label="Contar en los indicadores de la organización" /></div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      <p className="field-hint">MetroMail usa el permiso de Gmail para leer, ordenar con etiquetas «MetroMail/…» y enviar en tu nombre. Las credenciales se guardan cifradas. Puedes revocar el acceso cuando quieras en <a className="link-btn" href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">la seguridad de tu cuenta de Google</a>.</p>
    </div>
  );
}

// ---------------- Firmas ----------------
const EMPTY_SIG = { name: '', type: 'texto' as Sig['type'], body: '', html: '', imageData: null as string | null, imageWidth: 120, imagePos: 'izquierda' };
type Draft = typeof EMPTY_SIG & { id?: string };

function Signatures() {
  const { me, reloadMe, toast } = useApp();
  const [sigs, setSigs] = useState<Sig[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const load = async () => { const r = await api<{ signatures: Sig[] }>('/api/signatures'); setSigs(r.signatures); invalidateSigs(); };
  useEffect(() => { load().catch((e) => toast(errMsg(e), { tone: 'warn' })); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const usage = (id: string) => me.accounts.flatMap((a) => [a.sigNewId === id && `${a.label}, nuevos`, a.sigReplyId === id && `${a.label}, respuestas`]).filter(Boolean) as string[];
  const del = async (s: Sig) => {
    if (!confirm(`¿Eliminar la firma «${s.name}»?`)) return;
    try { await api(`/api/signatures/${s.id}`, { method: 'DELETE' }); await load(); await reloadMe(); toast('Firma eliminada', { tone: 'ok' }); } catch (e) { toast(errMsg(e), { tone: 'warn' }); }
  };
  const dup = async (s: Sig) => {
    try { await api('/api/signatures', { body: { ...s, id: undefined, name: `${s.name} (copia)` } }); await load(); await reloadMe(); toast('Firma duplicada', { tone: 'ok' }); } catch (e) { toast(errMsg(e), { tone: 'warn' }); }
  };
  if (!sigs) return <div className="card card-pad"><Skeleton lines={4} /></div>;
  return (
    <div className="set-stack">
      <div className="set-intro">
        <p>Las firmas son globales: las creas una vez y en cada cuenta eliges cuál usar para mensajes nuevos y para respuestas. Al redactar puedes cambiarla.</p>
        <Btn variant="primary" icon={Plus} onClick={() => setDraft({ ...EMPTY_SIG, name: sigs.length ? '' : 'Principal', body: sigs.length ? '' : `${me.user.name || ''}\n${me.org?.name || ''}` })}>Nueva firma</Btn>
      </div>
      {draft && <SigEditor draft={draft} setDraft={setDraft} onSaved={async () => { setDraft(null); await load(); await reloadMe(); }} />}
      {!sigs.length && !draft ? <div className="card"><Empty title="Sin firmas todavía" text="Crea una para usarla al redactar y responder desde cualquiera de tus cuentas." tone="slate" /></div> : (
        <div className="sig-grid">
          {sigs.map((s) => {
            const u = usage(s.id);
            return (
              <article key={s.id} className="card sig-card">
                <div className="sig-card-head">
                  <div className="grow"><p className="sig-name">{s.name}</p><p className="sig-usage">{u.length ? `En uso: ${u.join(', ')}` : 'Sin asignar a una cuenta'}</p></div>
                  <Tag tone="slate">{s.type === 'texto' ? 'Texto' : s.type === 'imagen' ? 'Con imagen' : 'HTML'}</Tag>
                </div>
                <div className="sig-paper"><EmailFrame html={s.preview} allowImages minHeight={40} /></div>
                <div className="sig-actions">
                  <Btn variant="ghost" size="sm" icon={PencilSimple} onClick={() => setDraft({ id: s.id, name: s.name, type: s.type, body: s.body, html: s.html, imageData: s.imageData, imageWidth: s.imageWidth, imagePos: s.imagePos })}>Editar</Btn>
                  <Btn variant="ghost" size="sm" icon={Copy} onClick={() => dup(s)}>Duplicar</Btn>
                  <span className="grow" />
                  <Btn variant="ghost" size="sm" icon={Trash} onClick={() => del(s)}>Eliminar</Btn>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SigEditor({ draft, setDraft, onSaved }: { draft: Draft; setDraft: (d: Draft | null) => void; onSaved: () => void }) {
  const { me, toast } = useApp();
  const [pv, setPv] = useState<{ html: string; warnings: string[] } | null>(null);
  const [device, setDevice] = useState<'escritorio' | 'movil'>('escritorio');
  const [dark, setDark] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const t = setTimeout(() => { api<{ html: string; warnings: string[] }>('/api/signatures/preview', { body: draft }).then(setPv).catch((e) => setPv({ html: '', warnings: [errMsg(e)] })); }, 300);
    return () => clearTimeout(t);
  }, [draft]);
  const upload = async (f?: File) => {
    if (!f) return;
    if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type)) { toast('Usa una imagen PNG, JPG, GIF o WebP', { tone: 'warn' }); return; }
    if (f.size > 1024 * 1024) { toast('La imagen pesa más de 1 MB', { tone: 'warn' }); return; }
    setDraft({ ...draft, imageData: await fileToDataUrl(f) });
  };
  const save = async () => {
    setBusy(true);
    try {
      if (draft.id) await api(`/api/signatures/${draft.id}`, { method: 'PUT', body: draft }); else await api('/api/signatures', { body: draft });
      toast('Firma guardada', { tone: 'ok' }); onSaved();
    } catch (e) { toast(errMsg(e), { tone: 'warn' }); }
    finally { setBusy(false); }
  };
  const primary = me.accounts.find((a) => a.primary) || me.accounts[0];
  const body = `<p style="margin:0 0 12px">Hola Carla:</p><p style="margin:0 0 12px">Te envío lo conversado. Quedo atento.</p><p style="margin:0 0 14px">Saludos,</p>${pv?.html || ''}`;
  return (
    <section className="card sig-editor">
      <div className="sig-editor-in">
        <div className="sig-form">
          <h2 className="card-title">{draft.id ? 'Editar firma' : 'Nueva firma'}</h2>
          <Field label="Nombre de la firma" htmlFor="sig-name"><input id="sig-name" className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Ej.: Gerencia General" /></Field>
          <div className="cv-group"><span className="field-label">Tipo</span><Seg label="Tipo de firma" className="sig-type-seg" value={draft.type} onChange={(v) => setDraft({ ...draft, type: v })} options={[['texto', 'Texto'], ['imagen', 'Con imagen'], ['html', 'HTML']]} /></div>
          <div className="sig-type-body">
            {draft.type === 'texto' && <Field label="Texto" htmlFor="sig-text"><textarea id="sig-text" className="textarea" rows={6} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} placeholder={'Nombre Apellido\nCargo · Empresa\n+56 9 1234 5678'} /></Field>}
            {draft.type === 'imagen' && (
              <div className="sig-img-fields">
                <div className="cv-group">
                  <span className="field-label">Imagen o logo</span>
                  <div className="sig-upload">
                    <input ref={fileRef} className="sr-only" type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={(e) => upload(e.target.files?.[0])} />
                    <Btn icon={UploadSimple} onClick={() => fileRef.current?.click()}>{draft.imageData ? 'Cambiar imagen' : 'Subir imagen'}</Btn>
                    {draft.imageData && <><span className="sig-img-info num">{Math.round((draft.imageData.length * 0.75) / 1024)} KB</span><button type="button" className="link-btn" onClick={() => setDraft({ ...draft, imageData: null })}>Quitar</button></>}
                  </div>
                  <p className="field-hint">PNG, JPG, GIF o WebP, hasta 1&nbsp;MB. Se envía incrustada, sin enlaces externos. Para un logo, mejor bajo 100&nbsp;KB.</p>
                </div>
                <div className="sig-img-opts">
                  <span className="field-label">Ancho: <span className="num">{draft.imageWidth}</span> px</span>
                  <input type="range" min={40} max={320} step={10} value={draft.imageWidth} onChange={(e) => setDraft({ ...draft, imageWidth: Number(e.target.value) })} aria-label="Ancho de la imagen" />
                  <Seg size="sm" label="Posición de la imagen" value={draft.imagePos} onChange={(v) => setDraft({ ...draft, imagePos: v })} options={[['izquierda', 'A la izquierda'], ['arriba', 'Arriba'], ['abajo', 'Abajo']]} />
                </div>
                <Field label="Texto junto a la imagen" htmlFor="sig-text2"><textarea id="sig-text2" className="textarea" rows={4} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} placeholder={'Nombre Apellido\nCargo · Empresa'} /></Field>
              </div>
            )}
            {draft.type === 'html' && (
              <div className="cv-group">
                <Field label="Código HTML" htmlFor="sig-html"><textarea id="sig-html" className="textarea input-mono" rows={10} value={draft.html} onChange={(e) => setDraft({ ...draft, html: e.target.value })} placeholder="Pega aquí el HTML de tu firma: tablas, enlaces e imágenes por https" /></Field>
                <div className="sig-html-foot">
                  <button type="button" className="link-btn" onClick={() => setDraft({ ...draft, html: `<table cellpadding="0" cellspacing="0" style="font-family:Arial,sans-serif;font-size:13px;color:#202124"><tr><td style="padding-right:14px;border-right:3px solid #F05A00"><b style="font-size:20px;color:#F05A00">${me.org?.name || 'Empresa'}</b></td><td style="padding-left:14px"><b>${me.user.name || ''}</b><br><span style="color:#5e5f67">Cargo</span><br><a href="mailto:${me.user.email}" style="color:#1546C9">${me.user.email}</a></td></tr></table>` })}>Usar plantilla de ejemplo</button>
                  <span className="field-hint num">{draft.html.length.toLocaleString('es-CL')} de 20.000 caracteres</span>
                </div>
              </div>
            )}
          </div>
          <div className="sig-form-actions"><Btn variant="primary" disabled={busy || !draft.name.trim()} onClick={save}>{busy ? 'Guardando…' : 'Guardar firma'}</Btn><Btn variant="ghost" onClick={() => setDraft(null)}>Cancelar</Btn></div>
        </div>
        <div className="sig-pv">
          <div className="pv-head">
            <span className="field-label grow">Vista previa en el correo</span>
            <Seg size="sm" label="Dispositivo" value={device} onChange={setDevice} options={[['escritorio', <SegIco key="d" icon={Desktop} />], ['movil', <SegIco key="m" icon={DeviceMobile} />]]} />
            <Seg size="sm" label="Tema" value={dark ? 'o' : 'c'} onChange={(v) => setDark(v === 'o')} options={[['c', <Sun key="c" size={14} aria-label="Claro" />], ['o', <Moon key="o" size={14} aria-label="Oscuro" />]]} />
          </div>
          <div className={Q('pv-frame', device === 'movil' && 'is-mobile', dark && 'is-dark')}>
            <div className="pv-mail">
              <div className="pv-mail-head"><p><span className="pv-k">De</span> {me.user.name} &lt;{primary?.email}&gt;</p><p><span className="pv-k">Para</span> Carla Rojas</p><p><span className="pv-k">Asunto</span> Propuesta revisada</p></div>
              <div className="pv-mail-body"><EmailFrame html={body} allowImages dark={dark} minHeight={120} /></div>
            </div>
          </div>
          {pv && pv.warnings.length > 0 && <div className="sig-warn"><p className="sig-warn-title">Ajustamos tu firma para que se vea bien y sea segura</p><ul>{pv.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></div>}
          <p className="pv-note">Vista aproximada de Gmail u Outlook. Se quitan scripts, formularios y estilos peligrosos.</p>
        </div>
      </div>
    </section>
  );
}

// ---------------- Organización ----------------
function OrgTab() {
  const { me, reloadMe, toast } = useApp();
  const [org, setOrg] = useState<Org | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [newArea, setNewArea] = useState('');
  useEffect(() => { api<{ org: Org; members: Member[]; canEdit: boolean }>('/api/org').then((r) => { setOrg(r.org); setMembers(r.members); setCanEdit(r.canEdit); }).catch((e) => toast(errMsg(e), { tone: 'warn' })); }, [toast]);
  const put = async (b: Partial<Org>, msg?: string) => {
    if (!org) return;
    setOrg({ ...org, ...b });
    try { const r = await api<{ org: Org }>('/api/org', { method: 'PUT', body: b }); setOrg(r.org); await reloadMe(); if (msg) toast(msg, { tone: 'ok' }); } catch (e) { toast(errMsg(e), { tone: 'warn' }); }
  };
  if (!org) return <div className="card card-pad"><Skeleton lines={4} /></div>;
  const mono = org.name.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ ]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'MW';
  const roleLabel = ({ admin: 'Administrador', jefe: 'Jefatura', miembro: 'Miembro' } as Record<string, string>)[me.user.role];
  return (
    <div className="set-stack">
      <section className="card org-card">
        <span className="org-mono org-mono-lg">{mono}</span>
        <div className="grow">
          {canEdit ? <input className="input org-name" defaultValue={org.name} aria-label="Nombre de la organización" onBlur={(e) => e.target.value.trim() && e.target.value !== org.name && put({ name: e.target.value }, 'Nombre actualizado')} style={{ fontWeight: 700, maxWidth: 420 }} /> : <p className="org-name">{org.name}</p>}
          <p className="org-meta">{members.length} {plural(members.length, 'persona', 'personas')}, {org.areas.length} {plural(org.areas.length, 'área', 'áreas')}. <span className="org-verified"><SealCheck size={15} weight="fill" aria-hidden="true" /> Dominio: {org.domain}</span></p>
        </div>
        <Tag tone="accent">Tu rol: {roleLabel}</Tag>
      </section>
      <div className="set-grid2">
        <section className="card set-card">
          <div className="set-card-head"><div className="grow"><h2 className="card-title">Áreas y jefaturas</h2></div></div>
          <ul className="area-list">
            {org.areas.map((a) => {
              const inA = members.filter((m) => m.area === a), heads = inA.filter((m) => m.role === 'jefe' || m.role === 'admin');
              return (
                <li key={a} className="area-row">
                  <span className="area-name">{a}</span>
                  <span className="area-head">{heads.length ? `Jefatura: ${heads.map((h) => h.name || h.email).join(', ')}` : 'Sin jefatura'}</span>
                  <span className="area-n num">{inA.length} {plural(inA.length, 'persona', 'personas')}</span>
                  {canEdit && !inA.length && <button type="button" className="td-x" aria-label={`Quitar el área ${a}`} onClick={() => put({ areas: org.areas.filter((x) => x !== a) })}><Minus size={12} weight="bold" aria-hidden="true" /></button>}
                </li>
              );
            })}
          </ul>
          {canEdit && <form className="td-inline-form" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); if (newArea.trim()) { put({ areas: [...org.areas, newArea.trim()] }, 'Área agregada'); setNewArea(''); } }}><input className="input" value={newArea} onChange={(e) => setNewArea(e.target.value)} placeholder="Nueva área" aria-label="Nueva área" /><Btn type="submit" icon={Plus} disabled={!newArea.trim()}>Agregar</Btn></form>}
          <p className="field-hint" style={{ marginTop: 10 }}>Asigna personas a cada área y su rol en la pestaña Equipo.</p>
        </section>
        <section className="card set-card">
          <div className="set-card-head"><div className="grow"><h2 className="card-title">Quién ve el rendimiento del equipo</h2></div></div>
          <fieldset className="vis-list" disabled={!canEdit}>
            <legend className="sr-only">Quién ve el rendimiento del equipo</legend>
            {([['admin', 'Solo administradores', 'Solo los administradores ven el detalle por persona.'], ['jefes', 'Administradores y jefaturas', 'Cada jefatura ve el detalle de su área y el promedio del resto.'], ['todos', 'Todos ven promedios', 'Además, todo el equipo ve los promedios por área, sin nombres.']] as const).map(([v, t, desc]) => (
              <label key={v} className={Q('vis-opt', org.perfVisibility === v && 'is-on')}>
                <input className="vis-input" type="radio" value={v} name="perf-vis" checked={org.perfVisibility === v} onChange={() => put({ perfVisibility: v }, 'Visibilidad actualizada')} />
                <span className="vis-radio">{org.perfVisibility === v && <span className="vis-dot" />}</span>
                <span className="vis-copy"><span className="vis-title">{t}</span><span className="vis-desc">{desc}</span></span>
              </label>
            ))}
          </fieldset>
          <div className="sw-list">
            <div className="sw-row"><div className="sw-text"><p className="sw-title">Mostrar nombres en el rendimiento del equipo</p><p className="sw-desc">Si lo apagas, los administradores ven «Persona A», «Persona B». Útil para revisar tendencias sin sesgo.</p></div><Switch checked={org.showNames} disabled={!canEdit} onChange={(v) => put({ showNames: v })} label="Mostrar nombres en el rendimiento del equipo" /></div>
            <div className="sw-row"><div className="sw-text"><p className="sw-title">Ocultar promedios de grupos de menos de 3 personas</p><p className="sw-desc">Evita que un promedio de área deje ver el resultado de una persona en particular.</p></div><Switch checked={org.minGroup} disabled={!canEdit} onChange={(v) => put({ minGroup: v })} label="Ocultar promedios de grupos de menos de 3 personas" /></div>
            <div className="sw-row"><div className="sw-text"><p className="sw-title">Cada persona ve sus propios indicadores</p><p className="sw-desc">Siempre activo. Nadie es medido sin poder ver lo mismo que su jefatura.</p></div><Switch checked fixed label="Cada persona ve sus propios indicadores" /></div>
            <div className="sw-row"><div className="sw-text"><p className="sw-title">Nunca mostrar contenido de correos de otras personas</p><p className="sw-desc">Siempre activo. Los indicadores se calculan solo con metadatos.</p></div><Switch checked fixed label="Nunca mostrar contenido de correos de otras personas" /></div>
          </div>
        </section>
      </div>
      <div className="set-grid2">
        <section className="card set-card measure"><div className="set-card-head"><div className="grow"><h2 className="card-title">Qué se mide</h2></div></div>
          <ul className="measure-list">{['Hora de llegada de cada correo dirigido a la persona.', 'Hora de su primera respuesta.', 'Tipo de remitente (cliente, equipo o proveedor), según el dominio.', 'Si iba en Para o en copia, y si se marcó «no requiere respuesta».'].map((x) => <li key={x}><CheckCircle size={18} weight="fill" className="ok" aria-hidden="true" />{x}</li>)}</ul>
        </section>
        <section className="card set-card measure"><div className="set-card-head"><div className="grow"><h2 className="card-title">Qué nunca se muestra</h2></div></div>
          <ul className="measure-list">{['Asunto, cuerpo y adjuntos.', 'Nombres y direcciones de remitentes y destinatarios.', 'Correos de cuentas que la persona no incluyó en la organización.', 'Nada de lo anterior se guarda fuera del buzón de cada persona.'].map((x) => <li key={x}><XCircle size={18} weight="fill" className="no" aria-hidden="true" />{x}</li>)}</ul>
        </section>
      </div>
    </div>
  );
}

// ---------------- Equipo ----------------
function Team() {
  const { me, reloadMe, toast } = useApp();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [org, setOrg] = useState<Org | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api<{ org: Org; members: Member[]; canEdit: boolean }>('/api/org').then((r) => { setOrg(r.org); setMembers(r.members); setCanEdit(r.canEdit); });
  useEffect(() => { load().catch((e) => toast(errMsg(e), { tone: 'warn' })); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const putMember = async (m: Member, b: { role?: string; area?: string | null }) => {
    setMembers((ms) => ms?.map((x) => (x.email === m.email ? { ...x, ...b } as Member : x)) || ms);
    try { await api('/api/org/members', { method: 'PUT', body: { email: m.email, ...b } }); await reloadMe(); toast('Cambios guardados', { tone: 'ok' }); } catch (e) { toast(errMsg(e), { tone: 'warn' }); load(); }
  };
  const invite = async () => {
    setBusy(true);
    try { await api('/api/org/invite', { body: { email } }); toast(`Invitación enviada a ${email} desde tu correo`, { tone: 'ok' }); setEmail(''); } catch (e) { toast(errMsg(e), { tone: 'warn' }); }
    finally { setBusy(false); }
  };
  if (!members || !org) return <div className="card card-pad"><Skeleton lines={4} /></div>;
  return (
    <div className="set-stack">
      <p className="set-lead">Invita a tu equipo a colaborar en tareas y proyectos. Tu bandeja nunca se comparte: cada persona ve solo las tareas donde la agregas y, si lo permites en cada tarea, el correo de origen.</p>
      <section className="card set-card">
        <div className="set-card-head"><div className="grow"><h2 className="card-title">Invitar a alguien</h2><p className="card-sub">Le enviamos el enlace desde tu propio correo. Entra con su cuenta de Google de {org.domain} y aparece aquí.</p></div></div>
        <form className="invite-row" onSubmit={(e) => { e.preventDefault(); invite(); }}>
          <label className="sr-only" htmlFor="inv-email">Correo de la persona</label>
          <input id="inv-email" className="input" placeholder={`nombre@${org.domain}`} autoComplete="off" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Btn variant="primary" type="submit" icon={PaperPlaneTilt} disabled={busy || !email}>{busy ? 'Enviando…' : 'Enviar invitación'}</Btn>
        </form>
        <div className="roles">
          <div className="role-card"><p className="role-name">Administrador</p><p className="role-desc">Gestiona el equipo, las áreas y ve el rendimiento de todos.</p></div>
          <div className="role-card"><p className="role-name">Jefatura</p><p className="role-desc">Ve el rendimiento de su área y el promedio del resto.</p></div>
          <div className="role-card"><p className="role-name">Miembro</p><p className="role-desc">Crea tareas y proyectos y ve los que comparten con él.</p></div>
        </div>
      </section>
      <section className="card team-card" aria-label="Personas del equipo">
        <ul>
          {members.map((m) => {
            const isMe = m.email === me.user.email;
            return (
              <li key={m.email} className="member">
                <div className="member-in">
                  <Avatar name={m.name || m.email} color={colorFor(m.email)} />
                  <div className="member-text"><p className="member-name">{m.name || m.email}</p><p className="member-meta">{m.email}. {m.area || 'Sin área'}.</p></div>
                  {isMe ? <span className="member-me"><ShieldCheck size={15} aria-hidden="true" /> {({ admin: 'Administrador', jefe: 'Jefatura', miembro: 'Miembro' } as Record<string, string>)[m.role]} (tú)</span> : canEdit ? (
                    <div className="member-actions">
                      <select className="input" style={{ height: 32, width: 170 }} value={m.area || ''} onChange={(e) => putMember(m, { area: e.target.value || null })} aria-label={`Área de ${m.name || m.email}`}>
                        <option value="">Sin área</option>{org.areas.map((a) => <option key={a} value={a}>{a}</option>)}
                      </select>
                      <Seg size="sm" label={`Rol de ${m.name || m.email}`} value={m.role} onChange={(r) => putMember(m, { role: r })} options={[['miembro', 'Miembro'], ['jefe', 'Jefatura'], ['admin', 'Administrador']]} />
                    </div>
                  ) : <Tag tone="slate">{({ admin: 'Administrador', jefe: 'Jefatura', miembro: 'Miembro' } as Record<string, string>)[m.role]}</Tag>}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      {!canEdit && <p className="field-hint"><Lock size={13} aria-hidden="true" /> Solo quien administra la organización puede cambiar roles y áreas.</p>}
    </div>
  );
}

// ---------------- Reglas ----------------
function Rules() {
  const { me, reloadMe, toast, inbox } = useApp();
  const [s, setS] = useState(me.settings);
  const [vip, setVip] = useState(me.settings.vipEmails.join(', '));
  const [sup, setSup] = useState(me.settings.supplierDomains.join(', '));
  const save = async (b: Record<string, unknown>, msg = 'Regla actualizada') => {
    try { await api('/api/settings', { method: 'PUT', body: b }); await reloadMe(); toast(msg, { tone: 'ok' }); } catch (e) { toast(errMsg(e), { tone: 'warn' }); }
  };
  const step = (k: 'Clientes' | 'Equipo' | 'Proveedores', d: number) => {
    const v = Math.max(1, Math.min(72, s.slaTargets[k] + d));
    const t = { ...s.slaTargets, [k]: v };
    setS({ ...s, slaTargets: t });
    save({ slaTargets: t }, `Meta de ${k.toLowerCase()}: ${v} h`);
  };
  const active = (inbox.items || []).filter((i) => i.state === 'pendiente' || i.state === 'gestion');
  const cats = CATS.map((c) => ({ c, n: active.filter((i) => i.category === c).length }));
  const total = Math.max(1, cats.reduce((a, x) => a + x.n, 0));
  return (
    <div className="set-stack">
      <div className="set-grid2">
        <section className="card set-card">
          <div className="set-card-head"><div className="grow"><h2 className="card-title">Metas de SLA de respuesta</h2><p className="card-sub">Plazo máximo para tu primera respuesta a correos dirigidos a ti. Notificaciones y boletines no cuentan.</p></div></div>
          <div className="steppers">
            {([['Clientes', 'Clientes', 'var(--accent)'], ['Equipo', 'Equipo interno', 'var(--violet)'], ['Proveedores', 'Proveedores', 'var(--warn)']] as const).map(([k, l, c]) => (
              <div key={k} className="stepper-row">
                <span className="stepper-dot" style={{ background: c }} />
                <span className="stepper-label grow">{l}</span>
                <div className="stepper" aria-label={`Meta para ${l}`}>
                  <button type="button" className="stepper-btn" aria-label={`Bajar la meta de ${l}`} onClick={() => step(k, -1)}><Minus size={14} weight="bold" aria-hidden="true" /></button>
                  <span className="stepper-value num" aria-live="polite"><span className="num">{s.slaTargets[k]}</span> h</span>
                  <button type="button" className="stepper-btn" aria-label={`Subir la meta de ${l}`} onClick={() => step(k, 1)}><Plus size={14} weight="bold" aria-hidden="true" /></button>
                </div>
              </div>
            ))}
          </div>
        </section>
        <section className="card set-card">
          <div className="set-card-head"><div className="grow"><h2 className="card-title">Reglas del Smart Inbox</h2></div></div>
          <div className="sw-list">
            <div className="sw-row"><div className="sw-text"><p className="sw-title">Medir el SLA solo en horario hábil</p><p className="sw-desc">Lunes a viernes de 9:00 a 19:00, hora de Santiago. Si lo desactivas, se cuentan horas corridas.</p></div><Switch checked={s.slaBiz} onChange={(v) => { setS({ ...s, slaBiz: v }); save({ slaBiz: v }); }} label="Medir el SLA solo en horario hábil" /></div>
            <div className="sw-row"><div className="sw-text"><p className="sw-title">Reabrir finalizadas con respuestas nuevas</p><p className="sw-desc">Si alguien responde un hilo finalizado, vuelve a Pendiente (salvo hilos silenciados).</p></div><Switch checked={s.reopenRule} onChange={(v) => { setS({ ...s, reopenRule: v }); save({ reopenRule: v }); }} label="Reabrir finalizadas con respuestas nuevas" /></div>
            <div className="sw-row"><div className="sw-text"><p className="sw-title">Incluirme en el rendimiento del equipo</p><p className="sw-desc">Comparte solo tiempos de respuesta, nunca asuntos ni contenido. Puedes excluir cuentas una a una en Cuentas.</p></div><Switch checked={s.orgMetrics} onChange={(v) => { setS({ ...s, orgMetrics: v }); save({ orgMetrics: v }); }} label="Incluirme en el rendimiento del equipo" /></div>
            <div className="sw-row"><div className="sw-text"><p className="sw-title">El envío siempre requiere tu aprobación <Lock size={13} aria-hidden="true" /></p><p className="sw-desc">La IA redacta y sugiere, nunca envía por su cuenta. Esta regla no se puede desactivar.</p></div><Switch checked fixed label="El envío siempre requiere tu aprobación" /></div>
          </div>
        </section>
      </div>
      <section className="card set-card">
        <div className="set-card-head"><div className="grow"><h2 className="card-title">Remitentes</h2><p className="card-sub">Los VIP aparecen como prioritarios. Los dominios de proveedores usan la meta de proveedores; tu dominio ({me.user.domain}) cuenta como equipo.</p></div></div>
        <div className="set-grid2">
          <Field label="Personas VIP" hint="Correos separados por comas." htmlFor="vip"><input id="vip" className="input" value={vip} onChange={(e) => setVip(e.target.value)} onBlur={() => save({ vipEmails: vip.split(/[,\s]+/).filter(Boolean) }, 'Lista VIP actualizada')} placeholder="gerente@cliente.cl, ceo@empresa.cl" /></Field>
          <Field label="Dominios de proveedores" hint="Dominios separados por comas." htmlFor="sup"><input id="sup" className="input" value={sup} onChange={(e) => setSup(e.target.value)} onBlur={() => save({ supplierDomains: sup.split(/[,\s]+/).filter(Boolean) }, 'Proveedores actualizados')} placeholder="proveedor.cl, courier.com" /></Field>
        </div>
      </section>
      <section className="card set-card">
        <div className="set-card-head"><div className="grow"><h2 className="card-title">Categorías del Smart Inbox</h2><p className="card-sub">Cada correo se clasifica por tipo de remitente. Así se reparte lo activo hoy.</p></div></div>
        <div className="cat-bar cat-bar-lg" aria-label={cats.map((x) => `${x.c}: ${x.n}`).join(', ')}>{cats.filter((x) => x.n).map((x) => <span key={x.c} className="cat-seg" style={{ width: `${(x.n / total) * 100}%`, background: CAT_VAR[x.c] }} />)}</div>
        <div className="cat-legend">{cats.map((x) => <span key={x.c} className="cat-key"><span className="cat-swatch" style={{ background: CAT_VAR[x.c] }} />{x.c} <span className="cat-n num">{x.n}</span></span>)}</div>
      </section>
      <p className="field-hint">Las reglas se aplican de inmediato a todas tus cuentas.</p>
    </div>
  );
}
