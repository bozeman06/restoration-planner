// Paint colors: upload, mark the body, change color, keep it, and keep it private.
import { chromium } from './license-key.mjs'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict';
const srv = http.createServer((q, s) => { const f = path.join(path.resolve('test-build'), q.url === '/' ? 'index.html' : path.basename(q.url)); if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.setHeader('content-type', { html: 'text/html', js: 'text/javascript', png: 'image/png' }[f.split('.').pop()] || 'application/manifest+json'); s.end(fs.readFileSync(f)); }).listen(0);
const url = `http://localhost:${srv.address().port}/`, b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const page = async (o = {}) => { const c = await b.newContext({ acceptDownloads: true, locale: 'en-US', viewport: { width: 1280, height: 850 }, ...o }), p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', e => { process.exitCode = 1; console.log('FAIL page error', e.message); }); await p.goto(url); return p; };
const T = async (name, fn) => { try { await fn(); console.log('ok ', name); } catch (e) { process.exitCode = 1; console.log('FAIL', name, '\n', e.message.slice(0, 700)); } };
const btn = (p, name) => p.getByRole('button', { name, exact: true });
// A shaded gray car with a dark window and a red wall behind it. Points are fractions of the picture.
const BODY = [0.3, 0.6], DOOR = [0.7, 0.62], WINDOW = [0.5, 0.42], WALL = [0.5, 0.1];
const picture = p => p.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d'); x.fillStyle = '#8c2f33'; x.fillRect(0, 0, 1200, 800);
  const g = x.createLinearGradient(0, 240, 0, 620); g.addColorStop(0, '#d5dadd'); g.addColorStop(1, '#8e9599'); x.fillStyle = g; x.fillRect(150, 240, 900, 380); x.fillStyle = '#14181c'; x.fillRect(400, 280, 400, 110); x.fillRect(598, 390, 6, 230); return c.toDataURL('image/png').split(',')[1]; });
const start = async (o, pin) => { const p = await page(o); if (pin) { for (const i of [0, 1]) await p.locator('form input[type=password]').nth(i).fill(pin); await btn(p, 'Continue').click(); } else await btn(p, 'Skip for now').click(); await btn(p, 'Add a vehicle').click(); await p.locator('#f-make').fill('Chevrolet'); await btn(p, 'Save').click(); return p; };
const upload = async p => { const buffer = Buffer.from(await picture(p), 'base64'); const [fc] = await Promise.all([p.waitForEvent('filechooser'), btn(p, 'Upload a photo').click()]); await fc.setFiles({ name: 'truck.png', mimeType: 'image/png', buffer }); await p.locator('.paintedit').waitFor(); await p.waitForFunction(() => document.querySelector('.sheet').clientWidth > 50); };
const spot = async (p, [x, y]) => { const r = await p.locator('.sheet').boundingBox(); return [r.x + x * r.width, r.y + y * r.height]; };
const tap = async (p, at) => p.mouse.click(...await spot(p, at));
const marked = (p, at) => p.evaluate(([x, y]) => { const c = document.querySelectorAll('.sheet canvas')[1]; return c.getContext('2d').getImageData(x * c.width | 0, y * c.height | 0, 1, 1).data[3] > 0; }, at);
const pixel = (p, at) => p.evaluate(([x, y]) => { const c = document.querySelector('.paintstage canvas'); return [...c.getContext('2d').getImageData(x * c.width | 0, y * c.height | 0, 1, 1).data].slice(0, 3); }, at);
const color = async (p, name) => { await btn(p, name).click(); await p.locator('.paintname').getByText(name).waitFor(); await p.waitForTimeout(120); };
const near = (a, b, d = 6) => a.every((v, i) => Math.abs(v - b[i]) <= d);

await Promise.all([
T('upload, mark, and change color: only the body changes, and shading stays', async () => {
  const p = await start(); await upload(p); await tap(p, BODY); assert.deepEqual([await marked(p, BODY), await marked(p, DOOR), await marked(p, WINDOW), await marked(p, WALL)], [true, true, false, false]);
  await btn(p, 'Done').click(); await p.locator('.swatches').waitFor(); await color(p, 'Original color').catch(() => {}); await btn(p, 'Original').click(); await p.waitForTimeout(120);
  const was = { win: await pixel(p, WINDOW), wall: await pixel(p, WALL), body: await pixel(p, BODY) }; assert(near(was.body.slice(0, 2), was.body.slice(1), 20), 'starts gray');
  await color(p, 'Blue'); const top = await pixel(p, [0.3, 0.34]), low = await pixel(p, [0.3, 0.74]); assert(top[2] > top[0] + 40 && low[2] > low[0] + 40, 'blue'); assert(top[2] > low[2] + 15, 'shading kept'); assert(near(await pixel(p, WINDOW), was.win, 2) && near(await pixel(p, WALL), was.wall, 2), 'rest untouched');
  await color(p, 'Black'); assert((await pixel(p, BODY)).every(v => v < 60)); await btn(p, 'Original').click(); await p.waitForTimeout(120); assert(near(await pixel(p, BODY), was.body, 1));
  await p.locator('.ownpaint input').evaluate(i => { i.value = '#00aa44'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); }); await p.getByText('Custom color #00AA44').waitFor(); await p.waitForTimeout(120); const g = await pixel(p, BODY); assert(g[1] > g[0] + 50 && g[1] > g[2] + 30);
}),
T('brush, remove, undo, zoom and the spread slider', async () => {
  const p = await start(); await upload(p); const drag = async (a, c) => { await p.mouse.move(...await spot(p, a)); await p.mouse.down(); await p.mouse.move(...await spot(p, c), { steps: 5 }); await p.mouse.up(); };
  await tap(p, BODY); await p.getByRole('radio', { name: 'Remove' }).check(); await p.getByRole('radio', { name: 'Brush' }).check(); await drag([0.2, 0.7], [0.3, 0.7]); assert.deepEqual([await marked(p, [0.25, 0.7]), await marked(p, BODY)], [false, true]);
  await btn(p, 'Undo').click(); assert(await marked(p, [0.25, 0.7])); await btn(p, 'Undo').click(); assert(!await marked(p, BODY)); assert(await btn(p, 'Undo').isDisabled());
  await p.getByRole('radio', { name: 'Add' }).check(); await btn(p, 'Zoom in').click(); await drag([0.45, 0.42], [0.55, 0.42]); assert(await marked(p, WINDOW));
  await btn(p, 'Cancel').click(); await btn(p, 'Leave').click(); await btn(p, 'Mark the painted body').waitFor();
}),
T('two fingers zoom without painting', async () => {
  const p = await start({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); await upload(p); await p.getByRole('radio', { name: 'Brush' }).check();
  const w = await p.evaluate(() => { const s = document.querySelector('.paintedit'), r = s.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, e = (t, id, dx) => { const v = new PointerEvent(t, { pointerId: id, pointerType: 'touch', clientX: x + dx, clientY: y, bubbles: true, cancelable: true }); s.dispatchEvent(v); }; s.setPointerCapture = () => {}; e('pointerdown', 1, -30); e('pointerdown', 2, 30); e('pointermove', 1, -90); e('pointermove', 2, 90); e('pointerup', 1, -90); e('pointerup', 2, 90); return document.querySelector('.sheet').getBoundingClientRect().width / s.clientWidth; });
  assert(w > 2, `zoom ${w}`); assert(!await p.evaluate(() => { const c = document.querySelectorAll('.sheet canvas')[1]; return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v); })); assert(await btn(p, 'Undo').isDisabled());
}),
T('kept encrypted, back after lock and reload; saving the picture asks for the PIN', async () => {
  const p = await start({}, '482913'); await upload(p); await tap(p, BODY); await btn(p, 'Done').click(); await p.locator('.swatches').waitFor(); await color(p, 'Turquoise');
  await p.evaluate(() => lockNow()); await p.locator('.gate').waitFor(); assert.deepEqual(await p.evaluate(() => [Paint.photo, Paint.canvas, document.querySelectorAll('canvas').length]), [null, null, 0]);
  await p.reload(); assert(await p.evaluate(async () => (await DB.tx('readonly', s => s.getAll(), 'files')).every(v => !/PNG|JFIF/.test(new TextDecoder('latin1').decode(v.d.slice(0, 200))))));
  await p.locator('.gate input').fill('482913'); await btn(p, 'Unlock').click(); await p.locator('.paintname').getByText('Turquoise').waitFor(); await p.locator('.paintstage canvas').waitFor(); const c = await pixel(p, BODY); assert(c[1] > c[0] + 30);
  await btn(p, 'Save this picture').click(); await p.locator('dialog input').fill('482913'); const [d] = await Promise.all([p.waitForEvent('download'), btn(p, 'Continue').click()]); assert.equal(d.suggestedFilename(), 'chevrolet-turquoise.jpg');
}),
T('locking while marking closes cleanly', async () => {
  const p = await start({}, '482913'); await upload(p); await tap(p, BODY); await p.evaluate(() => lockNow()); await p.locator('.gate').waitFor(); assert.equal(await p.locator('dialog').count(), 0); await p.locator('.gate input').fill('482913'); await btn(p, 'Unlock').click(); await btn(p, 'Mark the painted body').waitFor();
}),
T('deleting the photo takes its marked area along; Undo brings both back; a new mark replaces the old', async () => {
  const p = await start(); await upload(p); await tap(p, BODY); await btn(p, 'Done').click(); await p.locator('.swatches').waitFor(); await color(p, 'Gold');
  const masks = () => p.evaluate(() => Vault.list('file').filter(f => f.kind === 'mask').length); await btn(p, 'Fix the marked area').click(); await p.locator('.paintedit').waitFor(); await p.waitForTimeout(200); assert(await marked(p, BODY)); await btn(p, 'Done').click(); await p.locator('dialog').waitFor({ state: 'detached' }); assert.equal(await masks(), 1); await p.locator('.paintname').getByText('Gold').waitFor();
  assert.equal(await p.locator('.media li').count(), 1); await p.getByRole('button', { name: /Open photo/ }).click(); await btn(p, 'Delete').click(); await btn(p, 'Upload a photo').waitFor(); assert.equal(await masks(), 0); await btn(p, 'Undo').click(); await p.locator('.paintname').getByText('Gold').waitFor(); assert.equal(await masks(), 1);
}),
T('phone: fits without sideways scrolling; an earlier photo can be used', async () => {
  const p = await start({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true }); await upload(p); await tap(p, BODY); assert(await p.evaluate(() => [...document.querySelectorAll('.viewer button, .viewer .seg')].every(e => { const r = e.getBoundingClientRect(); return r.right <= innerWidth && r.bottom <= innerHeight; }))); await btn(p, 'Done').click(); await p.locator('.swatches').waitFor(); assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await btn(p, 'Change photo').click(); await p.getByRole('button', { name: /^Use truck/ }).click(); await p.locator('.swatches').waitFor(); assert.equal(await p.locator('dialog').count(), 0);
}),
]);
await b.close(); srv.close();
