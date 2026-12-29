// Tool rentals (part of the Parts page) and the mechanics and towing page.
'use strict';
const telLink = p => h('a', { href: 'tel:' + p.replace(/[^\d+*#,;]/g, '') }, p);
const mailLink = m => h('a', { href: 'mailto:' + encodeURIComponent(m).replace(/%40/g, '@') }, m);
const mapLink = a => linkTo('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a.replace(/\s+/g, ' ')), 'Directions');
function reach(r) {
  const url = safeUrl(r.url);
  return (r.phone || r.email || url || r.address) && h('p.contact', r.phone && telLink(r.phone), r.email && mailLink(r.email), url && linkTo(url, 'Website'), r.address && mapLink(r.address));
}

// ---- Tool rentals ----
function dueNote(r) {
  if (!r.due || r.status !== 'Picked up') return null;
  const now = today();
  return r.due < now ? 'Overdue' : r.due === now ? 'Due back today' : null;
}
function rentalSection(v, rentals, redraw) {
  const add = () => openForm('rental'), cost = rentalTotal(rentals);
  const sw = h('input', { type: 'checkbox', role: 'switch', checked: withRentals(), onchange: async e => { const p = Vault.setPref('rentals', e.target.checked); redraw(); await commit(p); } });
  return h('section.rentals', { 'aria-label': 'Tool rentals' }, h('div.sechead', h('h2', 'Tool rentals'), h('button.plain.w', { type: 'button', onclick: add }, 'Add a tool rental')),
    !rentals.length ? h('p', 'List tools you need to rent, who has them, and when they are due back.') : [
      h('label.switchrow', sw, h('span.track'), h('span', 'Include rentals in the total ', h('strong', money(cost)))),
      h('ul.parts', sortRentals(rentals).map(r => { const st = r.status || 'Planned', late = dueNote(r);
        return h('li' + tint(r), h('div.pname', h('button.name', { type: 'button', onclick: () => openForm('rental', r) }, r.name),
          h('span.meta', r.pickup || r.due ? [r.pickup && `Pick up ${niceDate(r.pickup)}`, r.due && `Return ${niceDate(r.due)}`].filter(Boolean).join(' · ') : 'No dates yet'), late && h('strong.late', late), byline(r)),
          h('div.psource', r.company && h('strong', r.company), r.contact && h('span', r.contact)),
          h('select.status', { disabled: Vault.readOnly(r), 'aria-label': `Status of ${r.name}`, onchange: async e => { if (await commit(Vault.patch(r.id, { status: e.target.value }))) render(); } }, RENTAL_STATUSES.map(s => h('option', { value: s, selected: s === st }, s))),
          h('div.pcost', h('strong', r.cost == null ? 'No cost' : money(r.cost)), r.deposit != null && h('span.meta', `${money(r.deposit)} deposit`)),
          (reach(r) || r.address || r.notes) && h('div.pnotes', reach(r), r.address && h('p.notes', r.address), r.notes && h('p.notes', rich(r.notes))));
      }))]);
}

// ---- Mechanics and towing ----
const SHOP_KINDS = [['Mechanic', 'Mechanics'], ['Towing company', 'Towing companies']];
const shopKind = o => o.kind === 'Towing company' ? o.kind : 'Mechanic';
const SHOP_ICONS = [['wrench', 'Full service'], ['tire', 'Tires'], ['gear', 'Transmission'], ['engine', 'Engine'], ['brake', 'Brakes'], ['bolt', 'Electrical'], ['oil', 'Oil change'], ['body', 'Body work'], ['paint', 'Paint'], ['glass', 'Glass'], ['tow', 'Towing']];
const SERVICE_ICON = { 'full service': 'wrench', 'tire services': 'tire', alignment: 'tire', transmission: 'gear', engine: 'engine', 'machine shop': 'engine', diesel: 'engine', brakes: 'brake', electrical: 'bolt', 'body work': 'body', paint: 'paint', glass: 'glass', towing: 'tow', flatbed: 'tow' };
// Until the person picks an icon, use one that suits the first service listed.
function shopIcon(o, cls = '') {
  const own = ownPicture(o, cls); if (own) return own;
  const k = SHOP_ICONS.find(x => 'preset:' + x[0] === o.icon)?.[0] || (shopKind(o) === 'Towing company' ? 'tow' : splitList(o.services).map(s => SERVICE_ICON[s.toLowerCase()]).find(Boolean) || 'wrench');
  return h('span.vicon' + cls, icon('s_' + k));
}
PAGES.shops = () => {
  const all = sortShops(Vault.list('shop')), addTo = kind => () => openForm('shop', null, null, { kind });
  const head = (...a) => pageHead('Mechanics and towing', ...a);
  if (!all.length) return [head(), emptyState('No contacts yet', 'Keep trusted mechanics and towing companies here. They are shared by all of your vehicles.', 'Add a mechanic', addTo('Mechanic')), h('p', h('button.link', { type: 'button', onclick: addTo('Towing company') }, 'Add a towing company'))];
  const services = [...new Map(all.flatMap(o => splitList(o.services)).map(s => [s.toLowerCase(), s])).values()].sort((a, b) => a.localeCompare(b));
  if (!services.includes(UI.service)) UI.service = '';
  const box = h('div'), draw = () => {
    const q = UI.ssearch.trim().toLowerCase();
    const list = all.filter(o => (!UI.service || splitList(o.services).some(s => s.toLowerCase() === UI.service.toLowerCase())) && (!q || [o.name, o.contact, o.services, o.address, o.notes, o.phone].some(s => s && s.toLowerCase().includes(q))));
    const filtered = q || UI.service;
    box.replaceChildren(...SHOP_KINDS.map(([kind, title]) => {
      const mine = list.filter(o => shopKind(o) === kind);
      return h('section', h('div.sechead', h('h2', title), h('button.plain', { type: 'button', onclick: addTo(kind) }, kind === 'Mechanic' ? 'Add a mechanic' : 'Add a towing company')),
        mine.length ? h('ul.parts.shops', mine.map(o => h('li', h('button.iconbtn', { type: 'button', 'aria-label': `Change icon for ${o.name}`, onclick: () => chooseIcon(o, SHOP_ICONS, shopIcon) }, shopIcon(o, '.big')),
          h('div.pname', h('button.name', { type: 'button', onclick: () => openForm('shop', o) }, o.name), o.services && h('ul.tagsrow', { 'aria-label': 'Services' }, splitList(o.services).map(s => h('li', s))),
            (o.contact || o.hours) && h('span.meta', [o.contact, o.hours].filter(Boolean).join(' · ')), reach(o), o.address && h('p.notes', o.address), o.notes && h('p.notes.muted', rich(o.notes))),
          h('button.link', { type: 'button', 'aria-label': `Edit ${o.name}`, onclick: () => openForm('shop', o) }, 'Edit'))))
          : h('p.hint', filtered ? 'None match.' : 'None entered yet.'));
    }));
  };
  draw();
  return [head(), h('p.sub', 'Shared by all of your vehicles. Tap an icon to change it.'),
    (services.length > 1 || all.length > 5) && h('div.filters.two', h('input', { type: 'search', placeholder: 'Search contacts', 'aria-label': 'Search contacts', value: UI.ssearch, oninput: e => { UI.ssearch = e.target.value; draw(); } }),
      h('select', { 'aria-label': 'Filter by service', onchange: e => { UI.service = e.target.value; draw(); } }, h('option', { value: '' }, 'All services'), services.map(s => h('option', { value: s, selected: s === UI.service }, s)))), box];
};
