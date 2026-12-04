// Empaqueta la interfaz de MetroMail como artefacto de claude.ai (Gmail vía Composio).
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'live', 'dist');
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [path.join(root, 'src/artifact/main.tsx')],
  bundle: true, minify: true, format: 'iife', target: 'es2020', jsx: 'automatic',
  outfile: path.join(out, 'app.js'),
  alias: { '@': path.join(root, 'src') },
  define: { 'process.env.NODE_ENV': '"production"', 'process.env.APP_TIMEZONE': 'undefined' },
  legalComments: 'none', logLevel: 'warning',
});

const font = readFileSync(path.join(root, 'public/fonts/jakarta.woff2')).toString('base64');
const css = readFileSync(path.join(root, 'src/app/globals.css'), 'utf8').replace('url(/fonts/jakarta.woff2)', `url(data:font/woff2;base64,${font})`);
writeFileSync(path.join(out, 'app.css'), css);
writeFileSync(path.join(out, 'index.html'), `<title>MetroMail</title>
<meta name="color-scheme" content="light dark">
<link rel="stylesheet" href="app.css">
<style>html,body{height:100%;margin:0}body{background:var(--bg)}#root{height:100%}.boot{height:100%;display:grid;place-items:center;font:500 14px/1.5 var(--font);color:var(--ink-3)}</style>
<div id="root"><div class="boot">Cargando MetroMail…</div></div>
<script src="app.js"></script>
`);
console.log('ok', (readFileSync(path.join(out, 'app.js')).length / 1024).toFixed(0) + ' KB js');
