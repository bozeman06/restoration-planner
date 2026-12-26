import { chromium } from 'playwright-core'; import http from 'node:http'; import fs from 'node:fs'; import assert from 'node:assert/strict'; import path from 'node:path'; import os from 'node:os';
const dist = path.resolve('test-build'), shots = path.resolve('shots'); fs.mkdirSync(shots, { recursive: true });
const types = { html: 'text/html', js: 'text/javascript', png: 'image/png', webmanifest: 'application/manifest+json' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url === '/' ? 'index.html' : path.basename(q.url)); if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[f.split('.').pop()] }); s.end(fs.readFileSync(f)); }).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const problems = [];
const ctx = async o => { const c = await b.newContext({ acceptDownloads: true, locale: 'en-US', ...o }); await c.addInitScript(() => addEventListener('DOMContentLoaded', () => { try { authorize = async () => 'recent'; } catch { /* old build */ } })); c.on('page', p => { p.setDefaultTimeout(8000); p.on('console', m => m.type() === 'error' && problems.push(m.text())); p.on('pageerror', e => problems.push('PAGEERROR ' + e.message)); }); return c; };
const only = process.argv[2] && new RegExp(process.argv[2]);
const T = async (n, f) => { if (only && !only.test(n)) return; try { await f(); console.log('ok  ', n); } catch (e) { console.log('FAIL', n, '\n', e.message.slice(0, 900)); process.exitCode = 1; } };
const btn = (p, n, o = {}) => p.getByRole('button', { name: n, exact: true, ...o });
const nav = async (p, n) => { const b = p.locator('nav').getByRole('button', { name: n, includeHidden: true }); await b.waitFor({ state: 'attached' }); if (await b.isVisible()) return b.click(); await p.locator('.morebtn').click(); await p.locator('.moremenu').getByRole('button', { name: n }).click(); };
const setLock = async (p, s, yes = 'Continue') => { const f = p.locator('form.box'); await f.locator('input[type=password]').nth(0).fill(s); await f.locator('input[type=password]').nth(1).fill(s); await btn(p, yes).click(); };
const fill = async (p, o) => { for (const [k, v] of Object.entries(o)) { const l = p.locator('#f-' + k); (await l.evaluate(e => e.tagName)) === 'SELECT' ? await l.selectOption(v) : await l.fill(v); } };
const save = p => btn(p, 'Save').click();
const dl = async (p, act) => { const [d] = await Promise.all([p.waitForEvent('download'), act()]); const f = path.join(os.tmpdir(), d.suggestedFilename()); await d.saveAs(f); return f; };

const c1 = await ctx({ viewport: { width: 1280, height: 850 } }), p = await c1.newPage();
await p.goto(url);
await T('rejects weak PIN, accepts good one', async () => { await setLock(p, '123456'); await p.getByText('too easy to guess').waitFor(); await p.screenshot({ path: shots + '/lock.png' }); await setLock(p, '482913'); await btn(p, 'Add a vehicle').waitFor(); });
await T('two vehicles', async () => {
  await btn(p, 'Add a vehicle').click();
  await fill(p, { year: '1972', make: 'Chevrolet', model: 'C10', submodel: 'Cheyenne', trim: 'Super', cab: 'Regular cab', bed: 'Short bed', engine: '350 V8', vin: '1m8gdm9axkp042788', plate: 'abc 1234', plateState: 'Texas', status: 'In progress', cost: '$8,500', budget: '12000', notes: 'Frame-off restoration.\nSECRETNOTE' });
  await p.getByText('check digit matches').waitFor(); await p.screenshot({ path: shots + '/form.png' }); await save(p);
  await p.getByText('1M8GDM9AXKP042788').waitFor(); await p.screenshot({ path: shots + '/vehicle.png' });
  await btn(p, 'Add vehicle').click(); await fill(p, { year: '1967', make: 'Ford', model: 'Mustang' }); await save(p); await p.getByRole('heading', { name: '1967 Ford Mustang' }).waitFor();
});
const pick = n => p.getByLabel('Current vehicle').selectOption({ label: n });
await T('parts, totals, bad url', async () => {
  await pick('1972 Chevrolet C10'); await nav(p, 'Parts'); await btn(p, 'Add a part').click();
  await fill(p, { name: 'Brake "booster", dual', qty: '2', price: '149.95', source: 'LMC Truck', category: 'Brakes', url: 'javascript:alert(1)', notes: '=SUM(A1)' }); await save(p); await p.getByText('Enter a web address').waitFor();
  await fill(p, { url: 'lmctruck.com/booster' }); await btn(p, 'Save, add next').click();
  await p.waitForFunction(() => document.querySelector('#f-name')?.value === '');
  await fill(p, { name: 'Café trim Ω <img src=x onerror=alert(1)>', price: '19,99', status: 'Installed', source: 'Classic Industries', category: 'Interior', number: 'CX-22' }); await save(p);
  await p.locator('.grand strong', { hasText: '$319.89' }).waitFor(); assert.match(await p.locator('.totalbar').innerText(), /\$19\.99[\s\S]*\$299\.90/);
  assert.equal(await p.locator('.psource a').first().getAttribute('href'), 'https://lmctruck.com/booster');
  await p.getByLabel('Status of Brake').selectOption('Ordered'); await p.locator('.totalbar', { hasText: '$0.00' }).waitFor(); await p.getByLabel('Status of Brake').selectOption('Needed');
  await p.waitForTimeout(200); await p.screenshot({ path: shots + '/parts.png' });
  await p.getByLabel('Search parts').fill('brake'); await p.getByText('Total for 1 of 2 parts').waitFor(); await p.getByLabel('Search parts').fill('');
});
await T('owners', async () => { await nav(p, 'Owners'); await btn(p, 'Add an owner').click(); await fill(p, { name: 'Pat Smith', address: '12 Main St\nAustin, TX', phone: '+1 (512) 555-0100', email: 'pat@example.com', from: '1990-05-01', to: '1980-01-01', notes: 'Original engine' }); await save(p); await p.getByText('before the date').waitFor(); await fill(p, { to: '2015-06-30' }); await save(p); await p.getByText('May 1, 1990').waitFor(); await p.screenshot({ path: shots + '/owners.png' }); });
await T('videos: grouped, clickable, required fields; links in notes', async () => {
  await nav(p, 'Videos'); await btn(p, 'Add a video').click(); await save(p); await p.getByText('Enter a title').waitFor();
  await fill(p, { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s', title: 'TH350 rebuild', topic: 'Transmission', notes: 'Parts at www.example.com/th350). Then https://example.org/a_(b).' }); await btn(p, 'Save, add next').click();
  await p.waitForFunction(() => document.querySelector('#f-title')?.value === ''); await fill(p, { url: 'youtu.be/abc', title: 'Wiring basics' }); await save(p); await p.getByRole('link', { name: 'Wiring basics' }).waitFor();
  assert.deepEqual(await p.locator('main a').evaluateAll(a => a.map(x => x.href)), ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s', 'https://www.example.com/th350', 'https://example.org/a_(b)', 'https://youtu.be/abc']);
  await c1.route(/youtube/, r => r.fulfill({ body: 'video' })); const [pop] = await Promise.all([c1.waitForEvent('page'), p.getByRole('link', { name: 'TH350 rebuild' }).click()]); assert.match(pop.url(), /youtube\.com\/watch/); await pop.close();
  await p.screenshot({ path: shots + '/videos.png' });
  await pick('1967 Ford Mustang'); await p.getByText('No videos saved').waitFor(); await pick('1972 Chevrolet C10');
  await nav(p, 'Reports'); await p.locator('input[value=videos]').check(); assert.equal(await p.locator('.preview a').count(), 4);
  const f = await dl(p, () => btn(p, 'Save PDF').click()); assert(fs.readFileSync(f, 'latin1').includes('/URI (https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s)')); fs.copyFileSync(f, shots + '/videos.pdf'); await nav(p, 'Owners');
});
await T('vehicles are independent', async () => { await pick('1967 Ford Mustang'); await p.getByText('No owners recorded').waitFor(); await nav(p, 'Parts'); await p.getByText('No parts yet').waitFor(); await btn(p, 'Add a part').first().click(); await fill(p, { name: 'Mustang grille', price: '200' }); await save(p); await p.locator('.grand strong', { hasText: '$200.00' }).waitFor(); await pick('1972 Chevrolet C10'); await p.locator('.grand strong', { hasText: '$319.89' }).waitFor(); assert.equal(await p.getByText('Mustang grille').count(), 0); });
await T('delete and undo', async () => { await p.locator('.name').first().click(); await btn(p, 'Delete').click(); await p.locator('.grand strong', { hasText: '$19.99' }).waitFor(); await btn(p, 'Undo').click(); await p.locator('.grand strong', { hasText: '$319.89' }).waitFor(); });
await T('CSV and PDF for every report', async () => {
  await nav(p, 'Reports'); await p.locator('input[value=parts]').check(); let f = await dl(p, () => btn(p, 'Save CSV').click()); const csv = fs.readFileSync(f, 'utf8'); console.log(csv);
  assert(csv.includes('"Brake ""booster"", dual"') && csv.includes("'=SUM(A1)") && csv.includes('319.89'));
  for (const r of ['tobuy', 'pricing', 'source', 'vehicle', 'owners', 'full']) { await p.locator(`input[value=${r}]`).check(); await p.waitForTimeout(1100); await dl(p, () => btn(p, 'Save CSV').click()); f = await dl(p, () => btn(p, 'Save PDF').click()); fs.copyFileSync(f, `${shots}/${r}.pdf`); }
  await p.locator('input[value=all]').check(); await p.getByText('Mustang grille').waitFor(); f = await dl(p, () => btn(p, 'Save PDF').click()); fs.copyFileSync(f, `${shots}/all.pdf`);
  await p.locator('input[value=pricing]').check(); await p.screenshot({ path: shots + '/reports.png' });
});
await T('nothing readable in storage', async () => { const raw = await p.evaluate(async () => JSON.stringify(await DB.get('vault')) + JSON.stringify(localStorage)); for (const s of ['SECRETNOTE', 'Chevrolet', '1M8GDM', 'Pat Smith', '482913']) assert(!raw.includes(s)); });
await T('lock keeps a half-typed form; wrong PIN refused', async () => {
  await nav(p, 'Parts'); await btn(p, 'Add a part').click(); await fill(p, { name: 'Half typed' }); await p.evaluate(() => lockNow()); await p.locator('.gate input').fill('999999'); await btn(p, 'Unlock').click(); await p.getByText('not right').waitFor();
  assert(!(await p.content()).includes('Half typed')); await p.locator('.gate input').fill('482913'); await btn(p, 'Unlock').click(); await p.locator('#f-name').waitFor(); assert.equal(await p.locator('#f-name').inputValue(), 'Half typed'); await btn(p, 'Cancel').click(); await btn(p, 'Discard').click(); });
await T('auto-lock', async () => { await p.evaluate(() => { UI.last = Date.now() - 6 * 60000; }); await p.locator('.gate').waitFor({ timeout: 7000 }); await p.locator('.gate input').fill('482913'); await btn(p, 'Unlock').click(); await p.locator('nav').waitFor(); });
await T('settings show the version and who made the app', async () => { await nav(p, 'Settings'); const t = await p.locator('.about').innerText(); assert(t.includes(JSON.parse(fs.readFileSync('package.json', 'utf8')).version) && t.includes('Bozeman Enterprises LLC') && !/__|Invalid/.test(t), t); });
await T('dark, light, device theme', async () => { await nav(p, 'Settings'); await p.screenshot({ path: shots + '/settings.png', fullPage: true }); const bg = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor); const l = await bg(); await p.locator('input[value=dark]').check(); const d = await bg(); assert.notEqual(l, d); await nav(p, 'Parts'); await p.screenshot({ path: shots + '/parts-dark.png' }); await nav(p, 'Settings'); await p.locator('input[value=system]').check(); await p.emulateMedia({ colorScheme: 'dark' }); assert.equal(await bg(), d); await p.emulateMedia({ colorScheme: 'light' }); });
let bak;
await T('encrypted backup', async () => { await btn(p, 'Save a backup').click(); const i = p.locator('dialog input'); await i.nth(0).fill('orange truck 72'); await i.nth(1).fill('orange truck 72'); bak = await dl(p, () => btn(p, 'Save password').click()); const t = fs.readFileSync(bak, 'utf8'); assert(!/Chevrolet|Pat|orange/.test(t)); });
await T('linked cloud file: writes on change, merges changes made elsewhere, never overwrites a foreign file', async () => {
  // Origin-private file handles have the same interface as picked files.
  await p.evaluate(async () => { const r = await navigator.storage.getDirectory(); window.fh = await r.getFileHandle('sync.txt', { create: true }); fh.queryPermission = fh.requestPermission = async () => 'granted'; window.showSaveFilePicker = async () => fh; });
  await btn(p, 'Create a synced file').click(); await p.getByText('Last synced').waitFor();
  const size = () => p.evaluate(async () => (await fh.getFile()).text()); const before = await size();
  await p.evaluate(async () => { const w = await (await (await navigator.storage.getDirectory()).getFileHandle('sync.txt')).createWritable(); const m = new Map(Vault.items); const id = crypto.randomUUID(); m.set(id, { id, t: 'part', u: Date.now(), vehicleId: current().id, name: 'From phone', price: 100, qty: 1 }); await w.write(JSON.stringify({ app: 'restoration-planner', v: 1, backup: Vault.meta.backup, data: await Crypt.seal(Vault.dek, { items: [...m.values()] }) })); await w.close(); });
  await nav(p, 'Parts'); await p.getByLabel('Status of Café').selectOption('Received'); await p.getByText('From phone').waitFor(); await p.waitForTimeout(300); assert.notEqual(await size(), before);
  await p.evaluate(async () => { const w = await fh.createWritable(); await w.write('my tax notes'); await w.close(); await syncLinked(false); }); assert.equal(await size(), 'my tax notes'); await p.evaluate(() => unlink());
});
await T('reload stays locked, offline works', async () => { await p.evaluate(() => navigator.serviceWorker.ready); await c1.setOffline(true); await p.reload(); await p.locator('.gate input').fill('482913'); await btn(p, 'Unlock').click(); await p.locator('nav').waitFor(); await c1.setOffline(false); });

const c2 = await ctx({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36' }), m = await c2.newPage();
await m.goto(url);
await T('phone: restore, wrong password refused, new lock', async () => { const [fc] = await Promise.all([m.waitForEvent('filechooser'), btn(m, 'Restore from a backup').click()]); await fc.setFiles(bak); await m.locator('dialog input').fill('wrong password'); await btn(m, 'Open backup').click(); await m.getByText('does not open').waitFor(); await m.locator('dialog input').fill('orange truck 72'); await btn(m, 'Open backup').click(); await m.getByText('Protect it on this device').waitFor(); await btn(m, 'Skip for now').click(); await m.locator('nav').waitFor(); });
await T('phone: no sideways scroll on any page', async () => { await m.getByLabel('Current vehicle').selectOption({ label: '1972 Chevrolet C10' }); for (const t of ['Vehicle', 'Parts', 'Reports', 'Owners', 'Videos', 'Mechanics', 'Settings']) { await nav(m, t); const o = await m.evaluate(() => document.documentElement.scrollWidth - innerWidth); await m.screenshot({ path: `${shots}/m-${t}.png` }); assert(o <= 0, `${t} overflows ${o}`); } await nav(m, 'Parts'); await btn(m, 'Add a part').click(); await m.screenshot({ path: shots + '/m-form.png' }); await btn(m, 'Cancel').click(); });
await T('phone: no-lock reload opens; set password; reload asks', async () => { await m.reload(); await m.locator('nav').waitFor(); await nav(m, 'Settings'); await btn(m, 'Set a PIN or password').click(); await m.getByRole('radio', { name: 'Password' }).check(); await setLock(m, 'truck-pass-1', 'Save'); await m.getByText('Password set').waitFor(); await m.reload(); await m.locator('.gate input').fill('truck-pass-1'); await btn(m, 'Unlock').click(); await m.locator('nav').waitFor(); });
await T('merge backup from a device with a different key', async () => { const c = await ctx({}), q = await c.newPage(); await q.goto(url); await btn(q, 'Skip for now').click(); await btn(q, 'Add a vehicle').click(); await fill(q, { make: 'Jeep', model: 'CJ7' }); await save(q); await nav(q, 'Settings'); const [fc] = await Promise.all([q.waitForEvent('filechooser'), btn(q, 'Open a backup').click()]); await fc.setFiles(bak); await q.locator('dialog input').fill('orange truck 72'); await btn(q, 'Open backup').click(); await q.getByText('merged into').waitFor(); assert.equal(await q.locator('.switch option').count(), 3); await q.reload(); await q.locator('nav').waitFor(); assert.equal(await q.locator('.switch option').count(), 3); await nav(q, 'Settings'); await btn(q, 'Erase all data').click(); await q.locator('dialog input').fill('ERASE'); await btn(q, 'Erase').click(); await q.getByText('Protect your project data').waitFor(); });
await T('a failed save says so on top of the form and keeps it open', async () => { const c = await ctx({}), q = await c.newPage(); await q.goto(url); await btn(q, 'Skip for now').click(); await btn(q, 'Add a vehicle').click(); await fill(q, { make: 'Jeep' }); await q.evaluate(() => { DB.tx = async () => { throw new Error('test: storage full'); }; }); await save(q); await q.locator('dialog .formerr').getByText('Could not save').waitFor(); assert(await q.evaluate(() => { const r = document.querySelector('#toast').getBoundingClientRect(); return document.querySelector('#toast').matches(':popover-open') && r.bottom <= innerHeight && r.top > innerHeight / 2; })); assert.equal(await q.locator('#f-make').inputValue(), 'Jeep'); });
await T('opens as a plain file and keeps data', async () => { const c = await ctx({}), q = await c.newPage(); await q.goto('file://' + dist + '/index.html'); await btn(q, 'Skip for now').click(); await btn(q, 'Add a vehicle').click(); await fill(q, { make: 'Jeep' }); await save(q); await q.getByText('Vehicle added').waitFor(); await q.reload(); await q.getByRole('heading', { name: 'Jeep' }).waitFor(); });
console.log('console problems:', [...new Set(problems)]); await b.close(); srv.close();
