import { eq } from 'drizzle-orm';
import { api, requireUser } from '@/lib/session';
import { getSettings } from '@/lib/settings';
import { getOrg, orgMembers } from '@/lib/org';
import { aiEnabled } from '@/lib/ai';
import { db, schema } from '@/lib/db';
import { userAccounts } from '@/lib/accounts';

export const GET = api(async () => {
  const user = await requireUser();
  const [settings, org, members, sigs, accts] = await Promise.all([
    getSettings(user.id),
    getOrg(user.domain),
    orgMembers(user.domain),
    db().select({ id: schema.signatures.id, name: schema.signatures.name, type: schema.signatures.type }).from(schema.signatures).where(eq(schema.signatures.userId, user.id)),
    userAccounts(user.id),
  ]);
  return Response.json({
    user: { id: user.id, email: user.email, name: user.name, picture: user.picture, role: user.role, area: user.area, domain: user.domain },
    settings,
    org,
    members: members.map((m) => ({ email: m.email, name: m.name, role: m.role, area: m.area })),
    signatures: sigs,
    accounts: accts.map((a) => ({
      id: a.id, email: a.email, label: a.label, color: a.color, provider: a.provider, displayName: a.displayName,
      sigNewId: a.sigNewId, sigReplyId: a.sigReplyId, unified: a.unified, orgMetrics: a.orgMetrics,
      lastSyncAt: a.lastSyncAt?.toISOString() || null, primary: a.email === user.email,
    })),
    aiEnabled: aiEnabled(),
  });
});
