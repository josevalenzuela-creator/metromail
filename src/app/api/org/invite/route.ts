import { api, HttpError, requireUser } from '@/lib/session';
import { primaryAccount } from '@/lib/accounts';
import { buildMime, toBase64Url } from '@/lib/mime';
import { sendRaw } from '@/lib/gmail';
import { appUrl } from '@/lib/google';
import { escapeHtml } from '@/lib/signature';

/** Invita a una persona de la organización: le envía el enlace desde tu propio Gmail. */
export const POST = api(async (req: Request) => {
  const user = await requireUser();
  const { email } = await req.json();
  const to = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new HttpError(400, 'Escribe un correo válido');
  const allowed = (process.env.ALLOWED_DOMAINS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (allowed.length && !allowed.includes(to.split('@')[1])) throw new HttpError(400, `Solo pueden entrar cuentas de ${allowed.join(', ')}.`);
  const acct = await primaryAccount(user);
  const who = user.name || user.email;
  const link = appUrl();
  const text = `${who} te invita a MetroMail, el correo del equipo con seguimientos, tareas y SLA de respuesta.\n\nEntra con tu cuenta de Google de la empresa: ${link}\n\nTu bandeja nunca se comparte: solo ves las tareas donde te agreguen.`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.55;color:#202124"><p>${escapeHtml(who)} te invita a <b>MetroMail</b>, el correo del equipo con seguimientos, tareas y SLA de respuesta.</p><p><a href="${link}" style="display:inline-block;background:#F05A00;color:#fff;padding:10px 16px;border-radius:999px;text-decoration:none;font-weight:600">Entrar con Google</a></p><p style="font-size:12px;color:#5e5f67">Tu bandeja nunca se comparte: solo ves las tareas donde te agreguen.</p></div>`;
  await sendRaw(acct.id, toBase64Url(buildMime({ from: user.name ? `${user.name} <${acct.email}>` : acct.email, to, subject: `${who} te invita a MetroMail`, text, html })));
  return Response.json({ ok: true });
});
