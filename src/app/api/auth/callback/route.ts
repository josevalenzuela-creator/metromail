import { NextResponse, type NextRequest } from 'next/server';
import { appUrl, exchangeCode, fetchUserInfo, saveAccountTokens } from '@/lib/google';
import { createSessionToken, getSessionUser, HttpError, SESSION_COOKIE, sessionCookieOptions } from '@/lib/session';
import { upsertUserOnLogin } from '@/lib/org';
import { ACCOUNT_COLORS, defaultLabel, userAccounts } from '@/lib/accounts';

function fail(msg: string, add = false) {
  return NextResponse.redirect(add ? `${appUrl()}/app#/configuracion/cuentas?error=${encodeURIComponent(msg)}` : `${appUrl()}/?error=${encodeURIComponent(msg)}`);
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const expected = req.cookies.get('mm_oauth_state')?.value;
  const add = !!expected?.endsWith('.add');
  const err = url.searchParams.get('error');
  if (err) return fail(err === 'access_denied' ? 'Cancelaste el acceso a Google.' : `Google devolvió un error: ${err}`, add);
  const code = url.searchParams.get('code'), state = url.searchParams.get('state');
  if (!code || !state || !expected || state !== expected) return fail('La sesión de inicio expiró. Intenta de nuevo.', add);
  try {
    const tokens = await exchangeCode(code);
    if (!tokens.scope.includes('gmail.modify')) return fail('Debes aceptar el acceso a Gmail para usar MetroMail.', add);
    const info = await fetchUserInfo(tokens.access_token);
    if (!info.email || info.email_verified === false) return fail('La cuenta de Google no tiene un correo verificado.', add);
    const email = info.email.toLowerCase();

    if (add) {
      // Agregar otra cuenta a la persona que ya tiene sesión.
      const me = await getSessionUser();
      if (!me) return fail('Tu sesión expiró. Entra de nuevo y luego agrega la cuenta.');
      const existing = await userAccounts(me.id);
      const isNew = !existing.some((a) => a.email === email);
      await saveAccountTokens(me.id, email, tokens, { label: defaultLabel(email, existing), color: ACCOUNT_COLORS[existing.length % ACCOUNT_COLORS.length] });
      const res = NextResponse.redirect(`${appUrl()}/app#/configuracion/cuentas?${isNew ? 'added' : 'reconnected'}=${encodeURIComponent(email)}`);
      res.cookies.delete('mm_oauth_state');
      return res;
    }

    const user = await upsertUserOnLogin(info);
    const existing = await userAccounts(user.id);
    await saveAccountTokens(user.id, email, tokens, { label: defaultLabel(email, existing.filter((a) => a.email !== email)), color: ACCOUNT_COLORS[0] });
    const res = NextResponse.redirect(`${appUrl()}/app`);
    res.cookies.set(SESSION_COOKIE, await createSessionToken(user.id), sessionCookieOptions);
    res.cookies.delete('mm_oauth_state');
    return res;
  } catch (e) {
    console.error(e);
    return fail(e instanceof HttpError ? e.message : 'No se pudo completar el acceso.', add);
  }
}
