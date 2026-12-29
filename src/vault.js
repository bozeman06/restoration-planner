// Encryption, storage and merging. Nothing in this file touches the page.
'use strict';
const KDF_ITERATIONS = 600000;
const te = new TextEncoder(), td = new TextDecoder();

function b64(buf) {
  const a = new Uint8Array(buf); let s = '';
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(s) { return Uint8Array.from(atob(s), c => c.charCodeAt(0)); }
const rand = n => crypto.getRandomValues(new Uint8Array(n));

const Crypt = {
  newDataKey: () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']),
  // Lives in this browser only and can never be read out by script.
  newDeviceKey: () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']),
  async fromSecret(secret, salt, iter) {
    const base = await crypto.subtle.importKey('raw', te.encode(secret.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base,
      { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
  },
  async wrap(dek, kek) {
    const iv = rand(12);
    return { iv: b64(iv), ct: b64(await crypto.subtle.wrapKey('raw', dek, kek, { name: 'AES-GCM', iv })) };
  },
  // Keys come out non-exportable unless the caller needs to wrap them again.
  unwrap: (w, kek, exportable = false) => crypto.subtle.unwrapKey('raw', unb64(w.ct), kek, { name: 'AES-GCM', iv: unb64(w.iv) },
    { name: 'AES-GCM' }, exportable, ['encrypt', 'decrypt']),
  async seal(dek, obj) {
    const iv = rand(12);
    return { iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, dek, te.encode(JSON.stringify(obj)))) };
  },
  async open(dek, box) {
    return JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, dek, unb64(box.ct))));
  },
  // A key made from a typed secret, with what is needed to make it again.
  async newSecret(secret) {
    const salt = rand(16);
    return { kek: await Crypt.fromSecret(secret, salt, KDF_ITERATIONS), meta: { salt: b64(salt), iter: KDF_ITERATIONS } };
  },
  // Wrap the data key with a typed secret. Returns the stored form plus the live key.
  async lockWith(dek, secret) {
    const { kek, meta } = await Crypt.newSecret(secret);
    return { kek, meta: { ...meta, ...(await Crypt.wrap(dek, kek)) } };
  },
  async unlockWith(meta, secret, exportable) {
    if (!(meta.iter >= 100000 && meta.iter <= 5000000)) throw new Error('Unsupported file');
    const kek = await Crypt.fromSecret(secret, unb64(meta.salt), meta.iter);
    return { kek, dek: await Crypt.unwrap(meta, kek, exportable) };
  }
};

const DB = {
  p: null,
  open() {
    return this.p ||= new Promise((ok, no) => {
      // Version 3 holds the same data as 2. The number went up so that windows still running the older app, which
      // did not check for changes made by other windows, can no longer write.
      const r = indexedDB.open('restoration-planner', 3);
      r.onupgradeneeded = () => { for (const s of ['kv', 'files']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
      r.onsuccess = () => { r.result.onclose = () => { this.p = null; }; r.result.onversionchange = () => { r.result.close(); this.p = null; }; ok(r.result); };
      r.onerror = () => { this.p = null; no(r.error); };
    });
  },
  async tx(mode, fn, store = 'kv') {
    try { return await this.once(mode, fn, store); }
    catch (e) { if (e?.name !== 'InvalidStateError') throw e; this.p = null; return this.once(mode, fn, store); } // Phones can drop the connection in the background.
  },
  async once(mode, fn, store) {
    const db = await this.open();
    return new Promise((ok, no) => {
      const t = db.transaction(store, mode), q = fn(t.objectStore(store));
      t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error);
    });
  },
  get(k) { return this.tx('readonly', s => s.get(k)); },
  put(k, v) { return this.tx('readwrite', s => s.put(v, k)); },
  del(k) { return this.tx('readwrite', s => s.delete(k)); },
  async clear() { await this.tx('readwrite', s => s.clear(), 'files'); return this.tx('readwrite', s => s.clear()); }
};

// ---- Records -------------------------------------------------------------
const FIELDS = {
  vehicle: ['nickname', 'year', 'make', 'model', 'submodel', 'trim', 'body', 'cab', 'bed', 'engine', 'transmission',
    'drivetrain', 'fuel', 'color', 'paintCode', 'interior', 'odometer', 'plate', 'plateState', 'vin', 'status',
    'bought', 'cost', 'budget', 'notes', 'icon', 'paintPhoto', 'tireFront', 'tireRear', 'tireSpare', 'bulbHead', 'bulbTail', 'bulbFog', 'bulbAux', 'bulbCab',
    'batGroup', 'batVolts', 'batCca', 'batTerminals', 'batNotes', 'oilEngine', 'oilFilter', 'oilFrontDiff', 'oilRearDiff', 'oilTrans', 'oilTransfer', 'fluidCoolant', 'fluidBrake', 'fluidSteering'],
  part: ['vehicleId', 'name', 'number', 'barcode', 'category', 'status', 'priority', 'qty', 'price', 'source', 'url', 'notes', 'created'],
  owner: ['vehicleId', 'name', 'address', 'phone', 'email', 'from', 'to', 'notes'],
  video: ['vehicleId', 'title', 'url', 'topic', 'notes', 'created'],
  inventory: ['vehicleId', 'partId', 'name', 'category', 'brand', 'model', 'serial', 'location', 'installed', 'installer',
    'warranty', 'source', 'url', 'notes', 'created'],
  rental: ['vehicleId', 'name', 'status', 'company', 'contact', 'phone', 'email', 'address', 'url', 'pickup', 'due', 'cost', 'deposit', 'notes', 'created'],
  // Mechanics and towing companies are shared by every vehicle, so they carry no vehicleId.
  shop: ['kind', 'name', 'services', 'contact', 'phone', 'email', 'address', 'url', 'hours', 'icon', 'notes', 'created'],
  // Keys the creator has made for other people.
  license: ['name', 'key', 'issued', 'expires', 'created'],
  // One vehicle shared with someone (`role` out) or received from someone (in). `key` opens the files that go between them.
  share: ['role', 'mode', 'vehicleId', 'key', 'pin', 'who', 'from', 'prefix', 'owners', 'files', 'sent', 'got', 'created'],
  // An uploaded photo, video or PDF. A photo used for paint colors names its chosen color and a `mask` file. Its bytes are stored apart, encrypted with the key kept here in `fk`.
  file: ['vehicleId', 'parentId', 'kind', 'name', 'mime', 'size', 'chunks', 'thumb', 'fk', 'caption', 'created', 'maskId', 'paint']
};
const NUMERIC = new Set(['qty', 'price', 'cost', 'budget', 'deposit', 'created', 'size', 'chunks', 'thumb']);

const DAY = 86400000, KEEP_KEYS = 180 * DAY;
const NEEDS_NAME = { part: 'name', owner: 'name', video: 'title', inventory: 'name', rental: 'name', shop: 'name', file: 'name', license: 'name' };
const FILE_MIME = { image: /^image\/(jpeg|png|webp)$/, video: /^video\/[\w.+-]{1,40}$/, pdf: /^application\/pdf$/, mask: /^image\/png$/ };
const validHeader = h => !!h && ['salt', 'iv', 'ct'].every(k => typeof h[k] === 'string' && h[k].length < 200) && h.iter >= 100000 && h.iter <= 5000000 && (h.at === undefined || Number.isFinite(h.at));

// Every record passes through here on its way in, whether typed, stored, or read from a backup or the cloud.
// `foreign` marks backups that may have been written by someone else.
function cleanRecord(r, foreign) {
  if (!r || typeof r !== 'object' || typeof r.t !== 'string' || typeof r.id !== 'string' || !/^[\w-]{8,64}$/.test(r.id) || !Number.isFinite(r.u) || r.u < 0) return null;
  // In a foreign backup a time from the future would beat every later edit, so it loses to any real one instead.
  // Our own records keep their times: there it only means that this device's clock is behind.
  const o = { id: r.id, t: r.t, u: foreign && r.u > Date.now() + DAY ? 1 : r.u };
  if (r.del) { o.del = true; if (typeof r.vehicleId === 'string' && /^[\w-]{8,64}$/.test(r.vehicleId)) o.vehicleId = r.vehicleId; return o; } // A deletion keeps its vehicle, so it can be passed on when that vehicle is shared.
  const known = Object.hasOwn(FIELDS, r.t) ? FIELDS[r.t] : [];
  // Fields and record types from a newer version are carried along untouched rather than dropped.
  for (const k of Object.keys(r)) {
    const v = r[k];
    if (k in o || k === 'del' || !/^[a-z]\w{0,30}$/i.test(k)) continue;
    if (typeof v === 'string' ? !NUMERIC.has(k) : Number.isFinite(v) && (NUMERIC.has(k) || !known.includes(k))) o[k] = typeof v === 'string' ? v.slice(0, k === 'icon' ? 100000 : 20000) : v;
  }
  const need = NEEDS_NAME[r.t];
  if (need && !o[need]) o[need] = 'Untitled';
  if (o.icon && !/^(preset:\w{1,20}|data:image\/(png|jpeg);base64,[\w+/=]+)$/.test(o.icon)) delete o.icon;
  if (r.t === 'file' && !(Number.isInteger(o.chunks) && o.chunks >= 1 && o.chunks <= 80 && Object.hasOwn(FILE_MIME, o.kind) && FILE_MIME[o.kind].test(o.mime) && /^[\w+/]{43}=$/.test(o.fk))) return null;
  return o;
}
function cleanItems(list, foreign) {
  const m = new Map();
  for (const r of Array.isArray(list) ? list.slice(0, 200000) : []) { const c = cleanRecord(r, foreign); if (c) m.set(c.id, c); }
  return m;
}
// Newest edit of each record wins; deletions are records too, so they carry across devices.
// Two copies of the same edit can still differ: an older version of the app leaves out fields it does not know.
// Whichever copy has them fills in the other.
const extraKeys = (a, b) => a.u === b.u && !a.del && !b.del ? Object.keys(a).filter(k => a[k] !== undefined && b[k] === undefined) : [];
const hasMore = (mine, theirs) => [...mine].some(([id, m]) => { const t = theirs.get(id); return !t || m.u > t.u || extraKeys(m, t).length > 0; });
function mergeItems(mine, theirs) {
  let changed = false;
  for (const [id, r] of theirs) {
    const m = mine.get(id);
    if (!m || r.u > m.u) { mine.set(id, r); changed = true; continue; }
    const more = extraKeys(r, m);
    if (more.length) { mine.set(id, { ...m, ...Object.fromEntries(more.map(k => [k, r[k]])) }); changed = true; }
  }
  return changed;
}

// ---- Uploaded files ------------------------------------------------------
// Each file is cut into pieces, and every piece is encrypted with that file's own key. The pieces can
// then go into a backup exactly as stored, and they never need re-encrypting when a password changes.
const Files = {
  PIECE: 4 * 1048576, keys: new Set(),
  async load() { this.keys = new Set(await DB.tx('readonly', s => s.getAllKeys(), 'files')); },
  put(key, v) { return DB.tx('readwrite', s => s.put(v, key), 'files').then(() => { this.keys.add(key); }); },
  key: fk => crypto.subtle.importKey('raw', unb64(fk), 'AES-GCM', false, ['encrypt', 'decrypt']),
  async seal(k, name, buf) {
    const iv = rand(12), ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(name) }, k, buf));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
    return out.buffer;
  },
  async add(blob, thumb, tick) {
    const id = crypto.randomUUID(), fk = b64(rand(32)), k = await this.key(fk), n = Math.max(1, Math.ceil(blob.size / this.PIECE));
    try {
      for (let i = 0; i < n; i++) {
        const name = `${id}/${i}`;
        await this.put(name, { at: Date.now(), d: await this.seal(k, name, await blob.slice(i * this.PIECE, (i + 1) * this.PIECE).arrayBuffer()) });
        tick?.();
      }
      if (thumb) await this.put(`${id}/t`, { at: Date.now(), d: await this.seal(k, `${id}/t`, await thumb.arrayBuffer()) });
    } catch (e) { await this.drop([id]).catch(() => {}); throw e; }
    return { id, fk, size: blob.size, chunks: n, thumb: thumb ? 1 : 0 };
  },
  async piece(k, name) {
    const v = await DB.tx('readonly', s => s.get(name), 'files');
    if (!v) throw new Error('missing');
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: v.d.slice(0, 12), additionalData: te.encode(name) }, k, v.d.slice(12));
  },
  names: rec => Array.from({ length: rec.chunks }, (_, i) => `${rec.id}/${i}`),
  // Store a piece that came from outside only if it decrypts, so a damaged copy can be fetched again.
  async putChecked(rec, name, d) {
    try { await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d.slice(0, 12), additionalData: te.encode(name) }, await this.key(rec.fk), d.slice(12)); } catch { return false; }
    await this.put(name, { at: Date.now(), d });
    return true;
  },
  async read(rec) {
    const k = await this.key(rec.fk), parts = [];
    for (const n of this.names(rec)) parts.push(new Blob([await this.piece(k, n)]));
    return new Blob(parts, { type: rec.mime });
  },
  async thumb(rec) { return new Blob([await this.piece(await this.key(rec.fk), `${rec.id}/t`)], { type: 'image/jpeg' }); },
  async drop(ids) {
    const gone = new Set(ids), ks = [...this.keys].filter(k => gone.has(k.split('/')[0]));
    for (const k of ks) { await DB.tx('readwrite', s => s.delete(k), 'files'); this.keys.delete(k); }
  },
  // Remove pieces whose record was deleted. Recent ones stay, in case of Undo or an upload in another window.
  async tidy() {
    const live = new Set(Vault.list('file').map(f => f.id));
    for (const k of [...this.keys]) {
      if (live.has(k.split('/')[0])) continue;
      const v = await DB.tx('readonly', s => s.get(k), 'files');
      if (!Vault.isOpen) return;
      if (!v || Date.now() - v.at > 3600000) { await DB.tx('readwrite', s => s.delete(k), 'files'); this.keys.delete(k); }
    }
  }
};

// ---- Vault ---------------------------------------------------------------
class VaultGone extends Error { constructor(why) { super(why); this.why = why; } }

const Vault = {
  // Everything about the open vault lives in one object. Locking drops it, while a save that already
  // started keeps its own reference and finishes with complete data.
  ses: null, queue: Promise.resolve(),
  onGone: () => {}, onSaved: () => {},

  get isOpen() { return !!this.ses; },
  get dek() { return this.ses?.dek; },
  get meta() { return this.ses?.meta; },
  get items() { return this.ses ? this.ses.items : new Map(); },
  get prefs() { return this.ses ? this.ses.prefs : {}; },
  stored: () => DB.get('vault'),

  // One reader or writer at a time, across every window of the app.
  exclusive(fn) {
    const run = this.queue.then(() => navigator.locks ? navigator.locks.request('restoration-vault', fn) : fn());
    this.queue = run.catch(() => {});
    return run;
  },

  async create({ mode, secret, items }) {
    const dek = await Crypt.newDataKey();
    let kek, lock;
    if (mode === 'none') { kek = await Crypt.newDeviceKey(); lock = { mode, ...(await Crypt.wrap(dek, kek)) }; }
    else { const w = await Crypt.lockWith(dek, secret); kek = w.kek; lock = { mode, ...w.meta }; }
    const ses = { dek: await Crypt.unwrap(lock, kek), kek, items: items || new Map(), prefs: { autoLock: 5, currency: 'USD' }, dirty: new Set(),
      meta: { v: 1, lock, backup: null }, rev: crypto.randomUUID() };
    await this.exclusive(async () => {
      if (await DB.get('vault')) throw new VaultGone('exists');
      if (mode === 'none') await DB.put('devkey', kek);
      await DB.put('vault', { ...ses.meta, rev: ses.rev, data: await this.sealed(ses, ses.dek) });
    });
    this.ses = ses;
    this.onSaved();
  },
  sealed: (ses, dek) => Crypt.seal(dek, { items: [...ses.items.values()], prefs: ses.prefs }),

  async unlock(rec, secret) {
    let kek, dek;
    if (rec.lock.mode === 'none') { kek = await DB.get('devkey'); dek = await Crypt.unwrap(rec.lock, kek); }
    else ({ kek, dek } = await Crypt.unlockWith(rec.lock, secret));
    const data = await Crypt.open(dek, rec.data);
    this.ses = { dek, kek, rev: rec.rev, meta: { v: 1, lock: rec.lock, backup: rec.backup || null }, items: cleanItems(data.items), prefs: data.prefs || {}, dirty: new Set() };
  },
  async check(secret) { try { await Crypt.unlockWith(this.meta.lock, secret); return true; } catch { return false; } },
  lock() { this.ses = null; },
  // The working key cannot be exported. This copy can, and exists only while a lock or password is being changed.
  exportable: ses => Crypt.unwrap(ses.meta.lock, ses.kek, true),

  // Bring in what another window saved. Returns false when the PIN or password was changed there.
  async catchUp(ses, now) {
    if (now.rev === ses.rev) return true;
    // A new backup password brings a new data key under the same PIN, which this window can open by itself.
    const sameLock = now.lock.ct === ses.meta.lock.ct, dek = sameLock ? ses.dek : await Crypt.unwrap(now.lock, ses.kek).catch(() => null);
    let d; try { d = await Crypt.open(dek || ses.dek, now.data); } catch { throw new VaultGone('locked'); }
    mergeItems(ses.items, cleanItems(d.items));
    const prefs = d.prefs || {};
    for (const k of ses.dirty) { if (ses.prefs[k] === undefined) delete prefs[k]; else prefs[k] = ses.prefs[k]; }
    ses.prefs = prefs;
    ses.meta = { v: 1, lock: now.lock, backup: now.backup || null };
    ses.rev = now.rev;
    if (dek) ses.dek = dek;
    return !!dek;
  },
  async refresh() {
    const ses = this.ses; if (!ses) return false;
    try {
      return await this.exclusive(async () => {
        const now = await DB.get('vault'), before = ses.rev;
        if (!now) throw new VaultGone('erased');
        if (!await this.catchUp(ses, now)) throw new VaultGone('locked');
        return ses.rev !== before;
      });
    } catch (e) { if (e.why && this.ses === ses) this.onGone(e.why); else if (!e.why) throw e; return false; }
  },

  // `change` may carry `lock` ({ kek, meta }) for a new PIN, `pass` (the same) for a new backup password,
  // `dek` for a new data key, or `backup` for a ready-made password header that belongs to the key `of`.
  // Keys are wrapped in here, where nothing else can swap the data key halfway.
  async save(change = {}) {
    const ses = this.ses; if (!ses) throw new VaultGone('locked');
    try {
      await this.exclusive(async () => {
        const now = await DB.get('vault');
        if (!now) throw new VaultGone('erased');
        const sameLock = await this.catchUp(ses, now);
        if (!sameLock && (change.lock || change.dek || change.pass)) throw new VaultGone('locked');
        const meta = { ...ses.meta }, dirty = [...ses.dirty], kek = change.lock ? change.lock.kek : ses.kek;
        const full = change.dek || (change.lock || change.pass ? await this.exportable(ses) : null);
        let dek = ses.dek;
        if (change.dek) {
          // Keep old keys a while, so copies in the cloud made with them can still be merged.
          const old = b64(await crypto.subtle.exportKey('raw', await this.exportable(ses)));
          ses.prefs.prev = [{ k: old, at: Date.now() }, ...(ses.prefs.prev || [])].filter(p => Date.now() - p.at < KEEP_KEYS).slice(0, 10);
        }
        if (change.lock || change.dek) {
          meta.lock = { ...(change.lock ? change.lock.meta : meta.lock), ...(await Crypt.wrap(full, kek)) };
          dek = await Crypt.unwrap(meta.lock, kek);
        }
        if (change.pass) meta.backup = { ...change.pass.meta, ...(await Crypt.wrap(full, change.pass.kek)), at: Date.now() };
        if (change.backup && (change.dek || change.of === ses.dek)) meta.backup = change.backup;
        const rev = crypto.randomUUID(), rec = { ...meta, rev, data: await this.sealed(ses, dek) };
        // The key for an unlocked device and the data it opens are written together or not at all.
        await DB.tx('readwrite', s => { if (change.lock) { if (meta.lock.mode === 'none') s.put(kek, 'devkey'); else s.delete('devkey'); } return s.put(rec, 'vault'); });
        Object.assign(ses, { dek, kek, meta, rev });
        for (const k of dirty) ses.dirty.delete(k);
        if (!sameLock) throw Object.assign(new VaultGone('locked'), { saved: true }); // This window must ask for the new PIN.
      });
    } catch (e) { if (e.why && this.ses === ses) this.onGone(e.why); if (!e.saved) throw e; }
    this.onSaved();
  },
  setPref(k, v) { const s = this.ses; if (v === undefined) delete s.prefs[k]; else s.prefs[k] = v; s.dirty.add(k); return this.save(); },

  async setLock(mode, secret) {
    const { kek, meta } = mode === 'none' ? { kek: await Crypt.newDeviceKey(), meta: {} } : await Crypt.newSecret(secret);
    await this.save({ lock: { kek, meta: { mode, ...meta } } });
  },

  // The share a vehicle came from, or undefined for the person's own vehicles.
  shareIn(vehicleId) { return vehicleId ? this.list('share', vehicleId).find(s => s.role === 'in') : undefined; },
  readOnly(r) { return !!r && r.t !== 'share' && this.shareIn(r.t === 'vehicle' ? r.id : r.vehicleId)?.mode === 'read'; },
  // Notes on a shared vehicle who other than its owner made each change: field by field for the vehicle itself (`marks`),
  // and as a whole for everything under it (`by`). An edit by the owner takes the note off again.
  marksOf(r) { try { const m = JSON.parse(r?.marks || '{}'); return m && typeof m === 'object' ? m : {}; } catch { return {}; } },
  credit(rec, old, who) {
    const o = { ...rec };
    if (o.t === 'vehicle') {
      const marks = this.marksOf(old);
      for (const k of FIELDS.vehicle) if ((o[k] ?? '') !== (old?.[k] ?? '')) { if (who) marks[k] = who; else delete marks[k]; }
      o.marks = Object.keys(marks).length ? JSON.stringify(marks) : undefined;
    } else {
      o.by = who || undefined;
      o.byNew = who && (!old || old.del || (old.byNew && old.by === who)) ? 'yes' : undefined;
    }
    return o;
  },
  credited(rec) { const s = this.shareIn(rec.t === 'vehicle' ? rec.id : rec.vehicleId), old = this.items.get(rec.id); return s || old?.by || old?.marks ? this.credit(rec, old, s && (s.who || 'the other person')) : rec; },
  clearMarks(vehicleId) {
    for (const r of [...this.items.values()]) if (!r.del && (r.by || r.marks) && (r.id === vehicleId || r.vehicleId === vehicleId)) { const { by, byNew, marks, ...rest } = r; this.items.set(r.id, { ...rest, u: Math.max(Date.now(), r.u + 1) }); }
    return this.save();
  },
  refuse: () => Promise.reject(new VaultGone('readonly')),
  // Takes a shared vehicle and everything under it off this device.
  forget(vehicleId) {
    for (const r of [...this.items.values()]) if (!r.del && (r.id === vehicleId || r.vehicleId === vehicleId)) this.items.set(r.id, { id: r.id, t: r.t, u: Math.max(Date.now(), r.u + 1), del: true });
    return this.save();
  },
  put(rec) {
    if (this.readOnly(rec) || this.readOnly(this.items.get(rec.id))) return this.refuse();
    const old = this.items.get(rec.id);
    this.items.set(rec.id, cleanRecord({ ...this.credited(rec), u: Math.max(Date.now(), old ? old.u + 1 : 0) }));
    return this.save();
  },
  // Change only the named fields of the record as it is now, not as it was when the screen was drawn.
  patch(id, changes) {
    const now = this.items.get(id);
    return now && !now.del ? this.put({ ...now, ...changes }) : Promise.resolve();
  },
  putAll(recs) { if (recs.some(r => this.readOnly(r))) return this.refuse(); for (const r of recs) this.items.set(r.id, cleanRecord({ ...this.credited(r), u: Date.now() })); return this.save(); },
  remove(ids) {
    if (ids.some(id => this.readOnly(this.items.get(id)))) return { gone: [], done: this.refuse() };
    const gone = [];
    for (const id of ids) {
      const r = this.items.get(id); if (!r || r.del) continue;
      gone.push(r);
      this.items.set(id, { id, t: r.t, u: Math.max(Date.now(), r.u + 1), del: true, ...(r.vehicleId ? { vehicleId: r.vehicleId } : {}) });
    }
    return { gone, done: this.save() };
  },
  restore(recs) {
    for (const r of recs) this.items.set(r.id, { ...r, u: Math.max(Date.now(), (this.items.get(r.id)?.u || 0) + 1) });
    return this.save();
  },
  list(t, vehicleId) { return [...this.items.values()].filter(r => r.t === t && !r.del && (!vehicleId || r.vehicleId === vehicleId)); },

  // ---- Backup files (always encrypted) ----
  // Changing the password also changes the data key, so an old copy and its old password cannot open new ones.
  async setBackupPassword(pw) {
    const pass = await Crypt.newSecret(pw);
    await this.save(this.meta?.backup ? { pass, dek: await Crypt.newDataKey() } : { pass });
  },
  // Take in a copy made with our own key. The password header is only believed from inside the encrypted part.
  async absorb(got) {
    const mine = this.meta.backup, h = got.header;
    const later = !got.stale && validHeader(h) && h.at <= Date.now() + DAY && h.at > (mine?.at || 0);
    const changed = mergeItems(this.items, got.items);
    if (changed || later) await this.save(later ? { backup: h, of: got.key } : {});
    return changed;
  },

  async backupText(ses = this.ses) {
    return JSON.stringify({ app: 'restoration-planner', v: 1, savedAt: new Date().toISOString(), backup: ses.meta.backup,
      data: await Crypt.seal(ses.dek, { items: [...ses.items.values()], backup: ses.meta.backup }) });
  },
  parseBackup(text) {
    let f; try { f = JSON.parse(text); } catch { f = null; }
    if (f?.app === 'restoration-planner-share') throw new Error('That file is a shared vehicle. Open it on the Vehicle page.');
    if (!f || f.app !== 'restoration-planner' || !f.backup || !f.data) throw new Error('That file is not a Restoration Planner backup.');
    if (f.v !== 1) throw new Error('That backup was made by a newer version of the app. Update this app, then try again.');
    return f;
  },
  // A full backup is the text above on one line, listing the pieces, followed by the encrypted pieces themselves.
  async fullBackup(tick) {
    await Files.load();
    const head = JSON.parse(await this.backupText()), parts = [], files = this.list('file');
    head.files = [];
    let missing = 0;
    for (const f of files) {
      const names = Files.names(f);
      if (names.some(n => !Files.keys.has(n))) { missing++; continue; }
      if (Files.keys.has(`${f.id}/t`)) names.push(`${f.id}/t`);
      for (const n of names) { const v = await DB.tx('readonly', s => s.get(n), 'files'); parts.push(new Blob([v.d])); head.files.push([n, v.d.byteLength]); tick?.(); }
    }
    return { blob: new Blob([JSON.stringify(head), '\n', ...parts], { type: 'text/plain' }), missing };
  },
  async firstLine(file) {
    let cut = -1;
    for (let at = 0; at < file.size && cut < 0; at += 1048576) { const i = new Uint8Array(await file.slice(at, at + 1048576).arrayBuffer()).indexOf(10); if (i >= 0) cut = at + i; }
    return cut;
  },
  async readBackup(file) {
    const cut = await this.firstLine(file);
    const f = this.parseBackup(await file.slice(0, cut < 0 ? file.size : cut).text());
    if (f.files) { f.source = file; f.start = cut + 1; }
    return f;
  },
  // Copy in the pieces this device lacks. Returns how many files the backup could not supply intact.
  async takeFiles(f, tick) {
    if (!Array.isArray(f.files) || !f.source) return 0;
    let at = f.start; const bad = new Set();
    for (const entry of f.files) {
      const [name, len] = Array.isArray(entry) ? entry : [];
      if (typeof name !== 'string' || !/^[\w-]{8,64}\/(\d+|t)$/.test(name) || !Number.isInteger(len) || len < 28 || len > Files.PIECE + 28) throw new Error('That backup is damaged.');
      const id = name.split('/')[0], rec = this.items.get(id), from = at; at += len;
      if (!rec || rec.del || rec.t !== 'file' || Files.keys.has(name)) continue;
      if (at > f.source.size || !await Files.putChecked(rec, name, await f.source.slice(from, at).arrayBuffer())) { bad.add(id); continue; }
      tick?.();
    }
    return bad.size;
  },
  // Returns null when the file was made with a different key, so the caller can ask for its password.
  async openWithOwnKey(f) {
    const read = async (dek, stale) => { const d = await Crypt.open(dek, f.data); return { items: cleanItems(d.items), header: d.backup, stale, key: dek }; };
    try { return await read(this.dek, false); } catch { /* try the keys used before recent password changes */ }
    for (const p of this.prefs.prev || []) {
      if (Date.now() - p.at < KEEP_KEYS) try { return await read(await crypto.subtle.importKey('raw', unb64(p.k), 'AES-GCM', false, ['decrypt']), true); } catch { /* not this one */ }
    }
    return null;
  },
  async openWithPassword(f, pw, own) {
    if (!validHeader(f.backup)) throw new Error('damaged');
    const { dek } = await Crypt.unlockWith(f.backup, pw, true);
    return { dek, items: cleanItems((await Crypt.open(dek, f.data)).items, !own) };
  },
  // Switch this device to the key of the person's own cloud copy, so all their devices share it.
  adopt(dek, backup) { return this.save({ dek, backup }); }
};
