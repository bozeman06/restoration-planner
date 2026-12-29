// ---- Sharing one vehicle with another person ----
// A shared vehicle travels as an encrypted file. Each share has its own random key, which is locked with a long PIN the app
// makes up, because someone who gets hold of the file could try short PINs as fast as they like.
// On the other person's device every record gets a new id that starts with this share's prefix, so nothing in the file
// can touch their own vehicles. Changes they send back have the prefix taken off again.
const SHARE_TYPES = new Set(['vehicle', 'part', 'owner', 'video', 'inventory', 'rental', 'file']);
const SHARE_REFS = ['vehicleId', 'partId', 'parentId', 'maskId', 'paintPhoto'];
const FILE_FACTS = ['kind', 'mime', 'size', 'chunks', 'thumb', 'fk'];
const groupPin = p => p.match(/.{1,4}/g).join(' ');
const Shares = {
  key: s => crypto.subtle.importKey('raw', unb64(s.key), 'AES-GCM', true, ['encrypt', 'decrypt']),
  pin() { let p = ''; while (p.length < 12) for (const b of rand(16)) if (b < 250 && p.length < 12) p += b % 10; return p; },
  // Everything kept under one vehicle, deletions included.
  records: id => [...Vault.items.values()].filter(r => SHARE_TYPES.has(r.t) && (r.id === id || r.vehicleId === id)),
  remap(r, fn) { const o = { ...r, id: fn(r.id) }; for (const k of SHARE_REFS) if (typeof o[k] === 'string') o[k] = fn(o[k]); return o; },

  // The owner's copy goes out as 'share', and the other person's changes come back as 'return'.
  async pack(s) {
    const back = s.role === 'in', key = await this.key(s), pre = s.prefix || '', orig = id => pre && id.startsWith(pre) ? id.slice(pre.length) : id;
    let list = this.records(s.vehicleId);
    if (!back) list = list.filter(r => (r.t !== 'owner' || s.owners) && (r.t !== 'file' || s.files));
    const names = [], parts = []; let missing = 0;
    // Files that came from the owner are not sent back to them.
    for (const f of list) {
      if (f.t !== 'file' || f.del || (back && f.id.startsWith(pre))) continue;
      if (!await bringHere(f, {}).catch(() => false)) { missing++; continue; }
      for (const n of [...Files.names(f), ...(Files.keys.has(`${f.id}/t`) ? [`${f.id}/t`] : [])]) { const v = await DB.tx('readonly', x => x.get(n), 'files'); parts.push(new Blob([v.d])); names.push([n, v.d.byteLength]); UI.last = Date.now(); }
    }
    const data = await Crypt.seal(key, { kind: back ? 'return' : 'share', mode: s.mode, from: s.from, who: s.who, vehicleId: orig(s.vehicleId), items: list.map(r => this.remap(r, orig)) });
    const head = { app: 'restoration-planner-share', v: 1, id: s.id, data, files: names };
    if (!back) head.lock = (await Crypt.lockWith(key, s.pin)).meta;
    return { missing, file: new File([JSON.stringify(head), '\n', ...parts], `${back ? 'vehicle-changes' : 'shared-vehicle'}-${today()}.txt`, { type: 'text/plain' }) };
  },
  async parse(file) {
    const cut = await Vault.firstLine(file); let f; try { f = JSON.parse(await file.slice(0, cut < 0 ? file.size : cut).text()); } catch { f = null; }
    if (f?.app === 'restoration-planner') throw new Error('That file is a backup. Open it in Settings, under Cloud backup.');
    if (f?.app !== 'restoration-planner-share' || !/^[\w-]{8,64}$/.test(f.id) || typeof f.data?.ct !== 'string' || !Array.isArray(f.files)) throw new Error('That file is not a shared vehicle.');
    if (f.v !== 1) throw new Error('That file was made by a newer version of the app. Update this app, then try again.');
    f.source = file; f.start = cut + 1; return f;
  },
  async open(f, keyText) {
    const d = await Crypt.open(await this.key({ key: keyText }), f.data);
    if (!['share', 'return'].includes(d.kind) || !['read', 'write'].includes(d.mode) || !/^[\w-]{8,50}$/.test(d.vehicleId)) throw new Error('damaged');
    // Only this one vehicle and what is kept under it are taken from the file.
    d.items = [...cleanItems(d.items, true).values()].filter(r => SHARE_TYPES.has(r.t) && (r.t === 'vehicle' ? r.id === d.vehicleId && !r.del : r.vehicleId === d.vehicleId && r.id !== d.vehicleId));
    d.from = String(d.from || 'Someone').slice(0, 60); d.who = String(d.who || '').slice(0, 60);
    return d;
  },
  // Copies in uploaded files, re-encrypting each piece under the name it has here. Returns how many could not be read.
  async takePieces(f, localId) {
    let at = f.start; const bad = new Set();
    for (const entry of f.files) {
      const [name, len] = Array.isArray(entry) ? entry : [];
      if (typeof name !== 'string' || !/^[\w-]{8,64}\/(\d+|t)$/.test(name) || !Number.isInteger(len) || len < 28 || len > Files.PIECE + 28) throw new Error('That file is damaged.');
      const [id, n] = name.split('/'), rec = Vault.items.get(localId(id)), from = at, mine = `${rec?.id}/${n}`; at += len;
      if (!rec || rec.del || rec.t !== 'file' || Files.keys.has(mine)) continue;
      try {
        const d = await f.source.slice(from, at).arrayBuffer(), k = await Files.key(rec.fk);
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d.slice(0, 12), additionalData: te.encode(name) }, k, d.slice(12));
        await Files.put(mine, { at: Date.now(), d: await Files.seal(k, mine, plain) }); UI.last = Date.now();
      } catch (e) { if (e.name === 'QuotaExceededError') throw e; bad.add(id); }
    }
    return bad.size;
  },

  // Puts the owner's copy on this device, or brings an earlier one up to date.
  async receive(f, d, keyText, old) {
    if (!d.items.some(r => r.t === 'vehicle')) throw new Error('That file is damaged.');
    const pre = old ? old.prefix : `s${[...rand(4)].map(b => b.toString(16).padStart(2, '0')).join('')}-`, vid = pre + d.vehicleId;
    const local = id => { const m = Vault.items.get(id); return m && m.vehicleId === vid ? id : pre + id; };
    const got = new Map();
    for (const r of d.items) { const o = this.remap(r, local); if (o.id.length <= 64 && !(o.del && !Vault.items.has(o.id))) got.set(o.id, o); }
    mergeItems(Vault.items, got);
    const now = Vault.items.get(f.id);
    Vault.items.set(f.id, cleanRecord({ created: Date.now(), ...old, id: f.id, t: 'share', role: 'in', mode: d.mode, vehicleId: vid, prefix: pre, key: keyText, from: d.from, who: d.who, got: new Date().toISOString(), u: Math.max(Date.now(), now ? now.u + 1 : 0) }));
    await Vault.save();
    return { vid, bad: await this.takePieces(f, local) };
  },
  // Works out what the other person changed. Nothing outside this vehicle can be touched, whatever the file says.
  incoming(s, d) {
    const out = [], n = { added: 0, changed: 0, deleted: 0 };
    for (let r of d.items) {
      const m = Vault.items.get(r.id);
      if (m && (m.t !== r.t || (m.t === 'vehicle' ? m.id : m.vehicleId) !== s.vehicleId || r.u <= m.u)) continue;
      if (r.del && (!m || m.del)) continue;
      if (m && !m.del && !r.del && r.t === 'file') { r = { ...r }; for (const k of FILE_FACTS) if (m[k] === undefined) delete r[k]; else r[k] = m[k]; }
      n[r.del ? 'deleted' : !m || m.del ? 'added' : 'changed']++; out.push([r.del ? r : cleanRecord(Vault.credit(r, m, s.who)), m]);
    }
    return { out, n };
  }
};

// ---- Sharing: the owner's side ----
const accessName = m => m === 'write' ? 'Can view and edit' : 'Can only view';
const sharesOf = v => Vault.list('share', v.id).filter(s => s.role === 'out').sort((a, b) => (a.created || 0) - (b.created || 0));
const smallButton = (label, fn, cls = '.plain') => h('button' + cls, { type: 'button', onclick: fn }, label);
function shareVehicle(v) {
  openDialog(close => {
    const files = Vault.list('file', v.id), size = files.reduce((t, f) => t + (f.size || 0), 0), owners = Vault.list('owner', v.id).length;
    const who = h('input', { type: 'text', required: true, maxlength: 60, autocomplete: 'off' }), from = h('input', { type: 'text', required: true, maxlength: 60, autocomplete: 'off', value: Vault.prefs.myName || '' }), err = h('p.error', { role: 'alert' }), b = h('button.primary', { type: 'submit' }, 'Share');
    const pick = (val, title, text) => h('label.pick', h('input', { type: 'radio', name: 'access', value: val, checked: val === 'read' }), h('span', h('strong', title), h('small', text)));
    const tick = (on, title, text) => { const i = h('input', { type: 'checkbox', checked: on }); return { i, el: h('label.pick', i, h('span', h('strong', title), h('small', text))) }; };
    const f = tick(true, 'Include photos, videos and manuals', `${files.filter(x => x.kind !== 'mask').length} files, about ${fileSize(size)}`), o = tick(false, 'Include owner history', 'Names, addresses and phone numbers of the owners');
    const form = h('form.box', { onsubmit: async () => {
      if (!who.value.trim() || !from.value.trim()) { err.textContent = 'Enter both names.'; return; }
      const mode = form.querySelector('input[name=access]:checked').value;
      if (!await authorize('share this vehicle')) return;
      const s = { id: newId(), t: 'share', role: 'out', vehicleId: v.id, mode, who: who.value.trim(), from: from.value.trim(), owners: owners && o.i.checked ? 'yes' : undefined, files: files.length && f.i.checked ? 'yes' : undefined, key: b64(rand(32)), pin: Shares.pin(), created: Date.now() };
      Vault.setPref('myName', s.from).catch(() => {});
      if (!await commit(Vault.put(s))) return;
      close(); render(); await sendShare(s);
    } }, h('header', h('h2', `Share ${vehicleName(v)}`)), h('div.scroll', h('div.fields', h('label.field', h('span', 'Who is it for?'), who), h('label.field', h('span', 'Your name, shown to them'), from)),
      h('fieldset.picks', h('legend', 'What can they do?'), pick('read', 'Only view', 'They see everything you share but cannot change it.'), pick('write', 'View and edit', 'They can also add, change and delete, then send the changes back to you.')),
      (files.length > 0 || owners > 0) && h('fieldset.picks', h('legend', 'What to share'), files.length > 0 && f.el, owners > 0 && o.el),
      h('p.hint', 'Prices, the VIN and the license plate are part of the vehicle and are always shared. The other person needs this app and their own license key.')), err,
      h('div.actions', smallButton('Cancel', close), b));
    return form;
  });
}
async function sendShare(s) {
  if (!Vault.isOpen || !await authorize(s.role === 'in' ? 'send your changes' : 'share this vehicle')) return;
  const { close } = openDialog(() => h('div.box.small', h('h2', 'Preparing the file'), h('p', { role: 'status' }, 'This can take a minute with large videos.')), { onCancel: () => {} });
  let made; try { made = await Shares.pack(s); } catch (e) { console.error(e); toast('Could not prepare the file.'); return; } finally { close(); }
  if (!Vault.isOpen) return;
  const { file, missing } = made, out = s.role === 'out';
  openDialog(c => {
    const done = () => { commit(Vault.patch(s.id, { sent: new Date().toISOString() })).then(ok => { if (ok) render(); }); };
    const send = async () => { if (isMobile && await share(file, 'Restoration Planner') === true) { done(); return; } if (!isMobile) { download(file); done(); toast(`Saved ${file.name}. Send it by email or message.`); } };
    return h('div.box.small', h('h2', out ? `Ready for ${s.who}` : `Changes for ${s.from}`), h('p', `${file.name}, ${fileSize(file.size)}. It is encrypted.`),
      out && [h('p', `${s.who} needs this PIN to open it the first time:`), h('p.licensekey.pin', groupPin(s.pin)), h('p.hint', 'Tell them the PIN by phone or in a separate message, not together with the file.')],
      missing > 0 && h('p.error', `${missing} ${missing === 1 ? 'file is' : 'files are'} on another device and not included.`),
      h('p.hint', out ? 'In the app they tap "Open a shared vehicle" on the Vehicle page and choose the file.' : `${s.from} opens it with "Open a shared vehicle" on their Vehicle page.`),
      h('div.actions', smallButton('Close', c), out && smallButton('Copy PIN', () => copy(groupPin(s.pin), 'PIN')), smallButton(isMobile ? 'Send file' : 'Save file', send, '.primary')));
  });
}
async function stopSharing(s) {
  if (!await ask({ title: `Stop sharing with ${s.who}?`, text: 'You will not send them updates, and changes they send back will not open. The copy they already have stays on their device.', yes: 'Stop sharing', danger: true })) return;
  if (await commit(Vault.remove([s.id]).done, 'Sharing stopped')) render();
}
function shareSection(v) {
  const list = sharesOf(v); if (!list.length) return null;
  return h('section.sharing', h('h2', 'Shared with'), h('ul.parts', list.map(s => h('li', h('div', h('strong', s.who), h('span.meta', s.sent ? `Last sent ${new Date(s.sent).toLocaleDateString()}` : 'Not sent yet')),
    h('select.status', { 'aria-label': `What ${s.who} can do`, onchange: async e => { if (await commit(Vault.patch(s.id, { mode: e.target.value }), 'Changed. Send an update so their copy follows.')) render(); } }, ['read', 'write'].map(m => h('option', { value: m, selected: m === s.mode }, accessName(m)))),
    h('div.row', smallButton(s.sent ? 'Send an update' : 'Send', () => sendShare(Vault.items.get(s.id))), smallButton('Stop', () => stopSharing(s), '.plain.dangertext'))))),
    h('p.hint', 'They see your later changes when you send an update.'),
    Shares.records(v.id).some(r => r.by || r.marks) && h('div.row.marked', h('p', 'Highlighted items were added or changed by someone you shared with.'), smallButton('Clear highlights', async () => { if (await commit(Vault.clearMarks(v.id), 'Highlights cleared')) render(); })));
}

// A light background and a name on whatever someone other than the owner added or changed.
const tint = r => r.by ? '.edited' : '';
const byline = r => r.by && h('span.byline', `${r.byNew ? 'Added' : 'Changed'} by ${r.by}`);
const markOf = (v, k) => Vault.marksOf(v)[k];
const markLine = who => who && h('span.byline', `Changed by ${who}`);

// ---- Sharing: opening a file, on either side ----
async function openShared() {
  const [file] = await pickFiles(); if (!file) return;
  if (!Vault.isOpen) return;
  try {
    const f = await Shares.parse(file), known = Vault.items.get(f.id), s = known && !known.del && known.t === 'share' ? known : null;
    if (s) {
      let d; try { d = await Shares.open(f, s.key); } catch { throw new Error('That file is damaged. Ask for it to be sent again.'); }
      if (s.role === 'out') { if (d.kind === 'share') throw new Error('That is the file you made. Open it on the other person\'s device.'); return await takeChanges(s, f, d); }
      if (d.kind === 'return') throw new Error(`These are your own changes. Send the file to ${s.from}.`);
      return await showReceived(await Shares.receive(f, d, s.key, s), 'Shared vehicle updated');
    }
    if (!f.lock) throw new Error('These changes are for a vehicle that is not shared from here, or sharing was stopped.');
    if (!validHeader(f.lock)) throw new Error('That file is damaged.');
    let got = null;
    await askSecret({ title: 'Someone shared a vehicle with you', text: 'Enter the 12-digit PIN they gave you to see it.', label: 'Sharing PIN', yes: 'Open vehicle', numeric: true, plain: true, check: async p => {
      try { const { dek } = await Crypt.unlockWith(f.lock, p.replace(/\D/g, ''), true), key = b64(await crypto.subtle.exportKey('raw', dek)); got = { key, d: await Shares.open(f, key) }; }
      catch { return 'That PIN does not open this vehicle.'; } } });
    if (!got || !Vault.isOpen) return;
    if (got.d.kind !== 'share') throw new Error('That file is damaged.');
    await showReceived(await Shares.receive(f, got.d, got.key, null), 'Shared vehicle added');
  } catch (e) { console.error(e); if (Vault.isOpen && !e.why) await notice('That did not open', [e.name === 'QuotaExceededError' ? 'This device ran out of storage. The details are here, but some files are missing.' : e.message || 'The file could not be read.']); if (Vault.isOpen) render(); }
}
async function showReceived({ vid, bad }, msg) { linkedSoon(); UI.tab = 'vehicle'; await pickVehicle(vid); toast(bad ? `${msg}. ${bad} ${bad === 1 ? 'file' : 'files'} could not be read.` : msg); }
async function takeChanges(s, f, d) {
  const v = Vault.items.get(s.vehicleId); if (!v || v.del) throw new Error('That vehicle was deleted here.');
  if (s.mode !== 'write') throw new Error(`${s.who} can only view this vehicle, so these changes were not taken.`);
  const { out, n } = Shares.incoming(s, d);
  if (!out.length) { toast(`Nothing new from ${s.who}`); return; }
  const label = ([r, m]) => `${r.del ? 'Deleted' : !m || m.del ? 'Added' : 'Changed'}: ${(r.del ? m : r).t === 'vehicle' ? 'vehicle details' : (r.del ? m : r).caption || (r.del ? m : r).name || (r.del ? m : r).title || 'item'}`;
  const yes = await new Promise(res => openDialog(close => h('div.box', h('header', h('h2', `Changes from ${s.who}`)), h('div.scroll', h('p', `${vehicleName(v)}: ${n.added} added, ${n.changed} changed, ${n.deleted} deleted.`), h('ul.plainlist.changes', out.slice(0, 200).map(x => h('li', label(x))))),
    h('div.actions', smallButton('Cancel', () => { close(); res(false); }), smallButton('Accept changes', () => { close(); res(true); }, '.primary'))), { onCancel: c => { c(); res(false); } }));
  if (!yes || !Vault.isOpen) return;
  mergeItems(Vault.items, new Map(Shares.incoming(s, d).out.map(([r]) => [r.id, r]))); // Worked out again, in case something changed meanwhile.
  await Vault.save();
  const bad = await Shares.takePieces(f, id => id);
  linkedSoon(); render(); toast(bad ? `Changes added. ${bad} ${bad === 1 ? 'file' : 'files'} could not be read.` : 'Changes added');
}

// ---- Sharing: the other person's side ----
function sharedBar(v) {
  const s = Vault.shareIn(v.id); if (!s) return null;
  const write = s.mode === 'write';
  return h('div.sharedbar', { role: 'note' }, h('div', h('strong.sharedtag', 'Shared vehicle'), h('p', `From ${s.from}. ${write ? 'You can view and edit it.' : 'View only.'}`), h('p.meta', `Received ${new Date(s.got || s.created).toLocaleDateString()}${write && s.sent ? `, changes sent ${new Date(s.sent).toLocaleDateString()}` : ''}`)),
    h('div.row', write && smallButton('Send changes back', () => sendShare(Vault.items.get(s.id)), '.primary'), smallButton('Remove', () => leaveShared(v, s))));
}
async function leaveShared(v, s) {
  if (!await ask({ title: `Remove ${vehicleName(v)}?`, text: `This takes the shared vehicle off your devices. ${s.from} keeps theirs.${s.mode === 'write' ? ' Changes you have not sent back are lost.' : ''} To see it again you need the file and PIN.`, yes: 'Remove', danger: true })) return;
  if (await commit(Vault.forget(v.id), 'Shared vehicle removed')) render();
}
const openSharedLink = () => h('p.openshared', h('button.link', { type: 'button', onclick: openShared }, 'Open a shared vehicle'));
