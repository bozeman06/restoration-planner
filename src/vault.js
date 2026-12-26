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
  unwrap: (w, kek) => crypto.subtle.unwrapKey('raw', unb64(w.ct), kek, { name: 'AES-GCM', iv: unb64(w.iv) },
    { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']),
  async seal(dek, obj) {
    const iv = rand(12);
    return { iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, dek, te.encode(JSON.stringify(obj)))) };
  },
  async open(dek, box) {
    return JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, dek, unb64(box.ct))));
  },
  // Wrap the data key with a typed secret. Returns the stored form plus the live key.
  async lockWith(dek, secret) {
    const salt = rand(16), kek = await Crypt.fromSecret(secret, salt, KDF_ITERATIONS);
    return { kek, meta: { salt: b64(salt), iter: KDF_ITERATIONS, ...(await Crypt.wrap(dek, kek)) } };
  },
  async unlockWith(meta, secret) {
    if (!(meta.iter >= 100000 && meta.iter <= 5000000)) throw new Error('Unsupported file');
    const kek = await Crypt.fromSecret(secret, unb64(meta.salt), meta.iter);
    return { kek, dek: await Crypt.unwrap(meta, kek) };
  }
};

const DB = {
  p: null,
  open() {
    return this.p ||= new Promise((ok, no) => {
      const r = indexedDB.open('restoration-planner', 2);
      r.onupgradeneeded = () => { for (const s of ['kv', 'files']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
      r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); this.p = null; }; ok(r.result); };
      r.onerror = () => { this.p = null; no(r.error); };
    });
  },
  async tx(mode, fn, store = 'kv') {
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
    'bought', 'cost', 'budget', 'notes', 'icon'],
  part: ['vehicleId', 'name', 'number', 'category', 'status', 'qty', 'price', 'source', 'url', 'notes', 'created'],
  owner: ['vehicleId', 'name', 'address', 'phone', 'email', 'from', 'to', 'notes'],
  video: ['vehicleId', 'title', 'url', 'topic', 'notes', 'created'],
  inventory: ['vehicleId', 'partId', 'name', 'category', 'brand', 'model', 'serial', 'location', 'installed', 'installer',
    'warranty', 'source', 'url', 'notes', 'created'],
  rental: ['vehicleId', 'name', 'status', 'company', 'contact', 'phone', 'email', 'address', 'url', 'pickup', 'due', 'cost', 'deposit', 'notes', 'created'],
  // Mechanics and towing companies are shared by every vehicle, so they carry no vehicleId.
  shop: ['kind', 'name', 'services', 'contact', 'phone', 'email', 'address', 'url', 'hours', 'icon', 'notes', 'created'],
  // An uploaded photo, video or PDF. Its bytes are stored apart, encrypted with the key kept here in `fk`.
  file: ['vehicleId', 'parentId', 'kind', 'name', 'mime', 'size', 'chunks', 'thumb', 'fk', 'caption', 'created']
};
const NUMERIC = new Set(['qty', 'price', 'cost', 'budget', 'deposit', 'created', 'size', 'chunks', 'thumb']);

function cleanRecord(r) {
  if (!r || typeof r !== 'object' || !Object.hasOwn(FIELDS, r.t) || !/^[\w-]{8,64}$/.test(r.id) || !Number.isFinite(r.u)) return null;
  const o = { id: r.id, t: r.t, u: r.u };
  if (r.del) { o.del = true; return o; }
  for (const k of FIELDS[r.t]) {
    const v = r[k];
    if (NUMERIC.has(k)) { if (Number.isFinite(v)) o[k] = v; } else if (typeof v === 'string') o[k] = v;
  }
  return o;
}
function cleanItems(list) {
  const m = new Map();
  for (const r of Array.isArray(list) ? list : []) { const c = cleanRecord(r); if (c) m.set(c.id, c); }
  return m;
}
// Newest edit of each record wins; deletions are records too, so they carry across devices.
function mergeItems(mine, theirs) {
  let changed = false;
  for (const [id, r] of theirs) {
    const m = mine.get(id);
    if (!m || r.u > m.u) { mine.set(id, r); changed = true; }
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
  async read(rec) {
    const k = await this.key(rec.fk), parts = [];
    for (let i = 0; i < rec.chunks; i++) parts.push(new Blob([await this.piece(k, `${rec.id}/${i}`)]));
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
const Vault = {
  dek: null, kek: null, meta: null, items: new Map(), prefs: {}, rev: 0, queue: Promise.resolve(),

  get isOpen() { return !!this.dek; },
  stored: () => DB.get('vault'),

  async create({ mode, secret, dek, backup, items }) {
    this.dek = dek || await Crypt.newDataKey();
    this.items = items || new Map();
    this.prefs = { autoLock: 5, currency: 'USD' };
    this.meta = { v: 1, backup: backup || null };
    this.rev = 0;
    await this.setLock(mode, secret);
  },

  async setLock(mode, secret) {
    if (mode === 'none') {
      const key = await Crypt.newDeviceKey();
      await DB.put('devkey', key);
      this.kek = key;
      this.meta.lock = { mode, ...(await Crypt.wrap(this.dek, key)) };
      await this.save();
    } else {
      const { kek, meta } = await Crypt.lockWith(this.dek, secret);
      this.kek = kek;
      this.meta.lock = { mode, ...meta };
      await this.save();
      await DB.del('devkey');
    }
  },

  async unlock(rec, secret) {
    let kek, dek;
    if (rec.lock.mode === 'none') { kek = await DB.get('devkey'); dek = await Crypt.unwrap(rec.lock, kek); }
    else ({ kek, dek } = await Crypt.unlockWith(rec.lock, secret));
    const data = await Crypt.open(dek, rec.data);
    Object.assign(this, { dek, kek, rev: rec.rev, meta: { v: 1, lock: rec.lock, backup: rec.backup },
      items: cleanItems(data.items), prefs: data.prefs || {} });
  },

  async check(secret) { try { await Crypt.unlockWith(this.meta.lock, secret); return true; } catch { return false; } },

  lock() { this.dek = this.kek = this.meta = null; this.items = new Map(); this.prefs = {}; },

  // Saves run one at a time. If another window saved since we loaded, fold its changes in first.
  save() {
    const run = this.queue.then(async () => {
      if (!this.dek) return;
      const now = await DB.get('vault');
      if (now && now.rev !== this.rev && this.rev) {
        const theirs = await Crypt.open(this.dek, now.data);
        mergeItems(this.items, cleanItems(theirs.items));
        // Another window may have connected or disconnected Dropbox.
        if (!this.touched) { if (theirs.prefs?.dropbox) this.prefs.dropbox = theirs.prefs.dropbox; else delete this.prefs.dropbox; }
        if (now.rev > this.rev) this.rev = now.rev;
      }
      const data = await Crypt.seal(this.dek, { items: [...this.items.values()], prefs: this.prefs });
      this.rev++;
      await DB.put('vault', { ...this.meta, rev: this.rev, data });
      this.touched = false;
    });
    this.queue = run.catch(() => {});
    return run;
  },

  put(rec) {
    const old = this.items.get(rec.id);
    rec.u = Math.max(Date.now(), old ? old.u + 1 : 0);
    this.items.set(rec.id, cleanRecord(rec));
    return this.save();
  },
  putAll(recs) { for (const r of recs) this.items.set(r.id, cleanRecord({ ...r, u: Date.now() })); return this.save(); },
  remove(ids) {
    const gone = [];
    for (const id of ids) {
      const r = this.items.get(id); if (!r || r.del) continue;
      gone.push(r);
      this.items.set(id, { id, t: r.t, u: Math.max(Date.now(), r.u + 1), del: true });
    }
    return { gone, done: this.save() };
  },
  restore(recs) {
    for (const r of recs) this.items.set(r.id, { ...r, u: Math.max(Date.now(), this.items.get(r.id).u + 1) });
    return this.save();
  },
  list(t, vehicleId) { return [...this.items.values()].filter(r => r.t === t && !r.del && (!vehicleId || r.vehicleId === vehicleId)); },

  // ---- Backup files (always encrypted) ----
  async setBackupPassword(pw) { this.meta.backup = { ...(await Crypt.lockWith(this.dek, pw)).meta, at: Date.now() }; await this.save(); },
  // Take in a copy made with our own key. The most recently chosen backup password wins.
  async absorb(f, theirs) {
    const changed = mergeItems(this.items, theirs), later = !this.meta.backup || (f.backup.at || 0) > (this.meta.backup.at || 0);
    if (later) this.meta.backup = f.backup;
    if (changed || later) await this.save();
    return changed;
  },

  async backupText() {
    return JSON.stringify({ app: 'restoration-planner', v: 1, savedAt: new Date().toISOString(), backup: this.meta.backup,
      data: await Crypt.seal(this.dek, { items: [...this.items.values()] }) });
  },
  parseBackup(text) {
    let f; try { f = JSON.parse(text); } catch { f = null; }
    if (!f || f.app !== 'restoration-planner' || !f.backup || !f.data) throw new Error('That file is not a Restoration Planner backup.');
    if (f.v !== 1) throw new Error('That backup was made by a newer version of the app. Update this app, then try again.');
    return f;
  },
  // A full backup is the text above on one line, listing the pieces, followed by the encrypted pieces themselves.
  async fullBackup(tick) {
    const head = JSON.parse(await this.backupText()), parts = [], files = Vault.list('file');
    head.files = [];
    let missing = 0;
    for (const f of files) {
      const names = Array.from({ length: f.chunks }, (_, i) => `${f.id}/${i}`);
      if (names.some(n => !Files.keys.has(n))) { missing++; continue; }
      if (Files.keys.has(`${f.id}/t`)) names.push(`${f.id}/t`);
      for (const n of names) { const v = await DB.tx('readonly', s => s.get(n), 'files'); parts.push(new Blob([v.d])); head.files.push([n, v.d.byteLength]); tick?.(); }
    }
    return { blob: new Blob([JSON.stringify(head), '\n', ...parts], { type: 'text/plain' }), missing };
  },
  async readBackup(file) {
    let cut = -1;
    for (let at = 0; at < file.size && cut < 0; at += 1048576) { const i = new Uint8Array(await file.slice(at, at + 1048576).arrayBuffer()).indexOf(10); if (i >= 0) cut = at + i; }
    const f = this.parseBackup(await file.slice(0, cut < 0 ? file.size : cut).text());
    if (f.files) { f.source = file; f.start = cut + 1; }
    return f;
  },
  // Copy in the pieces this device lacks. Returns how many files the backup was too short to supply.
  async takeFiles(f, tick) {
    if (!Array.isArray(f.files) || !f.source) return 0;
    let at = f.start; const bad = new Set();
    for (const [name, len] of f.files) {
      if (typeof name !== 'string' || !/^[\w-]{8,64}\/(\d+|t)$/.test(name) || !Number.isInteger(len) || len < 28) throw new Error('That backup is damaged.');
      const id = name.split('/')[0], rec = this.items.get(id), from = at; at += len;
      if (!rec || rec.del || rec.t !== 'file' || Files.keys.has(name)) continue;
      if (at > f.source.size) { bad.add(id); continue; }
      await Files.put(name, { at: Date.now(), d: await f.source.slice(from, at).arrayBuffer() });
      tick?.();
    }
    return bad.size;
  },
  // Returns null when the file was made with a different key, so the caller can ask for its password.
  async openWithOwnKey(f) { try { return cleanItems((await Crypt.open(this.dek, f.data)).items); } catch { return null; } },
  async openWithPassword(f, pw) {
    const { dek } = await Crypt.unlockWith(f.backup, pw);
    return { dek, items: cleanItems((await Crypt.open(dek, f.data)).items) };
  },
  // Switch this device to the backup's key so all devices share one file from now on.
  async adopt(dek, backup) {
    this.dek = dek;
    this.meta = { ...this.meta, backup, lock: { ...this.meta.lock, ...(await Crypt.wrap(dek, this.kek)) } };
    this.rev = 0;
    await this.save();
  }
};
