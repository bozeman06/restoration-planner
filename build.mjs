// Bundles src/ into docs/: one self-contained index.html plus the files a phone needs to install it.
import fs from 'node:fs'; import crypto from 'node:crypto'; import { chromium } from 'playwright-core';
const r = f => fs.readFileSync(f, 'utf8');
const lib = r('node_modules/jspdf/dist/jspdf.umd.min.js').replace(/\/\/# sourceMappingURL.*$/m, '') + '\n;' + r('node_modules/jspdf-autotable/dist/jspdf.plugin.autotable.min.js');
const app = ['vault', 'reports', 'colors', 'app', 'media', 'paint', 'services', 'scan', 'cloud', 'start'].map(f => r(`src/${f}.js`)).join('\n')
  .replace('__VERSION__', JSON.parse(r('package.json')).version).replace('__RELEASED__', new Date().toISOString().slice(0, 10)); // Raise the version in package.json with each release.
// The published app is sealed in a function so nothing in it can be reached from the page or the console.
// Tests use a second build with the names left open.
const out = process.env.TEST_BUILD ? 'test-build' : 'docs';
const scripts = [lib, process.env.TEST_BUILD ? app : `(() => {\n${app}\n})();`].map(s => s.replace(/<\/script/gi, '<\\/script'));
const pdf = ['pdf', 'pdf.worker'].map(f => r(`node_modules/pdfjs-dist/legacy/build/${f}.min.mjs`).replace(/\/\/# sourceMappingURL.*$/m, '').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--'));
const scan = r('node_modules/zxing-wasm/dist/iife/reader/index.js').replace(/\/\/# sourceMappingURL.*$/m, '').replace(/<\/script/gi, '<\\/script');
const csp = ["default-src 'none'", "script-src " + [...scripts, ...pdf, scan].map(s => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`).join(' ') + " 'wasm-unsafe-eval'", // Lets the barcode reader run. It does not allow scripts made from text.
  "style-src 'unsafe-inline'", "img-src 'self' data: blob:", 'media-src blob:', 'font-src data:', "manifest-src 'self'", "worker-src 'self'", "connect-src https://api.dropboxapi.com https://content.dropboxapi.com", "form-action 'none'", "base-uri 'none'"].join('; ');
const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#123f35"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Restoration"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<title>Restoration Planner</title><link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icon-192.png"><link rel="apple-touch-icon" href="apple-touch-icon.png">
<style>${r('src/style.css')}</style></head>
<body><div id="app"></div><div id="toast" role="status" popover="manual"></div><noscript>This app needs JavaScript.</noscript>
<script type="text/plain" id="pdf-lib">${pdf[0]}</script><script type="text/plain" id="pdf-worker">${pdf[1]}</script>
<script type="text/plain" id="scan-lib">${scan}</script><script type="text/plain" id="scan-wasm">${fs.readFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm').toString('base64')}</script>
<script>${scripts[0]}</script><script>${scripts[1]}</script></body></html>`;
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(`${out}/index.html`, html);
fs.writeFileSync(`${out}/sw.js`, r('src/sw.js').replace('__HASH__', crypto.createHash('sha256').update(html).digest('hex').slice(0, 12)));
fs.writeFileSync(`${out}/manifest.webmanifest`, JSON.stringify({ name: 'Restoration Planner', short_name: 'Restoration', description: 'Vehicles, parts, costs and owner history for restoration projects', id: './', start_url: './', scope: './', display: 'standalone', background_color: '#123f35', theme_color: '#123f35',
  icons: [192, 512].map(n => ({ src: `icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any maskable' })) }, null, 1));
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
for (const [f, n] of [['icon-192', 192], ['icon-512', 512], ['apple-touch-icon', 180]]) {
  const p = await b.newPage({ viewport: { width: n, height: n } });
  await p.setContent(`<style>*{margin:0}svg{display:block;width:100vw}</style>${r('src/icon.svg')}`); await p.screenshot({ path: `${out}/${f}.png` }); await p.close();
}
await b.close(); console.log('built', (html.length / 1024 | 0) + ' KB');
