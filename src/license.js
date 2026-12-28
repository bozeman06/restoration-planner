// ---- License keys ----
// A license key is a short signed note: who it is for and when it ends. The app holds only the public half of the
// signing pair, so it can check keys offline but nothing in it can make one. The creator key is the private half.
// It is never part of this code. When it is entered, it is kept as a browser key that can sign but cannot be read back.
const LICENSE_PUBLIC = __LICENSE_PUBLIC__;
const License = {
  now: null, // { name, issued, expires, creator }, expires is '' when the key never ends
  letters: '0123456789ABCDEFGHJKMNPQRSTVWXYZ',
  algo: { name: 'ECDSA', namedCurve: 'P-256' }, sign: { name: 'ECDSA', hash: 'SHA-256' },
  text(bytes) { let s = '', v = 0, n = 0; for (const b of bytes) { v = (v << 8 | b) & 0xffff; n += 8; while (n >= 5) { n -= 5; s += this.letters[v >> n & 31]; } } if (n) s += this.letters[v << (5 - n) & 31]; return s.match(/.{1,5}/g).join('-'); },
  bytes(text) { const out = []; let v = 0, n = 0; for (const c of text.replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')) { const i = this.letters.indexOf(c); if (i < 0) return null; v = (v << 5 | i) & 0xffff; n += 5; if (n >= 8) { n -= 8; out.push(v >> n & 255); } } return new Uint8Array(out); },
  day(iso) { return Math.round(Date.parse(iso + 'T00:00:00Z') / DAY); },
  iso(n) { return new Date(n * DAY).toISOString().slice(0, 10); },
  message(body) { const tag = new TextEncoder().encode('restoration-planner-license:'), m = new Uint8Array(tag.length + body.length); m.set(tag); m.set(body, tag.length); return m; },
  publicKey() { return crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', ...LICENSE_PUBLIC }, this.algo, false, ['verify']); },
  async check(body, sig) { return crypto.subtle.verify(this.sign, await this.publicKey(), sig, this.message(body)); },
  // Finds a key in whatever was pasted: the key alone, a link, or a whole message.
  find(text) { const m = /RP([KC])-([0-9A-Z]+(?:-[0-9A-Z]+)*)/.exec(String(text).toUpperCase()); return m && { creator: m[1] === 'C', code: m[2] }; },
  async read(text) {
    const f = this.find(text), all = f && !f.creator && this.bytes(f.code); if (!all || all.length < 76 || all.length > 240) return null;
    const body = all.slice(0, -64); if (body[0] !== 1 || !await this.check(body, all.slice(-64))) return null;
    const n = i => body[i] << 8 | body[i + 1];
    return { creator: body[1] === 1, issued: this.iso(n(2)), expires: n(4) ? this.iso(n(4)) : '', name: new TextDecoder().decode(body.slice(10)) };
  },
  ended(l) { return !!l.expires && l.expires < today(); },
  async make(signer, { name, expires = '', creator = false }) {
    const who = new TextEncoder().encode(name), body = new Uint8Array(10 + who.length), a = this.day(today()), z = expires ? this.day(expires) : 0;
    body.set([1, creator ? 1 : 0, a >> 8, a & 255, z >> 8, z & 255]); body.set(crypto.getRandomValues(new Uint8Array(4)), 6); body.set(who, 10);
    const sig = new Uint8Array(await crypto.subtle.sign(this.sign, signer, this.message(body))), all = new Uint8Array(body.length + 64); all.set(body); all.set(sig, body.length);
    return 'RPK-' + this.text(all);
  },
  // Turns the creator key into a signer, or returns null when it is not the real one.
  async signer(text) {
    const f = this.find(text), d = f?.creator && this.bytes(f.code); if (!d || d.length !== 32) return null;
    try {
      const s = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', ...LICENSE_PUBLIC, d: btoa(String.fromCharCode(...d)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') }, this.algo, false, ['sign']);
      const probe = new Uint8Array([0]); return await this.check(probe, await crypto.subtle.sign(this.sign, s, this.message(probe))) ? s : null;
    } catch { return null; }
  },
  // Returns '' when the key is accepted, otherwise what to tell the person.
  async activate(text) {
    let key = String(text), lic, signer = null;
    if (this.find(key)?.creator) { signer = await this.signer(key); if (signer) key = await this.make(signer, { name: APP.maker, creator: true }); }
    lic = await this.read(key); if (!lic) return 'That license key is not right. Copy the whole key and paste it here.';
    if (this.ended(lic)) return `That license key ended on ${niceDate(lic.expires)}. Ask for a new one.`;
    try { if (signer) await DB.put('signer', signer); else if (!lic.creator) await DB.del('signer'); const f = this.find(key); localStorage.setItem('license', 'RPK-' + f.code); }
    catch (e) { console.error(e); return 'Could not save the key on this device. Private browsing windows often block this.'; }
    this.now = lic; return '';
  },
  async ready() {
    let key = ''; try { key = localStorage.getItem('license') || ''; } catch {}
    this.now = key ? await this.read(key) : null;
    return !!this.now && !this.ended(this.now);
  },
  // An activation link carries the key after the #, which browsers never send to the web host.
  async fromLink() {
    const m = /^#license=(.+)$/.exec(location.hash); if (!m) return '';
    history.replaceState(null, '', location.pathname + location.search);
    if (await this.ready() && this.now.creator) return '';
    return this.activate(m[1]);
  }
};
addEventListener('hashchange', async () => { if (location.hash.startsWith('#license=') && UI.screen === 'license') await boot(); });

function licenseForm({ title, text, note = '', cancel, done }) {
  const i = h('input', { type: 'text', required: true, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'RPK-' }), err = h('p.error', { role: 'alert' }, note), b = h('button.primary', { type: 'submit' }, 'Activate');
  return h('form.box.small', { onsubmit: async () => { b.disabled = true; try { err.textContent = await License.activate(i.value); if (!err.textContent) { i.value = ''; await done(); } } catch (e) { console.error(e); err.textContent = 'Could not check the key. Try again.'; } b.disabled = false; } },
    h('h2', title), h('p', text), h('label.field', h('span', 'License key'), i), err, h('div.actions', cancel && h('button.plain', { type: 'button', onclick: cancel }, 'Cancel'), b));
}
function licenseScreen(hasData, note) {
  UI.screen = 'license';
  const over = License.now && License.ended(License.now);
  gate(licenseForm({ title: over ? 'Your license has ended' : 'Enter your license key', note, done: boot,
    text: (over ? `It ended on ${niceDate(License.now.expires)}. Enter a new key to go on. ` : 'Restoration Planner needs a license key to open. ') + (hasData ? 'Everything saved on this device is still here and opens again once the key is entered.' : '') }),
    h('p.gatefoot', `License keys come from ${APP.maker}.`));
}
function changeLicense() { openDialog(close => licenseForm({ title: 'Change license key', text: 'The new key replaces the one on this device.', cancel: close, done: () => { close(); render(); toast('License key accepted'); } })); }

// ---- Making keys (creator only) ----
async function makeLicense() {
  const signer = await DB.get('signer');
  if (!signer) { toast('Enter your creator key again to make keys on this device.'); changeLicense(); return; }
  if (!await authorize('make a license key')) return;
  openDialog(close => {
    const name = h('input', { type: 'text', required: true, maxlength: 40, autocomplete: 'off' }), err = h('p.error', { role: 'alert' }), b = h('button.primary', { type: 'submit' }, 'Make key');
    const date = h('input', { type: 'date', min: today(), max: '2099-12-31', 'aria-label': 'Last day' }), dateRow = h('label.field', { hidden: true }, h('span', 'Last day'), date);
    const len = h('select', { onchange: () => { dateRow.hidden = len.value !== 'date'; date.required = !dateRow.hidden; } }, [['0', 'Never ends'], ['30', '30 days'], ['365', '1 year'], ['date', 'Pick a last day']].map(([k, l]) => h('option', { value: k }, l)));
    return h('form.box.small', { onsubmit: async () => {
      const who = name.value.trim(); if (!who) { err.textContent = 'Enter who the key is for.'; return; }
      const expires = len.value === 'date' ? date.value : len.value === '0' ? '' : License.iso(License.day(today()) + Number(len.value));
      b.disabled = true;
      try { const key = await License.make(signer, { name: who, expires }); if (await commit(Vault.put({ id: crypto.randomUUID(), t: 'license', name: who, key, issued: today(), expires, created: Date.now() }), 'License key made')) { close(); render(); showLicense({ name: who, key, expires }); return; } }
      catch (e) { console.error(e); err.textContent = 'Could not make the key. Try again.'; }
      b.disabled = false;
    } }, h('h2', 'Make a license key'), h('label.field', h('span', 'Who is it for?'), name), h('label.field', h('span', 'How long does it last?'), len), dateRow, err,
    h('div.actions', h('button.plain', { type: 'button', onclick: close }, 'Cancel'), b));
  });
}
function showLicense(r) {
  const link = (location.protocol === 'file:' ? APP.web : location.origin + location.pathname) + '#license=' + r.key;
  openDialog(close => h('div.box.small', h('h2', `Key for ${r.name}`), h('p.sub', r.expires ? `Works through ${niceDate(r.expires)}` : 'Never ends'), h('p.licensekey', r.key),
    h('p.hint', 'Send the key or the link. On iPhone, add the app to the Home Screen first and paste the key there.'),
    h('div.actions', h('button.plain', { type: 'button', onclick: close }, 'Close'), h('button.plain', { type: 'button', onclick: () => copy(link, 'link') }, 'Copy link'), h('button.primary', { type: 'button', onclick: () => copy(r.key, 'key') }, 'Copy key'))));
}
function licenseCards() {
  const l = License.now, made = Vault.list('license').sort((a, b) => (b.created || 0) - (a.created || 0)), btn = (label, fn, cls = '.plain') => h('button' + cls, { type: 'button', onclick: fn }, label);
  return [h('section.card', h('h2', 'License'), h('p', l.creator ? 'Creator license. It never ends and has no limits.' : `Licensed to ${l.name}. ${l.expires ? `Works through ${niceDate(l.expires)}.` : 'It never ends.'}`), h('div.row', btn('Change license key', changeLicense))),
    l.creator && h('section.card.licenses', h('h2', 'Make license keys'), h('p', 'Only you see this. Make a key for each person who may use the app. A key cannot be canceled after you send it, so give it a last day if you are not sure.'),
      made.length > 0 && h('ul.plainlist', made.map(r => h('li', h('div', h('strong', r.name), h('span.meta', `Made ${niceDate(r.issued)}. ${!r.expires ? 'Never ends' : r.expires < today() ? `Ended ${niceDate(r.expires)}` : `Works through ${niceDate(r.expires)}`}`)), btn('Show key', async () => { if (await authorize('show this key')) showLicense(r); })))),
      h('div.row', btn('Make a key', makeLicense, '.primary')))];
}
