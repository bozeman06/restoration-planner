// Inventory, manuals, photos, videos, icons and full backups.
import { chromium } from './license-key.mjs'; import http from 'node:http'; import fs from 'node:fs'; import assert from 'node:assert/strict'; import path from 'node:path'; import os from 'node:os';
const docs = path.resolve('test-build'), shots = path.resolve('shots'), fx = n => path.resolve('test/fixtures', n); fs.mkdirSync(shots, { recursive: true });
let old = null;
const srv = http.createServer((q, s) => { const f = path.join(docs, q.url === '/' ? 'index.html' : path.basename(q.url)); if (!fs.existsSync(f) || (old && q.url !== '/')) { s.writeHead(404); return s.end(); } s.setHeader('content-type', { html: 'text/html', js: 'text/javascript', png: 'image/png' }[f.split('.').pop()] || 'application/manifest+json'); s.end(old || fs.readFileSync(f)); }).listen(0);
const url = `http://localhost:${srv.address().port}/`, b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }), problems = [];
const page = async o => { const c = await b.newContext({ acceptDownloads: true, locale: 'en-US', viewport: { width: 1280, height: 850 }, ...o }); await c.addInitScript(() => addEventListener('DOMContentLoaded', () => { try { authorize = async () => 'recent'; } catch { /* old build */ } })); const p = await c.newPage(); p.setDefaultTimeout(8000); p.on('console', m => m.type() === 'error' && problems.push(m.text().slice(0, 300))); p.on('pageerror', e => problems.push('PAGEERROR ' + e.message)); return p; };
const T = async (n, f) => { try { await f(); console.log('ok  ', n); } catch (e) { console.log('FAIL', n, '\n', e.message.slice(0, 700)); process.exitCode = 1; } };
const btn = (p, n) => p.getByRole('button', { name: n, exact: true });
const nav = async (p, n) => { const b = p.locator('nav').getByRole('button', { name: n, includeHidden: true }); await b.waitFor({ state: 'attached' }); if (await b.isVisible()) return b.click(); await p.locator('.morebtn').click(); await p.locator('.moremenu').getByRole('button', { name: n }).click(); };
const fill = async (p, o) => { for (const [k, v] of Object.entries(o)) await p.locator('#f-' + k).fill(v); };
const up = async (p, act, files) => { const [fc] = await Promise.all([p.waitForEvent('filechooser'), act()]); await fc.setFiles(files); };
const dl = async (p, act) => { const [d] = await Promise.all([p.waitForEvent('download'), act()]); const f = path.join(os.tmpdir(), 'm-' + d.suggestedFilename()); await d.saveAs(f); return f; };
const isRed = async p => p.evaluate(() => { const c = document.querySelector('.pdfpage canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 100) n++; return n; });

const p = await page();
old = fs.existsSync('/tmp/old.html') ? fs.readFileSync('/tmp/old.html') : null;
await p.goto(url); await btn(p, 'Skip for now').click(); await btn(p, 'Add a vehicle').click(); await fill(p, { year: '1972', make: 'Chevrolet', model: 'C10' }); await btn(p, 'Save').click(); await p.getByText('Vehicle added').waitFor();
await nav(p, 'Parts'); await btn(p, 'Add a part').click(); await fill(p, { name: 'Winch', number: 'W-9', price: '400' }); await p.locator('#f-status').selectOption('Installed'); await btn(p, 'Save').click(); await p.getByText('Part added').waitFor();
await T('data from the published version survives the update', async () => { old = null; await p.reload(); await p.getByRole('heading', { name: '1972 Chevrolet C10' }).waitFor(); await nav(p, 'Inventory'); });
await T('inventory item, and installed parts copied once', async () => {
  await btn(p, 'Copy into inventory').click(); await btn(p, 'Winch').waitFor(); assert.equal(await btn(p, 'Copy into inventory').count(), 0);
  await btn(p, 'Add an item').click(); await fill(p, { name: 'CD receiver', brand: 'Pioneer', model: 'DEH-1', serial: 'SN77', category: 'Audio and electronics', location: 'Dash', installed: '2024-05-04', notes: 'See www.example.com/radio' }); await btn(p, 'Save').click(); await btn(p, 'CD receiver').waitFor();
});
await T('manual attached to an item opens in the reader', async () => {
  await up(p, () => btn(p, 'Add a manual for CD receiver').click(), fx('CD_receiver_manual.pdf'));
  await p.locator('.inv .manual').waitFor(); await p.getByText('For CD receiver').waitFor(); await p.screenshot({ path: shots + '/inventory.png' });
  await p.locator('.inv .manual').click(); await p.locator('.pdfpage canvas').first().waitFor(); assert(await isRed(p) > 50); assert.equal(await p.locator('.where').innerText(), 'Page 1 of 30');
  assert.equal(await p.locator('.pdfpage a').first().getAttribute('href'), 'https://example.com/support'); await p.screenshot({ path: shots + '/reader.png' });
  await p.evaluate(() => { document.querySelector('.pdfpages').scrollTop = 1e6; }); await p.getByText('Page 30 of 30').waitFor(); await p.waitForFunction(() => document.querySelector('[data-n="30"] canvas') && !document.querySelector('[data-n="1"] canvas'));
  await btn(p, 'Zoom in').click(); await p.waitForFunction(() => document.querySelector('.pdfpage canvas')); await btn(p, 'Close').click();
});
await T('page-level upload asks what it is for; link can change; wrong type refused', async () => {
  await up(p, () => btn(p, 'Upload a manual').click(), fx('CD_receiver_manual.pdf')); await p.locator('dialog select').selectOption({ label: 'Winch' }); await btn(p, 'Add').click(); await p.getByText('For Winch').waitFor();
  await p.locator('.allmanuals li', { hasText: 'For Winch' }).getByRole('button', { name: /^Edit/ }).click(); await p.getByLabel('Title').fill('Winch guide'); await p.getByLabel('Linked to').selectOption(''); await btn(p, 'Save').click(); await p.locator('.allmanuals').getByText('Not linked').waitFor();
  await up(p, () => btn(p, 'Add a manual for Winch').click(), fx('notes.txt')); await p.getByText('notes.txt is not a PDF').waitFor(); await btn(p, 'OK').click();
});
await T('photos and videos on the vehicle page', async () => {
  await nav(p, 'Vehicle'); await up(p, () => btn(p, 'Add photos or videos').click(), [fx('before.jpg'), fx('walk.webm')]); await p.waitForFunction(() => document.querySelectorAll('.media .thumb img').length === 2);
  await p.getByRole('button', { name: 'Open photo before.jpg' }).click(); await p.locator('.stage img').waitFor(); assert.equal(await p.locator('.stage img').evaluate(i => i.decode().then(() => i.naturalWidth)), 2400);
  await btn(p, 'Add caption').click(); await p.getByLabel('Caption').fill('Before paint'); await btn(p, 'Save').click(); await btn(p, 'Use as vehicle icon').click(); await p.getByText('Set as the vehicle icon').waitFor();
  await btn(p, 'Next').click(); await p.locator('.stage video').waitFor(); await p.locator('.stage video').evaluate(v => { v.muted = true; return v.play(); }); await btn(p, 'Close').click();
  await p.getByText('Before paint').waitFor(); assert.equal(await p.locator('.top .vicon img').count(), 1);
});
await T('icons: built-in and uploaded', async () => {
  await btn(p, 'Change vehicle icon').click(); await p.screenshot({ path: shots + '/icons.png' }); await btn(p, 'Pickup').click(); await p.getByText('Icon changed').waitFor(); assert.equal(await p.locator('.top .vicon img').count(), 0);
  await btn(p, 'Change vehicle icon').click(); await up(p, () => btn(p, 'Upload a picture').click(), fx('logo.png')); await p.locator('.top .vicon img').waitFor(); assert.match(await p.locator('.top .vicon img').getAttribute('src'), /^data:image\/png/);
  await btn(p, 'Add vehicle').click(); await fill(p, { make: 'Ford', model: 'Bronco' }); await btn(p, 'Save').click(); await p.getByRole('heading', { name: 'Ford Bronco' }).waitFor(); await p.getByText('Keep before, during').waitFor(); await nav(p, 'Inventory'); await p.getByText('Nothing recorded yet').waitFor(); await nav(p, 'Vehicle');
  await p.locator('.garage').getByText('1972 Chevrolet C10').click(); await p.getByText('Before paint').waitFor(); await p.waitForTimeout(400); await p.screenshot({ path: shots + '/media.png', fullPage: true });
});
await T('stored files are unreadable', async () => { assert(await p.evaluate(async () => { const all = await DB.tx('readonly', s => s.getAll(), 'files'); return all.length > 4 && all.every(v => { const t = new TextDecoder('latin1').decode(v.d.slice(0, 200000)); return !/%PDF|JFIF|webm|CD receiver/.test(t); }); })); });
await T('inventory report names the manual', async () => { await nav(p, 'Reports'); await p.locator('input[value=inventory]').check(); await p.locator('.preview').getByText('CD receiver manual').waitFor(); await dl(p, () => btn(p, 'Save PDF').click()); });
await T('failed save of a file leaves nothing behind', async () => { await nav(p, 'Vehicle'); const n = await p.evaluate(() => Files.keys.size); await p.evaluate(() => { const o = Files.put.bind(Files); let k = 0; Files.put = (...a) => ++k > 1 ? Promise.reject(new DOMException('test', 'QuotaExceededError')) : o(...a); }); await up(p, () => btn(p, 'Add photos or videos').click(), fx('before.jpg')); await p.getByText('not enough storage').waitFor(); await btn(p, 'OK').click(); assert.equal(await p.evaluate(() => Files.keys.size), n); await p.reload(); await p.locator('nav').waitFor(); });
let bak, light;
await T('backups with and without files', async () => {
  await nav(p, 'Settings'); await btn(p, 'Save a backup').click(); for (const i of [0, 1]) await p.locator('dialog input').nth(i).fill('orange truck 72'); await btn(p, 'Save password').click(); await btn(p, 'Include files').click(); bak = await dl(p, () => btn(p, 'Save file').click());
  await btn(p, 'Save a backup').click(); light = await dl(p, () => btn(p, 'Leave out').click()); assert(fs.statSync(bak).size > fs.statSync(light).size + 200000); assert(!/%PDF|CD receiver|Pioneer/.test(fs.readFileSync(bak, 'latin1')));
});
await T('delete with Undo keeps the file; tidy removes it later', async () => {
  await nav(p, 'Inventory'); await p.locator('.allmanuals').getByRole('button', { name: 'Edit manual Winch guide' }).click(); await btn(p, 'Delete').click(); await btn(p, 'Undo').click(); await p.locator('.allmanuals').getByText('Winch guide').click(); await p.locator('.pdfpage canvas').first().waitFor(); await btn(p, 'Close').click();
  await p.locator('.allmanuals').getByRole('button', { name: 'Edit manual Winch guide' }).click(); await btn(p, 'Delete').click(); const n = await p.evaluate(() => Files.keys.size);
  assert.equal(await p.evaluate(async () => { await Files.tidy(); return Files.keys.size; }), n); assert.equal(await p.evaluate(async () => { const o = Date.now; Date.now = () => o() + 4e6; await Files.tidy(); Date.now = o; return Files.keys.size; }), n - 1);
});
const m = await page({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36' });
await T('phone: details first, then files from the full backup', async () => {
  await m.goto(url); await up(m, () => btn(m, 'Restore from a backup').click(), light); await m.locator('dialog input').fill('orange truck 72'); await btn(m, 'Open backup').click(); await btn(m, 'Skip for now').click(); await m.locator('nav').waitFor();
  await nav(m, 'Vehicle'); await m.getByLabel('Current vehicle').selectOption({ label: '1972 Chevrolet C10' }); await m.getByRole('button', { name: /Open photo/ }).click(); await m.getByText('on another device').waitFor(); await btn(m, 'Close').click();
  await nav(m, 'Settings'); await up(m, () => btn(m, 'Open a backup').click(), bak); await m.locator('dialog input').fill('orange truck 72'); await btn(m, 'Open backup').click(); await m.getByText('Backup and files merged').waitFor();
  await nav(m, 'Vehicle'); await m.waitForFunction(() => document.querySelectorAll('.media .thumb img').length === 2); await nav(m, 'Inventory'); await m.locator('.inv .manual').click(); await m.locator('.pdfpage canvas').first().waitFor(); await m.waitForTimeout(300); await m.screenshot({ path: shots + '/m-reader.png' }); await btn(m, 'Close').click();
});
await T('phone: full restore straight from the first screen, and a cut-off backup is reported', async () => {
  const q = await page(); await q.goto(url); const cut = path.join(os.tmpdir(), 'cut.txt'); fs.writeFileSync(cut, fs.readFileSync(bak).subarray(0, fs.statSync(bak).size - 50)); await up(q, () => btn(q, 'Restore from a backup').click(), cut); await q.locator('dialog input').fill('orange truck 72'); await btn(q, 'Open backup').click(); await btn(q, 'Skip for now').click(); await q.getByText('The backup is incomplete').waitFor();
  await nav(q, 'Settings'); await up(q, () => btn(q, 'Open a backup').click(), bak); await q.locator('dialog input').fill('orange truck 72'); await btn(q, 'Open backup').click(); await q.getByText('Backup and files merged').waitFor();
});
await T('phone: layout fits', async () => { for (const t of ['Vehicle', 'Inventory', 'Settings']) { await nav(m, t); assert(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), t); await m.waitForTimeout(200); await m.screenshot({ path: `${shots}/m2-${t}.png` }); } for (const w of [320, 360]) { await m.setViewportSize({ width: w, height: 740 }); assert(await m.evaluate(() => [...document.querySelectorAll('nav button span')].every(s => s.offsetWidth <= s.parentElement.clientWidth)), `tab labels at ${w}`); } });
await T('locking drops open files', async () => { await nav(p, 'Settings'); await btn(p, 'Set a PIN or password').click(); for (const i of [0, 1]) await p.locator('dialog input[type=password]').nth(i).fill('482913'); await btn(p, 'Save').click(); await p.getByText('PIN set').waitFor(); await nav(p, 'Vehicle'); await p.getByRole('button', { name: /Open photo/ }).click(); await p.locator('.stage img').waitFor(); await p.evaluate(() => lockNow()); await p.locator('.gate').waitFor(); assert.equal(await p.locator('dialog').count(), 0); assert.equal(await p.evaluate(() => Urls.live.size), 0); });
console.log('console problems:', [...new Set(problems)]); await b.close(); srv.close();
