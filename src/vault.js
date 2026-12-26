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
      const r = indexedDB.open('restoration-planner', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); this.p = null; }; ok(r.result); };
      r.onerror = () => { this.p = null; no(r.error); };
    });
  },
  async tx(mode, fn) {
    const db = await this.open();
    return new Promise((ok, no) => {
      const t = db.transaction('kv', mode), q = fn(t.objectStore('kv'));
      t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error);
    });
  },
  get(k) { return this.tx('readonly', s => s.get(k)); },
  put(k, v) { return this.tx('readwrite', s => s.put(v, k)); },
  del(k) { return this.tx('readwrite', s => s.delete(k)); },
  clear() { return this.tx('readwrite', s => s.clear()); }
};

// ---- Records -------------------------------------------------------------
const FIELDS = {
  vehicle: ['nickname', 'year', 'make', 'model', 'submodel', 'trim', 'body', 'cab', 'bed', 'engine', 'transmission',
    'drivetrain', 'fuel', 'color', 'paintCode', 'interior', 'odometer', 'plate', 'plateState', 'vin', 'status',
    'bought', 'cost', 'budget', 'notes'],
  part: ['vehicleId', 'name', 'number', 'category', 'status', 'qty', 'price', 'source', 'url', 'notes', 'created'],
  owner: ['vehicleId', 'name', 'address', 'phone', 'email', 'from', 'to', 'notes'],
  video: ['vehicleId', 'title', 'url', 'topic', 'notes', 'created']
};
const NUMERIC = new Set(['qty', 'price', 'cost', 'budget', 'created']);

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
        mergeItems(this.items, cleanItems((await Crypt.open(this.dek, now.data)).items));
        if (now.rev > this.rev) this.rev = now.rev;
      }
      const data = await Crypt.seal(this.dek, { items: [...this.items.values()], prefs: this.prefs });
      this.rev++;
      await DB.put('vault', { ...this.meta, rev: this.rev, data });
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
  async setBackupPassword(pw) { this.meta.backup = (await Crypt.lockWith(this.dek, pw)).meta; await this.save(); },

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
