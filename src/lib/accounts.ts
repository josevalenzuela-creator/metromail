import { and, asc, eq } from 'drizzle-orm';
import { db, schema } from './db';
import { HttpError, type SessionUser } from './session';

export type Mailbox = typeof schema.accounts.$inferSelect;

/** Colores de cuenta, en el orden en que se asignan. */
export const ACCOUNT_COLORS = ['#E8590C', '#6A4BD8', '#0B7A7A', '#1546C9', '#B0306A', '#1F9D55', '#8F4A00'];

export async function userAccounts(userId: string): Promise<Mailbox[]> {
  return db().select().from(schema.accounts).where(eq(schema.accounts.userId, userId)).orderBy(asc(schema.accounts.createdAt));
}

export async function accountFor(user: SessionUser, accountId: string): Promise<Mailbox> {
  const [a] = await db().select().from(schema.accounts).where(and(eq(schema.accounts.id, accountId), eq(schema.accounts.userId, user.id))).limit(1);
  if (!a) throw new HttpError(404, 'Esa cuenta no está conectada a tu MetroMail');
  return a;
}

/** Cuenta principal: la de inicio de sesión. */
export async function primaryAccount(user: SessionUser): Promise<Mailbox> {
  const list = await userAccounts(user.id);
  const a = list.find((x) => x.email === user.email) || list[0];
  if (!a) throw new HttpError(401, 'Tu cuenta de Google no está conectada. Vuelve a entrar.');
  return a;
}

/** Un hilo se identifica por cuenta y por id de Gmail: «<cuenta>_<hilo>». */
export function threadKey(accountId: string, threadId: string) {
  return `${accountId}_${threadId}`;
}

export function parseThreadKey(key: string): { accountId: string; threadId: string } {
  const i = key.lastIndexOf('_');
  if (i < 1) throw new HttpError(400, 'Conversación no válida');
  return { accountId: key.slice(0, i), threadId: key.slice(i + 1) };
}

export async function resolveThread(user: SessionUser, key: string) {
  const { accountId, threadId } = parseThreadKey(decodeURIComponent(key));
  const acct = await accountFor(user, accountId);
  return { acct, threadId };
}

export function defaultLabel(email: string, existing: Mailbox[]) {
  const local = email.split('@')[0];
  const domain = (email.split('@')[1] || '').split('.')[0];
  const base = existing.length === 0 ? domain : local;
  const label = base.charAt(0).toUpperCase() + base.slice(1);
  return label || email;
}
