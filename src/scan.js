// Barcodes: read them with a USB or Bluetooth scanner, the camera or a photo, and start a part from what they hold.
// Everything is decoded on the device. No picture or number is sent anywhere.
'use strict';
const GS = '\x1d'; // Separates the fields inside shipping and parts labels.

// ---- What a barcode holds ----
const checkDigitOk = s => [...s].reverse().reduce((t, c, i) => t + Number(c) * (i % 2 ? 3 : 1), 0) % 10 === 0;
const isGtin = s => /^(\d{8}|\d{12,14})$/.test(s) && !/^0+$/.test(s) && checkDigitOk(s);
// The same product can be read as 12, 13 or 14 digits. Shown the way it is printed under the bars.
const gtinText = s => { const d = s.replace(/^0+/, ''); return d.padStart(d.length <= 8 ? 8 : 12, '0'); };
const codeKey = s => { const t = String(s || '').trim().toUpperCase(); return isGtin(t) ? t.replace(/^0+/, '') : t; };

// GS1 labels hold numbered fields. Those with a length are fixed; the rest run to the next separator.
const GS1_FIXED = { '00': 18, '01': 14, '02': 14, 11: 6, 12: 6, 13: 6, 15: 6, 16: 6, 17: 6, 20: 2 };
function gs1Fields(s) {
  const out = {};
  for (let i = 0; i < s.length;) {
    if (s[i] === GS) { i++; continue; }
    const two = s.slice(i, i + 2); let ai = two, len = GS1_FIXED[two];
    if (!/^\d\d$/.test(two)) return null;
    if (/^3[1-6]/.test(two)) { ai = s.slice(i, i + 4); len = 6; } else if (/^(39|7[0-2]|8[0-2]|43)/.test(two)) ai = s.slice(i, i + 4); else if (/^(2[345]|4[0-2])/.test(two)) { ai = s.slice(i, i + 3); if (/^41/.test(ai)) len = 13; } else if (!len && !/^(10|21|22|30|37|9\d)$/.test(two)) return null;
    i += ai.length;
    let end = len ? i + len : s.indexOf(GS, i); if (end < 0) end = s.length;
    const v = s.slice(i, end); if (!v || (len && !(v.length === len && /^\d+$/.test(v)))) return null;
    out[ai] ??= v; i = end;
  }
  return Object.keys(out).length ? out : null;
}
const isoDate = s => { const m = /^(\d\d)(\d\d)(\d\d)$/.exec(s); return m && Number(m[2]) <= 12 ? niceDate(`20${m[1]}-${m[2]}-${m[3] === '00' ? '01' : m[3]}`) : s; };
function fromGs1(f) {
  const o = { notes: [] }, gtin = f['01'] || f['02'];
  if (gtin && isGtin(gtin)) o.barcode = gtinText(gtin);
  o.number = f['241'] || f['240']; o.qty = f['30'] || f['37']; o.url = f['8200'];
  for (const k of Object.keys(f)) if (/^392\d$/.test(k) && /^\d+$/.test(f[k])) o.price = (Number(f[k]) / 10 ** Number(k[3])).toFixed(2);
  for (const [k, label, fn] of [['21', 'Serial number'], ['10', 'Lot'], ['11', 'Made', isoDate], ['17', 'Expires', isoDate], ['400', 'Order number']]) if (f[k]) o.notes.push(`${label}: ${fn ? fn(f[k]) : f[k]}`);
  return o;
}
// Carmaker and warehouse labels in the ISO 15434 "06" layout.
function fromPartLabel(s) {
  const o = { notes: [] }, m = /^\[\)>\x1e?0([56])\x1d([^\x1e\x04]*)/.exec(s); if (!m) return null;
  if (m[1] === '5') { const f = gs1Fields(m[2]); return f && fromGs1(f); }
  for (const part of m[2].split(GS)) {
    const p = /^(\d{0,3}[A-Z])(.+)$/.exec(part); if (!p) continue;
    const [, k, v] = p, note = { S: 'Serial number', '1T': 'Lot', T: 'Lot', H: 'Lot', V: 'Supplier code', '1V': 'Supplier code', '12V': 'Supplier code', K: 'Order number', '4L': 'Made in' }[k];
    if (k === '1P' || k === '30P' || (k === 'P' && !o.number)) o.number = v.trim();
    else if (k === 'Q' || k === '7Q') o.qty = /^\d+/.exec(v)?.[0];
    else if (note) o.notes.push(`${note}: ${v.trim()}`);
  }
  return o.number || o.qty || o.notes.length ? o : null;
}
const WORDS = { name: /^(name|part ?name|desc|description|item|title|product)$/, number: /^(pn|p\/n|part|part ?(no|num|number|#)|mpn|sku|item ?(no|number)|number|model)$/, qty: /^(qty|quantity|count)$/, price: /^(price|cost|msrp)$/, source: /^(brand|make|mfr|mfg|manufacturer|supplier|vendor|source|store)$/, url: /^(url|link|web|website)$/, category: /^(category|type|group)$/, barcode: /^(barcode|upc|ean|gtin)$/ };
function fromPairs(pairs) {
  const o = { notes: [] }; let known = 0;
  for (const [k, v] of pairs) {
    const val = String(v ?? '').trim(), key = String(k).trim().toLowerCase().replace(/[_.]+/g, ' ').trim(); if (!val || typeof v === 'object') continue;
    const at = Object.keys(WORDS).find(w => WORDS[w].test(key) && !o[w]);
    if (at) { o[at] = val; known++; } else o.notes.push(`${k}: ${val}`);
  }
  return known ? o : null;
}
function fromLink(url) {
  const u = new URL(url), o = { url, source: u.hostname.replace(/^www\./, ''), notes: [] };
  const at = /\/0?1\/(\d{8,14})(?:\/|$)/.exec(u.pathname); // GS1 web links carry the product number in the address.
  if (at && isGtin(at[1])) o.barcode = gtinText(at[1]);
  // Store links often spell out the product: /acme-oil-filter-pf63.html
  let words = []; try { words = u.pathname.split('/').map(p => decodeURIComponent(p).replace(/\.\w{2,5}$/, '').split(/[-_+ ]+/)); } catch { /* badly encoded address */ }
  const best = words.filter(w => w.filter(x => /^[a-z]{3,}$/i.test(x)).length >= 2).sort((a, b) => b.length - a.length)[0];
  if (best) { const t = best.join(' ').trim().slice(0, 120); o.name = t[0].toUpperCase() + t.slice(1); }
  return o;
}
// Turn the text of a barcode into part fields. `info.gs1` is known when the camera read it.
function readCode(raw, info = {}) {
  const prefix = /^\](C1|d2|Q3|e0|J1)/.test(raw);
  const text = raw.replace(/^\][A-Za-z]\w/, '').replace(/^\x1d/, '').trim(), out = { notes: [], ...fields() };
  if (!out.barcode && (out.number === text || out.name === text)) out.barcode = text;
  out.notes = out.notes.join('\n') || undefined;
  if (out.qty !== undefined && !(Number(out.qty) > 0 && Number(out.qty) < 1e6)) delete out.qty; else if (out.qty) out.qty = String(Number(out.qty));
  if (out.price && Number.isNaN(parseMoney(out.price))) delete out.price;
  if (out.url) out.url = parseUrl(out.url) || undefined;
  return out;

  function fields() {
    if (isGtin(text)) return { barcode: gtinText(text), only: true };
    const label = fromPartLabel(text); if (label) return label;
    if (info.gs1 || prefix || text.includes(GS) || (/^01\d{14}/.test(text) && isGtin(text.slice(2, 16)))) { const f = gs1Fields(text), g = f && fromGs1(f); if (g) return g; }
    if (/^https?:\/\//i.test(text) && parseUrl(text)) return fromLink(parseUrl(text));
    if (/^(wifi|mailto|tel|sms|smsto|geo|matmsg|mecard|begin|otpauth|bitcoin):/i.test(text)) return { other: true };
    if (text.startsWith('{')) try { const o = fromPairs(Object.entries(JSON.parse(text))); if (o) return o; } catch { /* not JSON after all */ }
    const pairs = text.split(/[\n\r;|]+/).map(l => /^\s*([^:=]{1,24}?)\s*[:=]\s*(.+)$/.exec(l)).filter(Boolean).map(m => [m[1], m[2]]);
    const p = pairs.length && fromPairs(pairs); if (p) return p;
    if (/^[\w./+#-]{2,40}$/.test(text)) return { number: text };
    return text.length <= 80 && !/[\n\r]/.test(text) ? { name: text } : { notes: [text.slice(0, 2000)] };
  }
}

// ---- From a scan to a part ----
const PART_KEYS = ['name', 'number', 'category', 'source', 'url'];
async function useCode(raw, info) {
  if (!Vault.isOpen || !raw.trim()) return;
  if (Vault.readOnly(current())) { toast('This shared vehicle is view only.'); return; }
  const v = current(), got = readCode(raw, info), vin = raw.trim().toUpperCase().replace(/^I(?=.{17}$)/, '');
  if (got.other) { await notice('That code is not for a part', ['It holds something else, such as a Wi-Fi password or a contact.']); return; }
  if (/^[A-HJ-NPR-Z0-9]{17}$/.test(vin) && /[A-Z]/.test(vin) && /matches/i.test(vinHint(vin))) {
    if (v.vin) { await notice('That is a VIN', [v.vin === vin ? `It matches the VIN saved for ${vehicleName(v)}.` : `It is not the VIN saved for ${vehicleName(v)}. It was not added as a part.`]); return; }
    if (await ask({ title: 'That is a VIN', text: `Save ${vin} as the VIN of ${vehicleName(v)}?`, yes: 'Save VIN' }) && Vault.isOpen && await commit(Vault.patch(v.id, { vin }), 'VIN saved')) render();
    return;
  }
  const same = p => (got.barcode && codeKey(p.barcode) === codeKey(got.barcode)) || (got.number && p.number && codeKey(p.number) === codeKey(got.number)) || (got.url && p.url === got.url);
  const known = Vault.list('part').filter(same).sort((a, b) => b.u - a.u), here = known.find(p => p.vehicleId === v.id);
  if (here) {
    const pick = await new Promise(res => openDialog(close => { const b = (x, l, c) => h('button' + c, { type: 'button', onclick: () => { close(); res(x); } }, l);
      return h('div.box.small', h('h2', 'Already in your parts list'), h('p', h('strong', here.name), h('br'), `${here.status || 'Needed'}, quantity ${here.qty ?? 1}`), h('div.actions', b(null, 'Cancel', '.plain'), b('new', 'Add another', '.plain'), b('open', 'Open it', '.primary'))); }, { onCancel: c => { c(); res(null); } }));
    if (!pick || !Vault.isOpen) return;
    if (pick === 'open') { const now = Vault.items.get(here.id); if (now && !now.del) openForm('part', now); return; }
  }
  // A code scanned before brings back what was typed then.
  const old = known[0], values = { qty: got.qty || '1', status: 'Needed', price: got.price || (old?.price != null ? (old.price / 100).toFixed(2) : ''), notes: got.notes, barcode: got.barcode || old?.barcode };
  for (const k of PART_KEYS) values[k] = got[k] || old?.[k] || '';
  const filled = PART_KEYS.some(k => got[k]) || got.price || got.notes;
  const note = old ? 'Filled in from the last time you scanned this. Check it before you save.' : got.only || !filled ? 'This barcode holds only a product number. Type the rest once, and the app fills it in the next time you scan this item.' : 'Filled in from the barcode. Check it before you save.';
  openForm('part', null, { type: 'part', id: null, vehicleId: v.id, values }, { note, next: scanPart });
}

// ---- Reading with the camera ----
let scanReady = null;
function loadScanner() {
  return scanReady ||= (async () => {
    const s = document.createElement('script'); s.textContent = $('#scan-lib').textContent; document.head.append(s);
    await globalThis.ZXingWASM.prepareZXingModule({ overrides: { wasmBinary: unb64($('#scan-wasm').textContent).buffer }, fireImmediately: true });
    return globalThis.ZXingWASM;
  })().catch(e => { scanReady = null; throw e; });
}
const SCAN_FORMATS = ['EANUPC', 'Code128', 'Code39', 'Code93', 'ITF', 'Codabar', 'DataBar', 'QRCode', 'MicroQRCode', 'DataMatrix', 'PDF417', 'Aztec'];
// Returns the code nearest the middle of the picture.
async function decode(img) {
  const found = (await (await loadScanner()).readBarcodes(img, { formats: SCAN_FORMATS, textMode: 'Plain', maxNumberOfSymbols: 6 })).filter(r => r.isValid && r.text);
  const off = r => { const p = Object.values(r.position); return Math.hypot(p.reduce((t, c) => t + c.x, 0) / p.length - (img.width || 0) / 2, p.reduce((t, c) => t + c.y, 0) / p.length - (img.height || 0) / 2); };
  const r = found.sort((a, b) => off(a) - off(b))[0];
  return r ? { text: r.text, gs1: r.contentType === 'GS1', solid: /^(QR|Micro|Data ?Matrix|PDF|Aztec)/i.test(r.format) } : null;
}
function snapshot(src, w, h, max) {
  const k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, c.width, c.height); return x.getImageData(0, 0, c.width, c.height);
}
async function decodePhoto(file) {
  const u = URL.createObjectURL(file);
  try { const i = await loadImage(u); for (const max of [1600, 3200, 800]) { const r = await decode(snapshot(i, i.naturalWidth, i.naturalHeight, max)); if (r) return r; } return null; }
  finally { URL.revokeObjectURL(u); }
}

function scanPart() {
  if (!Vault.isOpen || !current()) return;
  let stream = null, over = false, keys = '';
  const video = h('video', { muted: true, playsinline: true, 'aria-label': 'Camera view' }), view = h('div.scanview', { hidden: true }, video, h('span.scanline')), say = h('p.hint', { role: 'status' }), err = h('p.error', { role: 'alert' });
  const input = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', maxlength: 4000, 'aria-label': 'Barcode number' });
  const stop = () => { for (const t of stream?.getTracks() || []) t.stop(); stream = null; video.srcObject = null; view.hidden = true; camBtn.hidden = false; torch.hidden = true; };
  const done = c => { over = true; stop(); document.removeEventListener('visibilitychange', hidden); c(); };
  const hidden = () => { if (document.hidden) stop(); };
  const got = r => { if (over) return; done(close); navigator.vibrate?.(60); useCode(r.text, r).catch(e => { console.error(e); toast('That code could not be used.'); }); };
  const start = async () => {
    err.textContent = ''; camBtn.hidden = true; say.textContent = 'Starting the camera…';
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotFoundError');
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (over || !Vault.isOpen) { for (const t of s.getTracks()) t.stop(); return; }
      stream = s; video.srcObject = s; view.hidden = false; await video.play();
      const track = s.getVideoTracks()[0], can = track.getCapabilities?.() || {};
      if (can.focusMode?.includes?.('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      torch.hidden = !can.torch;
      await loadScanner(); say.textContent = 'Hold the barcode inside the frame, about a hand’s length away.';
      let last = '';
      while (!over && stream === s) {
        if (video.videoWidth) {
          const r = await decode(snapshot(video, video.videoWidth, video.videoHeight, 1600));
          // Striped codes can be misread at an angle, so two looks in a row must agree.
          if (r && stream === s && (r.solid || r.text === last)) { got(r); return; }
          if (r) last = r.text;
        }
        await new Promise(res => setTimeout(res, 80));
      }
    } catch (e) {
      if (over) return;
      stop(); say.textContent = '';
      if (!/^(NotAllowed|NotFound|NotReadable|Overconstrained|Security)Error$/.test(e.name)) console.error(e);
      err.textContent = e.name === 'NotAllowedError' ? 'The app is not allowed to use the camera. Allow it in your browser’s settings for this site, or use a photo of the barcode.' : e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? 'No camera was found. Use a scanner, a photo of the barcode, or type the number.' : 'The camera could not start. Another app may be using it. You can use a photo of the barcode.';
    }
  };
  const photo = async () => {
    stop(); const [f] = await pickFiles({ accept: 'image/*' }); if (!f || over) return;
    err.textContent = ''; say.textContent = 'Reading the photo…';
    try { const r = await decodePhoto(f); if (r) { got(r); return; } err.textContent = 'No barcode was found in that photo. Try one taken closer, straight on and in good light.'; }
    catch (e) { console.error(e); err.textContent = 'That photo could not be read.'; }
    say.textContent = '';
  };
  const camBtn = h('button.plain', { type: 'button', onclick: start }, 'Use the camera');
  const torch = h('button.plain', { type: 'button', hidden: true, 'aria-pressed': 'false', onclick: async () => { const on = torch.getAttribute('aria-pressed') !== 'true'; try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }); torch.setAttribute('aria-pressed', String(on)); } catch { torch.hidden = true; } } }, 'Light');
  // Scanners send field separators as Ctrl and ], which a text box ignores. Keep them on the side.
  input.addEventListener('keydown', e => { if (e.ctrlKey && (e.key === ']' || e.key === GS)) { e.preventDefault(); keys += input.value.slice(keys.replaceAll(GS, '').length) + GS; } });
  const typed = () => { const flat = keys.replaceAll(GS, ''); return keys && input.value.startsWith(flat) ? keys + input.value.slice(flat.length) : input.value; };
  const { close } = openDialog(c => h('form.box.small', { onsubmit: () => { const t = typed(); if (!t.trim()) { err.textContent = 'Scan a barcode or type its number.'; input.focus(); return; } got({ text: t }); } },
    h('h2', { tabindex: -1, autofocus: isMobile }, 'Scan a barcode'), view, say, h('label.field', h('span', isMobile ? 'Or type the number' : 'Scan now with your scanner, or type the number'), input), err,
    h('div.row', camBtn, torch, h('button.plain', { type: 'button', onclick: photo }, 'Use a photo')),
    h('div.actions', h('button.plain', { type: 'button', onclick: () => done(c) }, 'Cancel'), h('button.primary', { type: 'submit' }, 'Continue'))), { onCancel: done, end: done });
  document.addEventListener('visibilitychange', hidden);
  // On a phone the title takes the focus, so the keyboard does not cover the camera.
  if (isMobile) start(); else { input.focus(); }
}

// A computer scanner types very fast and ends with Enter. On the Parts page that works without pressing anything first.
const Wedge = { text: '', at: 0 };
addEventListener('keydown', e => {
  if (e.repeat || !Vault.isOpen || UI.tab !== 'parts' || openDialogs.size || e.target.closest?.('input, textarea, select')) { Wedge.text = ''; return; }
  const fast = e.timeStamp - Wedge.at < 60; Wedge.at = e.timeStamp;
  if (!fast) Wedge.text = '';
  if (e.key === 'Enter' || e.key === 'Tab') {
    const t = Wedge.text; Wedge.text = '';
    if (fast && t.length >= 6 && current()) { e.preventDefault(); e.stopPropagation(); useCode(t).catch(console.error); }
    return;
  }
  const c = e.ctrlKey && e.key === ']' ? GS : e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey ? e.key : '';
  if (e.key === 'Shift' || !c) return;
  if (fast && Wedge.text) e.preventDefault(); // Keep the browser from scrolling or searching on these keys.
  Wedge.text += c;
}, true);
