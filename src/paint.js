// Paint colors: mark the painted body on a photo once, then try any color on it.
'use strict';
const PAINT_MAX = 1600; // Longest side worked on, in pixels. Enough for a full screen and quick on a phone.
const PAINTS = [['Bright white', '#f3f4f2'], ['Cream', '#e9dfc3'], ['Silver', '#b4b9bc'], ['Gunmetal', '#4b5157'], ['Black', '#121314'], ['Brown', '#4d2f1f'],
  ['Maroon', '#5a0f1a'], ['Red', '#b3121b'], ['Bright red', '#d92316'], ['Burnt orange', '#b34a12'], ['Orange', '#ee6a10'], ['Gold', '#a8813a'],
  ['Yellow', '#f3c312'], ['Lime', '#8dbb21'], ['Olive', '#575a33'], ['Dark green', '#123f2a'], ['Mint', '#a5d3bd'], ['Turquoise', '#2a9d9c'],
  ['Sky blue', '#8db9d6'], ['Blue', '#1450a3'], ['Navy', '#14223f'], ['Purple', '#4a2468'], ['Pink', '#e79bb0'], ['Copper', '#96542f']];
const isHex = c => /^#[0-9a-f]{6}$/i.test(c || '');

// OKLab separates lightness from color the way eyes do, so shadows and shine survive a color change.
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
function toLab(r, g, b, out, i) {
  const R = LINEAR[r], G = LINEAR[g], B = LINEAR[b];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  out[i] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[i + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[i + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}
function fromLab(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
    .map(c => 255 * (c <= 0.0031308 ? 12.92 * Math.max(0, c) : 1.055 * Math.min(1, c) ** (1 / 2.4) - 0.055));
}
const hexRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

// Average over a small square window. Used to calm noise before selecting, and to soften the edge of the marked area.
function blur(src, w, h, step = 1) {
  const mid = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < step; c++) {
    const i = (y * w + x) * step + c;
    mid[i] = (src[x ? i - step : i] + src[i] + src[x < w - 1 ? i + step : i]) / 3;
  }
  const row = w * step;
  for (let i = 0; i < src.length; i++) out[i] = (mid[i >= row ? i - row : i] + mid[i] + mid[i + row < src.length ? i + row : i]) / 3;
  return out;
}

// Keep only pixels whose whole surrounding square is set (or, with `any`, that have a set pixel nearby).
function squeeze(src, w, h, r, any) {
  const mid = new Uint8Array(src.length), out = new Uint8Array(src.length), run = (from, to, start, step, len) => {
    let sum = 0;
    for (let i = 0; i < len + r; i++) {
      if (i < len) sum += from[start + i * step];
      if (i > 2 * r) sum -= from[start + (i - 2 * r - 1) * step];
      if (i >= r) { const c = i - r, size = Math.min(len - 1, c + r) - Math.max(0, c - r) + 1; to[start + c * step] = any ? +(sum > 0) : +(sum === size); }
    }
  };
  for (let y = 0; y < h; y++) run(src, mid, y * w, 1, w);
  for (let x = 0; x < w; x++) run(mid, out, x, w, h);
  return out;
}
// How sharply the picture changes at each pixel. Panel edges and outlines stand out; soft shading does not.
function findEdges(lab, w, h) {
  const out = new Float32Array(w * h), row = w * 3;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = (y * w + x) * 3; let sum = 0;
    for (let c = 0; c < 3; c++) { const k = c ? 1.6 : 1; sum += ((lab[p + 3 + c] - lab[p - 3 + c]) * k) ** 2 + ((lab[p + row + c] - lab[p - row + c]) * k) ** 2; }
    out[y * w + x] = Math.sqrt(sum) / (lab[p] + 0.25); // The same edge is fainter in the dark.
  }
  return out;
}
// Select the connected area around a point that has the same paint. Color is compared relative to brightness,
// because light and shadow scale both together.
function selectArea(lab, edges, w, h, x, y, spread) {
  const n = w * h, ref = [0, 0, 0], ok = new Uint8Array(n), start = y * w + x;
  let count = 0;
  for (let j = Math.max(0, y - 2); j <= Math.min(h - 1, y + 2); j++) for (let i = Math.max(0, x - 2); i <= Math.min(w - 1, x + 2); i++) { for (let c = 0; c < 3; c++) ref[c] += lab[(j * w + i) * 3 + c]; count++; }
  const L = Math.max(0.12, ref[0] / count), a = ref[1] / count / L, b = ref[2] / count / L, far = 0.03 * spread, wall = 0.02 + 0.012 * spread;
  const like = (p, far2) => { const l = Math.max(0.12, lab[p]); return (0.35 * Math.log((l + 0.1) / (L + 0.1))) ** 2 + (1.6 * (lab[p + 1] / l - a)) ** 2 + (1.6 * (lab[p + 2] / l - b)) ** 2 < far2; };
  for (let i = 0; i < n; i++) ok[i] = edges[i] < wall && like(i * 3, far * far) ? 1 : 0;
  // Travel only where there is room, so the selection cannot slip through a thin gap into the background.
  const r = Math.max(1, Math.round(Math.max(w, h) / 530)), wide = squeeze(ok, w, h, r);
  let from = start;
  for (let d = 1; !wide[from] && d < r * 5; d++) for (let j = -d; j <= d && !wide[from]; j++) for (let i = -d; i <= d; i++) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < w && Y < h && wide[Y * w + X]) { from = Y * w + X; break; } }
  let hit = new Uint8Array(n); const queue = new Int32Array(n); let head = 0, tail = 0;
  queue[tail++] = from; hit[from] = 1;
  while (head < tail) {
    const p = queue[head++], px = p % w;
    for (const o of [px ? p - 1 : -1, px < w - 1 ? p + 1 : -1, p - w, p + w]) if (o >= 0 && o < n && !hit[o] && wide[o]) { hit[o] = 1; queue[tail++] = o; }
  }
  // Then grow back out to the real edge of the paint.
  for (let i = 0; i < r + 2; i++) { const next = squeeze(hit, w, h, 1, true); for (let p = 0; p < n; p++) if (next[p] && !hit[p] && !like(p * 3, far * far * 1.7)) next[p] = 0; hit = next; }
  fillSpecks(hit, w, h, queue);
  return hit;
}
// Dust, badges and glints leave pinholes. Fill the tiny ones; windows, lights and handles are far bigger.
function fillSpecks(hit, w, h, queue) {
  const n = w * h, max = Math.max(12, n * 0.00006), seen = Uint8Array.from(hit);
  for (let start = 0; start < n; start++) {
    if (seen[start]) continue;
    let head = 0, tail = 0; queue[tail++] = start; seen[start] = 1;
    while (head < tail) {
      const p = queue[head++], px = p % w;
      for (const o of [px ? p - 1 : -1, px < w - 1 ? p + 1 : -1, p - w, p + w]) if (o >= 0 && o < n && !seen[o]) { seen[o] = 1; queue[tail++] = o; }
    }
    if (tail <= max) for (let i = 0; i < tail; i++) hit[queue[i]] = 1;
  }
}

// The new color for each brightness found in the old paint. `mid` is the old paint's usual brightness.
function paintTable(hex, mid) {
  const t = [0, 0, 0]; toLab(...hexRgb(hex), t, 0);
  const [Lt, a, b] = t, out = new Float32Array(1025 * 3);
  for (let i = 0; i <= 1024; i++) {
    const L = i / 1024, d = L - mid;
    // Shadows darken the new color in proportion. Shine moves it toward white, without exaggerating noise in pale paint.
    const to = d <= 0 ? Lt * L / mid : Lt + Math.min(d * (1 - Lt) / Math.max(0.05, 1 - mid), d * 1.6);
    const k = d <= 0 ? L / mid : (1 - to) / Math.max(0.02, 1 - Lt);
    out.set(fromLab(to, a * k, b * k), i * 3);
  }
  return out;
}

// The one photo being previewed, unlocked in memory. Dropped when the app locks.
const Paint = {
  key: '', photo: null, lab: null, area: null, canvas: null, turn: 0,
  clear() { this.turn++; if (this.canvas) this.canvas.width = this.canvas.height = 0; Object.assign(this, { key: '', photo: null, lab: null, area: null, canvas: null }); },

  async pixels(blob, w, h) {
    const u = URL.createObjectURL(blob);
    try {
      const i = await loadImage(u), k = Math.min(1, PAINT_MAX / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas');
      c.width = w || Math.max(1, Math.round(i.naturalWidth * k)); c.height = h || Math.max(1, Math.round(i.naturalHeight * k));
      const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingEnabled = !w; x.drawImage(i, 0, 0, c.width, c.height);
      return x.getImageData(0, 0, c.width, c.height);
    } finally { URL.revokeObjectURL(u); }
  },
  // Returns false if another photo was asked for, or the app locked, in the meantime.
  async load(photo, mask) {
    const key = `${photo.id}/${mask?.id || ''}`;
    if (this.key === key) return true;
    const turn = ++this.turn, img = await this.pixels(await Files.read(photo));
    const m = mask ? await this.pixels(await Files.read(mask), img.width, img.height) : null;
    if (turn !== this.turn || !Vault.isOpen) return false;
    this.clear();
    const { width: w, height: h, data } = img, canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h; canvas.setAttribute('role', 'img');
    Object.assign(this, { key, photo: img, canvas });
    if (m) this.setArea(Uint8Array.from({ length: w * h }, (_, i) => m.data[i * 4] > 127 ? 1 : 0), data);
    return true;
  },
  setArea(hit, data) {
    const { width: w, height: h } = this.photo, n = w * h, tones = new Uint32Array(1025), light = new Uint16Array(n), t = [0, 0, 0];
    // One pixel wider, then softened, so no rim of the old color shows.
    const soft = blur(blur(Float32Array.from(hit, (v, i) => v || (i % w && hit[i - 1]) || (i % w < w - 1 && hit[i + 1]) || hit[i - w] || hit[i + w] ? 1 : 0), w, h), w, h);
    let count = 0;
    for (let i = 0; i < n; i++) {
      if (soft[i] < 0.004) continue;
      toLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], t, 0); light[i] = Math.max(0, Math.min(1024, Math.round(t[0] * 1024)));
      if (hit[i]) { tones[light[i]]++; count++; }
    }
    let mid = 0; for (let sum = 0; mid < 1024 && (sum += tones[mid]) < count * 0.6;) mid++;
    this.area = count ? { soft, light, mid: Math.max(0.08, mid / 1024) } : null;
  },
  draw(color) {
    if (!this.photo) return;
    const { width: w, height: h, data } = this.photo, x = this.canvas.getContext('2d');
    if (!this.area || !isHex(color)) { x.putImageData(this.photo, 0, 0); return; }
    const out = new Uint8ClampedArray(data), { soft, light, mid } = this.area, table = paintTable(color, mid);
    for (let i = 0; i < w * h; i++) {
      const k = soft[i]; if (k < 0.004) continue;
      const p = i * 4, q = light[i] * 3;
      for (let c = 0; c < 3; c++) out[p + c] = data[p + c] * (1 - k) + table[q + c] * k;
    }
    x.putImageData(new ImageData(out, w, h), 0, 0);
  }
};

const photosOf = v => mediaOf(v).filter(f => f.kind === 'image');
const maskOf = photo => { const m = photo?.maskId && Vault.items.get(photo.maskId); return m && !m.del && m.kind === 'mask' ? m : null; };

function paintSection(v) {
  const photo = photosOf(v).find(f => f.id === v.paintPhoto), box = h('div.paint'), head = h('h2', 'Paint colors');
  const upload = async () => {
    const f = await pickFiles({ accept: 'image/*' }); if (!f.length) return;
    const [rec] = await addFiles(f.slice(0, 1), ['image'], { vehicleId: v.id });
    if (rec) await usePhoto(v, rec);
  };
  const button = (label, fn, cls = '.plain') => h('button' + cls, { type: 'button', onclick: fn }, label);
  if (!photo && Vault.readOnly(v)) return null;
  if (!photo) {
    return h('section.paintarea', head, h('p.hint', 'Upload a photo of your vehicle and see it in other colors. A clear shot from the side or a front corner works best.'),
      h('div.row', button('Upload a photo', upload, '.primary'), photosOf(v).length > 0 && button('Use a photo already here', () => choosePhoto(v))));
  }
  const mask = maskOf(photo), stage = h('div.paintstage', h('p.hint', { role: 'status' }, 'Opening…')), row = h('div.row');
  const draw = async () => {
    const note = stage.querySelector('p') || h('p.hint');
    try {
      if (!await bringHere(photo, note) || (mask && !await bringHere(mask, note))) { note.textContent = awayText; return; }
      if (!await Paint.load(photo, mask)) return;
    } catch (e) { note.textContent = fetchTrouble(e) || 'This photo could not be opened. It may be damaged.'; return; }
    Paint.draw(photo.paint); label(photo.paint); stage.replaceChildren(Paint.canvas);
  };
  const label = c => Paint.canvas?.setAttribute('aria-label', !mask || !isHex(c) ? 'Your vehicle in its original color' : `Your vehicle in ${PAINTS.find(p => p[1] === c)?.[0] || c}`);
  box.append(stage);
  if (mask) {
    const chips = h('div.swatches.w', { role: 'group', 'aria-label': 'Exterior color' }), own = h('input', { type: 'color', value: isHex(photo.paint) ? photo.paint : '#b3121b', 'aria-label': 'Pick any color' }), name = h('p.paintname', { role: 'status' });
    let now = isHex(photo.paint) ? photo.paint : '', frame = 0;
    const show = c => {
      now = c; name.textContent = c ? PAINTS.find(p => p[1] === c)?.[0] || `Custom color ${c.toUpperCase()}` : 'Original color';
      for (const b of chips.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.c === c));
      ownBox.classList.toggle('on', !!c && !PAINTS.some(p => p[1] === c));
      // Dragging through the color picker sends many changes, so draw at most once a frame.
      cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { if (Vault.isOpen && Paint.canvas?.isConnected) { Paint.draw(now); label(now); } });
    };
    const pick = async c => { show(c); photo.paint = c || undefined; await commit(Vault.patch(photo.id, { paint: c || undefined })); };
    const ownBox = h('label.ownpaint', own, h('span', 'Any color'));
    own.addEventListener('input', () => show(own.value)); own.addEventListener('change', () => pick(own.value));
    chips.append(h('button.orig', { type: 'button', 'data-c': '', onclick: () => pick('') }, 'Original'),
      ...PAINTS.map(([n, c]) => { const b = h('button', { type: 'button', 'data-c': c, 'aria-label': n, title: n, onclick: () => pick(c) }); b.style.backgroundColor = c; return b; }), ownBox);
    show(now);
    box.append(name, chips);
    row.append(button('Save this picture', () => savePainted(v, now)), button('Fix the marked area', () => markBody(v, photo), '.plain.w'));
  } else {
    box.append(h('p.w', 'Next, show the app which parts are painted. You only do this once for each photo.'));
    row.append(button('Mark the painted body', () => markBody(v, photo), '.primary.w'));
  }
  row.append(button('Change photo', () => choosePhoto(v, upload), '.plain.w'));
  box.append(row); draw();
  return h('section.paintarea', head, box);
}
async function usePhoto(v, rec) {
  if (!Vault.isOpen || !await commit(Vault.patch(v.id, { paintPhoto: rec.id }))) return;
  render(); if (!maskOf(Vault.items.get(rec.id))) await markBody(v, Vault.items.get(rec.id));
}
function choosePhoto(v, upload) {
  openDialog(close => h('div.box.small', h('h2', 'Choose a photo'),
    h('ul.media', photosOf(v).map(f => h('li', h('button', { type: 'button', 'aria-label': `Use ${f.caption || f.name}`, onclick: () => { close(); usePhoto(v, f); } }, thumbImg(f))))),
    h('div.actions', h('button.plain', { type: 'button', onclick: close }, 'Cancel'), upload && h('button.primary', { type: 'button', onclick: () => { close(); upload(); } }, 'Upload a photo'))));
}
async function savePainted(v, color) {
  const ok = await authorize('save this picture'); if (!ok || !Paint.canvas) return;
  const blob = await new Promise(r => Paint.canvas.toBlob(r, 'image/jpeg', 0.92)); if (!blob) { toast('Could not build that picture.'); return; }
  const f = new File([blob], `${slug(vehicleName(v))}-${slug(PAINTS.find(p => p[1] === color)?.[0] || color || 'original')}.jpg`, { type: 'image/jpeg' });
  if (isIOS && (ok === 'recent' || await tapToContinue(f.name)) && await share(f, f.name)) return;
  download(f); toast(`Saved ${f.name}. This copy is not encrypted.`);
}

// Full-screen editor for marking the painted body.
async function markBody(v, photo) {
  const mask = maskOf(photo), wait = h('p.hint', { role: 'status' }, 'Opening…');
  try { if (!await bringHere(photo, wait)) { toast(awayText); return; } if (!await Paint.load(photo, mask)) return; }
  catch (e) { toast(fetchTrouble(e) || 'This photo could not be opened. It may be damaged.'); return; }
  const { width: w, height: ht, data } = Paint.photo, lab = new Float32Array(w * ht * 3);
  for (let i = 0; i < w * ht; i++) toLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], lab, i * 3);
  const calm = blur(lab, w, ht, 3), edges = findEdges(calm, w, ht);
  let hit = new Uint8Array(w * ht), tool = 'area', add = true, spread = 5, size = 36, last = null, dirty = false;
  if (mask) { const m = await Paint.pixels(await Files.read(mask), w, ht); hit = hit.map((_, i) => m.data[i * 4] > 127 ? 1 : 0); }
  if (!Vault.isOpen) return;
  const undo = [], base = h('canvas', { width: w, height: ht }), over = h('canvas', { width: w, height: ht, role: 'img', 'aria-label': 'Photo with the marked area in pink stripes' });
  base.getContext('2d').putImageData(Paint.photo, 0, 0);
  const ox = over.getContext('2d'), tint = new ImageData(w, ht);
  const paintOver = (x0 = 0, y0 = 0, x1 = w, y1 = ht) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * w + x, p = i * 4; if (hit[i]) { const line = (x + y) % 16 < 4; tint.data[p] = 255; tint.data[p + 1] = line ? 255 : 0; tint.data[p + 2] = line ? 255 : 160; tint.data[p + 3] = 160; } else tint.data[p + 3] = 0; }
    if (x1 > x0 && y1 > y0) ox.putImageData(tint, 0, 0, x0, y0, x1 - x0, y1 - y0);
  };
  const keep = () => { undo.push(hit.slice()); if (undo.length > 12) undo.shift(); dirty = true; back.disabled = false; };
  const fillAt = (x, y) => { const s = selectArea(calm, edges, w, ht, x, y, spread); for (let i = 0; i < s.length; i++) if (s[i]) hit[i] = add ? 1 : 0; paintOver(); };
  const dab = (a, b, r) => {
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - r)), x1 = Math.min(w, Math.ceil(Math.max(a[0], b[0]) + r) + 1), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - r)), y1 = Math.min(ht, Math.ceil(Math.max(a[1], b[1]) + r) + 1);
    const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy || 1;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const k = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len)); if ((x - a[0] - k * dx) ** 2 + (y - a[1] - k * dy) ** 2 <= r * r) hit[y * w + x] = add ? 1 : 0; }
    paintOver(x0, y0, x1, y1);
  };

  // Pinch, wheel or the buttons zoom. In "Panels" one finger moves a zoomed photo; in "Brush" it paints.
  let zoom = 1, tx = 0, ty = 0;
  const sheet = h('div.sheet', base, over), stage = h('div.paintedit', sheet), ring = h('span.ring', { hidden: true });
  stage.append(ring);
  const fit = () => {
    const W = stage.clientWidth, H = stage.clientHeight, k = Math.min(W / w, H / ht); if (!W) return;
    sheet.style.width = `${w * k}px`; sheet.style.height = `${ht * k}px`;
    const mx = Math.max(0, (w * k * zoom - W) / 2), my = Math.max(0, (ht * k * zoom - H) / 2);
    tx = Math.max(-mx, Math.min(mx, tx)); ty = Math.max(-my, Math.min(my, ty)); sheet.style.transform = `translate(${tx}px,${ty}px) scale(${zoom})`;
  };
  const zoomTo = (z, cx, cy) => {
    const r = stage.getBoundingClientRect(), x = (cx ?? r.left + r.width / 2) - r.left - r.width / 2, y = (cy ?? r.top + r.height / 2) - r.top - r.height / 2, n = Math.max(1, Math.min(8, z));
    tx = x - (x - tx) * n / zoom; ty = y - (y - ty) * n / zoom; zoom = n; fit();
  };
  const at = e => { const r = base.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * w, (e.clientY - r.top) / r.height * ht]; };
  const inside = ([x, y]) => x >= 0 && y >= 0 && x < w && y < ht;
  const radius = () => size / 2 * w / base.getBoundingClientRect().width;
  const fingers = new Map(); let from = null, moved = false, pinch = null, point = null;
  const spanOf = () => { const [a, b] = [...fingers.values()]; return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; };
  stage.addEventListener('pointerdown', e => {
    if (e.button) return;
    e.preventDefault(); stage.setPointerCapture(e.pointerId); fingers.set(e.pointerId, e);
    if (fingers.size === 2) { if (point) { hit = undo.pop(); back.disabled = !undo.length; point = null; paintOver(); } from = null; pinch = spanOf(); return; } // A second finger means zoom, not paint.
    if (fingers.size > 2) return;
    from = { x: e.clientX, y: e.clientY, tx, ty }; moved = false;
    if (tool === 'brush') { keep(); last = null; point = at(e); dab(point, point, radius()); }
  });
  stage.addEventListener('pointermove', e => {
    if (tool === 'brush' && e.pointerType === 'mouse') { const r = stage.getBoundingClientRect(); ring.hidden = false; ring.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`; }
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, e);
    if (pinch && fingers.size === 2) { const s = spanOf(); tx += s.x - pinch.x; ty += s.y - pinch.y; zoomTo(zoom * s.d / pinch.d, s.x, s.y); pinch = s; return; }
    if (!from) return;
    if (point) { for (const m of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const p = at(m); dab(point, p, radius()); point = p; } return; }
    if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > 8) moved = true;
    if (moved && zoom > 1) { tx = from.tx + e.clientX - from.x; ty = from.ty + e.clientY - from.y; fit(); }
  });
  const lift = e => {
    if (!fingers.delete(e.pointerId)) return;
    if (from && !moved && tool === 'area' && e.type === 'pointerup') { const p = at(e).map(Math.floor); if (inside(p)) { keep(); last = { p, before: undo[undo.length - 1], add }; fillAt(...p); } }
    point = from = null; if (!fingers.size) pinch = null;
  };
  stage.addEventListener('pointerup', lift); stage.addEventListener('pointercancel', lift); stage.addEventListener('pointerleave', () => { ring.hidden = true; });
  stage.addEventListener('wheel', e => { e.preventDefault(); zoomTo(zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.clientX, e.clientY); }, { passive: false });

  const seg = (name, opts, val, fn) => h('div.seg', { role: 'radiogroup', 'aria-label': name }, opts.map(([k, l]) => h('label', h('input', { type: 'radio', name, checked: k === val, onchange: () => fn(k) }), h('span', l))));
  const slide = (label, min, max, val, fn) => h('label.slide', h('span', label), h('input', { type: 'range', min, max, step: 1, value: val, oninput: e => fn(Number(e.target.value)) }));
  // Moving the slider right after a tap redoes that tap, so its effect is visible at once.
  const reach = slide('How far a tap spreads', 1, 10, spread, n => { spread = n; if (last) { hit = last.before.slice(); const was = add; add = last.add; fillAt(...last.p); add = was; } });
  const brush = slide('Brush size', 8, 120, size, n => { size = n; }); brush.hidden = true;
  const back = h('button.plain', { type: 'button', disabled: true, onclick: () => { hit = undo.pop(); last = null; back.disabled = !undo.length; paintOver(); } }, 'Undo');
  const setTool = k => { tool = k; reach.hidden = k !== 'area'; brush.hidden = k !== 'brush'; ring.hidden = true; tip.textContent = TIPS[k]; };
  const TIPS = { area: 'Tap the paint to mark it with pink stripes. Tap again on each panel that is missing. Leave glass, chrome and tires unmarked.', brush: 'Draw over anything the taps missed. Switch to Remove to clean up. Pinch or scroll to zoom in.' }, tip = h('p.hint', TIPS.area);
  const watch = new ResizeObserver(fit);
  await new Promise(done => {
    const leave = async c => { if (dirty && !await ask({ title: 'Leave without saving?', text: 'The marks you made on this photo will be lost.', yes: 'Leave', danger: true })) return; watch.disconnect(); c(); done(); };
    const save = async (e, close) => {
      if (!hit.includes(1)) { toast('Tap the painted body first.'); return; }
      e.target.disabled = true;
      if (await saveMask(v, photo, hit, w, ht)) { watch.disconnect(); close(); done(); render(); } else e.target.disabled = false;
    };
    openDialog(c => h('div.box.viewer', h('header', h('h2', 'Mark the painted body'), h('div.row', h('button.plain', { type: 'button', onclick: () => leave(c) }, 'Cancel'), h('button.primary', { type: 'button', onclick: e => save(e, c) }, 'Done'))),
      stage, h('div.painttools', tip, h('div.toolrow', seg('Tool', [['area', 'Panels'], ['brush', 'Brush']], 'area', setTool), seg('Mode', [['add', 'Add'], ['cut', 'Remove']], 'add', k => { add = k === 'add'; })),
        h('div.toolrow', reach, brush, h('div.zooms', back, h('button.plain', { type: 'button', 'aria-label': 'Zoom out', onclick: () => zoomTo(zoom / 1.5) }, '−'), h('button.plain', { type: 'button', 'aria-label': 'Zoom in', onclick: () => zoomTo(zoom * 1.5) }, '+'))))),
      { onCancel: leave, end: c => { watch.disconnect(); c(); done(); } });
    paintOver(); watch.observe(stage);
  });
}
// The marked area is kept as its own encrypted black and white picture. A changed one replaces it.
async function saveMask(v, photo, hit, w, ht) {
  const c = h('canvas', { width: w, height: ht }), img = new ImageData(w, ht);
  for (let i = 0; i < hit.length; i++) { img.data.fill(hit[i] ? 255 : 0, i * 4, i * 4 + 3); img.data[i * 4 + 3] = 255; }
  c.getContext('2d').putImageData(img, 0, 0);
  let stored = null;
  try {
    const blob = await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('mask')), 'image/png'));
    stored = await Files.add(blob, null);
    if (!Vault.isOpen) throw new Error('locked');
    const old = maskOf(Vault.items.get(photo.id));
    await Vault.put({ ...stored, t: 'file', vehicleId: v.id, parentId: photo.id, kind: 'mask', mime: 'image/png', name: 'Marked area', created: Date.now() });
    if (!await commit(Vault.patch(photo.id, { maskId: stored.id, paint: Vault.items.get(photo.id)?.paint || '#b3121b' }))) return false;
    if (old) await commit(Vault.remove([old.id]).done);
    return true;
  } catch (e) {
    console.error(e);
    if (stored && !Vault.items.get(stored.id)) await Files.drop([stored.id]).catch(() => {});
    if (Vault.isOpen) toast(e.name === 'QuotaExceededError' ? 'There is not enough storage on this device.' : 'Could not save the marked area.');
    return false;
  }
}
