// Barcodes: scanner, camera, photo, and what each kind of code fills in.
import { chromium } from './license-key.mjs'; import { prepareZXingModule, writeBarcode } from 'zxing-wasm/writer'; import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import assert from 'node:assert/strict';
prepareZXingModule({ overrides: { wasmBinary: fs.readFileSync('node_modules/zxing-wasm/dist/writer/zxing_writer.wasm').buffer } });
const serve = dir => http.createServer((q, s) => { const f = path.join(path.resolve(dir), q.url === '/' ? 'index.html' : path.basename(q.url)); if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.setHeader('content-type', { html: 'text/html', js: 'text/javascript', png: 'image/png' }[f.split('.').pop()] || 'application/manifest+json'); s.end(fs.readFileSync(f)); }).listen(0);
const open = serve('test-build'), real = serve('test-live'), url = `http://localhost:${open.address().port}/`, realUrl = `http://localhost:${real.address().port}/`;
const make = async (text, format, options) => { const w = await writeBarcode(text, { format, scale: 5, addQuietZones: true, ...(options && { options }) }); assert(!w.error, w.error); return w; };
const png = async (...a) => { const w = await make(...a); return { name: 'code.png', mimeType: 'image/png', buffer: Buffer.from(await w.image.arrayBuffer()) }; };
// A pretend camera: a short film of the code on a gray table.
const film = async (name, ...a) => {
  const { symbol } = await make(...a), W = 1280, H = 720, y = Buffer.alloc(W * H, 120), k = Math.floor(700 / symbol.width), tall = symbol.height > 10 ? symbol.height * k : 220, x0 = (W - symbol.width * k) >> 1, y0 = (H - tall) >> 1;
  for (let j = -30; j < tall + 30; j++) for (let i = -40; i < symbol.width * k + 40; i++) { const inside = i >= 0 && j >= 0 && i < symbol.width * k && j < tall; y[(y0 + j) * W + x0 + i] = inside && !symbol.data[Math.floor(j * symbol.height / tall) * symbol.width + Math.floor(i / k)] ? 25 : 230; }
  const f = path.join(os.tmpdir(), name), frame = Buffer.concat([Buffer.from('FRAME\n'), y, Buffer.alloc(W * H / 2, 128)]); fs.writeFileSync(f, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), ...Array(5).fill(frame)])); return f;
};
const launch = args => chromium.launch({ executablePath: '/usr/bin/google-chrome', args });
const b = await launch([]), T = async (name, fn) => { try { await fn(); console.log('ok ', name); } catch (e) { process.exitCode = 1; console.log('FAIL', name, '\n', e.message.slice(0, 700)); } };
const btn = (p, name) => p.getByRole('button', { name, exact: true });
const start = async (br = b, o = {}, u = url) => { const c = await br.newContext({ locale: 'en-US', viewport: { width: 1280, height: 850 }, ...o }), p = await c.newPage(); p.setDefaultTimeout(9000); p.on('pageerror', e => { process.exitCode = 1; console.log('FAIL page error', e.message); }); p.on('request', r => { if (!r.url().startsWith('http://localhost') && !/^(blob|data):/.test(r.url())) { process.exitCode = 1; console.log('FAIL sent to', r.url()); } });
  await p.goto(u); await btn(p, 'Skip for now').click(); await btn(p, 'Add a vehicle').click(); await p.locator('#f-make').fill('Chevrolet'); await btn(p, 'Save').click(); await p.getByRole('heading', { name: 'Chevrolet' }).waitFor(); await p.locator('nav').getByRole('button', { name: 'Parts' }).click(); return p; };
const val = (p, k) => p.locator('#f-' + k).inputValue();
const type = async (p, text) => { for (const c of text) await p.keyboard.press(c === '\x1d' ? 'Control+]' : c); await p.keyboard.press('Enter'); };

await Promise.all([
T('every kind of code fills in what it holds', async () => {
  const p = await start(), read = (t, i) => p.evaluate(([t, i]) => { const o = readCode(t, i); return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)); }, [t, i]);
  const is = async (t, want, i) => assert.deepEqual(await read(t, i), want, JSON.stringify(t));
  await is('036000291452', { barcode: '036000291452', only: true }); await is('0036000291452', { barcode: '036000291452', only: true }); await is('4006381333931', { barcode: '4006381333931', only: true });
  await is('036000291453', { number: '036000291453', barcode: '036000291453' }); await is('PF63-E', { number: 'PF63-E', barcode: 'PF63-E' });
  await is('010003600029145221SN9\x1d10L7\x1d304\x1d241AB-12', { barcode: '036000291452', number: 'AB-12', qty: '4', notes: 'Serial number: SN9\nLot: L7' }, { gs1: true });
  await is(']C1010003600029145211260131', { barcode: '036000291452', notes: 'Made: Jan 31, 2026' }); await is('0100036000291452392249953012', { barcode: '036000291452', price: '499530.12' });
  await is('[)>\x1e06\x1dP12345678\x1d1PAC-77\x1dQ0010\x1dSXY1\x1dV99\x1e\x04', { number: 'AC-77', qty: '10', notes: 'Serial number: XY1\nSupplier code: 99' });
  await is('https://www.example.com/parts/acme-oil-filter-pf63.html?id=2', { url: 'https://www.example.com/parts/acme-oil-filter-pf63.html?id=2', source: 'example.com', name: 'Acme oil filter pf63' });
  await is('https://id.gs1.org/01/00036000291452/21/7', { url: 'https://id.gs1.org/01/00036000291452/21/7', source: 'id.gs1.org', barcode: '036000291452' });
  await is('{"name":"Brake drum","pn":"BD-1","qty":2,"price":"49.95","brand":"ACME","color":"black"}', { name: 'Brake drum', number: 'BD-1', qty: '2', price: '49.95', source: 'ACME', notes: 'color: black' });
}),
T('hostile codes do no harm', async () => {
  const p = await start(); const t0 = Date.now(); const out = await p.evaluate(() => ['<img src=x onerror=window.pwned=1>', 'javascript:alert(1)', 'http://%', '{"__proto__":{"x":1},"name":{"a":1}}', '\x1d'.repeat(3000), '01'.repeat(2000), 'a:'.repeat(2000), '((((', '[)>\x1e06', ']C1', 'https://a.b/' + '-a'.repeat(2000), '9'.repeat(4000)].map(t => { try { readCode(t); return 'ok'; } catch (e) { return `${t.slice(0, 20)} ${e.message}`; } })); assert(out.every(x => x === 'ok'), out.join()); assert(Date.now() - t0 < 1500);
  await p.evaluate(() => useCode('<img src=x onerror=window.pwned=1> part')); await btn(p, 'Save').click(); await p.locator('.parts .name').getByText('<img').waitFor(); assert.equal(await p.evaluate(() => window.pwned), undefined);
}),
T('computer scanner on the Parts page: number, then remembered next time, then found in the list', async () => {
  const p = await start(); await type(p, '036000291452'); await p.getByText('holds only a product number').waitFor(); assert.equal(await val(p, 'barcode'), '036000291452'); assert.equal(await val(p, 'qty'), '1');
  await p.locator('#f-name').fill('Oil filter'); await p.locator('#f-price').fill('8.99'); await p.locator('#f-source').fill('NAPA'); await btn(p, 'Save').click(); await p.locator('.parts .name').getByText('Oil filter').waitFor();
  await p.waitForTimeout(150); await type(p, '0036000291452'); await p.getByText('Already in your parts list').waitFor(); await btn(p, 'Add another').click(); assert.deepEqual([await val(p, 'name'), await val(p, 'price'), await val(p, 'source')], ['Oil filter', '8.99', 'NAPA']); await btn(p, 'Cancel').click(); await btn(p, 'Discard').click();
  await p.getByLabel('Search parts').fill('036000'); await p.locator('.parts .name').getByText('Oil filter').waitFor();
}),
T('slow typing and ordinary keys never start a scan', async () => {
  const p = await start(); for (const c of '1234567') { await p.keyboard.press(c); await p.waitForTimeout(75); } await p.keyboard.press('Enter'); await p.waitForTimeout(150); assert.equal(await p.locator('dialog').count(), 0);
}),
T('scan window: separators from a scanner survive; empty and typed entries work; scan next', async () => {
  const p = await start(); await btn(p, 'Scan a barcode').click(); await btn(p, 'Continue').click(); await p.getByText('Scan a barcode or type its number').waitFor();
  await type(p, '010003600029145210L7\x1d304'); await p.locator('#f-qty').waitFor(); assert.deepEqual([await val(p, 'barcode'), await val(p, 'qty'), await val(p, 'notes')], ['036000291452', '4', 'Lot: L7']); await p.locator('#f-name').fill('Gasket'); await btn(p, 'Save, scan next').click(); await p.getByRole('heading', { name: 'Scan a barcode' }).waitFor(); assert.equal(await p.evaluate(() => Vault.list('part').length), 1);
}),
T('photos of real codes are read', async () => {
  const p = await start(); for (const [f, k, want] of [[await png('036000291452', 'UPCA'), 'barcode', '036000291452'], [await png('01234565', 'UPCE'), 'barcode', '012345000065'], [await png('PF63-E', 'Code39'), 'number', 'PF63-E'], [await png('(01)00036000291452(241)AB-9(30)4', 'DataMatrix', 'gs1'), 'number', 'AB-9'], [await png('https://example.com/p/front-brake-pads', 'QRCode'), 'name', 'Front brake pads'], [await png('12345678901231', 'ITF'), 'barcode', '12345678901231']]) {
    await btn(p, 'Scan a barcode').click(); const [fc] = await Promise.all([p.waitForEvent('filechooser'), btn(p, 'Use a photo').click()]); await fc.setFiles(f); await p.locator('#f-' + k).waitFor(); assert.equal(await val(p, k), want); await btn(p, 'Cancel').click(); await btn(p, 'Discard').click(); }
  await btn(p, 'Scan a barcode').click(); const [fc] = await Promise.all([p.waitForEvent('filechooser'), btn(p, 'Use a photo').click()]); await fc.setFiles('test/fixtures/before.jpg'); await p.getByText('No barcode was found').waitFor();
}),
T('a VIN is not added as a part', async () => {
  const p = await start(); await type(p, '1M8GDM9AXKP042788'); await p.getByText('as the VIN of Chevrolet').waitFor(); await btn(p, 'Save VIN').click(); await p.waitForFunction(() => current().vin === '1M8GDM9AXKP042788'); assert.equal(await p.evaluate(() => Vault.list('part').length), 0);
}),
T('no camera, or camera refused: says what to do instead', async () => {
  const p = await start(); await btn(p, 'Scan a barcode').click(); await p.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', 'NotAllowedError'); }; }); await btn(p, 'Use the camera').click(); await p.getByText('not allowed to use the camera').waitFor(); await p.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', 'NotFoundError'); }; }); await btn(p, 'Use the camera').click(); await p.getByText('No camera was found').waitFor();
}),
...[['UPC', 'barcode', '036000291452', ['036000291452', 'UPCA']], ['QR', 'name', 'Brake drum', ['Name: Brake drum; PN: BD-1; Qty: 2', 'QRCode']]].map(([kind, k, want, code]) =>
T(`phone camera, published build: ${kind} code is read and the camera is switched off`, async () => {
  const cam = await launch(['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${await film(`cam-${kind}.y4m`, ...code)}`]);
  try { const p = await start(cam, { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36' }, realUrl);
    await p.evaluate(() => { const o = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async c => (window.cam = await o(c)); }); await btn(p, 'Scan a barcode').click(); if (kind === 'QR') { await p.locator('.scanview video').waitFor(); assert.notEqual(await p.evaluate(() => document.activeElement.tagName), 'INPUT'); await p.screenshot({ path: 'shots/scan.png' }).catch(() => {}); }
    await p.locator('#f-' + k).waitFor(); assert.equal(await val(p, k), want); assert.equal(await p.evaluate(() => cam.getTracks()[0].readyState), 'ended'); assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await p.screenshot({ path: `shots/scan-${kind}.png` }); } finally { await cam.close(); }
})),
T('locking the app switches the camera off', async () => {
  const cam = await launch(['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']);
  try { const p = await start(cam); await p.evaluate(async () => { await Vault.setLock('pin', '482913'); const o = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async c => (window.cam = await o(c)); }); await btn(p, 'Scan a barcode').click(); await btn(p, 'Use the camera').click(); await p.locator('.scanview video').waitFor(); await p.evaluate(() => lockNow()); await p.locator('.gate').waitFor(); assert.equal(await p.evaluate(() => cam.getTracks()[0].readyState), 'ended'); } finally { await cam.close(); }
}),
]);
await b.close(); open.close(); real.close();
