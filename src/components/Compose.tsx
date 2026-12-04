'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Paperclip, Trash, PaperPlaneRight, Desktop, DeviceMobile, Sun, Moon, X, FileText } from '@phosphor-icons/react';
import { useApp } from './App';
import { api, errMsg, fileToBase64, fmtBytes, isMac, Q, type State } from './lib';
import { Btn, Chip, EmailFrame, IconBtn, Seg, SegIco, AiMark } from './ui';
import { invalidateSigs } from './ThreadPane';

export type ComposeSeed = { to?: string; subject?: string; body?: string; accountId?: string };
type SigFull = { id: string; name: string; preview: string };
type File64 = { filename: string; mimeType: string; base64: string; size: number };
const EMAIL = /[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+/;
const DRAFT_KEY = 'metromail.draft.v1';

export default function Compose({ seed }: { seed?: ComposeSeed }) {
  const { me, toast, go, accountOf } = useApp();
  const saved = useMemo(() => { try { return seed ? null : JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { return null; } }, [seed]);
  const primary = me.accounts.find((a) => a.primary) || me.accounts[0];
  const [from, setFrom] = useState(seed?.accountId || saved?.from || primary?.id);
  const acct = accountOf(from) || primary;
  const [to, setTo] = useState<string>(seed?.to || saved?.to || '');
  const [cc, setCc] = useState(saved?.cc || '');
  const [showCc, setShowCc] = useState(!!saved?.cc);
  const [subject, setSubject] = useState(seed?.subject || saved?.subject || '');
  const [body, setBody] = useState(seed?.body || saved?.body || '');
  const [sigs, setSigs] = useState<SigFull[]>([]);
  const [sigId, setSigId] = useState<string | null>(acct?.sigNewId ?? null);
  const [files, setFiles] = useState<File64[]>([]);
  const [after, setAfter] = useState<State>('esperando');
  const [device, setDevice] = useState<'escritorio' | 'movil'>('escritorio');
  const [dark, setDark] = useState(false);
  const [busy, setBusy] = useState<'' | 'ai' | 'send'>('');
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { invalidateSigs(); api<{ signatures: SigFull[] }>('/api/signatures').then((r) => setSigs(r.signatures)).catch(() => null); }, []);
  useEffect(() => { setSigId(acct?.sigNewId ?? null); }, [from]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ from, to, cc, subject, body })); } catch { /* sin almacenamiento */ } }, [from, to, cc, subject, body]);
  useEffect(() => { const t = ta.current; if (t) { t.style.height = 'auto'; t.style.height = Math.min(700, Math.max(229, t.scrollHeight)) + 'px'; } }, [body]);

  const sig = sigs.find((s) => s.id === sigId);
  const name = acct?.displayName || me.user.name || me.user.email;
  const total = files.reduce((a, f) => a + f.size, 0);

  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    const next: File64[] = [];
    for (const f of Array.from(list)) next.push({ filename: f.name, mimeType: f.type || 'application/octet-stream', base64: await fileToBase64(f), size: f.size });
    const all = [...files, ...next];
    if (all.reduce((a, f) => a + f.size, 0) > 3.5 * 1024 * 1024) { toast('Los adjuntos superan 3,5 MB. Comparte un enlace en su lugar.', { tone: 'warn' }); return; }
    setFiles(all);
  };
  const discard = () => { setTo(''); setCc(''); setSubject(''); setBody(''); setFiles([]); try { localStorage.removeItem(DRAFT_KEY); } catch { /* */ } toast('Borrador descartado'); };
  const improve = async () => {
    setBusy('ai');
    try { const r = await api<{ text: string }>('/api/ai/improve', { body: { text: body, tone: 'ejecutivo' } }); const prev = body; setBody(r.text); toast('Texto mejorado con IA', { tone: 'ok', undo: () => setBody(prev) }); }
    catch (e) { toast(errMsg(e), { tone: 'warn' }); }
    finally { setBusy(''); }
  };
  const send = async () => {
    const recips = String(to).split(',').map((s: string) => s.trim()).filter(Boolean);
    if (!recips.length || !recips.every((r: string) => EMAIL.test(r))) { setError('Revisa los destinatarios: hay una dirección no válida.'); return; }
    if (!subject.trim()) { setError('Escribe un asunto.'); return; }
    setError(''); setBusy('send');
    try {
      const r = await api<{ threadId: string }>('/api/send', { body: { to, cc: showCc ? cc : '', subject, body, signatureId: sigId, accountId: acct?.id, after, attachments: files.map(({ filename, mimeType, base64 }) => ({ filename, mimeType, base64 })) } });
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* */ }
      toast(`Mensaje enviado desde ${acct?.email}`, { tone: 'ok', action: { label: 'Ver', run: () => go('inbox', r.threadId) } });
      go('inbox');
    } catch (e) { setError(errMsg(e)); }
    finally { setBusy(''); }
  };

  const bodyHtml = (body || 'Tu mensaje aparecerá aquí.').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>');
  const pvHtml = `<div style="font-size:14px;line-height:1.55">${bodyHtml}${sig ? `<br><br>${sig.preview}` : ''}</div>`;

  return (
    <div className="page compose-page">
      <header className="page-head"><div><h1 className="page-title">Nuevo mensaje</h1><p className="page-sub">Escribe a la izquierda; a la derecha ves exactamente lo que recibirá el destinatario.</p></div></header>
      <div className="compose">
        <section className="card compose-editor" aria-label="Editor del mensaje">
          <div className="cf-row cf-from" aria-label="Enviar desde">
            <span className="cf-label">De</span>
            <div className="cf-accounts" data-fade="">
              {me.accounts.map((a) => <Chip key={a.id} pressed={a.id === from} dot={a.color} title={a.email} onClick={() => setFrom(a.id)}>{a.label}</Chip>)}
            </div>
          </div>
          <div className="cf-row cf-to-row">
            <label className="cf-label" htmlFor="compose-to">Para</label>
            <div className="cf-tokens"><div className="cf-to-input-wrap"><input id="compose-to" className="cf-input cf-to-input" placeholder="nombre@empresa.cl, otra@empresa.cl" autoComplete="off" spellCheck={false} value={to} onChange={(e) => setTo(e.target.value)} /></div></div>
            <button type="button" className="link-btn cf-cc" aria-expanded={showCc} onClick={() => setShowCc((v) => !v)}>CC</button>
          </div>
          {showCc && <label className="cf-row"><span className="cf-label">CC</span><input className="cf-input" placeholder="Copia" autoComplete="off" value={cc} onChange={(e) => setCc(e.target.value)} /></label>}
          <label className="cf-row"><span className="cf-label">Asunto</span><input className="cf-input cf-subject" placeholder="De qué trata el mensaje" autoComplete="off" value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
          <div className="cf-body">
            <label htmlFor="compose-body" className="sr-only">Mensaje</label>
            <textarea ref={ta} id="compose-body" rows={9} value={body} onChange={(e) => setBody(e.target.value)} placeholder={`Escribe tu mensaje.${me.aiEnabled ? ' Si quieres, escribe las ideas sueltas y deja que la IA lo ordene.' : ''}`} onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); send(); } }} />
          </div>
          {files.length > 0 && (
            <div className="cf-files"><div className="cf-files-in">
              {files.map((f, i) => <span key={i} className="file-pill"><FileText size={18} weight="duotone" aria-hidden="true" /><span className="ellipsis">{f.filename}</span><span className="faint num">{fmtBytes(f.size)}</span><button type="button" className="td-x" aria-label={`Quitar ${f.filename}`} onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}><X size={12} weight="bold" aria-hidden="true" /></button></span>)}
            </div><p className="cf-files-total faint num">{fmtBytes(total)} de 3,5 MB</p></div>
          )}
          <div className="cf-sig" aria-label="Firma del mensaje">
            <span className="cf-label">Firma</span>
            <div className="cf-accounts" data-fade="">
              <Chip pressed={!sigId} onClick={() => setSigId(null)}>Sin firma</Chip>
              {sigs.map((s) => <Chip key={s.id} pressed={s.id === sigId} onClick={() => setSigId(s.id)}>{s.name}</Chip>)}
              {!sigs.length && <button type="button" className="link-btn" onClick={() => go('settings', 'firmas')}>Crear una firma</button>}
            </div>
          </div>
          {error && <p className="cf-error field-error" role="alert">{error}</p>}
          <div className="cf-actions">
            <input ref={fileRef} multiple className="sr-only" type="file" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            <IconBtn icon={Paperclip} label="Adjuntar archivos" onClick={() => fileRef.current?.click()} />
            {me.aiEnabled && <Btn variant="tint" disabled={!body.trim() || !!busy} onClick={improve}><AiMark size={17} tone="current" thinking={busy === 'ai'} /> {busy === 'ai' ? 'Mejorando…' : 'Mejorar con IA'}</Btn>}
            <span className="grow" />
            <IconBtn icon={Trash} label="Descartar borrador" onClick={discard} />
            <Btn variant="primary" icon={PaperPlaneRight} kbd={isMac() ? '⌘↵' : 'Ctrl↵'} disabled={!!busy} onClick={send}>{busy === 'send' ? 'Enviando…' : 'Enviar'}</Btn>
          </div>
          <div className="cf-after" aria-label="Después de enviar">
            <span>Después de enviar, la conversación queda</span>
            <Seg size="sm" label="Estado después de enviar" value={after} onChange={setAfter} options={[['esperando', 'Esperando respuesta'], ['pendiente', 'Pendiente'], ['finalizado', 'Finalizada']]} />
          </div>
        </section>
        <section className="compose-preview" aria-label="Vista previa del destinatario">
          <div className="pv-head">
            <h2 className="card-title grow">Así lo recibirá</h2>
            <Seg size="sm" label="Dispositivo" value={device} onChange={setDevice} options={[['escritorio', <SegIco key="d" icon={Desktop}>Escritorio</SegIco>], ['movil', <SegIco key="m" icon={DeviceMobile}>Móvil</SegIco>]]} />
            <Seg size="sm" label="Tema del cliente de correo" value={dark ? 'o' : 'c'} onChange={(v) => setDark(v === 'o')} options={[['c', <Sun key="c" size={14} aria-label="Claro" />], ['o', <Moon key="o" size={14} aria-label="Oscuro" />]]} />
          </div>
          <div className={Q('pv-frame', device === 'movil' && 'is-mobile', dark && 'is-dark')}>
            <p className="pv-caption">En su bandeja de entrada</p>
            <div className="pv-row">
              <span className="pv-av" style={{ background: acct?.color }}>{name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
              <span className="pv-row-text">
                <span className="pv-row-top"><strong>{name}</strong><span>Ahora</span></span>
                <span className="pv-row-subject">{subject || '(sin asunto)'}</span>
                <span className="pv-row-snippet">{body.slice(0, 120) || 'Tu mensaje aparecerá aquí.'}</span>
              </span>
            </div>
            <p className="pv-caption">Al abrirlo</p>
            <div className="pv-mail">
              <div className="pv-mail-head">
                <p className="pv-mail-subject">{subject || '(sin asunto)'}</p>
                <p><span className="pv-k">De</span> {name} &lt;{acct?.email}&gt;</p>
                <p><span className="pv-k">Para</span> {to || 'Destinatario'}</p>
              </div>
              <div className="pv-mail-body"><EmailFrame html={pvHtml} allowImages dark={dark} minHeight={80} /></div>
              {files.length > 0 && <div className="pv-files">{files.map((f, i) => <span key={i} className="pv-file"><Paperclip size={12} aria-hidden="true" /> {f.filename}</span>)}</div>}
            </div>
          </div>
          <p className="pv-note">Vista aproximada de un cliente como Gmail u Outlook. La firma se ve igual que en la configuración de la cuenta de envío.</p>
        </section>
      </div>
    </div>
  );
}
