import { chromium } from './license-key.mjs'; import http from 'node:http'; import fs from 'node:fs';
const html = fs.readFileSync('test-live/index.html');
const srv = http.createServer((q, s) => { s.setHeader('content-type', 'text/html'); if (q.url.startsWith('/app')) return s.end(html); s.end(`<iframe style="width:1200px;height:690px" sandbox="${decodeURIComponent(q.url.split('?')[1] || '')}" src="/app"></iframe>`); }).listen(0);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const cases = { 'top file': null, 'sandbox same-origin, no forms': 'allow-scripts allow-same-origin', 'sandbox same-origin + forms': 'allow-scripts allow-same-origin allow-forms', 'sandbox opaque': 'allow-scripts' };
await Promise.all(Object.entries(cases).flatMap(([n, s]) => ['click', 'enter'].map(async how => {
  const p = await (await b.newContext()).newPage(); p.setDefaultTimeout(5000); const log = [];
  p.on('console', m => m.type() === 'error' && log.push(m.text().slice(0, 160))); p.on('pageerror', e => log.push(e.message));
  let f = p;
  if (s == null) await p.goto('file://' + process.cwd() + '/test-live/index.html'); else { await p.goto(`http://localhost:${srv.address().port}/?${encodeURIComponent(s)}`); f = p.frames()[1]; }
  if (s != null) { const ok = await f.getByText('Open the app in its own window').waitFor().then(() => true, () => false); console.log(`${ok ? 'ok ' : 'FAIL '} refuses to run in: ${n}`); return p.close(); }
  let r; try { await f.getByRole('button', { name: 'Skip for now' }).click(); await f.getByRole('button', { name: 'Add a vehicle' }).click(); await f.locator('#f-make').fill('Ford');
    how === 'click' ? await f.getByRole('button', { name: 'Save', exact: true }).click() : await f.locator('#f-make').press('Enter'); await f.getByRole('heading', { name: 'Ford' }).waitFor(); r = 'SAVED'; }
  catch (e) { r = 'NOT SAVED: ' + e.message.slice(0, 500) + (await f.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 160); }
  console.log(`${r === 'SAVED' ? 'ok ' : 'FAIL '} ${n} / ${how}: ${r}`, log);
})));
await b.close(); srv.close();
