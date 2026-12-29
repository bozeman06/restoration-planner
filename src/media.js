// Photos, videos, PDF manuals and vehicle icons.
'use strict';
const MB = 1048576;
const LIMITS = { image: 60 * MB, video: 300 * MB, pdf: 100 * MB };
const fileSize = n => n >= MB ? `${(n / MB).toFixed(n < 10 * MB ? 1 : 0)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

// Decrypted copies exist only in memory, behind these addresses, and are dropped when the app locks.
const Urls = {
  thumbs: new Map(), live: new Set(),
  make(blob) { const u = URL.createObjectURL(blob); this.live.add(u); return u; },
  drop(u) { URL.revokeObjectURL(u); this.live.delete(u); },
  clear() { for (const u of this.live) URL.revokeObjectURL(u); this.live.clear(); this.thumbs.clear(); }
};

function loadImage(src) {
  return new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('unreadable')); i.src = src; });
}
function drawTo(src, w, h, { max, square, type = 'image/jpeg', q = 0.85 }) {
  const c = document.createElement('canvas'), side = Math.min(w, h), k = Math.min(1, max / (square ? side : Math.max(w, h)));
  c.width = Math.max(1, Math.round((square ? side : w) * k)); c.height = Math.max(1, Math.round((square ? side : h) * k));
  const x = c.getContext('2d');
  if (type === 'image/jpeg') { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
  if (square) x.drawImage(src, (w - side) / 2, (h - side) / 2, side, side, 0, 0, c.width, c.height); else x.drawImage(src, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('unreadable')), type, q));
}
async function preparePhoto(file) {
  const u = URL.createObjectURL(file);
  try {
    const i = await loadImage(u), w = i.naturalWidth, h = i.naturalHeight;
    return { blob: await drawTo(i, w, h, { max: 2400 }), thumb: await drawTo(i, w, h, { max: 360, square: true, q: 0.75 }) };
  } finally { URL.revokeObjectURL(u); }
}
async function videoThumb(file) {
  const u = URL.createObjectURL(file), v = document.createElement('video');
  try {
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    return await Promise.race([
      new Promise(ok => setTimeout(ok, 5000, null)),
      new Promise((ok, no) => { v.onerror = () => no(new Error('unreadable')); v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 0) / 3) || 0.01; }; v.onseeked = ok; v.src = u; v.load(); })
        .then(() => drawTo(v, v.videoWidth, v.videoHeight, { max: 360, square: true, q: 0.75 }))]);
  } catch { return null; } // A format this browser cannot play is still worth keeping.
  finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(u); }
}
async function fileKind(file) {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  if (String.fromCharCode(...head).includes('%PDF-')) return 'pdf';
  if (file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm|3gp|mkv)$/i.test(file.name)) return 'video';
  if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp)$/i.test(file.name)) return 'image';
  return null;
}

// Encrypt and store the picked files. Returns the new records; problems are listed for the person.
async function addFiles(files, allowed, extra) {
  if (Vault.isOpen && current() && Vault.readOnly(current())) { toast('This shared vehicle is view only.'); return []; }
  if (!Vault.isOpen || !current()) { toast('The app locked before the files were added. Unlock it and choose them again.'); return []; }
  const added = [], problems = [], vehicleId = current().id;
  const { d, close } = openDialog(() => h('div.box.small', h('h2', 'Adding files'), h('p', { role: 'status' }, 'Encrypting…')), { onCancel: () => {} });
  const status = d.querySelector('p');
  for (const [n, file] of files.entries()) {
    status.textContent = `Encrypting ${n + 1} of ${files.length}: ${file.name}`;
    let stored = null;
    try {
      const kind = await fileKind(file);
      if (!allowed.includes(kind)) { problems.push(`${file.name} is not ${allowed.includes('pdf') ? 'a PDF' : 'a photo or video'}.`); continue; }
      if (file.size > LIMITS[kind]) { problems.push(`${file.name} is ${fileSize(file.size)}. The limit is ${fileSize(LIMITS[kind])}.`); continue; }
      let blob = file, thumb = null, mime = file.type;
      if (kind === 'image') {
        try { ({ blob, thumb } = await preparePhoto(file)); } catch { problems.push(`This browser cannot read ${file.name}. Save it as JPEG or PNG and try again.`); continue; }
        mime = blob.type;
      } else if (kind === 'video') { thumb = await videoThumb(file); if (!mime.startsWith('video/')) mime = 'video/mp4'; } else mime = 'application/pdf';
      stored = await Files.add(blob, thumb, () => { UI.last = Date.now(); });
      if (!Vault.isOpen) throw new Error('locked');
      const rec = { ...stored, t: 'file', vehicleId, kind, mime, name: file.name.slice(0, 200), caption: kind === 'pdf' ? file.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').slice(0, 200) : undefined, created: Date.now() + n, ...extra };
      await Vault.put(rec); added.push(rec);
    } catch (e) {
      console.error(e);
      if (stored) await Files.drop([stored.id]).catch(() => {});
      problems.push(e.name === 'QuotaExceededError' ? `There is not enough storage on this device for ${file.name}.` : `${file.name} could not be saved.`);
      if (!Vault.isOpen) return added;
    }
  }
  close();
  if (added.length) linkedSoon();
  render();
  if (problems.length) await notice('Some files were not added', problems);
  else if (added.length) toast(added.length === 1 ? `${added[0].name} added` : `${added.length} files added`);
  return added;
}
function notice(title, lines) {
  return new Promise(res => openDialog(close => h('div.box.small', h('h2', title), lines.map(l => h('p', l)), h('div.actions', h('button.primary', { type: 'button', onclick: () => { close(); res(); } }, 'OK'))), { onCancel: c => { c(); res(); } }));
}
async function pickMedia() { const f = await pickFiles({ accept: 'image/*,video/*', multiple: true }); if (f.length) await addFiles(f, ['image', 'video']); }

const isHere = rec => Files.keys.has(`${rec.id}/0`);
const awayText = 'This file is on another device and has not reached this one. Sync that device with Dropbox, or open a backup that includes files.';
async function bringHere(rec, note) { return Files.names(rec).every(n => Files.keys.has(n)) || Cloud.fetchFile(rec, (n, all) => { note.textContent = all > 1 ? `Downloading from Dropbox, ${n} of ${all}…` : 'Downloading from Dropbox…'; }); }
function fetchTrouble(e) { if (e.kind) return e.kind === 'offline' ? 'This file is in Dropbox. Connect to the internet to open it here.' : 'Dropbox could not send this file. Try again in a minute.'; console.error(e); return null; }
// The saved name's ending always matches what the file really is.
function safeName(rec) {
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp', 'video/x-matroska': 'mkv' }[rec.mime] || 'mp4';
  return (rec.name.replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N} _()-]+/gu, '_').trim().slice(0, 100) || 'file') + '.' + ext;
}
async function saveCopy(rec) {
  const ok = await authorize('save a copy'); if (!ok) return;
  try { if (!await bringHere(rec, {})) { toast(awayText); return; } const f = new File([await Files.read(rec)], safeName(rec), { type: rec.mime }); if (isIOS && (ok === 'recent' || await tapToContinue(f.name)) && await share(f, f.name)) return; download(f); toast(`Saved ${f.name}. This copy is not encrypted.`); }
  catch (e) { toast(fetchTrouble(e) || 'Could not open that file.'); }
}
function thumbImg(rec) {
  const box = h('span.thumb', icon(rec.kind === 'video' ? 'videos' : 'image'));
  const show = u => box.replaceChildren(h('img', { src: u, alt: '' }), rec.kind === 'video' ? h('span.play', icon('videos')) : '');
  if (Urls.thumbs.has(rec.id)) show(Urls.thumbs.get(rec.id));
  else if (rec.thumb && Files.keys.has(`${rec.id}/t`)) Files.thumb(rec).then(b => { if (!Vault.isOpen) return; const u = Urls.make(b); Urls.thumbs.set(rec.id, u); show(u); }).catch(console.error);
  return box;
}
const mediaOf = v => Vault.list('file', v.id).filter(f => f.kind === 'image' || f.kind === 'video').sort((a, b) => (b.created || 0) - (a.created || 0));

function mediaSection(v) {
  const list = mediaOf(v);
  return h('section', h('div.sechead', h('h2', 'Photos and videos'), h('button.plain.w', { type: 'button', onclick: pickMedia }, 'Add photos or videos')),
    list.length ? h('ul.media', list.map(f => h('li' + tint(f), h('button', { type: 'button', 'aria-label': `Open ${f.kind === 'video' ? 'video' : 'photo'} ${f.caption || f.name}`, onclick: () => openMedia(v, f.id) }, thumbImg(f), f.caption && h('span.cap', f.caption)), byline(f))))
      : h('p.hint', 'Keep before, during and after shots here. They are encrypted like everything else.'));
}

function openMedia(v, id) {
  let url = null, turn = 0;
  const body = h('div.stage'), title = h('h2'), bar = h('div.vactions');
  const free = () => { body.querySelector('video')?.pause(); if (url) Urls.drop(url); url = null; };
  const leave = c => { turn++; free(); c(); render(); };
  const { close } = openDialog(c => h('div.box.viewer', h('header', title, h('button.plain', { type: 'button', onclick: () => leave(c) }, 'Close')), body, bar), { onCancel: leave });
  const show = async () => {
    const list = mediaOf(v), i = list.findIndex(x => x.id === id), rec = list[i], mine = ++turn;
    if (!rec) { leave(close); return; }
    free();
    title.textContent = rec.caption || rec.name;
    const step = n => { id = list[(i + n + list.length) % list.length].id; show(); };
    bar.replaceChildren(...[list.length > 1 && h('button.plain', { type: 'button', onclick: () => step(-1) }, 'Previous'), list.length > 1 && h('button.plain', { type: 'button', onclick: () => step(1) }, 'Next'),
      h('button.plain.w', { type: 'button', onclick: async () => { const c = await askText('Caption', rec.caption || '', 'Save'); if (c !== null && Vault.isOpen && await commit(Vault.patch(rec.id, { caption: c || undefined }))) show(); } }, rec.caption ? 'Edit caption' : 'Add caption'),
      rec.kind === 'image' && isHere(rec) && h('button.plain.w', { type: 'button', onclick: async () => { try { const ic = await iconFrom(await Files.read(rec)); if (await commit(Vault.patch(v.id, { icon: ic }))) toast('Set as the vehicle icon'); } catch (e) { console.error(e); toast('Could not use that photo.'); } } }, 'Use as vehicle icon'),
      (isHere(rec) || Cloud.on) && h('button.plain', { type: 'button', onclick: () => saveCopy(rec) }, 'Save a copy'),
      h('button.plain.dangertext.w', { type: 'button', onclick: async () => { turn++; free(); close(); await removeRecord(rec); } }, 'Delete')].filter(Boolean));
    const wait = h('p.hint', { role: 'status' }, 'Opening…');
    body.replaceChildren(wait);
    try {
      if (!await bringHere(rec, wait)) { if (mine === turn) body.replaceChildren(h('p.hint', awayText)); return; }
      const blob = await Files.read(rec);
      if (mine !== turn || !Vault.isOpen) return;
      url = Urls.make(blob);
      const fail = () => body.replaceChildren(h('p.hint', 'This browser cannot play this video format. Save a copy to watch it in another app.'));
      body.replaceChildren(rec.kind === 'video' ? h('video', { src: url, controls: true, controlslist: 'nodownload noremoteplayback', disablepictureinpicture: true, disableremoteplayback: true, playsinline: true, onerror: fail, ontimeupdate: () => { UI.last = Date.now(); } }) : h('img', { src: url, alt: rec.caption || rec.name }));
    } catch (e) { if (mine === turn) body.replaceChildren(h('p.error', fetchTrouble(e) || 'This file could not be opened. It may be damaged.')); }
  };
  show();
}
function askText(label, value, yes) {
  return new Promise(res => openDialog(close => { const i = h('input', { value, autocomplete: 'off', maxlength: 200 });
    return h('form.box.small', { onsubmit: () => { close(); res(i.value.trim()); } }, h('label.field', h('span', label), i),
      h('div.actions', h('button.plain', { type: 'button', onclick: () => { close(); res(null); } }, 'Cancel'), h('button.primary', { type: 'submit' }, yes))); }, { onCancel: c => { c(); res(null); } }));
}

// ---- Vehicle icons ----
const VEHICLE_ICONS = [['car', 'Car'], ['pickup', 'Pickup'], ['suv', 'SUV'], ['van', 'Van'], ['convertible', 'Convertible'], ['motorcycle', 'Motorcycle'], ['bigrig', 'Heavy truck'], ['tractor', 'Tractor']];
async function iconFrom(blob) {
  const u = URL.createObjectURL(blob);
  try {
    const i = await loadImage(u), size = [i.naturalWidth, i.naturalHeight];
    // Keep a logo's transparent background when the result stays small.
    let out = blob.type === 'image/png' ? await drawTo(i, ...size, { max: 160, square: true, type: 'image/png' }) : null;
    if (!out || out.size > 45000) out = await drawTo(i, ...size, { max: 160, square: true, q: 0.8 });
    return `data:${out.type};base64,${b64(await out.arrayBuffer())}`;
  } finally { URL.revokeObjectURL(u); }
}
const ownPicture = (r, cls) => /^data:image\/(png|jpeg);base64,/.test(r.icon || '') && h('span.vicon.photo' + cls, h('img', { src: r.icon, alt: '' }));
function vehicleIcon(v, cls = '') {
  const own = ownPicture(v, cls); if (own) return own;
  const k = VEHICLE_ICONS.find(x => 'preset:' + x[0] === v.icon);
  return h('span.vicon' + cls, icon(k ? 'v_' + k[0] : 'vehicle'));
}
function chooseIcon(v, choices = VEHICLE_ICONS, draw = vehicleIcon) {
  openDialog(close => {
    const set = async val => { close(); if (await commit(Vault.patch(v.id, { icon: val }), 'Icon changed')) render(); };
    return h('div.box.small', h('h2', 'Choose an icon'),
      h('div.iconpick', choices.map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(v.icon === 'preset:' + k), onclick: () => set('preset:' + k) }, draw({ icon: 'preset:' + k }), h('span', l)))),
      h('p.hint', 'Or use your own picture. It is cropped to a square.'),
      h('div.actions', h('button.plain', { type: 'button', onclick: close }, 'Cancel'), h('button.primary', { type: 'button', onclick: async () => {
        const [f] = await pickFiles({ accept: 'image/*' }); if (!f) return;
        try { await set(await iconFrom(f)); } catch { toast('This browser cannot read that picture. Try a JPEG or PNG.'); }
      } }, 'Upload a picture')));
  });
}

// ---- Manuals ----
const manualsOf = v => Vault.list('file', v.id).filter(f => f.kind === 'pdf').sort((a, b) => (a.caption || a.name).localeCompare(b.caption || b.name));
const linkOptions = (v, sel) => [h('option', { value: '' }, 'Not linked'), Vault.list('inventory', v.id).sort((a, b) => a.name.localeCompare(b.name)).map(i => h('option', { value: i.id, selected: i.id === sel }, i.name))];
async function uploadManual(v, itemId) {
  const files = await pickFiles({ accept: 'application/pdf,.pdf', multiple: true }); if (!files.length) return;
  if (itemId === undefined && Vault.list('inventory', v.id).length) {
    itemId = await new Promise(res => openDialog(close => { const s = h('select', linkOptions(v, ''));
      return h('form.box.small', { onsubmit: () => { close(); res(s.value); } }, h('h2', files.length > 1 ? `Add ${files.length} manuals` : 'Add a manual'), h('label.field', h('span', 'Which part or equipment is it for?'), s), h('p.hint', 'You can change this later.'),
        h('div.actions', h('button.plain', { type: 'button', onclick: () => { close(); res(null); } }, 'Cancel'), h('button.primary', { type: 'submit' }, 'Add'))); }, { onCancel: c => { c(); res(null); } }));
    if (itemId === null) return;
  }
  await addFiles(files, ['pdf'], { parentId: itemId || undefined });
}
function editManual(v, rec) {
  openDialog(close => {
    const name = h('input', { value: rec.caption || rec.name, autocomplete: 'off', maxlength: 200, required: true }), s = h('select', linkOptions(v, rec.parentId));
    return h('form.box.small', { onsubmit: async () => { if (await commit(Vault.patch(rec.id, { caption: name.value.trim(), parentId: s.value || undefined }), 'Changes saved')) { close(); render(); } } },
      h('h2', 'Edit manual'), h('label.field', h('span', 'Title'), name), h('label.field', h('span', 'Linked to'), s),
      h('div.actions', h('button.plain.dangertext.left', { type: 'button', onclick: () => { close(); removeRecord(rec); } }, 'Delete'), h('button.plain', { type: 'button', onclick: close }, 'Cancel'), h('button.primary', { type: 'submit' }, 'Save')));
  });
}

let pdfReady = null;
// The PDF reader is large, so it only starts the first time a manual is opened.
function loadPdf() {
  return pdfReady ||= (async () => {
    for (const id of ['pdf-worker', 'pdf-lib']) {
      const s = document.createElement('script'); s.type = 'module'; s.textContent = $('#' + id).textContent;
      document.head.append(s);
    }
    for (let i = 0; i < 400; i++) { if (globalThis.pdfjsLib?.getDocument && globalThis.pdfjsWorker?.WorkerMessageHandler) return globalThis.pdfjsLib; await new Promise(r => setTimeout(r, 25)); }
    pdfReady = null; throw new Error('PDF reader did not start');
  })();
}
async function openManual(rec) {
  let doc = null, zoom = 1, gone = false, seen = null;
  const pages = h('div.pdfpages', { tabindex: 0, role: 'region', 'aria-label': 'Manual pages' }, h('p.hint', { role: 'status' }, 'Opening…')), where = h('span.where');
  const leave = c => { gone = true; seen?.disconnect(); doc?.loadingTask.destroy(); c(); };
  const zoomBy = k => { const z = Math.min(4, Math.max(0.5, zoom * k)); if (!doc || z === zoom) return; const at = pages.scrollTop / (pages.scrollHeight || 1); zoom = z; layout().then(() => { pages.scrollTop = at * pages.scrollHeight; }); };
  openDialog(c => h('div.box.viewer', h('header', h('h2', rec.caption || rec.name), h('button.plain', { type: 'button', onclick: () => leave(c) }, 'Close')), pages,
    h('div.vactions', where, h('button.plain', { type: 'button', 'aria-label': 'Zoom out', onclick: () => zoomBy(0.8) }, '−'), h('button.plain', { type: 'button', 'aria-label': 'Zoom in', onclick: () => zoomBy(1.25) }, '+'),
      (isHere(rec) || Cloud.on) && h('button.plain', { type: 'button', onclick: () => saveCopy(rec) }, 'Save a copy'))), { onCancel: leave });
  const layout = async () => {
    seen?.disconnect();
    const first = (await doc.getPage(1)).getViewport({ scale: 1 }), fit = Math.min(pages.clientWidth - 24, 900) * zoom;
    const boxes = Array.from({ length: doc.numPages }, (_, i) => { const b = h('div.pdfpage', { 'data-n': i + 1 }); b.style.width = fit + 'px'; b.style.height = fit * first.height / first.width + 'px'; return b; });
    pages.replaceChildren(...boxes);
    const draw = async b => {
      if (b.dataset.on) return; b.dataset.on = 1;
      try {
        const page = await doc.getPage(+b.dataset.n), base = page.getViewport({ scale: 1 }), css = fit / base.width;
        if (gone || !b.dataset.on) return;
        b.style.height = base.height * css + 'px';
        const dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(16e6 / (base.width * base.height * css * css)));
        const vp = page.getViewport({ scale: css * dpr }), c = h('canvas', { 'aria-label': `Page ${b.dataset.n}`, role: 'img' });
        c.width = vp.width; c.height = vp.height;
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        const at = page.getViewport({ scale: css }), links = (await page.getAnnotations()).filter(a => a.subtype === 'Link' && safeUrl(a.url)).map(a => {
          const r = at.convertToViewportRectangle(a.rect), l = h('a', { href: safeUrl(a.url), target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Open ${a.url}` });
          Object.assign(l.style, { left: Math.min(r[0], r[2]) + 'px', top: Math.min(r[1], r[3]) + 'px', width: Math.abs(r[2] - r[0]) + 'px', height: Math.abs(r[3] - r[1]) + 'px' }); return l; });
        if (!gone && b.dataset.on) b.replaceChildren(c, ...links);
      } catch (e) { if (!gone) { console.error(e); b.replaceChildren(h('p.hint', 'This page could not be shown.')); } }
    };
    // Draw pages near the screen and release the rest, so long manuals stay light on phones.
    seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) draw(e.target); else { delete e.target.dataset.on; e.target.replaceChildren(); } }), { root: pages, rootMargin: '1200px' });
    boxes.forEach(b => seen.observe(b));
    const count = () => { const mid = pages.scrollTop + pages.clientHeight / 2; const n = boxes.findIndex(b => b.offsetTop + b.offsetHeight > mid); where.textContent = `Page ${(n < 0 ? boxes.length - 1 : n) + 1} of ${boxes.length}`; };
    pages.onscroll = count; count();
  };
  try {
    if (!await bringHere(rec, pages.firstChild)) { if (!gone) pages.replaceChildren(h('p.hint', awayText)); return; }
    const [lib, blob] = await Promise.all([loadPdf(), Files.read(rec)]);
    if (gone || !Vault.isOpen) return;
    doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false, enableXfa: false, stopAtErrors: false }).promise;
    if (gone) { doc.loadingTask.destroy(); return; }
    await layout();
  } catch (e) {
    if (gone) return;
    const trouble = fetchTrouble(e);
    pages.replaceChildren(h('p.hint', trouble || (e.name === 'PasswordException' ? 'This PDF has its own password. Save a copy to open it in another app.' : 'This PDF could not be shown here. Save a copy to open it in another app.')));
  }
}
const manualRow = (v, m, linked) => h('li' + tint(m), h('button.manual', { type: 'button', onclick: () => openManual(m) }, icon('reports'), h('span', m.caption || m.name)),
  h('span.meta', linked ? [linked, ' · '] : null, fileSize(m.size || 0), !isHere(m) && (Cloud.on ? ' · Downloads when opened' : ' · On another device'), m.by && [' · ', byline(m)]), h('button.link.w', { type: 'button', 'aria-label': `Edit manual ${m.caption || m.name}`, onclick: () => editManual(v, m) }, 'Edit'));

PAGES.inventory = () => {
  const v = current(); if (!v) return noVehicle();
  const items = Vault.list('inventory', v.id).sort((a, b) => (a.category || '\uffff').localeCompare(b.category || '\uffff') || a.name.localeCompare(b.name)), manuals = manualsOf(v);
  const have = new Set(items.map(i => i.partId).filter(Boolean)), ready = Vault.list('part', v.id).filter(p => p.status === 'Installed' && !have.has(p.id));
  const add = () => openForm('inventory'), upload = () => uploadManual(v);
  const bring = async e => {
    e.target.disabled = true;
    const all = ready.map((p, n) => ({ id: newId(), t: 'inventory', vehicleId: v.id, partId: p.id, name: p.name, category: p.category, model: p.number, source: p.source, url: p.url, notes: p.notes, created: Date.now() + n }));
    if (await commit(Vault.putAll(all), `${all.length} ${all.length === 1 ? 'part' : 'parts'} copied into the inventory`)) render();
  };
  const hint = ready.length > 0 && h('p.hint.w', `${ready.length} ${ready.length === 1 ? 'part is' : 'parts are'} marked Installed in your parts list. `, h('button.link', { type: 'button', onclick: bring }, 'Copy into inventory'));
  if (!items.length && !manuals.length) return [pageHead('Current inventory'), emptyState('Nothing recorded yet', `List the parts and equipment already on ${vehicleName(v)}, such as a radio or winch, and attach their PDF manuals.`, 'Add an item', add), h('p', h('button.link.w', { type: 'button', onclick: upload }, 'Or upload a manual first')), hint];
  const box = h('div'), draw = () => {
    const q = UI.isearch.trim().toLowerCase(), groups = new Map();
    for (const i of items) {
      const mine = manuals.filter(m => m.parentId === i.id);
      if (q && ![i.name, i.brand, i.model, i.serial, i.category, i.location, i.notes, ...mine.map(m => m.caption)].some(s => s && s.toLowerCase().includes(q))) continue;
      const k = i.category || 'Other items'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push([i, mine]);
    }
    box.replaceChildren(...(groups.size ? [...groups].map(([g, list]) => h('section', h('h2', g), h('ul.parts.inv', list.map(([i, mine]) => {
      const url = safeUrl(i.url), facts = [['Brand', i.brand], ['Model', i.model], ['Serial', i.serial], ['Location', i.location], ['Installed', niceDate(i.installed)], ['Installed by', i.installer], ['Warranty until', niceDate(i.warranty)], ['Source', i.source]].filter(f => f[1]);
      return h('li' + tint(i), h('div.pname', h('button.name', { type: 'button', onclick: () => openForm('inventory', i) }, i.name), byline(i)), h('button.link.w', { type: 'button', 'aria-label': `Edit ${i.name}`, onclick: () => openForm('inventory', i) }, 'Edit'),
        facts.length > 0 && h('dl.facts', facts.map(([l, x]) => h('div', h('dt', l), h('dd', rich(x))))),
        url && h('p.pnotes', linkTo(url, 'Open link')), i.notes && h('p.pnotes', rich(i.notes)),
        h('div.manuals', mine.length > 0 && h('ul', mine.map(m => manualRow(v, m))), h('button.link.w', { type: 'button', 'aria-label': `Add a manual for ${i.name}`, onclick: () => uploadManual(v, i.id) }, 'Add a manual')));
    })))) : items.length ? [h('p.hint', 'No items match.')] : []));
  };
  draw();
  const names = new Map(items.map(i => [i.id, i.name]));
  return [pageHead('Current inventory', h('button.primary.w', { type: 'button', onclick: add }, 'Add an item')), hint,
    items.length > 5 || UI.isearch ? h('input', { type: 'search', placeholder: 'Search inventory', 'aria-label': 'Search inventory', value: UI.isearch, oninput: e => { UI.isearch = e.target.value; draw(); } }) : null, box,
    h('section', h('div.sechead', h('h2', 'All manuals'), h('button.plain.w', { type: 'button', onclick: upload }, 'Upload a manual')),
      manuals.length ? h('ul.parts.allmanuals', manuals.map(m => manualRow(v, m, names.get(m.parentId) ? `For ${names.get(m.parentId)}` : 'Not linked'))) : h('p.hint', 'PDF manuals you upload appear here, whether or not they are linked to an item.'))];
};
