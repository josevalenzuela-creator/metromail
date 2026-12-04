import { and, eq, sql } from 'drizzle-orm';
import { api, HttpError, requireUser } from '@/lib/session';
import { db, schema } from '@/lib/db';
import { accountFor } from '@/lib/accounts';
import { revokeToken } from '@/lib/google';

type Ctx = { params: Promise<{ id: string }> };
const HEX = /^#[0-9a-fA-F]{6}$/;

/** Ajustes de una cuenta: nombre, color, nombre visible, firmas, bandeja unificada e indicadores. */
export const PUT = api(async (req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const acct = await accountFor(user, (await ctx.params).id);
  const b = await req.json();
  const set: Record<string, unknown> = {};
  if (typeof b.label === 'string' && b.label.trim()) set.label = b.label.trim().slice(0, 40);
  if (typeof b.color === 'string' && HEX.test(b.color)) set.color = b.color;
  if ('displayName' in b) set.displayName = b.displayName ? String(b.displayName).trim().slice(0, 80) : null;
  for (const k of ['sigNewId', 'sigReplyId'] as const) {
    if (!(k in b)) continue;
    if (!b[k]) { set[k] = null; continue; }
    const [sig] = await db().select({ id: schema.signatures.id }).from(schema.signatures).where(and(eq(schema.signatures.id, b[k]), eq(schema.signatures.userId, user.id))).limit(1);
    if (!sig) throw new HttpError(400, 'Esa firma no existe');
    set[k] = sig.id;
  }
  if ('unified' in b) set.unified = !!b.unified;
  if ('orgMetrics' in b) set.orgMetrics = !!b.orgMetrics;
  if (Object.keys(set).length) await db().update(schema.accounts).set(set).where(eq(schema.accounts.id, acct.id));
  return Response.json({ ok: true });
});

/** Desconecta una cuenta adicional. La de inicio de sesión no se puede quitar. */
export const DELETE = api(async (_req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const acct = await accountFor(user, (await ctx.params).id);
  if (acct.email === user.email) throw new HttpError(400, 'Es tu cuenta de inicio de sesión: no se puede desconectar.');
  await revokeToken(acct.refreshToken);
  await db().update(schema.tasks).set({ shareEmail: false }).where(eq(schema.tasks.threadAccountId, acct.id));
  await db().delete(schema.accounts).where(eq(schema.accounts.id, acct.id));
  const [{ n }] = await db().select({ n: sql<number>`count(*)::int` }).from(schema.accounts).where(eq(schema.accounts.userId, user.id));
  return Response.json({ ok: true, remaining: n });
});
