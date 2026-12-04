import { NextResponse } from 'next/server';
import { authUrl } from '@/lib/google';
import { randomToken } from '@/lib/crypto';
import { api, getSessionUser } from '@/lib/session';

/** Inicia el acceso con Google. Con ?add=1 (y sesión activa) conecta una cuenta adicional. */
export const GET = api(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const add = sp.get('add') === '1' && !!(await getSessionUser());
  const state = randomToken() + (add ? '.add' : '');
  const res = NextResponse.redirect(authUrl(state, { addAccount: add, loginHint: sp.get('hint') || undefined }));
  res.cookies.set('mm_oauth_state', state, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 600 });
  return res;
});
