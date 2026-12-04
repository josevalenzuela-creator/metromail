// Utilidades de Gmail para el navegador (equivalentes a src/lib/gmail.ts y thread.ts, sin Node).
/* eslint-disable @typescript-eslint/no-explicit-any */
import DOMPurify from 'dompurify';

export type GHeader = { name: string; value: string };
export type GPart = { partId?: string; mimeType: string; filename?: string; headers?: GHeader[]; body?: { size: number; data?: string; attachmentId?: string }; parts?: GPart[] };
export type GMessage = { id: string; threadId: string; labelIds?: string[]; snippet?: string; internalDate: string; payload: GPart; messageText?: string };
export type Addr = { name: string; email: string };

export function header(m: { payload?: GPart }, name: string): string {
  const h = m.payload?.headers?.find((x) => x.name.toLowerCase() === name.toLowerCase());
  return h?.value ?? '';
}
export function parseAddress(raw: string): Addr {
  const s = (raw || '').trim();
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim() || m[2].trim(), email: m[2].trim().toLowerCase() };
  return { name: s, email: s.toLowerCase() };
}
export function parseAddressList(raw: string): Addr[] {
  if (!raw) return [];
  const out: string[] = [];
  let cur = '', q = false, a = false;
  for (const ch of raw) {
    if (ch === '"') q = !q;
    if (ch === '<') a = true;
    if (ch === '>') a = false;
    if (ch === ',' && !q && !a) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.filter((x) => x.trim()).map(parseAddress);
}
export function decodeEntities(s: string): string {
  return (s || '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[͏‌­​]+/g, '').replace(/\s{2,}/g, ' ').trim();
}
function b64bytes(data: string): Uint8Array {
  const s = atob(data.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((data.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
function decodeText(p: GPart): string {
  if (!p.body?.data) return '';
  const ct = p.headers?.find((h) => h.name.toLowerCase() === 'content-type')?.value || '';
  const cs = (ct.match(/charset="?([^";]+)"?/i)?.[1] || 'utf-8').toLowerCase();
  const bytes = b64bytes(p.body.data);
  try { return new TextDecoder(cs === 'us-ascii' ? 'utf-8' : cs).decode(bytes); } catch { return new TextDecoder('utf-8').decode(bytes); }
}
export type Attachment = { filename: string; mimeType: string; size: number; attachmentId: string; contentId?: string; inline: boolean; messageId: string };
export function extractBody(msg: GMessage) {
  let html = '', text = '';
  const attachments: Attachment[] = [];
  const walk = (p: GPart) => {
    const disp = p.headers?.find((h) => h.name.toLowerCase() === 'content-disposition')?.value || '';
    const cid = p.headers?.find((h) => h.name.toLowerCase() === 'content-id')?.value?.replace(/[<>]/g, '');
    if (p.body?.attachmentId && (p.filename || cid)) attachments.push({ filename: p.filename || 'adjunto', mimeType: p.mimeType, size: p.body.size, attachmentId: p.body.attachmentId, contentId: cid, inline: /inline/i.test(disp) || (!!cid && !p.filename), messageId: msg.id });
    else if (p.mimeType === 'text/html' && !p.filename && p.body?.data) html += decodeText(p);
    else if (p.mimeType === 'text/plain' && !p.filename && p.body?.data) text += decodeText(p);
    p.parts?.forEach(walk);
  };
  if (msg.payload) walk(msg.payload);
  return { html, text, attachments };
}
export const isFromMe = (m: { labelIds?: string[]; payload?: GPart }, me: string) => (m.labelIds || []).includes('SENT') || parseAddress(header(m, 'From')).email === me.toLowerCase();
export const isToMe = (m: { payload?: GPart }, me: string) => parseAddressList(header(m, 'To')).some((a) => a.email === me.toLowerCase());

export function htmlToText(html: string): string {
  const d = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h\d)>/gi, '\n'), 'text/html');
  d.querySelectorAll('style,script,head').forEach((x) => x.remove());
  return (d.body?.textContent || '').replace(/ /g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
export function stripQuoted(text: string): string {
  const cut = text.search(/\n(El .{5,120} escribió:|On .{5,120} wrote:|-{2,} ?Mensaje original|De: .+\nEnviado:|From: .+\nSent:)/);
  return (cut > 0 ? text.slice(0, cut) : text).trim();
}
export function sanitizeMail(html: string): string {
  return DOMPurify.sanitize(html, { WHOLE_DOCUMENT: false, FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'meta', 'link', 'base'], FORBID_ATTR: ['srcset'], ALLOW_DATA_ATTR: false, ADD_ATTR: ['target'] });
}

/** Mensaje de Composio → mensaje con forma de la API de Gmail. */
export function toGMessage(m: any): GMessage {
  return { id: m.messageId || m.id, threadId: m.threadId, labelIds: m.labelIds || [], snippet: m.preview?.body || m.snippet || '', internalDate: String(Date.parse(m.messageTimestamp || '') || Number(m.internalDate) || Date.now()), payload: m.payload || { mimeType: 'text/plain', headers: [] }, messageText: m.messageText };
}

export type MessageView = {
  id: string; from: Addr; to: Addr[]; cc: Addr[]; date: string; subject: string; html: string; text: string; mine: boolean;
  attachments: { filename: string; mimeType: string; size: number; attachmentId: string; messageId: string }[]; messageIdHeader: string; references: string;
};

export function messageView(m: GMessage, me: string, cidMap: Record<string, string> = {}): MessageView {
  const { html, text, attachments } = extractBody(m);
  let body = html;
  for (const [cid, url] of Object.entries(cidMap)) body = body.split(`cid:${cid}`).join(url);
  return {
    id: m.id,
    from: parseAddress(header(m, 'From')),
    to: parseAddressList(header(m, 'To')),
    cc: parseAddressList(header(m, 'Cc')),
    date: new Date(Number(m.internalDate)).toISOString(),
    subject: header(m, 'Subject'),
    html: body ? sanitizeMail(body) : '',
    text: text || (html ? htmlToText(html) : m.messageText || ''),
    mine: isFromMe(m, me),
    attachments: attachments.filter((a) => !a.inline || !a.contentId || !html.includes(`cid:${a.contentId}`)).map(({ filename, mimeType, size, attachmentId, messageId }) => ({ filename, mimeType, size, attachmentId, messageId })),
    messageIdHeader: header(m, 'Message-ID') || header(m, 'Message-Id'),
    references: header(m, 'References'),
  };
}

export function threadText(view: { messages: MessageView[] }, myName: string): string {
  return view.messages.slice(-8).map((m) => {
    const who = m.mine ? `${myName} (yo)` : `${m.from.name} <${m.from.email}>`;
    return `--- ${who}, ${new Date(m.date).toLocaleString('es-CL', { timeZone: 'America/Santiago' })}\n${stripQuoted(m.text || htmlToText(m.html)).slice(0, 4000)}`;
  }).join('\n\n');
}

export function categorize(labelIds: string[], fromEmail: string, myDomain: string, supplierDomains: string[]): string {
  if (labelIds.some((l) => ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS'].includes(l))) return 'Boletines';
  if (labelIds.includes('CATEGORY_UPDATES')) return 'Notificaciones';
  const d = fromEmail.split('@')[1] || '';
  if (d === myDomain || d.endsWith('.' + myDomain)) return 'Equipo';
  if (supplierDomains.some((s) => d === s || d.endsWith('.' + s))) return 'Proveedores';
  if (/^(no-?reply|noreply|notifications?|mailer-daemon|postmaster|alerts?)@/i.test(fromEmail)) return 'Notificaciones';
  return 'Clientes';
}

// ---------- Firmas ----------
export type SignatureLike = { id?: string; name: string; type: string; body: string; html: string; imageData: string | null; imageWidth: number; imagePos: string };
export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const textToHtml = (s: string) => escapeHtml(s).replace(/\r?\n/g, '<br>');
export function sanitizeSignature(html: string): { html: string; warnings: string[] } {
  const w = new Set<string>();
  if (/<script/i.test(html)) w.add('Se quitaron scripts: los clientes de correo los bloquean.');
  if (/<style/i.test(html)) w.add('Se quitó <style>: usa estilos en línea (style="…").');
  if (/\son\w+\s*=/i.test(html)) w.add('Se quitaron eventos JavaScript (onclick, onload…).');
  if (/<(form|input|button|iframe)/i.test(html)) w.add('Se quitaron formularios o iframes.');
  if (/src\s*=\s*["']?data:image/i.test(html)) w.add('Hay imágenes en base64: Gmail no las muestra. Usa una dirección https.');
  if (/src\s*=\s*["']?http:/i.test(html)) w.add('Hay imágenes por http: muchos clientes las bloquean. Usa https.');
  if (html.length > 10000) w.add(`Tiene ${html.length.toLocaleString('es-CL')} caracteres; Gmail acepta firmas de hasta 10.000.`);
  const clean = DOMPurify.sanitize(html, { ALLOWED_TAGS: ['a', 'b', 'strong', 'i', 'em', 'u', 'br', 'p', 'div', 'span', 'table', 'tbody', 'thead', 'tr', 'td', 'th', 'img', 'font', 'small', 'hr', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'center', 'blockquote'], ALLOWED_ATTR: ['style', 'align', 'valign', 'width', 'height', 'bgcolor', 'color', 'border', 'cellpadding', 'cellspacing', 'href', 'title', 'target', 'src', 'alt'] });
  return { html: clean, warnings: [...w] };
}
/** Firma lista para enviar. Las imágenes van en línea (data URI), visibles en la vista previa. */
export function signatureHtml(sig: SignatureLike | null | undefined): { html: string; text: string } {
  if (!sig) return { html: '', text: '' };
  const lines = (sig.body || '').split('\n');
  const textHtml = (boldFirst: boolean) => lines.map((l, i) => (boldFirst && i === 0 ? `<b>${escapeHtml(l)}</b>` : escapeHtml(l))).join('<br>');
  const wrap = 'font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.45;color:#202124';
  if (sig.type === 'html') return { html: `<div style="${wrap}">${sanitizeSignature(sig.html || '').html}</div>`, text: htmlToText(sig.html || '') };
  if (sig.type === 'imagen' && sig.imageData && /^data:image\/(png|jpeg|gif|webp);base64,/.test(sig.imageData)) {
    const img = `<img src="${sig.imageData}" alt="${escapeHtml(sig.name)}" width="${sig.imageWidth}" style="display:block;width:${sig.imageWidth}px;max-width:100%;height:auto;border:0">`;
    const txt = sig.body?.trim() ? textHtml(true) : '';
    let html: string;
    if (!txt) html = img;
    else if (sig.imagePos === 'izquierda') html = `<table cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding-right:14px">${img}</td><td valign="middle" style="padding-left:14px;border-left:2px solid #C9D1DA">${txt}</td></tr></table>`;
    else if (sig.imagePos === 'abajo') html = `<div>${txt}</div><div style="margin-top:8px">${img}</div>`;
    else html = `<div style="margin-bottom:8px">${img}</div><div>${txt}</div>`;
    return { html: `<div style="${wrap}">${html}</div>`, text: sig.body || '' };
  }
  return { html: `<div style="${wrap}">${textHtml(sig.type === 'imagen')}</div>`, text: sig.body || '' };
}
export function validateSig(b: any) {
  const bad = (s: number, m: string) => { const e: any = new Error(m); e.status = s; throw e; };
  if (!b.name?.trim()) bad(400, 'Ponle un nombre a la firma');
  if (!['texto', 'imagen', 'html'].includes(b.type)) bad(400, 'Tipo de firma no válido');
  if (b.imageData && !/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(b.imageData)) bad(400, 'Imagen no válida: usa PNG, JPG, GIF o WebP');
  if (b.imageData && b.imageData.length > 200_000) bad(413, 'La imagen pesa más de 150 KB. Usa una más liviana.');
  return {
    name: b.name.trim().slice(0, 80), type: b.type, body: (b.body || '').slice(0, 2000), html: (b.html || '').slice(0, 20000),
    imageData: b.type === 'imagen' ? b.imageData || null : null, imageWidth: Math.max(40, Math.min(320, Number(b.imageWidth) || 120)),
    imagePos: ['izquierda', 'arriba', 'abajo'].includes(b.imagePos || '') ? b.imagePos : 'izquierda',
  };
}
