// Automatic Dropbox sync. Only encrypted data is ever sent; Dropbox never receives a key or password.
'use strict';
// Identifies this app to Dropbox. It is public by design; there is no secret. If emptied, Settings asks for one.
const DROPBOX_KEY = 'jq576igpwdtavj1';
const DATA_PATH = '/planner-data.txt';
const b64url = buf => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

class CloudError extends Error { constructor(kind, msg) { super(msg || kind); this.kind = kind; } }

const Cloud = {
  state: '', access: null, until: 0, running: null, again: false, timer: null,
  get on() { return !!(Vault.isOpen && Vault.prefs.dropbox); },

  say(s) { this.state = s; const e = $('#cloudstate'); if (e) e.textContent = s; },

  async tokenCall(params) {
    let r;
    try { r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams(params) }); }
    catch { throw new CloudError('offline'); }
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    if (r.status === 400 || r.status === 401) throw new CloudError('signin', j.error_description || j.error);
    throw new CloudError('busy');
  },
  async token(fresh) {
    if (!fresh && this.access && Date.now() < this.until) return this.access;
    const d = Vault.prefs.dropbox; if (!d) throw new CloudError('signin');
    const j = await this.tokenCall({ grant_type: 'refresh_token', refresh_token: d.refresh, client_id: d.key });
    this.access = j.access_token; this.until = Date.now() + (j.expires_in - 300) * 1000;
    return this.access;
  },
  // Returns the response, or null when Dropbox says the path does not exist.
  async call(host, path, arg, body) {
    for (let n = 0; ; n++) {
      const headers = { Authorization: 'Bearer ' + await this.token(n > 0) };
      let send = body, r;
      if (host === 'api') { headers['Content-Type'] = 'application/json'; send = JSON.stringify(arg); }
      else { headers['Dropbox-API-Arg'] = JSON.stringify(arg).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')); if (body) headers['Content-Type'] = 'application/octet-stream'; }
      try { r = await fetch(`https://${host}.dropboxapi.com/2/${path}`, { method: 'POST', headers, body: send, cache: 'no-store' }); } catch { throw new CloudError('offline'); }
      if (r.ok) return r;
      if (r.status === 401 && n === 0) continue;
      const why = await r.text().catch(() => '');
      if (r.status === 409 && why.includes('not_found')) return null;
      if (r.status === 409 && why.includes('conflict')) throw new CloudError('conflict');
      if (why.includes('insufficient_space')) throw new CloudError('full');
      if (why.includes('missing_scope')) throw new CloudError('scope');
      throw new CloudError(r.status === 401 ? 'signin' : r.status === 429 || r.status >= 500 ? 'busy' : 'other', `${r.status} ${why.slice(0, 200)}`);
    }
  },
  download: (path) => Cloud.call('content', 'files/download', { path }),
  upload: (path, body, mode) => Cloud.call('content', 'files/upload', { path, mode, autorename: false, mute: true }, body),

  stop() { clearTimeout(this.timer); this.timer = this.access = this.running = this.rev = null; this.again = false; this.state = ''; },
  soon() { if (!this.on) return; clearTimeout(this.timer); this.timer = setTimeout(() => { this.timer = null; this.sync(); }, 2500); },
  flush() { if (this.timer) { clearTimeout(this.timer); this.timer = null; this.sync(); } },

  // One sync at a time; a request made during a sync runs another one straight after.
  async sync({ asked, opening } = {}) {
    if (!this.on) return;
    if (this.running) { this.again = true; if (asked) { await this.running; return this.sync({ asked }); } return; }
    let free; const mine = this.running = new Promise(r => { free = r; }), ses = Vault.ses;
    try {
      do { this.again = false; await this.once(asked, opening); } while (this.again && this.on && Vault.ses === ses);
    } catch (e) {
      if (Vault.ses !== ses || e.why) return;
      const text = { offline: 'Offline. Changes are saved here and will sync when you are back online.', signin: 'Dropbox needs you to sign in again. Disconnect, then connect.', busy: 'Dropbox is busy. The app will try again on your next change.',
        full: 'Your Dropbox is full. Changes are saved on this device only.', scope: 'The Dropbox app is missing a permission. Turn on files.metadata.read, files.content.read and files.content.write, then disconnect and connect again.', conflict: 'Another device is saving at the same time. The app will try again on your next change.' }[e.kind];
      this.say(text || 'Could not sync with Dropbox. ' + (e.message || ''));
      if (!text) console.error(e);
      if (asked || (opening && e.kind === 'signin')) toast(this.state);
    } finally { if (this.running === mine) this.running = null; free(); }
  },

  async once(asked, opening) {
    this.say('Checking Dropbox…');
    let pulled = false; const ses = Vault.ses, live = () => Vault.ses === ses;
    for (let n = 0; ; n++) {
      const r = await this.download(DATA_PATH);
      let rev = null, theirs = null, f = null;
      if (r) {
        rev = JSON.parse(r.headers.get('dropbox-api-result')).rev;
        f = await Vault.readBackup(await r.blob());
        if (!live()) return;
        theirs = await Vault.openWithOwnKey(f);
        if (theirs) { if (await Vault.absorb(theirs)) { pulled = true; render(); } }
        else {
          if (!asked) { this.say('Paused. Choose Sync now and enter the backup password.'); if (opening) toast(this.state); return; }
          if (!await mergeBackup(f, true)) { this.say('Not synced. The backup password is needed.'); return; }
          if (!live()) return;
          theirs = await Vault.openWithOwnKey(f); pulled = true; render();
        }
      }
      if (!live()) return;
      if (!Vault.meta.backup) { if (!asked || !await newBackupPassword()) { this.say('Paused. Choose Sync now and set a backup password.'); return; } if (!live()) return; }
      const newer = !theirs || hasMore(Vault.items, theirs.items) || theirs.stale || JSON.stringify(f.backup) !== JSON.stringify(ses.meta.backup);
      if (!newer) { this.rev = rev; break; }
      try { const up = await this.upload(DATA_PATH, new Blob([await Vault.backupText(ses)]), rev ? { '.tag': 'update', update: rev } : 'add'); this.rev = (await up.json()).rev; break; }
      catch (e) { if (e.kind !== 'conflict' || n >= 4) throw e; } // Someone saved in between: pull again and merge.
    }
    if (pulled) { render(); if (opening) toast('Updated from Dropbox'); }
    await this.syncFiles();
    if (!live()) return;
    this.say(`Last synced at ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`);
    if (asked) toast('Synced with Dropbox');
  },

  // While the app stays open, look now and then whether another device saved something.
  async poll() {
    if (!this.on || document.hidden || this.running || this.timer || !this.rev || Date.now() - (this.polled || 0) < 15000) return;
    this.polled = Date.now(); const ses = Vault.ses;
    try { const r = await this.call('api', 'files/get_metadata', { path: DATA_PATH }), now = r && (await r.json()).rev; if (Vault.ses === ses && now !== this.rev) await this.sync(); } catch { /* offline or busy: the next look or change tries again */ }
  },

  // Every piece of an upload is its own encrypted Dropbox file, so nothing is sent twice.
  async syncFiles() {
    const recs = [...Vault.items.values()].filter(r => r.t === 'file'); if (!recs.length) return;
    const there = new Set(), nameOf = k => k.replace('/', '_');
    let r = await this.call('api', 'files/list_folder', { path: '/files', limit: 2000 });
    while (r) { const j = await r.json(); for (const e of j.entries) there.add(e.name); r = j.has_more ? await this.call('api', 'files/list_folder/continue', { cursor: j.cursor }) : null; }
    const up = [];
    for (const rec of recs) {
      const keys = [...Array.from({ length: rec.chunks || 0 }, (_, i) => `${rec.id}/${i}`), ...(rec.thumb ? [`${rec.id}/t`] : [])];
      if (rec.del) continue;
      for (const k of keys) if (Files.keys.has(k) && !there.has(nameOf(k))) up.push(k);
      if (rec.thumb && !Files.keys.has(`${rec.id}/t`) && there.has(`${rec.id}_t`)) await this.fetchPiece(rec, `${rec.id}/t`);
      if (!Vault.isOpen) return;
    }
    // Wait a day before removing deleted files from Dropbox, so Undo and other devices can still reach them.
    const gone = new Set(recs.filter(x => x.del && Date.now() - x.u > DAY).map(x => x.id));
    for (const name of there) if (gone.has(name.split('_')[0])) { await this.call('api', 'files/delete_v2', { path: '/files/' + name }); if (!Vault.isOpen) return; }
    for (const [n, k] of up.entries()) {
      this.say(`Uploading files, ${n + 1} of ${up.length}…`);
      const v = await DB.tx('readonly', s => s.get(k), 'files');
      if (v) await this.upload('/files/' + nameOf(k), new Blob([v.d]), 'overwrite');
      if (!Vault.isOpen) return;
    }
    if (UI.tab === 'vehicle' && !document.querySelector('dialog')) render();
  },
  async fetchPiece(rec, k) {
    const r = await this.download('/files/' + k.replace('/', '_')); if (!r) return false;
    return Files.putChecked(rec, k, await r.arrayBuffer());
  },
  // Bring one file to this device when it is opened.
  async fetchFile(rec, tick) {
    if (!this.on) return false;
    for (let i = 0; i < rec.chunks; i++) { if (Files.keys.has(`${rec.id}/${i}`)) continue; tick?.(i + 1, rec.chunks); UI.last = Date.now(); if (!await this.fetchPiece(rec, `${rec.id}/${i}`)) return false; }
    return true;
  },

  async connect() {
    if (!await authorize('connect Dropbox')) return;
    const verifier = b64url(rand(48)), challenge = b64url(await crypto.subtle.digest('SHA-256', te.encode(verifier)));
    const url = key => 'https://www.dropbox.com/oauth2/authorize?' + new URLSearchParams({ response_type: 'code', client_id: key, token_access_type: 'offline', code_challenge_method: 'S256', code_challenge: challenge });
    openDialog(close => {
      const key = h('input', { autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', value: DROPBOX_KEY }), code = h('input', { autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' }), err = h('p.error', { role: 'alert' }), go = h('button.primary', { type: 'submit' }, 'Connect');
      const link = h('a.button', { target: '_blank', rel: 'noopener noreferrer' }, 'Open Dropbox');
      const aim = () => { const k = key.value.trim(); if (/^[a-z0-9]{8,40}$/i.test(k)) link.href = url(k); else link.removeAttribute('href'); };
      key.addEventListener('input', aim); aim();
      return h('form.box.small', { onsubmit: async () => {
        err.textContent = '';
        if (!link.href) { err.textContent = 'Enter the app key first.'; return; }
        if (!code.value.trim()) { err.textContent = 'Paste the code from Dropbox.'; return; }
        go.disabled = true;
        try {
          const j = await this.tokenCall({ grant_type: 'authorization_code', code: code.value.trim(), client_id: key.value.trim(), code_verifier: verifier });
          if (!j.refresh_token) throw new CloudError('signin');
          this.access = j.access_token; this.until = Date.now() + (j.expires_in - 300) * 1000;
          if (!Vault.isOpen) return;
          await Vault.setPref('dropbox', { key: key.value.trim(), refresh: j.refresh_token }); close(); render();
          await this.sync({ asked: true }); render();
        } catch (e) { console.warn(e.message); err.textContent = e.kind === 'offline' ? 'Could not reach Dropbox. Check your connection.' : e.kind === 'signin' ? 'Dropbox did not accept that code. Codes work once, so open Dropbox again for a new one.' : 'Could not connect. Try again in a minute.'; }
        go.disabled = false;
      } }, h('h2', 'Connect Dropbox'), !DROPBOX_KEY && h('label.field', h('span', 'Dropbox app key'), key),
        h('p', '1. Open Dropbox, choose Allow, and copy the code it shows.'), h('div', link), h('label.field', h('span', '2. Paste the code here'), code), err,
        h('div.actions', h('button.plain', { type: 'button', onclick: close }, 'Cancel'), go));
    });
  },
  // Tell Dropbox to cancel this device's access. Returns false if it could not be reached.
  async revoke() { if (!this.on) return true; try { await this.call('api', 'auth/token/revoke', null); return true; } catch (e) { return e.kind === 'signin'; } },
  async disconnect() {
    if (!await ask({ title: 'Disconnect Dropbox?', text: 'This device stops syncing. Your data stays here and in Dropbox.', yes: 'Disconnect' })) return;
    const done = await this.revoke(); if (!Vault.isOpen) return;
    this.stop();
    if (await commit(Vault.setPref('dropbox', undefined), done ? 'Dropbox disconnected' : 'Disconnected here, but Dropbox could not be told. Remove the app under Connected apps in your Dropbox settings.')) render();
  },
  card() {
    const b = (l, fn, c = '.plain') => h('button' + c, { type: 'button', onclick: fn }, l);
    return h('div.linked', h('h3', 'Dropbox, automatic on every device'),
      h('p', this.on ? 'Your latest data is pulled when the app opens, and changes are sent as you make them. Photos, videos and manuals sync too, and download when you open them.' : 'Connect once on each device. The app then pulls your latest data every time it opens and sends changes as you make them.'),
      this.on && h('p.hint', { id: 'cloudstate', role: 'status' }, this.state),
      h('div.row', this.on ? [b('Sync now', () => this.sync({ asked: true }), '.primary'), b('Disconnect', () => this.disconnect())] : b('Connect Dropbox', () => this.connect(), '.primary')));
  }
};
addEventListener('online', () => Cloud.sync());
addEventListener('focus', () => Cloud.poll());
setInterval(() => Cloud.poll(), 60000);
