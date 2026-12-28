// Attacks on the app: lock bypass, tampered backups, two windows at once, data leaving without the PIN.
import { chromium } from './license-key.mjs'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { execFileSync } from 'node:child_process'; import assert from 'node:assert/strict';
const serve = dir => http.createServer((q, s) => {
  const f = path.join(path.resolve(dir), q.url === '/' ? 'index.html' : path.basename(q.url));
  if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.setHeader('content-type', { html: 'text/html', js: 'text/javascript', png: 'image/png' }[f.split('.').pop()] || 'application/manifest+json'); s.end(fs.readFileSync(f));
}).listen(0);
const open = serve('test-build'), real = serve('test-live'), url = `http://localhost:${open.address().port}/`, realUrl = `http://localhost:${real.address().port}/`;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const ctx = (o = {}) => b.newContext({ acceptDownloads: true, locale: 'en-US', viewport: { width: 1280, height: 850 }, ...o });
const tab = async (c, u = url) => { const p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', e => console.log('page error', e.message)); await p.goto(u); return p; };
const btn = (p, name) => p.getByRole('button', { name, exact: true });
const nav = (p, name) => p.locator('nav').getByRole('button', { name }).click();
const T = async (name, fn) => { try { await fn(); console.log('ok ', name); } catch (e) { process.exitCode = 1; console.log('FAIL', name, '\n', e.message.slice(0, 700)); } };
const setPin = async (p, pin, go = 'Continue') => { for (const i of [0, 1]) await p.locator('form input[type=password]').nth(i).fill(pin); await btn(p, go).click(); };
const unlock = async (p, pin) => { await p.locator('.gate input').fill(pin); await btn(p, 'Unlock').click(); };
const car = async (p, name) => { await p.locator('nav').waitFor(); await btn(p, await btn(p, 'Add a vehicle').count() ? 'Add a vehicle' : 'Add vehicle').click(); await p.locator('#f-make').fill(name); await btn(p, 'Save').click(); await p.getByRole('heading', { name }).waitFor(); };
const start = async (pin = '482913', u = url) => { const c = await ctx(), p = await tab(c, u); await setPin(p, pin); await car(p, 'Chevrolet'); return { c, p }; };
const noDownload = async (p, act) => { let got = false; p.on('download', () => { got = true; }); await act(); await p.waitForTimeout(400); assert(!got, 'a file left the app'); };
const pick = async (p, act, file) => { const [fc] = await Promise.all([p.waitForEvent('filechooser'), act()]); await fc.setFiles(file); };
const tmp = (name, text) => { const f = path.join(os.tmpdir(), name); fs.writeFileSync(f, text); return f; };
const makes = p => p.evaluate(() => Vault.list('vehicle').map(v => v.make).sort());

await Promise.all([
T('published build: nothing inside the app can be reached from the page', async () => {
  const { p } = await start('482913', realUrl);
  assert.deepEqual(await p.evaluate(() => ['Vault', 'Crypt', 'DB', 'Files', 'UI', 'Cloud', 'lockNow', 'authorize', 'Guard'].filter(n => { try { return (0, eval)(`typeof ${n}`) !== 'undefined'; } catch { return false; } })), []);
}),
T('published build: exports, backups and Dropbox ask for the PIN; a wrong PIN gives nothing', async () => {
  const { p } = await start('482913', realUrl);
  await nav(p, 'Reports');
  for (const label of ['Save CSV', 'Save PDF', 'Email or share PDF']) {
    if (!await btn(p, label).count()) { assert.notEqual(label, 'Save CSV'); continue; }
    await noDownload(p, async () => { await btn(p, label).click(); await p.locator('dialog input').fill('111222'); await btn(p, 'Continue').click(); await p.getByText('is not right').waitFor(); await btn(p, 'Cancel').click(); });
  }
  await nav(p, 'Settings');
  for (const label of ['Save a backup', 'Connect Dropbox', 'Create a synced file']) await noDownload(p, async () => { await btn(p, label).click(); await p.getByText('Confirm it is you').waitFor(); await btn(p, 'Cancel').click(); assert.equal(await p.locator('dialog').count(), 0); });
  await nav(p, 'Reports'); await btn(p, 'Save CSV').click(); await p.locator('dialog input').fill('482913'); const [d] = await Promise.all([p.waitForEvent('download'), btn(p, 'Continue').click()]); assert.match(fs.readFileSync(await d.path(), 'utf8'), /Part|Chevrolet/);
}),
T('without a lock, exporting asks for one to be set first', async () => {
  const p = await tab(await ctx()); await btn(p, 'Skip for now').click(); await car(p, 'Ford'); await nav(p, 'Reports');
  await noDownload(p, async () => { await btn(p, 'Save CSV').click(); await p.getByText('Set a PIN or password first').waitFor(); await btn(p, 'Cancel').click(); });
  await btn(p, 'Save CSV').click(); await btn(p, 'Set one now').click(); const [d] = await Promise.all([p.waitForEvent('download'), setPin(p, '482913', 'Save')]); assert(await d.path()); assert.equal(await p.evaluate(() => Vault.meta.lock.mode), 'pin');
}),
T('guessing is slowed down, and reloading does not reset it', async () => {
  const { p } = await start(); await p.reload();
  for (let i = 0; i < 5; i++) { await unlock(p, '00000' + i); await p.getByText('is not right').waitFor(); await btn(p, 'Unlock').waitFor(); }
  await p.getByText('Too many tries').waitFor(); await p.reload(); await unlock(p, '482913'); await p.getByText('Too many tries').waitFor(); assert.equal(await p.locator('nav').count(), 0);
  await p.waitForTimeout(5200); await unlock(p, '482913'); await p.locator('nav').waitFor(); assert.equal(await p.evaluate(() => localStorage.getItem('guard')), null);
}),
T('easy PINs and passwords are refused', async () => {
  const p = await tab(await ctx());
  const bad = await p.evaluate(() => [['pin', '123456'], ['pin', '111111'], ['pin', '654321'], ['password', '12345678'], ['password', '1234567890'], ['password', 'aaaaaaaa'], ['password', 'Password1!'], ['password', 'qwertyuiop'], ['password', '83629174']].filter(([m, s]) => !secretRules(m, s))); assert.deepEqual(bad, []);
  assert.equal(await p.evaluate(() => secretRules('password', 'rusty fender 9') + secretRules('pin', '482913')), '');
}),
T('locking clears the screen, the keys and every open dialog, and nothing is left hanging', async () => {
  const { p } = await start();
  await nav(p, 'Settings'); await btn(p, 'Save a backup').click(); await p.getByText('Confirm it is you').waitFor();
  await p.evaluate(() => { const o = Vault.ses; window.old = o; window.waiting = ask({ title: 'x', text: 'y', yes: 'z' }).then(v => { window.settled = v; }); });
  await p.evaluate(() => lockNow()); await p.locator('.gate').waitFor(); assert.equal(await p.locator('dialog').count(), 0); assert(!await p.evaluate(() => [...document.body.children].filter(e => e.tagName !== 'SCRIPT').some(e => e.outerHTML.includes('Chevrolet'))));
  assert.deepEqual(await p.evaluate(async () => { await waiting; return [settled, Vault.ses, Vault.items.size, Urls.live.size]; }), [false, null, 0, 0]);
  assert.equal(await p.evaluate(() => crypto.subtle.exportKey('raw', old.dek).then(() => 'exported', () => 'refused')), 'refused');
}),
T('locking in the middle of a save keeps the change and the vault opens again', async () => {
  const { p } = await start();
  await p.evaluate(async () => { const s = Vault.put({ id: crypto.randomUUID(), t: 'vehicle', make: 'MidSave' }); lockNow(); await s; }); await p.locator('.gate').waitFor(); await unlock(p, '482913'); await p.locator('nav').waitFor(); assert.deepEqual(await makes(p), ['Chevrolet', 'MidSave']);
}),
T('two windows: edits merge, and locking one locks both', async () => {
  const { c, p } = await start(); const q = await tab(c); await unlock(q, '482913'); await q.locator('nav').waitFor();
  await Promise.all([p, q].map((w, i) => w.evaluate(i => Promise.all([0, 1, 2, 3].map(n => Vault.put({ id: crypto.randomUUID(), t: 'vehicle', make: `W${i}${n}` }))), i)));
  for (const w of [p, q]) await w.waitForFunction(() => Vault.list('vehicle').length === 9);
  await p.evaluate(() => lockNow()); await q.locator('.gate input').waitFor();
}),
T('two windows: a changed PIN stays changed, whatever the other window saves', async () => {
  const { c, p } = await start(); const q = await tab(c); await unlock(q, '482913'); await q.locator('nav').waitFor();
  await q.evaluate(() => { channel.onmessage = null; }); // worst case: this window never hears about it
  await p.evaluate(() => Vault.setLock('pin', '775201')); await q.evaluate(() => Vault.put({ id: crypto.randomUUID(), t: 'vehicle', make: 'FromStale' }).catch(() => {}));
  await q.getByText('lock was changed in another window').waitFor(); await unlock(q, '482913'); await q.getByText('is not right').waitFor(); await unlock(q, '775201'); await q.locator('nav').waitFor(); assert.deepEqual(await makes(q), ['Chevrolet', 'FromStale']);
}),
T('two windows: turning the lock off and on never leaves data unopenable', async () => {
  const { c, p } = await start(); const q = await tab(c); await unlock(q, '482913'); await q.locator('nav').waitFor(); await q.evaluate(() => { channel.onmessage = null; });
  await p.evaluate(async () => { await Vault.setLock('none'); }); await q.evaluate(() => Vault.put({ id: crypto.randomUUID(), t: 'vehicle', make: 'B' }).catch(() => {}));
  await p.evaluate(async () => { await Vault.setLock('pin', '775201'); }); await q.evaluate(() => Vault.isOpen && Vault.save().catch(() => {}));
  await p.reload(); await unlock(p, '775201'); await p.locator('nav').waitFor(); assert.deepEqual(await makes(p), ['B', 'Chevrolet']);
}),
T('two windows: erased data stays erased, and a second first-run cannot overwrite a vault', async () => {
  const c = await ctx(), p = await tab(c), q = await tab(c); await q.evaluate(() => { channel.onmessage = null; });
  await setPin(p, '482913'); await car(p, 'Chevrolet'); await btn(q, 'Skip for now').click(); await q.getByText('Enter your PIN').waitFor(); await unlock(q, '482913'); await q.locator('nav').waitFor(); assert.deepEqual(await makes(q), ['Chevrolet']);
  await p.evaluate(() => { eraseAll(); }); await p.locator('dialog input').fill('ERASE'); await btn(p, 'Erase').click(); await p.getByText('Protect your project data').waitFor();
  await q.evaluate(() => Vault.save().catch(() => {})); await q.getByText('Protect your project data').waitFor(); assert.equal(await p.evaluate(() => DB.get('vault').then(v => v ?? null)), null);
}),
T('a hostile backup cannot plant scripts, freeze the app, win every edit, or take over the key', async () => {
  const { p } = await start(); const id = await p.evaluate(() => current().id);
  // Written as an attacker with their own key and password would.
  const text = await p.evaluate(async id => {
    const { kek, meta } = await Crypt.lockWith(await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']), 'attacker words 1');
    const dek = await Crypt.unwrap(meta, kek, true); window.evilKey = dek; const x = '<img src=x onerror="window.pwned=1"><script>window.pwned=1</script>', u = Date.now(), fk = btoa('k'.repeat(32));
    const items = [{ id, t: 'vehicle', u: 1e308, make: 'Hijacked' }, { id: 'aaaaaaaa-1', t: 'vehicle', u, make: x, notes: x + ' javascript:alert(1) ' + 'http://a.b/' + ')'.repeat(200000), icon: 'data:image/svg+xml,<svg onload=alert(1)>' },
      { id: 'aaaaaaaa-2', t: 'video', u, vehicleId: 'aaaaaaaa-1', title: x, url: 'javascript:window.pwned=1' }, { id: 'aaaaaaaa-3', t: 'part', u, vehicleId: 'aaaaaaaa-1', price: 'NaN', qty: {} }, { id: 'aaaaaaaa-4', t: 'inventory', u, vehicleId: 'aaaaaaaa-1' },
      { id: 'aaaaaaaa-5', t: 'file', u, vehicleId: 'aaaaaaaa-1', kind: 'image', mime: 'text/html', name: 'x.html', chunks: 1, fk }, { id: 'aaaaaaaa-6', t: 'file', u, vehicleId: 'aaaaaaaa-1', kind: 'video', mime: 'video/mp4', name: 'x', chunks: 1e9, fk },
      { id: { toString: 1 }, t: 'part', u }, { id: 'aaaaaaaa-7', t: '__proto__', u, constructor: 'x' }, { id: 'aaaaaaaa-8', t: 'shop', u, name: x, website: 'data:text/html,x', phone: x }, null, 5, []];
    return JSON.stringify({ app: 'restoration-planner', v: 1, backup: { ...meta, at: u + 1e12 }, data: await Crypt.seal(dek, { items, backup: { ...meta, at: u + 1e12 }, prefs: { autoLock: 0 } }) });
  }, id);
  await nav(p, 'Settings'); await pick(p, () => btn(p, 'Open a backup').click(), tmp('evil.txt', text)); await p.locator('dialog input').fill('attacker words 1'); const t0 = Date.now(); await btn(p, 'Open backup').click(); await p.getByText('merged into').waitFor();
  await p.evaluate(() => pickVehicle('aaaaaaaa-1')); for (const t of ['Vehicle', 'Parts', 'Inventory', 'Reports', 'Owners', 'Videos', 'Mechanics', 'Settings']) await nav(p, t); assert(Date.now() - t0 < 6000, 'slow');
  const r = await p.evaluate(async id => ({ pwned: window.pwned, js: [...document.querySelectorAll('a')].filter(a => /^(javascript|data)/.test(a.href)).length, make: Vault.items.get(id).make, files: Vault.list('file').length, icon: Vault.items.get('aaaaaaaa-1').icon, backup: Vault.meta.backup, auto: Vault.prefs.autoLock, proto: ({}).x, key: await Crypt.open(evilKey, (await DB.get('vault')).data).then(() => 'taken', () => 'safe') }), id);
  assert.deepEqual(r, { pwned: undefined, js: 0, make: 'Chevrolet', files: 0, icon: undefined, backup: null, auto: 5, proto: undefined, key: 'safe' });
}),
T('a swapped or replayed password header on our own cloud copy is ignored', async () => {
  const { p } = await start(); const r = await p.evaluate(async () => {
    await Vault.setBackupPassword('orange truck 72'); const mine = JSON.stringify(Vault.meta.backup), f = Vault.parseBackup(await Vault.backupText());
    f.backup = { ...(await Crypt.lockWith(await Vault.exportable(Vault.ses), 'attacker words 1')).meta, at: Date.now() + 5000 };
    await Vault.absorb(await Vault.openWithOwnKey(f)); return JSON.stringify(Vault.meta.backup) === mine;
  }); assert(r);
}),
T('damaged, cut or random files are refused without harm', async () => {
  const { p } = await start(); await nav(p, 'Settings'); const good = await p.evaluate(async () => { await Vault.setBackupPassword('orange truck 72'); return Vault.backupText(); }); const j = JSON.parse(good), flip = s => (s[9] === 'A' ? s.slice(0, 9) + 'B' : s.slice(0, 9) + 'A') + s.slice(10);
  const files = ['', 'hello', '{}', '[]', 'null', good.slice(0, 300), JSON.stringify({ ...j, v: 9 }), JSON.stringify({ ...j, backup: 5 }), JSON.stringify({ ...j, files: [['../../x', 5]] }), JSON.stringify({ ...j, files: 7 })];
  for (const [i, t] of files.entries()) { await pick(p, () => btn(p, 'Open a backup').click(), tmp(`bad${i}.txt`, t)); await p.locator('#toast').getByText(/./).first().waitFor(); }
  const data = typeof j.data === 'string' ? flip(j.data) : { ...j.data, ct: flip(j.data.ct) }; assert.equal(await p.evaluate(t => Vault.openWithOwnKey(JSON.parse(t)), JSON.stringify({ ...j, data })), null);
  assert.deepEqual(await makes(p), ['Chevrolet']); await p.reload(); await unlock(p, '482913'); await p.locator('nav').waitFor(); assert.deepEqual(await makes(p), ['Chevrolet']);
}),
T('no network request leaves the app, and the page cannot send data to another site', async () => {
  const c = await ctx(), out = []; c.on('request', r => { if (!r.url().startsWith(realUrl) && !/^(blob|data):/.test(r.url())) out.push(r.url()); });
  const p = await tab(c, realUrl); await setPin(p, '482913'); await car(p, 'Chevrolet'); for (const t of ['Parts', 'Inventory', 'Reports', 'Settings']) await nav(p, t); assert.deepEqual(out, []);
  assert.deepEqual(await p.evaluate(async () => { const r = []; try { await fetch('https://example.com/?x=1'); r.push('fetch'); } catch {} const s = document.createElement('script'); s.textContent = 'window.inj=1'; document.body.append(s); if (window.inj) r.push('inline script'); const i = new Image(); await new Promise(d => { i.onerror = d; i.onload = () => { r.push('image'); d(); }; i.src = 'https://example.com/x.png'; }); return r; }), []);
}),
T('two windows turning the lock off at the same moment leave the data openable', async () => {
  const { c, p } = await start(); const q = await tab(c); await unlock(q, '482913'); await q.locator('nav').waitFor();
  await Promise.all([p, q].map(w => w.evaluate(() => Vault.setLock('none').catch(() => {})))); await p.reload(); await p.locator('nav').waitFor(); assert.deepEqual(await makes(p), ['Chevrolet']);
}),
T('changing the PIN and the backup password at the same moment leaves the data openable', async () => {
  const { p } = await start(); await p.evaluate(async () => { await Vault.setBackupPassword('orange truck 72'); await Promise.all([Vault.setLock('pin', '775201'), Vault.setBackupPassword('purple truck 73')]); });
  await p.reload(); await unlock(p, '775201'); await p.locator('nav').waitFor(); assert(await p.evaluate(async () => { const f = Vault.parseBackup(await Vault.backupText()); return !!await Vault.openWithPassword(f, 'purple truck 73'); }));
}),
T('a window still running the previous version cannot write over a new PIN', async () => {
  let body; try { body = execFileSync('git', ['show', '5e97a28:docs/index.html'], { maxBuffer: 1e8 }); } catch { return; } // The last version before the change.
  const c = await ctx({ serviceWorkers: 'block' }); await c.route(url, r => r.fulfill({ contentType: 'text/html', body })); const old = await tab(c); await btn(old, 'Skip for now').click(); await car(old, 'Chevrolet');
  await c.unroute(url); const p = await tab(c); await p.locator('nav').waitFor(); assert.deepEqual(await makes(p), ['Chevrolet']); await p.evaluate(() => Vault.setLock('pin', '775201'));
  await old.evaluate(() => Vault.put({ id: crypto.randomUUID(), t: 'vehicle', make: 'Old' }).catch(() => {})); await p.reload(); await unlock(p, '775201'); await p.locator('nav').waitFor(); assert.deepEqual(await makes(p), ['Chevrolet']);
}),
T('a new backup password does not interrupt another window or lose its work', async () => {
  const { c, p } = await start(); const q = await tab(c); await unlock(q, '482913'); await q.locator('nav').waitFor(); await q.evaluate(() => { channel.onmessage = null; });
  await p.evaluate(async () => { await Vault.setBackupPassword('orange truck 72'); await Vault.setBackupPassword('purple truck 73'); }); await car(q, 'Kept'); await p.waitForFunction(() => Vault.list('vehicle').length === 2);
  await p.reload(); await unlock(p, '482913'); await p.locator('nav').waitFor(); assert.deepEqual(await makes(p), ['Chevrolet', 'Kept']);
}),
T('a copy made two backup passwords ago still merges, without bringing the old password back', async () => {
  const { p } = await start(); assert(await p.evaluate(async () => { await Vault.setBackupPassword('orange truck 72'); const f = Vault.parseBackup(await Vault.backupText()); await Vault.setBackupPassword('purple truck 73'); await Vault.setBackupPassword('yellow truck 74'); const now = JSON.stringify(Vault.meta.backup), got = await Vault.openWithOwnKey(f); await Vault.absorb(got); return got.stale && JSON.stringify(Vault.meta.backup) === now; }));
}),
T('a wrong device clock does not age the records or lock the owner out', async () => {
  const { p } = await start(); await p.evaluate(() => localStorage.setItem('guard', JSON.stringify({ n: 5, until: Date.now() + 9e7 }))); assert(await p.evaluate(() => { Guard.wait(); return Guard.read().until - Date.now() <= 300000; })); await p.evaluate(() => Guard.clear());
  const u = await p.evaluate(() => current().u); await p.evaluate(() => { const o = Date.now; Date.now = () => o() - 900 * 86400000; }); assert.equal(await p.evaluate(async () => { await Vault.save(); return cleanItems((await Crypt.open(Vault.dek, (await DB.get('vault')).data)).items).get(current().id).u; }), u);
}),
T('the browser\'s own save, print, copy and media menus give nothing away', async () => {
  const { p } = await start('482913', realUrl);
  assert.deepEqual(await p.evaluate(() => { const out = {}; const v = document.createElement('img'); document.querySelector('main').append(v); const hit = (t, e) => { t.dispatchEvent(e); return e.defaultPrevented; }; const o = { bubbles: true, cancelable: true };
    out.menu = hit(v, new MouseEvent('contextmenu', o)); out.drag = hit(v, new DragEvent('dragstart', o)); out.save = hit(document.body, new KeyboardEvent('keydown', { ...o, key: 's', ctrlKey: true })); out.print = hit(document.body, new KeyboardEvent('keydown', { ...o, key: 'p', ctrlKey: true })); out.copy = hit(document.querySelector('main'), new ClipboardEvent('copy', o)); return out; }), { menu: true, drag: true, save: true, print: true, copy: true });
  await p.keyboard.press('Control+a'); assert(!(await p.evaluate(() => String(getSelection()))).includes('Chevrolet')); await p.emulateMedia({ media: 'print' }); assert.equal(await p.evaluate(() => getComputedStyle(document.body).display), 'none');
}),
T('a form open during a sync keeps the other device\'s changes', async () => {
  const { p } = await start(); await btn(p, 'Edit vehicle').or(btn(p, 'Edit')).first().click(); await p.locator('#f-model').fill('C10');
  await p.evaluate(() => { const v = current(); return Vault.patch(v.id, { make: 'Chevrolet', color: 'Red' }); }); await btn(p, 'Save').click(); await p.waitForFunction(() => current().model === 'C10'); assert.equal(await p.evaluate(() => current().color), 'Red');
}),
T('amounts typed in either style are read correctly', async () => {
  const p = await tab(await ctx()); const r = await p.evaluate(() => ['1,234.56', '1.234,56', '$49.95', '49,95', '1,000', '12', '1.234', 'abc', '', '1 234,5', '-5', '1e9'].map(s => String(parseMoney(s)))); assert.deepEqual(r, ['123456', '123456', '4995', '4995', '100000', '1200', 'NaN', 'NaN', 'null', '123450', 'NaN', 'NaN']);
}),
T('phone: sharing works after the PIN check', async () => {
  const c = await ctx({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1' }); await c.addInitScript(() => { navigator.canShare = () => true; navigator.share = async d => { window.shared = [navigator.userActivation.isActive, d.files[0].name]; }; });
  const p = await tab(c); await setPin(p, '482913'); await car(p, 'Honda'); await p.evaluate(() => go('reports')); await btn(p, 'Save CSV').click(); await p.locator('dialog input').fill('482913'); await btn(p, 'Continue').click(); await p.getByText('Your file is ready').waitFor(); await btn(p, 'Continue').click(); await p.waitForFunction(() => window.shared); assert.equal((await p.evaluate(() => shared))[0], true);
}),
]);
await b.close(); open.close(); real.close();
