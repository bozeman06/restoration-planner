// Screens and interaction.
'use strict';
const $ = s => document.querySelector(s);

// h('button.primary', {onclick}, 'Text') builds elements; text is never parsed as HTML.
function h(sel, attrs, ...kids) {
  if (attrs == null || typeof attrs !== 'object' || attrs.nodeType || Array.isArray(attrs)) { kids.unshift(attrs); attrs = {}; }
  const [tag, ...cls] = sel.split('.'), e = document.createElement(tag || 'div');
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (tag === 'form' && k === 'onsubmit') { onSubmit(e, v); continue; }
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter(k => k != null && k !== false));
  return e;
}
// File previews often block form submission without any message, so forms here never use it:
// the submit button and the Enter key call the handler directly.
function onSubmit(form, fn) {
  const run = e => {
    e.preventDefault();
    const b = form.querySelector('button[type=submit]');
    if (b.disabled || (!form.noValidate && !form.reportValidity())) return;
    fn(e);
  };
  form.addEventListener('click', e => { if (e.target.closest('button[type=submit]')) run(e); });
  form.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.target.matches('input:not([type=radio])')) run(e); });
  form.addEventListener('submit', e => e.preventDefault());
}
const embedded = (() => { try { return window.top !== window; } catch { return true; } })();
const previewNote = () => embedded && h('p.previewnote', { role: 'note' }, 'This is a preview. Data entered here may not be kept, and saving files may be blocked. Download the file and open it in Edge or Chrome to use the app.');
const ICONS = {
  vehicle: 'M3 13l2-6a2 2 0 0 1 2-1.4h7.5a2 2 0 0 1 1.6.8L19 11l1.6.6a1.5 1.5 0 0 1 .9 1.4V16h-2.6M15.1 16H8.9M5.1 16H3v-3h18M5.1 16.5a1.9 1.9 0 1 0 3.8 0 1.9 1.9 0 0 0-3.8 0M15.1 16.5a1.9 1.9 0 1 0 3.8 0 1.9 1.9 0 0 0-3.8 0M11.5 5.6V13',
  parts: 'M14.7 6.3a4 4 0 0 0-5.2 5.2L3.6 17.4a2.1 2.1 0 0 0 3 3l5.9-5.9a4 4 0 0 0 5.2-5.2l-2.5 2.5-2.5-.6-.6-2.5z',
  reports: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 15.5h6M9 8.5h2',
  owners: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.4a3.5 3.5 0 0 1 0 6.3M18 14.6c2.1.8 3.5 2.7 3.5 5.4',
  videos: 'M3.5 5.5h17v13h-17zM10 9.2v5.6l4.8-2.8z',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4M9 14.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  inventory: 'M5 5.2h14V20H5zM9 3.5h6v3.4H9zM8 11.2l1.1 1.1 1.9-2.1M13.2 11.4H16M8 15.8l1.1 1.1 1.9-2.1M13.2 16H16',
  image: 'M3.5 5h17v14h-17zM8.5 11a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4M4 17.5l5-4.5 3.5 3 3-2.5 5 4',
  v_car: 'M5 16.5H2.8v-3.2l3-.9 2.4-3.5a2 2 0 0 1 1.7-.9h4a2 2 0 0 1 1.5.7l3 3.6 2.8.8v3.4H19M9 16.5h6M5.8 12.4h12.6M12 8v4.4M5 16.5a2 2 0 1 0 4 0 2 2 0 0 0-4 0M15 16.5a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
  v_pickup: 'M5 16.5H2.5v-3.6l2.6-.9 2-4.2h5.4V12h9v4.5H19M9 16.5h6M5.1 12h7.4M5 16.5a2 2 0 1 0 4 0 2 2 0 0 0-4 0M15 16.5a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
  v_suv: 'M5 16.5H2.5v-3.9l2.4-.9 2.2-4.4h13.4v9.2H19M9 16.5h6M4.9 11.7h15.6M12 7.3v4.4M16.5 7.3v4.4M5 16.5a2 2 0 1 0 4 0 2 2 0 0 0-4 0M15 16.5a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
  v_van: 'M5 16.5H2.5v-4.3l3-6.2h16v10.5H19M9 16.5h6M10.5 6v5.5H2.9M5 16.5a2 2 0 1 0 4 0 2 2 0 0 0-4 0M15 16.5a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
  v_convertible: 'M5 16.5H2.5v-2.8l5.3-1.3L10 8.8M7.8 12.4h9l.9-1.7 1.3 1.7 2.5.6v3.5H19M9 16.5h6M5 16.5a2 2 0 1 0 4 0 2 2 0 0 0-4 0M15 16.5a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
  v_motorcycle: 'M2.5 16a3 3 0 1 0 6 0 3 3 0 0 0-6 0M15.5 16a3 3 0 1 0 6 0 3 3 0 0 0-6 0M5.5 16l3.6-5.2h5.4M7 7.5h2.6l2.9 8.5h-2.8M12.5 16l3.2-5.2h4M18.5 16l-2.8-5.2',
  v_bigrig: 'M4.5 17H2.5v-4.2l2-.8 1.2-4.5h3.8V17H8.5M9.5 14.5h12V17H20.5M12.5 17h4M11.5 14.5V5h10v9.5M4.5 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0M12.5 17a2 2 0 0 0 4 0M16.5 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0M9.5 11.8H4.6',
  v_tractor: 'M3.5 17.3a2 2 0 1 0 4 0 2 2 0 0 0-4 0M12 15a4.3 4.3 0 1 0 8.6 0 4.3 4.3 0 0 0-8.6 0M7.5 17.3h5M4.2 15.3v-4h7.3V5h6.3l.8 5.8M11.5 11.3l1.7 1M7 11.3V7.5M16.3 15h.01',
  shops: 'M4 10.5V20h16v-9.5M3 7l1.8-3.5h14.4L21 7a2.6 2.6 0 0 1-4.5 1.6A2.9 2.9 0 0 1 12 8.7a2.9 2.9 0 0 1-4.5-.1A2.6 2.6 0 0 1 3 7M9.5 20v-5.5h5V20',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  s_wrench: 'M14.7 6.3a4 4 0 0 0-5.2 5.2L3.6 17.4a2.1 2.1 0 0 0 3 3l5.9-5.9a4 4 0 0 0 5.2-5.2l-2.5 2.5-2.5-.6-.6-2.5z',
  s_tire: 'M3.5 12a8.5 8.5 0 1 0 17 0 8.5 8.5 0 0 0-17 0M7.5 12a4.5 4.5 0 1 0 9 0 4.5 4.5 0 0 0-9 0M12 7.5v3M16.3 10.6l-2.9 1M14.6 15.6l-1.7-2.4M9.4 15.6l1.7-2.4M7.7 10.6l2.9 1',
  s_gear: 'M8.8 12a3.2 3.2 0 1 0 6.4 0 3.2 3.2 0 0 0-6.4 0M10.6 3.5h2.8l.5 2.4 1.9.8 2.1-1.4 2 2-1.4 2.1.8 1.9 2.4.5v2.8l-2.4.5-.8 1.9 1.4 2.1-2 2-2.1-1.4-1.9.8-.5 2.4h-2.8l-.5-2.4-1.9-.8-2.1 1.4-2-2 1.4-2.1-.8-1.9-2.4-.5v-2.8l2.4-.5.8-1.9-1.4-2.1 2-2 2.1 1.4 1.9-.8z',
  s_engine: 'M6.5 9h3V7h5v2h2l2 2.5V11h2.5v6H18.500v-1.500L16.500 18h-7l-2-2h-1zM3.500 10v5M3.500 12.500h3M9.500 4.800h5M12 4.800V7',
  s_brake: 'M4 12a8 8 0 1 0 16 0 8 8 0 0 0-16 0M9.500 12a2.500 2.500 0 1 0 5 0 2.500 2.500 0 0 0-5 0M12 6.500h.01M17.200 10.300h.01M15.200 16.500h.01M8.800 16.500h.01M6.800 10.300h.01',
  s_bolt: 'M13 3L5.500 13.500H11L10 21l7.500-10.500H12z',
  s_paint: 'M4 4.500h12v5H4zM16 7h3.500v5H11v2.500M9.500 14.500h3v6h-3z',
  s_body: 'M3.500 13l2-5.500h8L17 12l3.500 1v4h-17zM10 7.500V12M3.500 12.500H17M7 15h2',
  s_glass: 'M6.500 6h11l3 11.500h-17zM10.500 9.500L8 14M14 9.500l-1.500 3',
  s_oil: 'M12 3.500c3.500 4.300 5.500 7.200 5.500 10a5.500 5.500 0 0 1-11 0c0-2.800 2-5.700 5.500-10M9.500 14a2.500 2.500 0 0 0 2.500 2.500',
  s_tow: 'M4.500 17H2.500v-4l1.800-.5L6 8.500h4V17H8.500M10 14.500h11.500V17H20.500M12.500 17h4M11 14.500L19 5.500v3.500a1.200 1.200 0 1 1-1.200 1.200M4.500 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0M16.500 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
  link: 'M9 15l6-6M8 11l-2.2 2.2a3.5 3.5 0 0 0 5 5L13 16M11 8l2.2-2.2a3.5 3.5 0 0 1 5 5L16 13'
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'icon'); s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', ICONS[name]); s.append(p); return s;
}

const UI = { tab: 'vehicle', search: '', status: 'All', sort: 'category', report: 'parts', scope: 'one', vsearch: '', isearch: '', ssearch: '', service: '', linked: null, linkState: '', draft: null, fails: 0, last: Date.now() };
const TABS = [['vehicle', 'Vehicle'], ['parts', 'Parts'], ['inventory', 'Inventory'], ['reports', 'Reports'], ['owners', 'Owners'], ['videos', 'Videos'], ['shops', 'Mechanics'], ['settings', 'Settings']];
// Phones show these in the bottom bar and keep the rest under More.
const MAIN_TABS = new Set(['vehicle', 'parts', 'inventory', 'shops']);
const STATUSES = ['Needed', 'Ordered', 'Received', 'Installed'];
const newId = () => crypto.randomUUID();
const byName = (a, b) => vehicleName(a).localeCompare(vehicleName(b));
const vehicles = () => Vault.list('vehicle').sort(byName);
function current() { const l = vehicles(); return l.find(v => v.id === Vault.prefs.vehicle) || l[0] || null; }

// ---- Theme (kept outside the vault so the lock screen can use it) ----
function applyTheme() {
  let t = 'system'; try { t = localStorage.getItem('theme') || 'system'; } catch {}
  if (t === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  $('meta[name=theme-color]').content = dark ? '#101615' : '#123f35';
  return t;
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

// ---- Messages ----
let toastTimer;
function toast(msg, action, fn) {
  clearTimeout(toastTimer);
  const t = $('#toast');
  t.replaceChildren(h('span', msg), action ? h('button', { type: 'button', onclick: () => { t.className = ''; fn(); } }, action) : '');
  t.className = 'show';
  // Re-opening as a popover puts the message above any open form, so a failed save is never hidden.
  if (t.showPopover) { if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); }
  toastTimer = setTimeout(() => { t.className = ''; }, action ? 8000 : 4500);
}
async function commit(p, ok) {
  try { await p; if (ok) toast(ok); linkedSoon(); return true; }
  catch (e) { console.error(e); toast('Could not save on this device. Storage may be full or blocked.'); return false; }
}

// ---- Dialogs ----
function openDialog(build, { onCancel } = {}) {
  const d = h('dialog');
  const close = () => { d.close(); d.remove(); };
  d.addEventListener('cancel', e => { e.preventDefault(); onCancel ? onCancel(close) : close(); });
  d.append(...[build(close)].flat());
  document.body.append(d); d.showModal();
  return { d, close };
}
function ask({ title, text, yes, danger, typed }) {
  return new Promise(res => {
    const finish = (close, v) => { close(); res(v); };
    openDialog(close => {
      const input = typed && h('input', { autocomplete: 'off', autocapitalize: 'characters', 'aria-label': `Type ${typed} to confirm` });
      return h('form.box.small', { onsubmit: e => { e.preventDefault(); if (input && input.value.trim().toUpperCase() !== typed) { input.focus(); return; } finish(close, true); } },
        h('h2', title), h('p', text), typed && h('label.field', h('span', `Type ${typed} to confirm`), input),
        h('div.actions', h('button.plain', { type: 'button', onclick: () => finish(close, false) }, 'Cancel'),
          h('button' + (danger ? '.danger' : '.primary'), { type: 'submit' }, yes)));
    }, { onCancel: c => finish(c, false) });
  });
}
// Ask for a secret. `check` returns an error string, or nothing when it is accepted.
function askSecret({ title, text, label, confirm, yes, numeric, check }) {
  return new Promise(res => {
    openDialog(close => {
      const mk = () => h('input', { type: 'password', autocomplete: 'off', inputmode: numeric ? 'numeric' : null, required: true });
      const a = mk(), b = confirm && mk(), err = h('p.error', { role: 'alert' }), go = h('button.primary', { type: 'submit' }, yes);
      return h('form.box.small', { onsubmit: async e => {
        e.preventDefault(); err.textContent = '';
        if (b && a.value !== b.value) { err.textContent = 'The two entries do not match.'; return; }
        go.disabled = true;
        const bad = check && await check(a.value);
        go.disabled = false;
        if (bad) { err.textContent = bad; a.select(); return; }
        close(); res(a.value);
      } }, h('h2', title), text && h('p', text), h('label.field', h('span', label), a), b && h('label.field', h('span', 'Enter it again'), b), err,
        h('div.actions', h('button.plain', { type: 'button', onclick: () => { close(); res(null); } }, 'Cancel'), go));
    }, { onCancel: c => { c(); res(null); } });
  });
}

// ---- Record forms ----
const RENTAL_STATUSES = ['Planned', 'Reserved', 'Picked up', 'Returned'];
const SERVICES = ['Full service', 'Tire services', 'Transmission', 'Engine', 'Brakes', 'Electrical', 'Alignment', 'Exhaust', 'Body work', 'Paint', 'Glass', 'Upholstery', 'Machine shop', 'Diesel', 'Towing', 'Flatbed', 'Roadside help', '24-hour service'];
const splitList = s => [...new Set((s || '').split(',').map(x => x.trim()).filter(Boolean))];
const F = (k, label, o = {}) => ({ k, label, ...o });
const FORMS = {
  vehicle: { noun: 'vehicle', groups: [
    ['Vehicle', [F('year', 'Year', { mode: 'numeric', ph: '1972' }), F('make', 'Make', { list: ['AMC', 'Buick', 'Cadillac', 'Chevrolet', 'Chrysler', 'Datsun', 'Dodge', 'Ford', 'GMC', 'Honda', 'International', 'Jeep', 'Lincoln', 'Mercury', 'Nissan', 'Oldsmobile', 'Plymouth', 'Pontiac', 'Toyota', 'Volkswagen'] }),
      F('model', 'Model', { ph: 'C10' }), F('submodel', 'Sub-model', { ph: 'Cheyenne' }), F('trim', 'Trim package', { ph: 'Super' }), F('nickname', 'Nickname (optional)', { ph: 'Shown in the menu' })]],
    ['Registration', [F('vin', 'VIN', { caps: true, hint: 'vin' }), F('plate', 'License plate', { caps: true }), F('plateState', 'Plate state or region')]],
    ['Build', [F('body', 'Body style', { list: ['Pickup', 'Coupe', 'Sedan', 'Convertible', 'Hardtop', 'Wagon', 'SUV', 'Van', 'Hatchback', 'Roadster'] }), F('cab', 'Cab size', { list: ['Regular cab', 'Extended cab', 'Quad cab', 'Crew cab', 'Mega cab', 'Not a truck'] }), F('bed', 'Bed length', { list: ['Short bed', 'Standard bed', 'Long bed'] }),
      F('engine', 'Engine type', { ph: '350 V8' }), F('transmission', 'Transmission', { list: ['Manual, 3-speed', 'Manual, 4-speed', 'Manual, 5-speed', 'Manual, 6-speed', 'Automatic'] }), F('drivetrain', 'Drivetrain', { list: ['RWD', 'FWD', 'AWD', '4x4'] }), F('fuel', 'Fuel', { list: ['Gasoline', 'Diesel', 'Electric', 'Hybrid', 'Propane'] }), F('odometer', 'Odometer'),
      F('color', 'Exterior color'), F('paintCode', 'Paint code'), F('interior', 'Interior color')]],
    ['Project', [F('status', 'Project status', { select: ['', 'Planning', 'In progress', 'On hold', 'Finished'] }), F('bought', 'Purchased on', { date: true }), F('cost', 'Purchase price', { money: true }), F('budget', 'Parts budget', { money: true }), F('notes', 'Notes', { area: true })]]] },
  part: { noun: 'part', again: true, groups: [[null, [F('name', 'Part name', { req: true, wide: true }), F('qty', 'Quantity', { num: true }), F('price', 'Price each', { money: true }),
    F('source', 'Source', { list: 'source', ph: 'Store or seller' }), F('status', 'Status', { select: STATUSES }),
    F('category', 'Category', { list: ['Engine', 'Transmission', 'Drivetrain', 'Suspension', 'Brakes', 'Steering', 'Cooling', 'Fuel system', 'Exhaust', 'Electrical', 'Body', 'Paint', 'Glass', 'Interior', 'Wheels and tires', 'Hardware', 'Fluids'] }), F('number', 'Part number'),
    F('url', 'Web link', { url: true, wide: true, ph: 'https://' }), F('notes', 'Notes', { area: true })]]] },
  owner: { noun: 'owner', groups: [[null, [F('name', 'Name', { req: true, wide: true }), F('address', 'Address', { area: true, rows: 2 }), F('phone', 'Phone', { mode: 'tel' }), F('email', 'Email', { mode: 'email' }),
    F('from', 'Date they purchased it', { date: true }), F('to', 'Date they sold it', { date: true }), F('notes', 'Notes', { area: true })]]] },
  rental: { noun: 'tool rental', again: true, groups: [
    ['Tool', [F('name', 'Tool', { req: true, wide: true, ph: 'Engine hoist' }), F('pickup', 'Pickup date', { date: true }), F('due', 'Return date', { date: true }), F('cost', 'Total rental cost', { money: true }), F('deposit', 'Refundable deposit', { money: true, note: 'Shown, but not added to totals' }), F('status', 'Status', { select: RENTAL_STATUSES })]],
    ['Rental company', [F('company', 'Company name', { list: 'company', wide: true, note: 'Pick one you used before to fill in its details' }), F('contact', 'Contact person'), F('phone', 'Phone', { mode: 'tel' }), F('email', 'Email', { mode: 'email' }), F('url', 'Website', { url: true, ph: 'https://' }), F('address', 'Address', { area: true, rows: 2 }), F('notes', 'Notes', { area: true })]]] },
  shop: { noun: 'contact', groups: [[null, [F('name', 'Business name', { req: true, wide: true }), F('kind', 'Type', { select: ['Mechanic', 'Towing company'] }), F('contact', 'Contact person'),
    F('services', 'Services', { wide: true, chips: SERVICES, ph: 'Tap below, or type your own with commas' }), F('phone', 'Phone', { mode: 'tel' }), F('email', 'Email', { mode: 'email' }), F('hours', 'Hours', { ph: 'Mon to Fri, 8 to 5' }), F('url', 'Website', { url: true, ph: 'https://' }), F('address', 'Address', { area: true, rows: 2 }), F('notes', 'Notes', { area: true })]]] },
  inventory: { noun: 'item', again: true, groups: [[null, [F('name', 'Part or equipment', { req: true, wide: true, ph: 'CD receiver' }), F('category', 'Category', { list: 'invcat' }), F('brand', 'Brand'), F('model', 'Model number'), F('serial', 'Serial number'),
    F('location', 'Location on vehicle', { ph: 'Dash' }), F('installed', 'Installed on', { date: true }), F('installer', 'Installed by'), F('warranty', 'Warranty until', { date: true }), F('source', 'Source', { list: 'source' }), F('url', 'Web link', { url: true, wide: true, ph: 'https://' }), F('notes', 'Notes', { area: true })]]] },
  video: { noun: 'video', again: true, groups: [[null, [F('url', 'Video link', { url: true, req: true, wide: true, ph: 'Paste the address here' }), F('title', 'Title', { req: true, wide: true, ph: 'Rebuilding a TH350, part 1' }),
    F('topic', 'Topic', { list: 'topic', wide: true, ph: 'Videos are grouped by topic' }), F('notes', 'Notes', { area: true, ph: 'Such as the time where the useful bit starts' })]]] }
};

function parseMoney(s) {
  s = s.replace(/[^\d.,-]/g, '');
  if (!s) return null;
  if (!s.includes('.') && /,\d{1,2}$/.test(s)) s = s.replace(/,(\d{1,2})$/, '.$1');
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 && n < 1e10 ? Math.round(n * 100) : NaN;
}
function parseUrl(s) {
  s = s.trim(); if (!s) return '';
  try { const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(s) && !/^[^/:]+\.[^/:]+:\d/.test(s) ? s : 'https://' + s);
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : null; } catch { return null; }
}
const safeUrl = s => { const u = parseUrl(s || ''); return u || null; };
function vinHint(v) {
  v = v.trim().toUpperCase();
  if (!v) return '';
  if (v.length !== 17) return `${v.length} characters. Vehicles from 1981 on have 17; older ones vary.`;
  if (/[IOQ]/.test(v)) return 'A 17-character VIN never contains I, O or Q. Check for 1 or 0.';
  const map = '0123456789.ABCDEFGH..JKLMN.P.R..STUVWXYZ', w = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
  const sum = [...v].reduce((t, c, i) => t + (map.indexOf(c) % 10) * w[i], 0) % 11;
  return v[8] === (sum === 10 ? 'X' : String(sum)) ? '17 characters, and the check digit matches.' : 'The check digit does not match. Fine for some imports; otherwise re-check it.';
}

function openForm(type, rec, draft, preset) {
  const def = FORMS[type], isNew = !rec, inputs = {}, errs = {};
  const base = rec || { id: newId(), t: type, ...(type === 'vehicle' || type === 'shop' ? {} : { vehicleId: draft?.vehicleId || current().id }), ...(type === 'part' ? { qty: 1, status: 'Needed', created: Date.now() } : type === 'rental' ? { status: 'Planned', created: Date.now() } : type === 'shop' ? { kind: 'Mechanic', created: Date.now() } : type === 'video' || type === 'inventory' ? { created: Date.now() } : {}), ...preset };
  const show = (f, r) => f.money ? (r[f.k] == null ? '' : (r[f.k] / 100).toFixed(2)) : r[f.k] == null ? '' : String(r[f.k]);
  const read = () => Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value]));
  const field = f => {
    const id = 'f-' + f.k; let i;
    const common = { id, 'aria-describedby': id + '-e', placeholder: f.ph };
    if (f.area) i = h('textarea', { ...common, rows: f.rows || 3 });
    else if (f.select) i = h('select', common, f.select.map(o => h('option', { value: o }, o || 'Not set')));
    else i = h('input', { ...common, type: f.date ? 'date' : 'text', autocomplete: 'off', inputmode: f.money || f.num ? 'decimal' : f.url ? 'url' : f.mode,
      autocapitalize: f.caps ? 'characters' : f.url || f.mode ? 'none' : 'sentences', spellcheck: f.caps || f.url ? 'false' : null, list: f.list ? id + '-l' : null });
    i.value = draft ? draft.values[f.k] ?? '' : show(f, base);
    inputs[f.k] = i;
    const err = errs[f.k] = h('small.error', { id: id + '-e' });
    const hint = f.hint === 'vin' && h('small.hint', vinHint(i.value));
    if (hint) i.addEventListener('input', () => { hint.textContent = vinHint(i.value); });
    const used = (t, k) => Vault.list(t).map(r => r[k]).filter(Boolean);
    const opts = f.list === 'source' ? [...new Set(used('part', 'source'))].sort() : f.list === 'company' ? [...new Set(used('rental', 'company'))].sort() : f.list === 'invcat' ? [...new Set(['Audio and electronics', 'Lighting', 'Safety equipment', 'Towing and recovery', 'Accessories', 'Engine', 'Transmission', 'Brakes', 'Suspension', 'Electrical', 'Interior', 'Body', 'Wheels and tires', ...used('inventory', 'category')])] : f.list === 'topic' ? [...new Set([...used('video', 'topic'), ...used('part', 'category')])].sort() : f.list;
    if (f.k === 'company') i.addEventListener('change', () => {
      const last = Vault.list('rental').filter(r => r.company === i.value.trim() && r.id !== base.id).sort((a, b) => b.u - a.u)[0];
      if (last) for (const k of ['contact', 'phone', 'email', 'url', 'address']) if (!inputs[k].value) inputs[k].value = last[k] || '';
    });
    let chips = null;
    if (f.chips) {
      const paint = () => { const on = new Set(splitList(i.value).map(x => x.toLowerCase())); for (const b of chips.children) b.setAttribute('aria-pressed', String(on.has(b.textContent.toLowerCase()))); };
      chips = h('div.chips', { role: 'group', 'aria-label': `Common ${f.label.toLowerCase()}` }, f.chips.map(c => h('button', { type: 'button', onclick: () => {
        const l = splitList(i.value), at = l.findIndex(x => x.toLowerCase() === c.toLowerCase()); at < 0 ? l.push(c) : l.splice(at, 1); i.value = l.join(', '); paint(); } }, c)));
      i.addEventListener('input', paint); paint();
    }
    return h('div.field' + (f.wide || f.area ? '.wide' : ''), h('label', { for: id }, f.label), i, chips, f.note && h('small.hint', f.note), opts && h('datalist', { id: id + '-l' }, opts.map(o => h('option', { value: o }))), hint, err);
  };
  const start = () => JSON.stringify(Object.fromEntries(def.groups.flatMap(g => g[1]).map(f => [f.k, show(f, base)])));
  const save = async (close, again) => {
    const out = { ...base }; let bad = null;
    for (const f of def.groups.flatMap(g => g[1])) {
      const raw = inputs[f.k].value.trim(); let msg = '', val = raw;
      if (f.req && !raw) msg = `Enter a ${f.label.toLowerCase()}.`;
      if (f.money) { val = parseMoney(raw); if (Number.isNaN(val) || (raw && val == null)) msg = 'Enter an amount, such as 49.95.'; }
      if (f.num) { val = raw ? Number(raw.replace(',', '.')) : 1; if (!(val >= 0 && val < 1e6)) msg = 'Enter a number, such as 2.'; }
      if (f.url) { val = parseUrl(raw); if (val === null) msg = 'Enter a web address, such as https://example.com/part.'; }
      if (f.caps) val = raw.toUpperCase();
      if (f.chips) val = splitList(raw).join(', ');
      errs[f.k].textContent = msg; inputs[f.k].toggleAttribute('aria-invalid', !!msg);
      if (msg) bad ||= inputs[f.k];
      out[f.k] = val === null || val === '' ? undefined : val;
    }
    if (type === 'owner' && !bad && out.from && out.to && out.to < out.from) { errs.to.textContent = 'This is before the date they purchased it.'; bad = inputs.to; }
    if (type === 'rental' && !bad && out.pickup && out.due && out.due < out.pickup) { errs.due.textContent = 'This is before the pickup date.'; bad = inputs.due; }
    if (type === 'vehicle' && !bad && !['make', 'model', 'nickname', 'vin', 'plate'].some(k => out[k])) { errs.make.textContent = 'Enter at least a make, model or nickname.'; bad = inputs.make; }
    if (bad) { bad.focus(); return; }
    if (type === 'vehicle' && isNew) Vault.prefs.vehicle = out.id;
    if (!await commit(Vault.put(out), again ? `${def.noun[0].toUpperCase() + def.noun.slice(1)} added. Enter the next one.` : isNew ? `${def.noun[0].toUpperCase() + def.noun.slice(1)} added` : 'Changes saved')) return;
    UI.form = null; close(); render();
    if (again) openForm(type, null, null, preset);
  };
  const cancel = async close => {
    if (JSON.stringify(read()) !== start() && !await ask({ title: 'Discard your changes?', text: 'What you typed in this form will be lost.', yes: 'Discard', danger: true })) return;
    UI.form = null; close();
  };
  const { d } = openDialog(close => h('form.box', { novalidate: true, onsubmit: e => { e.preventDefault(); save(close); } },
    h('header', h('h2', isNew ? `Add ${/^[aeio]/.test(def.noun) ? 'an ' + def.noun : 'a ' + def.noun}` : `Edit ${def.noun}`)),
    h('div.scroll', def.groups.map(([title, fields]) => h('fieldset', title && h('legend', title), h('div.fields', fields.map(field))))),
    h('div.actions',
      !isNew && h('button.plain.dangertext.left', { type: 'button', onclick: () => { UI.form = null; close(); removeRecord(rec); } }, 'Delete'),
      h('button.plain', { type: 'button', onclick: () => cancel(close) }, 'Cancel'),
      isNew && def.again && h('button.plain', { type: 'button', onclick: () => save(close, true) }, 'Save, add next'),
      h('button.primary', { type: 'submit' }, 'Save'))), { onCancel: cancel });
  UI.form = { snapshot: () => JSON.stringify(read()) === start() ? null : { type, id: rec ? rec.id : null, vehicleId: base.vehicleId, values: read() } };
  if (isNew) d.querySelector('input').focus();
}

async function removeRecord(rec) {
  let ids = [rec.id], label = `${rec.caption || rec.name || rec.title || 'Item'} deleted`;
  if (rec.t === 'vehicle') {
    const kids = [...Vault.list('part', rec.id), ...Vault.list('owner', rec.id), ...Vault.list('video', rec.id), ...Vault.list('inventory', rec.id), ...Vault.list('rental', rec.id), ...Vault.list('file', rec.id)];
    if (!await ask({ title: `Delete ${vehicleName(rec)}?`, text: `This also deletes everything saved under it: ${Vault.list('part', rec.id).length} parts, ${Vault.list('rental', rec.id).length} tool rentals, ${Vault.list('inventory', rec.id).length} inventory items, ${Vault.list('owner', rec.id).length} owner records, ${Vault.list('video', rec.id).length} video links and ${Vault.list('file', rec.id).length} uploaded files.`, yes: 'Delete vehicle', danger: true })) return;
    ids = ids.concat(kids.map(k => k.id)); label = `${vehicleName(rec)} deleted`;
  }
  const { gone, done } = Vault.remove(ids);
  render();
  if (await commit(done)) toast(label, 'Undo', async () => { if (Vault.isOpen && await commit(Vault.restore(gone))) render(); });
}

// ---- Pages ----
function pageHead(title, ...actions) { return h('div.pagehead', h('h1', title), h('div.row', actions)); }
function emptyState(title, text, btn, fn) { return h('div.empty', h('h2', title), h('p', text), btn && h('button.primary', { type: 'button', onclick: fn }, btn)); }
function noVehicle() { return emptyState('Add your first vehicle', 'Parts, owners and reports are all kept under a vehicle, so start there. You can add as many as you like.', 'Add a vehicle', () => openForm('vehicle')); }
const linkTo = (url, ...kids) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, kids);
const rich = text => findLinks(text || '').map(p => p.url ? linkTo(p.url, p.text) : p.text);
async function copy(text, what) { try { await navigator.clipboard.writeText(text); toast(`${what} copied`); } catch { toast(`Could not copy. The ${what} is ${text}`); } }

const PAGES = {
  vehicle() {
    const v = current(); if (!v) return noVehicle();
    const t = totals(Vault.list('part', v.id)), rent = withRentals() ? rentalTotal(Vault.list('rental', v.id)) : 0, est = t.all + rent, line = vehicleLine(v);
    const tag = (label, val, extra, cls) => h('div.tag' + cls, h('span.taglabel', label), val ? h('strong', val) : h('em', 'Not entered'), extra && h('span.tagextra', extra),
      val && h('button.copy', { type: 'button', 'aria-label': `Copy ${label}`, onclick: () => copy(val, label) }, 'Copy'));
    const specs = VEHICLE_LABELS.map(([k, l]) => [l, vehicleValue(v, k)]);
    const missing = specs.filter(s => !s[1]).length;
    const all = vehicles();
    return [all.length > 1 && h('ul.garage', { 'aria-label': 'Your vehicles' }, all.map(x => h('li', h('button', { type: 'button', 'aria-current': x.id === v.id ? 'true' : null, onclick: () => pickVehicle(x.id) }, vehicleIcon(x), h('span', vehicleName(x)))))),
      h('div.pagehead', h('button.iconbtn', { type: 'button', 'aria-label': 'Change vehicle icon', onclick: () => chooseIcon(v) }, vehicleIcon(v, '.big'), h('span', 'Change')), h('h1', vehicleName(v)), h('button.primary', { type: 'button', onclick: () => openForm('vehicle', v) }, 'Edit')),
      line && line !== vehicleName(v) && h('p.sub', line),
      h('div.tags', tag('VIN', v.vin, null, '.vin'), tag('License plate', v.plate, v.plateState, '.plate')),
      h('dl.specs', specs.filter(s => s[1]).map(([l, x]) => h('div', h('dt', l), h('dd', x)))),
      missing > 0 && h('p.hint', `${missing} ${missing === 1 ? 'detail is' : 'details are'} still blank. `, h('button.link', { type: 'button', onclick: () => openForm('vehicle', v) }, 'Fill them in')),
      mediaSection(v),
      v.notes && h('section', h('h2', 'Notes'), h('p.notes', rich(v.notes))),
      h('section', h('h2', 'Cost so far'), h('p.costline', h('strong', money(est)), ' estimated', rent > 0 && ` (${money(rent)} of it tool rentals)`, ', ', money(t.bought), ' of parts bought',
        v.budget != null && (v.budget >= est ? `, ${money(v.budget - est)} left in budget` : `, ${money(est - v.budget)} over budget`), '. ',
        h('button.link', { type: 'button', onclick: () => go('parts') }, 'Open parts list')))];
  },

  parts() {
    const v = current(); if (!v) return noVehicle();
    const rentals = Vault.list('rental', v.id), rentCost = rentalTotal(rentals);
    const all = Vault.list('part', v.id), listBox = h('div'), sumBox = h('div.totalbar');
    const add = () => openForm('part');
    const draw = () => {
      const q = UI.search.trim().toLowerCase();
      const list = all.filter(p => (UI.status === 'All' || (p.status || 'Needed') === UI.status) &&
        (!q || [p.name, p.number, p.category, p.source, p.notes].some(s => s && s.toLowerCase().includes(q))));
      const cmp = { category: (a, b) => (a.category || '~').localeCompare(b.category || '~') || a.name.localeCompare(b.name), name: (a, b) => a.name.localeCompare(b.name),
        cost: (a, b) => lineTotal(b) - lineTotal(a), newest: (a, b) => (b.created || 0) - (a.created || 0) }[UI.sort];
      list.sort(cmp);
      listBox.replaceChildren(!all.length ? emptyState('No parts yet', `List what ${vehicleName(v)} needs. The total adds up as you go.`, 'Add a part', add) : list.length ? h('ul.parts', list.map(p => {
        const url = safeUrl(p.url), st = p.status || 'Needed';
        return h('li', h('div.pname', h('button.name', { type: 'button', onclick: () => openForm('part', p) }, p.name), h('span.meta', [p.category, p.number && `No. ${p.number}`].filter(Boolean).join(' · '))),
          h('div.psource', p.source && h('span', rich(p.source)), url && linkTo(url, icon('link'), p.source ? 'Open link' : new URL(url).hostname.replace(/^www\./, ''))),
          h('select.status', { 'data-s': st, 'aria-label': `Status of ${p.name}`, value: null, onchange: async e => { if (await commit(Vault.put({ ...p, status: e.target.value }))) render(); } }, STATUSES.map(s => h('option', { value: s, selected: s === st }, s))),
          h('div.pcost', h('strong', money(lineTotal(p))), h('span.meta', `${p.qty ?? 1} × ${money(p.price)}`)),
          p.notes && h('p.pnotes', rich(p.notes)));
      })) : h('p.hint', 'No parts match. ', h('button.link', { type: 'button', onclick: () => { UI.search = ''; UI.status = 'All'; render(); } }, 'Show all parts')));
      const t = totals(list), some = list.length !== all.length, inc = withRentals() && rentals.length > 0;
      sumBox.hidden = !all.length && !rentals.length;
      sumBox.replaceChildren(h('div.grand', h('span', (some ? `Total for ${list.length} of ${all.length} parts` : inc || !rentals.length ? 'Estimated total' : 'Estimated total, without rentals') + (some && inc ? ' plus rentals' : '')), h('strong', money(t.all + (inc ? rentCost : 0)))),
        h('div', h('span', 'Bought'), h('strong', money(t.bought))), h('div', h('span', 'Still to buy'), h('strong', money(t.left))), inc ? h('div', h('span', 'Tool rentals'), h('strong', money(rentCost))) : '');
    };
    draw();
    return [pageHead('Parts', all.length > 0 && h('button.primary', { type: 'button', onclick: add }, 'Add a part')),
      all.length > 0 && h('div.filters', h('input', { type: 'search', placeholder: 'Search parts', 'aria-label': 'Search parts', value: UI.search, oninput: e => { UI.search = e.target.value; draw(); } }),
        h('select', { 'aria-label': 'Filter by status', onchange: e => { UI.status = e.target.value; draw(); } }, ['All', ...STATUSES].map(s => h('option', { value: s, selected: s === UI.status }, s === 'All' ? 'All statuses' : s))),
        h('select', { 'aria-label': 'Sort by', onchange: e => { UI.sort = e.target.value; draw(); } }, [['category', 'By category'], ['name', 'By name'], ['cost', 'Highest cost'], ['newest', 'Newest first']].map(([k, l]) => h('option', { value: k, selected: k === UI.sort }, l)))),
      listBox, rentalSection(v, rentals, draw), sumBox];
  },

  reports() {
    const v = current(); if (!v) return noVehicle();
    const all = vehicles(), rep = buildReport(UI.report, UI.scope === 'all' && all.length > 1 ? all : [v]);
    const pick = (name, val, title, text) => h('label.pick', h('input', { type: 'radio', name, value: val, checked: UI[name] === val, onchange: () => { UI[name] = val; render(); $(`input[name=${name}][value=${val}]`)?.focus(); } }), h('span', h('strong', title), text && h('small', text)));
    const canShare = !!navigator.canShare?.({ files: [new File(['a'], 'a.csv', { type: 'text/csv' })] });
    return [pageHead('Reports'), h('div.reportgrid',
      h('div', h('fieldset.picks', h('legend', 'Choose a report'), Object.entries(REPORTS).map(([k, [t, d]]) => pick('report', k, t, d))),
        all.length > 1 && h('fieldset.picks', h('legend', 'Vehicles to include'), pick('scope', 'one', vehicleName(v)), pick('scope', 'all', 'All vehicles'))),
      h('div', h('div.exports', h('button.primary', { type: 'button', onclick: () => exportReport(rep, 'pdf', 'save') }, 'Save PDF'), h('button.primary', { type: 'button', onclick: () => exportReport(rep, 'csv', 'save') }, 'Save CSV'),
        h('button.plain', { type: 'button', onclick: () => exportReport(rep, 'pdf', 'send') }, 'Email PDF'), h('button.plain', { type: 'button', onclick: () => exportReport(rep, 'csv', 'send') }, 'Email CSV')),
        h('p.hint', canShare ? 'Email opens your share menu with the file attached. ' : 'Email saves the file and opens a new message for you to attach it to. ', 'Exported files are not encrypted, so anyone who gets one can read it.'),
        h('div.preview', h('h2', rep.title), rep.subject && h('p.sub', rep.subject), rep.sections.map(s => [rep.sections.length > 1 && h('h3', s.heading),
          s.rows.length ? h('div.tablewrap', { tabindex: 0, role: 'region', 'aria-label': s.heading }, h('table', h('thead', h('tr', s.cols.map(c => h('th' + (c.right ? '.r' : ''), { scope: 'col' }, c.h)))),
            h('tbody', s.rows.map(r => h('tr', r.map((x, i) => h('td' + (s.cols[i].right ? '.r' : ''), s.cols[i].money ? cellText(s.cols[i], x) : rich(cellText(s.cols[i], x))))))),
            s.foot && h('tfoot', h('tr', s.foot.map((x, i) => h('td' + (s.cols[i].right ? '.r' : ''), cellText(s.cols[i], x))))))) : h('p.hint', s.empty)]))))];
  },

  owners() {
    const v = current(); if (!v) return noVehicle();
    const list = sortOwners(Vault.list('owner', v.id)), add = () => openForm('owner');
    if (!list.length) return [pageHead('Owner history'), emptyState('No owners recorded', `Keep track of who had ${vehicleName(v)} before you, and how to reach them.`, 'Add an owner', add)];
    return [pageHead('Owner history', h('button.primary', { type: 'button', onclick: add }, 'Add an owner')),
      h('ol.owners', list.map(o => h('li', h('div.ohead', h('h2', o.name), h('button.link', { type: 'button', 'aria-label': `Edit ${o.name}`, onclick: () => openForm('owner', o) }, 'Edit')),
        (o.from || o.to) && h('p.dates', [o.from && `Purchased ${niceDate(o.from)}`, o.to && `Sold ${niceDate(o.to)}`].filter(Boolean).join(' · ')),
        o.address && h('p.notes', o.address),
        (o.phone || o.email) && h('p.contact', o.phone && h('a', { href: 'tel:' + o.phone.replace(/[^\d+*#,;]/g, '') }, o.phone), o.email && h('a', { href: 'mailto:' + encodeURIComponent(o.email).replace('%40', '@') }, o.email)),
        o.notes && h('p.notes.muted', rich(o.notes)))))];
  },

  videos() {
    const v = current(); if (!v) return noVehicle();
    const all = sortVideos(Vault.list('video', v.id)), add = () => openForm('video'), box = h('div');
    if (!all.length) return [pageHead('Video library'), emptyState('No videos saved', `Paste links to the how-to videos you want to find again for ${vehicleName(v)}.`, 'Add a video', add)];
    const draw = () => {
      const q = UI.vsearch.trim().toLowerCase(), groups = new Map();
      for (const x of all) if (!q || [x.title, x.topic, x.notes, x.url].some(s => s && s.toLowerCase().includes(q))) { const k = x.topic || 'Other videos'; groups.has(k) ? groups.get(k).push(x) : groups.set(k, [x]); }
      box.replaceChildren(...(groups.size ? [...groups].map(([topic, list]) => h('section', h('h2', topic), h('ul.parts.videos', list.map(x => {
        const url = safeUrl(x.url);
        return h('li', h('div.pname', url ? h('a.vtitle', { href: url, target: '_blank', rel: 'noopener noreferrer' }, icon('videos'), h('span', x.title)) : h('strong', x.title), url && h('span.meta', new URL(url).hostname.replace(/^www\./, ''))),
          h('button.link', { type: 'button', 'aria-label': `Edit ${x.title}`, onclick: () => openForm('video', x) }, 'Edit'), x.notes && h('p.pnotes', rich(x.notes)));
      })))) : [h('p.hint', 'No videos match.')]));
    };
    draw();
    return [pageHead('Video library', h('button.primary', { type: 'button', onclick: add }, 'Add a video')),
      all.length > 5 || UI.vsearch ? h('input', { type: 'search', placeholder: 'Search videos', 'aria-label': 'Search videos', value: UI.vsearch, oninput: e => { UI.vsearch = e.target.value; draw(); } }) : null, box];
  },

  settings() {
    const theme = applyTheme(), mode = Vault.meta.lock.mode, hasBackup = !!Vault.meta.backup;
    const seg = (name, val, opts, fn) => h('div.seg', { role: 'radiogroup', 'aria-label': name }, opts.map(([k, l]) => h('label', h('input', { type: 'radio', name, value: k, checked: k === val, onchange: () => fn(k) }), h('span', l))));
    const btn = (label, fn, cls = '.plain') => h('button' + cls, { type: 'button', onclick: fn }, label);
    const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    return [pageHead('Settings'),
      h('section.card', h('h2', 'Appearance'), seg('Appearance', theme, [['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark']], k => { try { localStorage.setItem('theme', k); } catch {} applyTheme(); }),
        h('label.field.inline', h('span', 'Currency'), h('select', { onchange: async e => { Vault.prefs.currency = e.target.value; await commit(Vault.save()); render(); } }, ['USD', 'CAD', 'EUR', 'GBP', 'AUD', 'NZD', 'MXN'].map(c => h('option', { value: c, selected: c === Vault.prefs.currency }, c))))),
      h('section.card', h('h2', 'Security'), h('p', mode === 'none' ? 'Your data is encrypted, but anyone using this device can open the app. Add a PIN or password to stop that.' : `Your data is encrypted and opens only with your ${mode === 'pin' ? 'PIN' : 'password'}. It cannot be reset if you forget it.`),
        h('div.row', mode === 'none' ? btn('Set a PIN or password', changeLock, '.primary') : [btn('Lock now', lockNow, '.primary'), btn(`Change ${mode === 'pin' ? 'PIN' : 'password'}`, changeLock), btn('Turn off', turnOffLock)]),
        mode !== 'none' && h('label.field.inline', h('span', 'Lock when unused for'), h('select', { onchange: e => { Vault.prefs.autoLock = Number(e.target.value); commit(Vault.save()); } }, [[1, '1 minute'], [5, '5 minutes'], [15, '15 minutes'], [60, '1 hour'], [0, 'Never']].map(([n, l]) => h('option', { value: n, selected: n === Vault.prefs.autoLock }, l))))),
      h('section.card', h('h2', 'Cloud backup'), h('p', 'Keep an encrypted copy in iCloud Drive, Google Drive, OneDrive, Dropbox or any other storage, and open it on your other devices. The cloud company cannot read it.'),
        Cloud.card(),
        window.showSaveFilePicker && (UI.linked ? h('div.linked', h('p', h('strong', UI.linked.name), h('br'), UI.linkState), h('div.row', btn('Sync now', () => syncLinked(true), '.primary'), btn('Unlink', unlink)))
          : h('div', h('p.hint', 'Synced file on this computer: pick a file inside the cloud folder on this device, and every change is copied to it.'), h('div.row', btn('Create a synced file', () => linkFile(true)), btn('Use an existing one', () => linkFile(false))))),
        window.showSaveFilePicker && h('p.hint', 'The synced file holds your details but not photos, videos or manuals. Save a backup can include those.'),
        h('p.hint', 'Manual: save a copy whenever you like. Opening one merges it with what is here; the newest edit of each item wins.'),
        h('div.row', btn('Save a backup', saveBackup), btn('Open a backup', openBackup), hasBackup && btn('Change backup password', () => newBackupPassword(true)))),
      !installed && h('section.card', h('h2', 'Install on this device'), location.protocol === 'file:' ? h('p', 'You are running the app from a file, which works fully on this computer. To install it on a phone, open the web address where the app is hosted.')
        : [h('p', 'Installing gives you an icon, a full-screen window and offline use.'), h('ul.plainlist', h('li', h('strong', 'iPhone and iPad: '), 'in Safari, tap Share, then Add to Home Screen. Do this before you enter data, because the installed app keeps its own storage.'), h('li', h('strong', 'Android: '), 'in Chrome, open the menu, then Add to Home screen.'), h('li', h('strong', 'Windows: '), 'in Edge or Chrome, use the install icon in the address bar.'))]),
      h('section.card', h('h2', 'Erase'), h('p', 'Removes everything from this device. Backups in your cloud storage are not touched.'), h('div.row', btn('Erase all data', eraseAll, '.danger')))];
  }
};

// ---- Exporting ----
function download(file) {
  const a = h('a', { href: URL.createObjectURL(file), download: file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
// iPhone and iPad save files through the share sheet ("Save to Files").
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isMobile = isIOS || /Android/.test(navigator.userAgent);
async function share(file, title) {
  if (!navigator.canShare?.({ files: [file] })) return false;
  try { await navigator.share({ files: [file], title }); return true; }
  catch (e) { if (e.name === 'AbortError') return 'cancelled'; return false; }
}
const slug = s => s.normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'report';
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
async function exportReport(rep, kind, how) {
  let blob, lost = false;
  try { if (kind === 'csv') blob = new Blob([reportCSV(rep)], { type: 'text/csv' }); else ({ blob, lost } = reportPDF(rep)); }
  catch (e) { console.error(e); toast('Could not build that file.'); return; }
  const file = new File([blob], `${slug(rep.subject)}-${slug(rep.title)}-${today()}.${kind}`, { type: blob.type });
  const warn = lost ? ' Some letters are not supported in PDF and show as "?". The CSV keeps them.' : '';
  if (how === 'send' || isIOS) {
    const r = await share(file, `${rep.title}: ${rep.subject}`);
    if (r) { if (r === true && warn) toast(warn.trim()); return; }
  }
  download(file);
  if (how === 'send') {
    location.href = `mailto:?subject=${encodeURIComponent(`${rep.title}: ${rep.subject}`)}&body=${encodeURIComponent(`Attached: ${file.name}`)}`;
    toast(`Saved ${file.name}. Attach it to the message that opened.${warn}`);
  } else toast(`Saved ${file.name}.${warn}`);
}

// ---- Backup and cloud ----
async function newBackupPassword(change) {
  const pw = await askSecret({ title: change ? 'Change backup password' : 'Choose a backup password', label: 'Backup password (10 characters or more)', confirm: true, yes: 'Save password',
    text: (change ? 'New backups will use this password. Copies you already saved keep the old one. ' : 'You will need this to open the backup on another device. ') + 'It cannot be reset, so write it down.',
    check: async p => { if (p.length < 10) return 'Use at least 10 characters.'; try { await Vault.setBackupPassword(p); } catch { return 'Could not save it on this device.'; } } });
  if (pw && change) { toast('Backup password changed'); linkedSoon(); }
  if (pw) render();
  return !!pw;
}
async function saveBackup() {
  const first = !Vault.meta.backup;
  if (first && !await newBackupPassword()) return;
  const files = Vault.list('file'), size = files.reduce((t, f) => t + (f.size || 0), 0);
  let full = false;
  if (files.length) {
    const pick = await new Promise(res => openDialog(close => { const b = (v, l, c) => h('button' + c, { type: 'button', onclick: () => { close(); res(v); } }, l);
      return h('div.box.small', h('h2', 'Include photos, videos and manuals?'), h('p', `Your ${files.length} uploaded ${files.length === 1 ? 'file adds' : 'files add'} about ${fileSize(size)}. Leave them out for a small, quick backup of everything else.`),
        h('div.actions', b(null, 'Cancel', '.plain'), b(false, 'Leave out', '.plain'), b(true, 'Include files', '.primary'))); }, { onCancel: c => { c(); res(null); } }));
    if (pick === null) return;
    full = pick;
  }
  let file, missing = 0;
  if (full) {
    const { close } = openDialog(() => h('div.box.small', h('h2', 'Preparing your backup'), h('p', { role: 'status' }, 'This can take a minute with large videos.')), { onCancel: () => {} });
    try { const r = await Vault.fullBackup(() => { UI.last = Date.now(); }); missing = r.missing; file = new File([r.blob], `restoration-full-backup-${today()}.txt`, { type: 'text/plain' }); }
    catch (e) { console.error(e); toast('Could not prepare the backup.'); return; } finally { close(); }
  } else file = new File([await Vault.backupText()], `restoration-backup-${today()}.txt`, { type: 'text/plain' });
  const send = async () => { if (isMobile && await share(file, 'Restoration Planner backup')) return; download(file); toast(`Saved ${file.name}. Move it to your cloud folder.`); };
  if (!full && !(first && isIOS)) return send();
  // Phones only open the share menu right after a tap, so ask for one once the file is ready.
  openDialog(close => h('div.box.small', h('h2', 'Your backup is ready'), h('p', `${file.name}, ${fileSize(file.size)}.`), missing > 0 && h('p.error', `${missing} ${missing === 1 ? 'file is' : 'files are'} stored only on another device, so this backup does not contain ${missing === 1 ? 'it' : 'them'}.`),
    h('div.actions', h('button.plain', { type: 'button', onclick: close }, 'Cancel'), h('button.primary', { type: 'button', onclick: () => { close(); send(); } }, 'Save file'))));
}
function pickFiles({ accept, multiple } = {}) {
  return new Promise(res => {
    const i = h('input', { type: 'file', hidden: true, accept, multiple, onchange: () => { res([...i.files]); i.remove(); }, oncancel: () => { res([]); i.remove(); } });
    document.body.append(i); i.click();
  });
}
function backupPasswordPrompt(f) {
  let got = null;
  return askSecret({ title: 'Enter the backup password', text: 'This is the backup password chosen when the file was made, not your PIN.', label: 'Backup password', yes: 'Open backup',
    check: async p => { try { got = await Vault.openWithPassword(f, p); } catch { return 'That password does not open this backup.'; } } }).then(() => got);
}
// Merge a parsed backup into the open vault. Returns false if the person cancelled.
async function mergeBackup(f) {
  const same = await Vault.openWithOwnKey(f);
  if (same) {
    await Vault.absorb(f, same);
    return true;
  }
  const got = await backupPasswordPrompt(f);
  if (!got || !Vault.isOpen) return false;
  mergeItems(Vault.items, got.items);
  await Vault.adopt(got.dek, f.backup);
  return true;
}
async function bringFiles(f) {
  if (!f.files) { toast('Backup merged into this device'); return; }
  const { close } = openDialog(() => h('div.box.small', h('h2', 'Copying files'), h('p', { role: 'status' }, 'Bringing in photos, videos and manuals.')), { onCancel: () => {} });
  try { const bad = await Vault.takeFiles(f, () => { UI.last = Date.now(); }); toast(bad ? `The backup is incomplete. ${bad} ${bad === 1 ? 'file' : 'files'} could not be copied.` : 'Backup and files merged into this device'); }
  catch (e) { console.error(e); toast(e.name === 'QuotaExceededError' ? 'Your details were merged, but this device ran out of storage for the files.' : 'Your details were merged, but some files could not be copied.'); }
  finally { close(); }
}
const syncText = async handle => { const file = await handle.getFile(); if (!file.size) return null; const f = await Vault.readBackup(file); if (f.files) throw new Error('That is a full backup, not a synced file. Use Open a backup for it.'); return f; };
async function openBackup() {
  const [file] = await pickFiles(); if (!file) return;
  try { const f = await Vault.readBackup(file); if (await mergeBackup(f)) { await bringFiles(f); render(); linkedSoon(); } }
  catch (e) { console.error(e); toast(e.message || 'Could not open that backup.'); }
}

const FILE_TYPES = [{ description: 'Restoration Planner backup', accept: { 'text/plain': ['.txt'] } }];
async function linkFile(create) {
  let handle;
  try { handle = create ? await showSaveFilePicker({ suggestedName: 'restoration-planner-sync.txt', types: FILE_TYPES }) : (await showOpenFilePicker({ types: FILE_TYPES }))[0]; }
  catch (e) { if (e.name !== 'AbortError') toast('This browser could not open the file picker.'); return; }
  try {
    if (!create && !await syncText(handle)) throw new Error('That file is empty.');
    if (await handle.requestPermission({ mode: 'readwrite' }) !== 'granted') { toast('The app needs permission to write to that file.'); return; }
    if (create && !Vault.meta.backup && !await newBackupPassword()) return;
    UI.linked = handle; await DB.put('handle', handle);
    await syncLinked(true, create);
  } catch (e) { console.error(e); toast(e.message || 'Could not link that file.'); }
}
async function unlink() { UI.linked = null; UI.linkState = ''; await DB.del('handle'); render(); toast('Unlinked. The file itself is still in your cloud folder.'); }

let linkTimer, syncing = null;
function linkedSoon() { Cloud.soon(); if (!UI.linked) return; clearTimeout(linkTimer); linkTimer = setTimeout(() => syncLinked(false), 1200); }
async function syncLinked(asked, overwrite) {
  while (syncing) await syncing;
  let free; syncing = new Promise(r => { free = r; });
  const handle = UI.linked;
  const state = s => { UI.linkState = s; if (Vault.isOpen && UI.tab === 'settings') render(); };
  try {
    if (!handle || !Vault.isOpen) return;
    let perm = await handle.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted' && (asked || (!UI.linkAsked && navigator.userActivation?.isActive))) { UI.linkAsked = true; perm = await handle.requestPermission({ mode: 'readwrite' }); }
    // Browsers only show their permission prompt after a tap, so wait for the first one.
    if (perm !== 'granted' && !UI.linkAsked) addEventListener('pointerup', () => { if (Vault.isOpen && UI.linked) syncLinked(false); }, { once: true });
    if (perm !== 'granted') { state('Paused. Choose Sync now to let the app use this file again.'); return; }
    // A file that is not ours is never overwritten unless the person just created it in the save picker.
    const f = overwrite ? null : await syncText(handle);
    if (f) {
      if (asked) { if (!await mergeBackup(f)) { state('Not synced. The backup password is needed.'); return; } }
      else {
        const theirs = await Vault.openWithOwnKey(f);
        if (!theirs) { state('Paused. Choose Sync now and enter the backup password.'); return; }
        if (await Vault.absorb(f, theirs)) render();
      }
    }
    if (!Vault.isOpen) return;
    if (!Vault.meta.backup) { state('Paused. Set a backup password first.'); return; }
    const out = await Vault.backupText(), w = await handle.createWritable();
    await w.write(out); await w.close();
    state(`Last synced at ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`);
    if (asked) { render(); toast('Synced'); }
  } catch (e) {
    console.error(e);
    state(e.name === 'NotFoundError' ? 'The file was moved or deleted. Unlink it, then link it again.' : 'Could not sync. ' + (e.message || ''));
  } finally { syncing = null; free(); }
}

// ---- Lock ----
function secretRules(mode, s) {
  if (mode === 'pin') return !/^\d+$/.test(s) ? 'Use numbers only for a PIN.' : s.length < 6 ? 'Use at least 6 digits.' : /^(\d)\1+$/.test(s) || '01234567890'.includes(s) || '09876543210'.includes(s) ? 'That PIN is too easy to guess.' : '';
  return s.length < 8 ? 'Use at least 8 characters.' : '';
}
async function confirmLock(title) {
  if (Vault.meta.lock.mode === 'none') return true;
  const pin = Vault.meta.lock.mode === 'pin';
  return !!await askSecret({ title, label: pin ? 'Current PIN' : 'Current password', numeric: pin, yes: 'Continue', check: async s => await Vault.check(s) ? '' : `That ${pin ? 'PIN' : 'password'} is not right.` });
}
async function changeLock() {
  if (!await confirmLock('Confirm it is you')) return;
  openDialog(close => lockForm({ yes: 'Save', cancel: close, done: async (mode, secret) => { await Vault.setLock(mode, secret); close(); render(); toast(mode === 'pin' ? 'PIN set' : 'Password set'); } }));
}
async function turnOffLock() {
  if (!await confirmLock('Turn off the lock?')) return;
  if (await commit(Vault.setLock('none'), 'Lock turned off. Your data is still encrypted on this device.')) render();
}
function lockForm({ yes, cancel, skip, done, title = 'Choose a PIN or password' }) {
  let mode = 'pin';
  const mk = () => h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'new-password', required: true });
  const a = mk(), b = mk(), la = h('span'), hint = h('p.hint'), err = h('p.error', { role: 'alert' }), goBtn = h('button.primary', { type: 'submit' }, yes);
  const set = m => { mode = m; for (const i of [a, b]) { i.value = ''; i.setAttribute('inputmode', m === 'pin' ? 'numeric' : 'text'); } err.textContent = '';
    la.textContent = m === 'pin' ? 'PIN (6 digits or more)' : 'Password (8 characters or more)';
    hint.textContent = m === 'pin' ? 'A PIN is quicker to type. A password is harder to break if someone copies the data off this device.' : 'It cannot be reset if you forget it, so write it down somewhere safe.'; };
  set('pin');
  const run = async (m, s) => { goBtn.disabled = true; try { await done(m, s); } catch (e) { console.error(e); err.textContent = 'Could not save on this device. Private browsing windows often block this.'; } goBtn.disabled = false; };
  return h('form.box.small', { onsubmit: e => { e.preventDefault(); const bad = secretRules(mode, a.value) || (a.value !== b.value ? 'The two entries do not match.' : ''); err.textContent = bad; if (!bad) run(mode, a.value); } },
    h('h2', title), h('div.seg', { role: 'radiogroup', 'aria-label': 'Lock type' }, [['pin', 'PIN'], ['password', 'Password']].map(([k, l]) => h('label', h('input', { type: 'radio', name: 'locktype', checked: k === 'pin', onchange: () => set(k) }), h('span', l)))),
    h('label.field', la, a), h('label.field', h('span', 'Enter it again'), b), err, hint,
    h('div.actions', cancel && h('button.plain', { type: 'button', onclick: cancel }, 'Cancel'), skip && h('button.plain', { type: 'button', onclick: () => run('none') }, 'Skip for now'), goBtn));
}
async function lockNow() {
  if (!Vault.isOpen || Vault.meta.lock.mode === 'none') return;
  const snap = UI.form?.snapshot();
  try {
    await Vault.queue;
    if (snap) UI.draft = await Crypt.seal(Vault.dek, snap);
  } finally {
    clearTimeout(linkTimer); clearTimeout(Cloud.timer); Cloud.timer = Cloud.access = null; Cloud.state = '';
    UI.form = null; Vault.lock(); Urls.clear();
    document.querySelectorAll('dialog').forEach(d => { d.close(); d.remove(); });
    $('#toast').className = ''; $('#toast').replaceChildren();
    boot();
  }
}
async function eraseAll() {
  if (!await ask({ title: 'Erase everything on this device?', text: 'All vehicles, parts, inventory, owners, photos, videos and manuals stored here will be gone for good unless you have a backup.', yes: 'Erase', danger: true, typed: 'ERASE' })) return;
  await Vault.queue; Vault.lock(); Urls.clear(); Files.keys = new Set(); UI.linked = null; UI.draft = null;
  await DB.clear(); boot();
}

// ---- Shell ----
async function pickVehicle(id) { Vault.prefs.vehicle = id; UI.search = UI.vsearch = UI.isearch = ''; UI.status = 'All'; render(); await commit(Vault.save()); }
function openMore() {
  openDialog(close => h('div.box.small.moremenu', h('h2', 'More pages'), TABS.filter(([k]) => !MAIN_TABS.has(k)).map(([k, l]) => h('button', { type: 'button', 'aria-current': k === UI.tab ? 'page' : null, onclick: () => { close(); go(k); } }, icon(k), h('span', l))),
    h('button.plain', { type: 'button', onclick: close }, 'Close')));
}
function go(tab) { UI.tab = tab; render(); scrollTo(0, 0); $('main').focus({ preventScroll: true }); }
function render() {
  if (!Vault.isOpen) return;
  const v = current(), all = vehicles();
  $('#app').className = 'open';
  const oldMain = $('main'), y = scrollY;
  const main = h('main', { tabindex: -1 }, previewNote(), PAGES[UI.tab]());
  const nav = h('nav', { 'aria-label': 'Pages' }, TABS.map(([k, l]) => h('button' + (MAIN_TABS.has(k) ? '' : '.sec'), { type: 'button', 'aria-current': k === UI.tab ? 'page' : null, onclick: () => go(k) }, icon(k), h('span', l))),
    h('button.morebtn', { type: 'button', 'aria-haspopup': 'dialog', 'aria-current': MAIN_TABS.has(UI.tab) ? null : 'page', onclick: openMore }, icon('more'), h('span', 'More')));
  const top = h('header.top', h('span.brand', 'Restoration Planner'),
    all.length > 0 && h('div.switch', vehicleIcon(v), h('select', { 'aria-label': 'Current vehicle', onchange: e => pickVehicle(e.target.value) }, all.map(x => h('option', { value: x.id, selected: x.id === v.id }, vehicleName(x)))),
      h('button', { type: 'button', onclick: () => openForm('vehicle') }, 'Add vehicle')),
    Vault.meta.lock.mode !== 'none' && h('button.lockbtn', { type: 'button', 'aria-label': 'Lock the app', onclick: lockNow }, icon('lock')));
  $('#app').replaceChildren(top, nav, main);
  if (oldMain) scrollTo(0, y);
}
function gate(...kids) { $('#app').className = 'gate'; $('#app').replaceChildren(h('main', h('div.gatebrand', icon('vehicle'), h('span', 'Restoration Planner')), previewNote(), kids)); $('#app input:not([type=radio])')?.focus(); }

async function entered() {
  UI.fails = 0; UI.last = Date.now();
  await Files.load();
  if (UI.draft) { let d = null; try { d = await Crypt.open(Vault.dek, UI.draft); } catch {} UI.draft = null; render();
    if (d) { const rec = d.id && Vault.items.get(d.id); if (!d.id || (rec && !rec.del)) openForm(d.type, rec || null, d); } }
  else render();
  UI.linked = window.showSaveFilePicker ? await DB.get('handle') || null : null;
  if (UI.linked) syncLinked(false);
  Cloud.sync({ opening: true });
  navigator.storage?.persist?.().catch(() => {});
  Files.tidy().catch(console.error);
}

async function boot() {
  let rec;
  if (!window.crypto?.subtle) { gate(h('div.box.small', h('h2', 'Open this over a secure address'), h('p', 'Encryption only works when the address starts with https. Ask whoever hosts the app for that link.'))); return; }
  try { rec = await Vault.stored(); }
  catch (e) { console.error(e); gate(h('div.box.small', h('h2', 'Storage is blocked'), h('p', 'This browser is not letting the app store data. Turn off private browsing, then reload.'))); return; }
  if (!rec) return welcome();
  if (rec.lock.mode === 'none') { try { await Vault.unlock(rec); return entered(); } catch (e) { console.error(e); return cannotOpen(); } }
  unlockScreen(rec);
}
function cannotOpen() { gate(h('div.box.small', h('h2', 'This data cannot be opened'), h('p', 'The key stored in this browser is missing. If you have a backup, erase this copy and restore from it.'), h('div.actions', h('button.danger', { type: 'button', onclick: eraseAll }, 'Erase and start over')))); }
function unlockScreen(rec) {
  const pin = rec.lock.mode === 'pin', word = pin ? 'PIN' : 'password';
  const i = h('input', { type: 'password', inputmode: pin ? 'numeric' : null, autocomplete: 'current-password', required: true }), err = h('p.error', { role: 'alert' }), b = h('button.primary', { type: 'submit' }, 'Unlock');
  gate(h('form.box.small', { onsubmit: async e => {
    e.preventDefault(); b.disabled = true; b.textContent = 'Unlocking'; err.textContent = '';
    try { await Vault.unlock(await Vault.stored(), i.value); i.value = ''; return entered(); }
    catch {
      UI.fails++; i.select();
      const wait = UI.fails >= 5 ? Math.min(60, 5 * 2 ** (UI.fails - 5)) : 0;
      err.textContent = `That ${word} is not right.` + (wait ? ` Try again in ${wait} seconds.` : '');
      if (wait) await new Promise(r => setTimeout(r, wait * 1000));
      b.disabled = false; b.textContent = 'Unlock';
    }
  } }, h('h2', `Enter your ${word}`), h('label.field', h('span', pin ? 'PIN' : 'Password'), i), err, h('div.actions', b)),
    h('p.gatefoot', h('button.link', { type: 'button', onclick: eraseAll }, `Forgot your ${word}?`), ' You can erase this device and restore from a backup.'));
}
function welcome(restored, source) {
  gate(lockForm({ title: restored ? 'Backup opened. Protect it on this device' : 'Protect your project data', yes: 'Continue', skip: true,
    done: async (mode, secret) => { await Vault.create({ mode, secret, ...restored }); await entered(); if (source?.files) { await bringFiles(source); render(); } } }),
    !restored && h('p.gatefoot', 'Used the app before? ', h('button.link', { type: 'button', onclick: async () => {
      const [file] = await pickFiles(); if (!file) return;
      try { const f = await Vault.readBackup(file), got = await backupPasswordPrompt(f); if (got) welcome({ dek: got.dek, items: got.items, backup: f.backup }, f); }
      catch (e) { toast(e.message); }
    } }, 'Restore from a backup'), h('br'), 'Using Dropbox? Continue, then connect it in Settings.'));
}

// ---- Auto-lock and other windows ----
for (const ev of ['pointerdown', 'keydown', 'scroll']) addEventListener(ev, () => { if (!expired()) UI.last = Date.now(); }, true);
function expired() { const m = Vault.prefs.autoLock; return Vault.isOpen && Vault.meta.lock.mode !== 'none' && m > 0 && Date.now() - UI.last > m * 60000; }
setInterval(() => { if (expired()) lockNow(); }, 5000);
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) Cloud.flush();
  if (document.hidden || !Vault.isOpen) return;
  if (expired()) return lockNow();
  const rec = await Vault.stored();
  if (!rec) { Vault.lock(); return location.reload(); }
  if (rec.rev !== Vault.rev) {
    try { const d = await Crypt.open(Vault.dek, rec.data); mergeItems(Vault.items, cleanItems(d.items)); Object.assign(Vault, { rev: rec.rev, prefs: d.prefs || {}, meta: { v: 1, lock: rec.lock, backup: rec.backup } }); render(); }
    catch { Vault.lock(); location.reload(); return; }
  }
  if (UI.linked) syncLinked(false);
  Cloud.sync();
});
