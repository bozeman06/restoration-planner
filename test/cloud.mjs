// Dropbox sync against a stand-in server that follows the documented API, plus the Windows synced file.
import { chromium } from './license-key.mjs'; import http from 'node:http'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import assert from 'node:assert/strict'; import path from 'node:path'; import os from 'node:os';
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



const store = new Map(), log = []; let rev = 0, refreshes = 0, mode = 'ok', beforeUpload = null; const codes = new Map();
const wire = async p => p.context().route(/dropboxapi\.com/, async r => {
  const q = r.request(), u = new URL(q.url()), h = q.headers(), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': 'dropbox-api-result' };
  const send = (status, body, extra = {}) => r.fulfill({ status, headers: { ...cors, ...extra }, body: typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body) });
  if (q.method() === 'OPTIONS') return send(200, '');
  if (mode === 'offline') return r.abort();
  log.push(u.pathname + ' ' + (h['dropbox-api-arg'] || ''));
  if (u.pathname === '/oauth2/token') {
    const b = new URLSearchParams(q.postData());
    if (b.get('grant_type') === 'authorization_code') { const c = codes.get(b.get('code')); const { createHash } = await import('node:crypto'); if (!c || createHash('sha256').update(b.get('code_verifier')).digest('base64url') !== c) return send(400, { error: 'invalid_grant' }); codes.delete(b.get('code')); return send(200, { access_token: 'A', refresh_token: 'R', expires_in: 14400 }); }
    refreshes++; return mode === 'revoked' ? send(400, { error: 'invalid_grant' }) : send(200, { access_token: 'A', expires_in: 14400 });
  }
  if (h.authorization !== 'Bearer A') return send(401, { error_summary: 'expired_access_token/' });
  const a = h['dropbox-api-arg'] ? JSON.parse(h['dropbox-api-arg']) : q.postDataJSON(), k = u.pathname.slice(3);
  if (k === 'files/download') { const f = store.get(a.path); return f ? send(200, f.d, { 'dropbox-api-result': JSON.stringify({ rev: f.rev }) }) : send(409, { error_summary: 'path/not_found/' }); }
  if (k === 'files/upload') { if (beforeUpload && a.path === '/planner-data.txt') { const g = beforeUpload; beforeUpload = null; g(); } const f = store.get(a.path); if ((a.mode === 'add' && f) || (a.mode.update && f?.rev !== a.mode.update)) return send(409, { error_summary: 'path/conflict/file/' }); store.set(a.path, { rev: 'r' + ++rev, d: q.postDataBuffer() }); return send(200, { rev: 'r' + rev }); }
  if (k === 'files/list_folder') { const e = [...store.keys()].filter(x => x.startsWith('/files/')).map(x => ({ '.tag': 'file', name: x.slice(7) })); return e.length ? send(200, { entries: e.slice(0, 2), cursor: 'c', has_more: e.length > 2 }) : send(409, { error_summary: 'path/not_found/' }); }
  if (k === 'files/list_folder/continue') return send(200, { entries: [...store.keys()].filter(x => x.startsWith('/files/')).slice(2).map(x => ({ name: x.slice(7) })), cursor: 'c', has_more: false });
  if (k === 'files/get_metadata') { const f = store.get(a.path); return f ? send(200, { rev: f.rev }) : send(409, { error_summary: 'path/not_found/' }); }
  if (k === 'files/delete_v2') { store.delete(a.path); return send(200, {}); }
  return send(200, 'null');
});
const connect = async (p, pw, first) => {
  await nav(p, 'Settings'); await btn(p, 'Connect Dropbox').click(); assert.equal(await p.getByLabel('Dropbox app key').count(), 0); const l = new URL(await p.getByRole('link', { name: 'Open Dropbox' }).getAttribute('href'));
  assert.equal(l.origin + l.pathname, 'https://www.dropbox.com/oauth2/authorize'); assert.equal(l.searchParams.get('token_access_type'), 'offline'); assert.equal(l.searchParams.get('client_id'), 'jq576igpwdtavj1'); const code = 'C' + Math.random(); codes.set(code, l.searchParams.get('code_challenge'));
  await p.getByLabel('2. Paste').fill('wrong'); await btn(p, 'Connect').click(); await p.getByText('did not accept that code').waitFor(); await p.getByLabel('2. Paste').fill(code); await btn(p, 'Connect').click();
  if (first) { await p.getByText('Choose a backup password').waitFor(); for (const i of [0, 1]) await p.locator('dialog input').nth(i).fill(pw); await btn(p, 'Save password').click(); } else { await p.getByText('Enter the backup password').waitFor(); await p.locator('dialog input').fill(pw); await btn(p, 'Open backup').click(); }
  await p.getByText('Last synced at').waitFor();
};
const idle = p => p.waitForFunction(() => !Cloud.running && !Cloud.timer);
const car = async (p, name) => { await p.locator('nav').waitFor(); await btn(p, await btn(p, 'Add a vehicle').count() ? 'Add a vehicle' : 'Add vehicle').click(); await fill(p, { make: name }); await btn(p, 'Save').click(); await p.getByRole('heading', { name }).waitFor(); };
const has = (p, name) => p.waitForFunction(n => Vault.list('vehicle').some(v => v.make === n), name);

const pc = await page(), ph = await page({ viewport: { width: 375, height: 760 }, isMobile: true, hasTouch: true }); await wire(pc); await wire(ph);
old = fs.existsSync('/tmp/old.html') ? fs.readFileSync('/tmp/old.html') : null;
await pc.goto(url); await btn(pc, 'Skip for now').click(); await car(pc, 'Chevrolet'); old = null; await pc.reload(); await pc.getByRole('heading', { name: 'Chevrolet' }).waitFor();
await T('PC connects and saves encrypted data', async () => { await connect(pc, 'orange truck 72', true); assert(store.has('/planner-data.txt')); assert(!/Chevrolet|orange/.test(store.get('/planner-data.txt').d.toString('latin1'))); assert(!JSON.stringify(await pc.evaluate(() => DB.get('vault'))).includes('"refresh"')); });
await T('phone with its own data connects and both sets merge', async () => { await ph.goto(url); await btn(ph, 'Skip for now').click(); await car(ph, 'Honda'); await connect(ph, 'orange truck 72'); await has(ph, 'Chevrolet'); });
await T('PC pulls automatically on opening', async () => { await pc.reload(); await pc.getByText('Updated from Dropbox').waitFor(); await has(pc, 'Honda'); assert(refreshes > 0); });
await T('a change is sent by itself and appears when the phone is opened, with a PIN set', async () => {
  await nav(ph, 'Settings'); await btn(ph, 'Set a PIN or password').click(); for (const i of [0, 1]) await ph.locator('dialog input[type=password]').nth(i).fill('482913'); await btn(ph, 'Save').click(); await ph.getByText('PIN set').waitFor(); await idle(ph);
  await nav(pc, 'Vehicle'); await car(pc, 'Dodge'); await pc.waitForFunction(() => Cloud.timer); await idle(pc);
  await ph.reload(); await ph.locator('.gate input').fill('482913'); await btn(ph, 'Unlock').click(); await ph.getByText('Updated from Dropbox').waitFor(); await has(ph, 'Dodge');
});
await T('nothing new means nothing is uploaded', async () => { await idle(pc); await idle(ph); await pc.evaluate(() => Cloud.sync()); const n = log.filter(x => x.includes('files/upload')).length; await pc.reload(); await pc.locator('nav').waitFor(); await pc.waitForFunction(() => /Last synced/.test(Cloud.state)); assert.equal(log.filter(x => x.includes('files/upload')).length, n); });
await T('two devices saving at once lose nothing', async () => {
  await pc.evaluate(() => { clearTimeout(Cloud.timer); }); await ph.evaluate(async () => { await Vault.put({ id: crypto.randomUUID(), t: 'vehicle', make: 'FromPhone' }); });
  const text = await ph.evaluate(() => Vault.backupText()); beforeUpload = () => store.set('/planner-data.txt', { rev: 'r' + ++rev, d: Buffer.from(text) });
  await pc.evaluate(async () => { await Vault.put({ id: crypto.randomUUID(), t: 'vehicle', make: 'FromPC' }); await Cloud.sync(); }); await has(pc, 'FromPhone'); await ph.evaluate(() => Cloud.sync()); await has(ph, 'FromPC'); await has(ph, 'FromPhone');
});
await T('manuals and photos cross over and download when opened', async () => {
  await pc.evaluate(() => pickVehicle(Vault.list('vehicle').find(v => v.make === 'Chevrolet').id)); await nav(pc, 'Inventory'); await up(pc, () => btn(pc, 'Or upload a manual first').click(), fx('CD_receiver_manual.pdf')); await pc.locator('.allmanuals .manual').waitFor(); await nav(pc, 'Vehicle'); await up(pc, () => btn(pc, 'Add photos or videos').click(), fx('before.jpg')); await pc.locator('.media .thumb img').waitFor(); await pc.waitForFunction(() => Cloud.timer); await idle(pc);
  assert.equal([...store.keys()].filter(k => k.startsWith('/files/')).length, 3); assert([...store].every(([k, v]) => !/%PDF|JFIF/.test(v.d.toString('latin1'))));
  await ph.evaluate(async () => { await Cloud.sync(); await pickVehicle(Vault.list('vehicle').find(v => v.make === 'Chevrolet').id); }); await nav(ph, 'Vehicle'); await ph.locator('.media .thumb img').waitFor(); await nav(ph, 'Inventory'); await ph.getByText('Downloads when opened').waitFor();
  mode = 'offline'; await ph.locator('.allmanuals .manual').click(); await ph.getByText('Connect to the internet').waitFor(); await btn(ph, 'Close').click(); mode = 'ok'; await ph.locator('.allmanuals .manual').click(); await ph.locator('.pdfpage canvas').first().waitFor(); await btn(ph, 'Close').click();
});
await T('a deleted manual leaves Dropbox after a day, and the other device at once', async () => {
  const files = () => [...store.keys()].filter(k => k.startsWith('/files/')).length;
  await idle(ph); await btn(ph, 'Edit manual CD receiver manual').click(); await btn(ph, 'Delete').click(); await ph.waitForFunction(() => Cloud.timer); await idle(ph); assert.equal(files(), 3);
  await pc.evaluate(() => Cloud.sync()); assert.equal(await pc.evaluate(() => Vault.list('file').length), 1);
  await pc.evaluate(async () => { const o = Date.now; Date.now = () => o() + 90000000; try { await Cloud.sync(); } finally { Date.now = o; } }); assert.equal(files(), 2);
});
await T('offline opening still works, then catches up', async () => { mode = 'offline'; await pc.reload(); await pc.locator('nav').waitFor(); await pc.waitForFunction(() => /^Offline/.test(Cloud.state)); await nav(pc, 'Vehicle'); await car(pc, 'Jeep'); mode = 'ok'; await pc.evaluate(() => { dispatchEvent(new Event('online')); }); await pc.waitForFunction(() => /Last synced/.test(Cloud.state)); await ph.evaluate(() => Cloud.sync()); await has(ph, 'Jeep'); });
await T('a new backup password locks out the old one, and other devices are asked for it once', async () => {
  const older = store.get('/planner-data.txt').d.toString();
  await pc.evaluate(async () => { await Vault.setBackupPassword('second password'); await Cloud.sync(); });
  const opens = (t, pw) => pc.evaluate(([t, pw]) => Vault.openWithPassword(Vault.parseBackup(t), pw).then(() => true, () => false), [t, pw]);
  const now = store.get('/planner-data.txt').d.toString(); assert(await opens(now, 'second password')); assert(!await opens(now, 'orange truck 72')); assert(await opens(older, 'orange truck 72'));
  await ph.evaluate(async () => { await Vault.put({ id: crypto.randomUUID(), t: 'vehicle', make: 'After' }); await Cloud.sync(); }); assert.match(await ph.evaluate(() => Cloud.state), /Paused/); assert.equal(store.get('/planner-data.txt').d.toString(), now);
  await nav(ph, 'Settings'); await btn(ph, 'Sync now').click(); await ph.locator('dialog input').fill('second password'); await btn(ph, 'Open backup').click(); await ph.getByText('Last synced at').waitFor(); await pc.evaluate(() => Cloud.sync()); await has(pc, 'After');
});
await T('a field an older version did not know comes back on every device once it is updated', async () => {
  const part = { id: crypto.randomUUID(), t: 'part', name: 'Master cylinder', priority: 'Critical', qty: 1 }, seen = p => p.evaluate(id => Vault.items.get(id)?.priority, part.id);
  await ph.evaluate(async part => { await Vault.put({ ...part, vehicleId: Vault.list('vehicle')[0].id }); await Cloud.sync(); }, part);
  old = execFileSync('git', ['show', '5e97a28:docs/index.html'], { maxBuffer: 1e8 }); const d = await page(); await wire(d); await d.goto(url); await btn(d, 'Skip for now').click(); await car(d, 'Desk'); await connect(d, 'second password'); assert.equal(await d.evaluate(id => [Vault.items.get(id).name, Vault.items.get(id).priority ?? null].join(), part.id), 'Master cylinder,');
  await d.evaluate(async () => { await Vault.put({ id: crypto.randomUUID(), t: 'vehicle', make: 'OldApp' }); await Cloud.sync(); }); // The older app writes the whole copy back without the field.
  old = null; await d.reload(); await d.locator('nav').waitFor(); await d.waitForFunction(() => /Last synced/.test(Cloud.state)); assert.equal(await seen(d) ?? null, null);
  await ph.evaluate(() => Cloud.sync()); assert.equal(await seen(ph), 'Critical'); await d.evaluate(() => Cloud.sync()); assert.equal(await seen(d), 'Critical');
  const n = log.filter(x => x.includes('files/upload')).length; await ph.evaluate(() => Cloud.sync()); await d.evaluate(() => Cloud.sync()); assert.equal(log.filter(x => x.includes('files/upload')).length, n, 'no bouncing'); await d.context().close();
});
await T('an open window notices what another device saved, without downloading when nothing changed', async () => {
  await idle(pc); await pc.evaluate(() => Cloud.sync()); await ph.evaluate(() => Cloud.sync()); await pc.evaluate(() => Cloud.sync()); const gets = () => log.filter(x => x.includes('files/download')).length, n = gets();
  await pc.evaluate(async () => { Cloud.polled = 0; await Cloud.poll(); }); assert.equal(gets(), n); await ph.evaluate(async () => { await Vault.put({ id: crypto.randomUUID(), t: 'vehicle', make: 'Polled' }); await Cloud.sync(); }); await pc.evaluate(async () => { Cloud.polled = 0; await Cloud.poll(); }); await has(pc, 'Polled');
});
await T('sign-in withdrawn: says so; a foreign file is never overwritten', async () => {
  mode = 'revoked'; await pc.reload(); await pc.getByText('sign in again').first().waitFor(); mode = 'ok'; const keep = store.get('/planner-data.txt'); store.set('/planner-data.txt', { rev: 'x', d: Buffer.from('my tax notes') }); await pc.evaluate(async () => { await Vault.put({ id: crypto.randomUUID(), t: 'vehicle', make: 'X' }); await Cloud.sync(); }); assert.equal(store.get('/planner-data.txt').d.toString(), 'my tax notes'); store.set('/planner-data.txt', { rev: 'y', d: keep.d });
  await nav(pc, 'Settings'); await pc.screenshot({ path: shots + '/dropbox.png', fullPage: true }); await btn(pc, 'Disconnect').click(); await pc.locator('dialog').getByRole('button', { name: 'Disconnect' }).click(); await btn(pc, 'Connect Dropbox').waitFor(); await btn(pc, 'Connect Dropbox').click(); await pc.screenshot({ path: shots + '/connect.png' });
});
await T('Windows synced file: permission asked for on the first tap, then pulled', async () => {
  const w = await page(); await w.goto(url); await btn(w, 'Skip for now').click(); await car(w, 'Buick'); await w.evaluate(async () => { await Vault.setBackupPassword('orange truck 72'); window.asked = 0; window.ok = false; window.act = false; Object.defineProperty(navigator, 'userActivation', { get: () => ({ isActive: window.act }) }); addEventListener('pointerdown', () => { window.act = true; }); /* scripted calls count as taps otherwise */ const fh = await (await navigator.storage.getDirectory()).getFileHandle('s.txt', { create: true }); const id = crypto.randomUUID(); const m = new Map(Vault.items); m.set(id, { id, t: 'vehicle', u: Date.now(), make: 'Pontiac' }); const s = await fh.createWritable(); await s.write(JSON.stringify({ app: 'restoration-planner', v: 1, backup: Vault.meta.backup, data: await Crypt.seal(Vault.dek, { items: [...m.values()] }) })); await s.close(); fh.queryPermission = async () => window.ok ? 'granted' : 'prompt'; fh.requestPermission = async () => { window.asked++; window.ok = true; return 'granted'; }; UI.linked = fh; });
  await w.evaluate(() => syncLinked(false)); assert.equal(await w.evaluate(() => window.asked), 0); await w.mouse.click(700, 700); await has(w, 'Pontiac'); assert.equal(await w.evaluate(() => window.asked), 1);
});
console.log('console problems:', [...new Set(problems)]); await b.close(); srv.close();
