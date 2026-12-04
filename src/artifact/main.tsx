// Punto de entrada del artefacto: la misma interfaz de MetroMail, con un "servidor" local que usa Composio.
import { createRoot } from 'react-dom/client';
import App from '../components/App';
import { handle } from './backend';

const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const path = url.startsWith('/') ? url : (() => { try { const u = new URL(url); return u.origin === location.origin ? u.pathname + u.search : ''; } catch { return ''; } })();
  if (!path.startsWith('/api/')) return realFetch(input, init);
  let body: unknown;
  if (init?.body && typeof init.body === 'string') { try { body = JSON.parse(init.body); } catch { body = undefined; } }
  const r = await handle((init?.method || 'GET').toUpperCase(), path, body);
  return new Response(JSON.stringify(r.json), { status: r.status, headers: { 'content-type': 'application/json' } });
};

function note(text: string) {
  let el = document.getElementById('mm-note');
  if (!el) {
    el = document.createElement('div');
    el.id = 'mm-note';
    el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:9999;max-width:min(520px,calc(100vw - 32px));background:var(--surface-inverse);color:var(--on-inverse);padding:12px 16px;border-radius:14px;font:500 13.5px/1.45 var(--font);box-shadow:var(--shadow-float);transition:opacity .2s';
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.style.opacity = '1';
  clearTimeout((note as unknown as { t?: number }).t);
  (note as unknown as { t?: number }).t = window.setTimeout(() => { el!.style.opacity = '0'; }, 5200);
}

// Enlaces de la app de Vercel que aquí se resuelven distinto.
document.addEventListener('click', async (e) => {
  const a = (e.target as HTMLElement)?.closest?.('a[href^="/api/"]') as HTMLAnchorElement | null;
  if (!a) return;
  e.preventDefault();
  const href = a.getAttribute('href') || '';
  if (href.startsWith('/api/auth/login')) { note('Las cuentas se conectan en Composio: agrega o reconecta tu Gmail allí y luego recarga MetroMail.'); return; }
  if (href.includes('/attachment')) {
    note('Preparando la descarga…');
    const r = await handle('GET', href, undefined);
    const url = (r.json as { url?: string; error?: string }).url;
    if (url && url.startsWith('https://')) { window.open(url, '_blank', 'noopener'); note('Descarga lista. Si no se abrió, permite las ventanas emergentes.'); }
    else note((r.json as { error?: string }).error || 'No se pudo descargar el adjunto');
  }
}, true);

// Tema antes de pintar, igual que la app.
try {
  const t = JSON.parse(localStorage.getItem('metromail.prefs.v1') || '{}').theme || 'system';
  const d = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = d ? 'dark' : 'light';
} catch { document.documentElement.dataset.theme = 'light'; }

if (!location.hash) location.hash = '#/inicio';
createRoot(document.getElementById('root')!).render(<App />);
