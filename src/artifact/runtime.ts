// Acceso a las capacidades del artefacto: conectores (Composio), IA (sample) y base de datos (db).
/* eslint-disable @typescript-eslint/no-explicit-any */

export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

const SERVER = 'Composio MCP';
let mcpP: Promise<any> | null = null;
let sampleP: Promise<any> | null = null;
let dbP: Promise<any> | null = null;

const use = (name: string): Promise<any> => {
  const c = (window as any).claude;
  return c && typeof c.use === 'function' ? c.use(name).catch(() => null) : Promise.resolve(null);
};
export const mcp = () => (mcpP ||= use('mcp'));
export const sampler = () => (sampleP ||= use('sample'));
export const dbcap = () => (dbP ||= use('db'));

/** Traduce los errores del conector a mensajes con la acción que los arregla. */
export function connectorError(e: any): HttpError {
  if (e instanceof HttpError) return e;
  const code = e && e.code;
  const msg: Record<string, string> = {
    needs_reauth: 'La conexión con Composio expiró. Reconecta «Composio MCP» en claude.ai → Configuración → Conectores.',
    server_not_connected: 'Agrega el conector «Composio MCP» en claude.ai → Configuración → Conectores.',
    selection_required: 'Tienes más de un conector Composio: elige cuál usar en el aviso de claude.ai y recarga.',
    not_in_manifest: 'No diste permiso a esta página para usar Composio. Recarga y acepta el permiso.',
    consent_required: 'No diste permiso a esta página para usar Composio. Recarga y acepta el permiso.',
    blocked_by_policy: 'La política de tu organización bloquea esta herramienta de Composio.',
    approval_required: 'La política de tu organización exige aprobar esta herramienta.',
    server_unavailable: 'Composio no responde ahora mismo. Reintenta en unos segundos.',
    not_granted: 'Esta vista no puede usar conectores. Abre MetroMail en claude.ai.',
    capability_disabled: 'Esta vista no puede usar conectores. Abre MetroMail en claude.ai.',
  };
  return new HttpError(code === 'server_unavailable' ? 503 : 502, msg[code] || (e && e.message) || 'Composio no respondió');
}

const asObj = (x: any) => { if (typeof x === 'string') { try { return JSON.parse(x); } catch { return { text: x }; } } return x || {}; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(tool: string, input: unknown): Promise<any> {
  const m = await mcp();
  if (!m) throw new HttpError(503, 'Esta vista no puede usar conectores. Abre MetroMail en claude.ai con el conector Composio activo.');
  const once = async () => asObj((await m.callTool(SERVER, tool, input, { cache: false })).payload);
  try { return await once(); } catch (e: any) {
    if (e && e.retryable && tool !== 'COMPOSIO_MULTI_EXECUTE_TOOL_WRITE') { await sleep((e.retryAfterMs || 1200) + Math.random() * 600); try { return await once(); } catch (e2) { throw connectorError(e2); } }
    throw connectorError(e);
  }
}

let session: string | null = null;
export type GmailAccount = { id: string; alias: string; email: string; name: string; isDefault: boolean };

/** Cuentas de Gmail conectadas en Composio. */
export async function gmailAccounts(): Promise<GmailAccount[]> {
  const p = await call('COMPOSIO_SEARCH_TOOLS', { queries: [{ use_case: 'fetch recent gmail inbox emails' }], session: { generate_id: true } });
  const d = p.data || p;
  session = (d.session && d.session.id) || session;
  const gm = (d.toolkit_connection_statuses || []).find((t: any) => t.toolkit === 'gmail');
  if (!gm) throw new HttpError(404, 'No hay Gmail conectado en Composio. Conecta tus cuentas desde Composio y recarga.');
  return (gm.accounts || []).filter((a: any) => !a.status || a.status === 'ACTIVE').map((a: any) => ({
    id: a.id, alias: a.alias || a.user_info?.email || a.id, email: String(a.user_info?.email || '').toLowerCase(), name: a.user_info?.name || '', isDefault: !!a.is_default,
  }));
}

/**
 * Ejecuta UNA herramienta de Gmail en una cuenta. Una llamada por herramienta mantiene la
 * respuesta pequeña: con varias juntas, Composio la recorta y se pierden los correos.
 */
export async function gmailTool(account: string, tool: string, args: Record<string, unknown>): Promise<any> {
  const input: Record<string, unknown> = { tools: [{ tool_slug: tool, account, arguments: args }], sync_response_to_workbench: false, current_step: tool };
  if (session) input.session_id = session;
  const p = await call('COMPOSIO_MULTI_EXECUTE_TOOL', input);
  const d = p.data || p;
  const r = (d.results || [])[0];
  const resp = r?.response;
  if (!resp) throw new HttpError(502, p.error || 'Composio no devolvió resultado');
  if (resp.successful === false) throw new HttpError(502, typeof resp.error === 'string' ? resp.error : 'Gmail rechazó la operación');
  return resp.data ?? resp.data_preview ?? {};
}

// ---------- IA ----------
export async function ai(system: string, prompt: string): Promise<string> {
  const s = await sampler();
  if (!s) throw new HttpError(400, 'La IA no está disponible en esta vista.');
  try { const r = await s([{ role: 'user', content: `${system}\n\n${prompt}` }], { modelTier: 'default', cache: false }); return String(r.text || '').trim(); }
  catch (e: any) {
    if (e?.code === 'not_granted') throw new HttpError(403, 'No diste permiso para usar la IA en esta página.');
    if (e?.code === 'rate_limited') throw new HttpError(429, 'Demasiadas solicitudes a la IA. Espera un momento.');
    throw new HttpError(502, e?.message || 'La IA no respondió');
  }
}

// ---------- Almacenamiento (db del artefacto, o el navegador como respaldo) ----------
const LS = 'metromail.store.v1:';
const mem = new Map<string, any>();
type Col = 'kv' | 'states' | 'tasks' | 'sigs' | 'projects' | 'ai';

export const store = {
  async get<T = any>(col: Col, id: string): Promise<T | null> {
    const k = col + '/' + id;
    if (mem.has(k)) return mem.get(k);
    const db = await dbcap();
    let v: any = null;
    if (db) { try { const s = await db.doc(k).get(); v = s.exists ? s.data() : null; } catch { v = null; } }
    else { try { v = JSON.parse(localStorage.getItem(LS + k) || 'null'); } catch { v = null; } }
    if (v) v = JSON.parse(JSON.stringify(v));
    mem.set(k, v);
    return v;
  },
  async set(col: Col, id: string, data: Record<string, unknown>) {
    const k = col + '/' + id;
    mem.set(k, data);
    const db = await dbcap();
    if (db) await db.doc(k).set(JSON.parse(JSON.stringify(data)));
    else { try { localStorage.setItem(LS + k, JSON.stringify(data)); } catch { /* sin espacio */ } }
  },
  async del(col: Col, id: string) {
    const k = col + '/' + id;
    mem.delete(k);
    const db = await dbcap();
    if (db) await db.doc(k).delete();
    else { try { localStorage.removeItem(LS + k); } catch { /* nada */ } }
  },
  async all<T = any>(col: Col): Promise<T[]> {
    const db = await dbcap();
    let out: any[] = [];
    if (db) {
      try { const s = await db.collection(col).limit(1000).get(); out = s.docs.map((d: any) => JSON.parse(JSON.stringify(d.data()))); } catch { out = []; }
    } else {
      try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith(LS + col + '/')) out.push(JSON.parse(localStorage.getItem(k) || 'null')); } } catch { out = []; }
    }
    out = out.filter(Boolean);
    return out;
  },
};
export const safeId = (s: string) => s.replace(/[^A-Za-z0-9_\-.~:@+]/g, '-').slice(0, 190);
