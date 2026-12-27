// Report building plus CSV and PDF output.
'use strict';
const BOUGHT = new Set(['Ordered', 'Received', 'Installed']);
const lineTotal = p => Math.round((p.qty ?? 1) * (p.price || 0));
function totals(parts) {
  let all = 0, bought = 0;
  for (const p of parts) { const n = lineTotal(p); all += n; if (BOUGHT.has(p.status)) bought += n; }
  return { all, bought, left: all - bought };
}
const rentalTotal = list => list.reduce((t, r) => t + (r.cost || 0), 0);
const withRentals = () => Vault.prefs.rentals !== false;
const sortRentals = list => list.sort((a, b) => (a.pickup || '9').localeCompare(b.pickup || '9') || a.name.localeCompare(b.name));
const sortShops = list => list.sort((a, b) => a.name.localeCompare(b.name));
function money(cents) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: Vault.prefs.currency || 'USD' }).format((cents || 0) / 100);
}
function niceDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
function vehicleName(v) { return v.nickname || [v.year, v.make, v.model].filter(Boolean).join(' ') || 'Unnamed vehicle'; }
function vehicleLine(v) { return [v.year, v.make, v.model, v.submodel, v.trim].filter(Boolean).join(' '); }

const TIRES = [['tireFront', 'Front tires'], ['tireRear', 'Rear tires'], ['tireSpare', 'Spare tire']];
const BULBS = [['bulbHead', 'Headlights'], ['bulbTail', 'Tail lights'], ['bulbFog', 'Fog lights'], ['bulbAux', 'Auxiliary lights'], ['bulbCab', 'Cab lights']];
const BATTERY = [['batGroup', 'Group size', '78'], ['batVolts', 'Voltage', '12 V'], ['batCca', 'Cold cranking amps', '650'], ['batTerminals', 'Terminals', 'Side post'], ['batNotes', 'Brand or part number', '']];
const FLUIDS = [['oilEngine', 'Engine oil', '10W-30, 5 quarts with filter'], ['oilFilter', 'Oil filter', 'Part number'], ['oilFrontDiff', 'Front differential', '80W-90, 5 pints'], ['oilRearDiff', 'Rear differential', '80W-90, 4 pints'],
  ['oilTrans', 'Transmission', 'Type and amount'], ['oilTransfer', 'Transfer case', 'Type and amount'], ['fluidCoolant', 'Coolant', 'Type and amount'], ['fluidBrake', 'Brake fluid', 'DOT 3'], ['fluidSteering', 'Power steering', 'Type and amount']];
// Works out the dimensions from the size on the sidewall: 235/75R15 or 31x10.50R15. Other styles, such as E70-14, are kept as typed.
function tireFacts(size) {
  const s = String(size || '').toUpperCase().trim(); let width, side, rim;
  const m = /^(?:P|LT|ST|T)?\s*(\d{3})\s*\/\s*(\d{2})\s*(?:Z?R|D|B|-)?F?\s*(\d{2}(?:\.5)?)(?!\d)/.exec(s), f = /^(?:LT)?\s*(\d{2}(?:\.\d{1,2})?)\s*[X×]\s*(\d{1,2}(?:\.\d{1,2})?)\s*(?:R|D|B|-)\s*(\d{2}(?:\.5)?)(?!\d)/.exec(s);
  if (m) { width = m[1] / 25.4; side = width * m[2] / 100; rim = Number(m[3]); }
  else if (f) { width = Number(f[2]); rim = Number(f[3]); side = (f[1] - rim) / 2; }
  if (!(side > 0) || rim < 8 || rim > 30) return '';
  const n = x => Number(x.toFixed(1));
  return `${n(side * 2 + rim)} in tall, ${n(width)} in wide, ${n(side)} in sidewall, ${rim} in wheel`;
}
const VEHICLE_LABELS = [
  ['year', 'Year'], ['make', 'Make'], ['model', 'Model'], ['submodel', 'Sub-model'], ['trim', 'Trim package'],
  ['body', 'Body style'], ['cab', 'Cab size'], ['bed', 'Bed length'], ['engine', 'Engine type'],
  ['transmission', 'Transmission'], ['drivetrain', 'Drivetrain'], ['fuel', 'Fuel'], ['color', 'Exterior color'],
  ['paintCode', 'Paint code'], ['interior', 'Interior color'], ['odometer', 'Odometer'],
  ['status', 'Project status'], ['bought', 'Purchased on'], ['cost', 'Purchase price'], ['budget', 'Parts budget']];
function vehicleValue(v, k) {
  if (k === 'cost' || k === 'budget') return v[k] == null ? '' : money(v[k]);
  return k === 'bought' ? niceDate(v[k]) : v[k] || '';
}

const REPORTS = {
  parts: ['Parts list', 'Every part with quantity, price, source and link'],
  tobuy: ['Still to buy', 'Only the parts marked Needed'],
  rentals: ['Tool rentals', 'Tools to rent, with dates, costs and rental companies'],
  priority: ['Parts by priority', 'What to buy next, most urgent first'],
  pricing: ['Pricing summary', 'Costs by category, set against your budget'],
  source: ['Cost by source', 'What you are spending at each supplier'],
  vehicle: ['Vehicle information', 'Specs, VIN and license plate'],
  owners: ['Owner history', 'Previous owners and contact details'],
  inventory: ['Current inventory', 'Installed parts and equipment, with their manuals'],
  videos: ['Video library', 'Saved videos with their links'],
  full: ['Full project report', 'Everything about the vehicle in one file'],
  shops: ['Mechanics and towing', 'Your trusted contacts and their services']
};
const T = (h, w) => ({ h, w }), M = h => ({ h, money: true, right: true }), N = h => ({ h, right: true });

function buildReport(type, vehicles) {
  const multi = vehicles.length > 1, sections = [];
  const name = new Map(vehicles.map(v => [v.id, vehicleName(v)]));
  const get = t => vehicles.flatMap(v => Vault.list(t, v.id));
  const parts = get('part').sort((a, b) => (name.get(a.vehicleId) || '').localeCompare(name.get(b.vehicleId) || '') ||
    (a.category || '~').localeCompare(b.category || '~') || (a.name || '').localeCompare(b.name || ''));
  const vcol = multi ? [T('Vehicle')] : [], vval = r => multi ? [name.get(r.vehicleId)] : [];
  const pad = multi ? [''] : [];

  const partsTable = (heading, list) => sections.push({
    heading, cols: [...vcol, T('Part'), T('Part no.'), T('Category'), T('Status'), { h: 'Priority', dot: true }, N('Qty'), M('Price each'), M('Total'), T('Source'), T('Link', 34), T('Notes', 34)],
    rows: list.map(p => [...vval(p), p.name, p.number || '', p.category || '', p.status || 'Needed', priorityOf(p), p.qty ?? 1, p.price || 0, lineTotal(p), p.source || '', p.url || '', p.notes || '']),
    foot: [...pad, 'Total', '', '', '', '', '', '', totals(list).all, '', '', ''], empty: 'No parts to show.'
  });
  const groupTable = (heading, label, key, none) => {
    const g = new Map();
    for (const p of parts) { const k = p[key] || none; if (!g.has(k)) g.set(k, []); g.get(k).push(p); }
    const rows = [...g].map(([k, l]) => { const t = totals(l); return [k, l.length, t.all, t.bought, t.left]; }).sort((a, b) => b[2] - a[2]);
    const t = totals(parts);
    sections.push({ heading, cols: [T(label), N('Parts listed'), M('Estimated'), M('Bought'), M('Still to buy')], rows,
      foot: ['Total', parts.length, t.all, t.bought, t.left], empty: 'No parts to show.' });
  };
  const priorityTable = () => {
    const t = totals(parts), keys = [...Object.keys(PRIORITIES), ''].filter(k => k || parts.some(p => !priorityOf(p)));
    sections.push({ heading: 'Cost by priority', cols: [{ h: 'Priority', dot: true }, N('Parts listed'), M('Estimated'), M('Bought'), M('Still to buy')],
      rows: parts.length ? keys.map(k => { const l = parts.filter(p => priorityOf(p) === k), x = totals(l); return [priorityName(k), l.length, x.all, x.bought, x.left]; }) : [],
      foot: ['Total', parts.length, t.all, t.bought, t.left], empty: 'No parts to show.' });
  };
  const buyNext = () => parts.filter(p => !BOUGHT.has(p.status)).sort(byPriority);
  const budgetTable = () => sections.push({
    heading: 'Project cost', cols: [T('Vehicle'), M('Purchase price'), M('Parts estimate'), ...(withRentals() ? [M('Tool rentals')] : []), M('Total'), M('Budget'), M('Budget left')],
    rows: vehicles.map(v => { const p = totals(Vault.list('part', v.id)).all, r = withRentals() ? rentalTotal(Vault.list('rental', v.id)) : 0, t = p + r;
      return [vehicleName(v), v.cost ?? null, p, ...(withRentals() ? [r] : []), (v.cost || 0) + t, v.budget ?? null, v.budget == null ? null : v.budget - t]; })
  });
  const vehicleTable = () => {
    for (const v of vehicles) sections.push({
      heading: multi ? vehicleName(v) : 'Vehicle information', cols: [T('Detail', 50), T('Value')],
      rows: [['VIN', v.vin || ''], ['License plate', [v.plate, v.plateState].filter(Boolean).join(' · ')],
        ...VEHICLE_LABELS.map(([k, l]) => [l, vehicleValue(v, k)]),
        ...TIRES.map(([k, l]) => [l, v[k] && [v[k], tireFacts(v[k])].filter(Boolean).join('\n')]), ...BULBS.map(([k, l]) => [`${l.replace(/s$/, '')} bulb`, v[k]]),
        ...BATTERY.map(([k, l]) => [`Battery: ${l.toLowerCase()}`, v[k]]), ...FLUIDS.map(([k, l]) => [k === 'oilFilter' || k === 'oilEngine' || k.startsWith('fluid') ? l : `${l} fluid`, v[k]]), ['Notes', v.notes || '']].filter(r => r[1]), empty: 'Nothing entered yet.' });
  };
  const ownerTable = () => sections.push({
    heading: 'Owner history', cols: [...vcol, T('Name'), T('Address'), T('Phone'), T('Email'), T('Purchased'), T('Sold'), T('Notes', 50)],
    rows: sortOwners(get('owner')).map(o => [...vval(o), o.name, o.address || '', o.phone || '', o.email || '', niceDate(o.from), niceDate(o.to), o.notes || '']),
    empty: 'No owners entered yet.'
  });

  const rentalTable = () => { const list = sortRentals(get('rental')); sections.push({
    heading: 'Tool rentals', cols: [...vcol, T('Tool'), T('Status'), T('Pickup'), T('Return'), M('Cost'), M('Deposit'), T('Company'), T('Contact'), T('Address'), T('Link'), T('Notes')],
    rows: list.map(o => [...vval(o), o.name, o.status || 'Planned', niceDate(o.pickup), niceDate(o.due), o.cost ?? null, o.deposit ?? null, o.company || '', [o.contact, o.phone, o.email].filter(Boolean).join('\n'), o.address || '', o.url || '', o.notes || '']),
    foot: [...pad, 'Total', '', '', '', rentalTotal(list), '', '', '', '', '', ''], empty: 'No tool rentals entered yet.'
  }); };
  const shopTable = () => { for (const [kind, title] of SHOP_KINDS) sections.push({
    heading: title, cols: [T('Business'), T('Services'), T('Contact'), T('Phone'), T('Email'), T('Address'), T('Hours'), T('Website'), T('Notes')],
    rows: sortShops(Vault.list('shop').filter(o => shopKind(o) === kind)).map(o => [o.name, o.services || '', o.contact || '', o.phone || '', o.email || '', o.address || '', o.hours || '', o.url || '', o.notes || '']), empty: 'None entered yet.'
  }); };
  const inventoryTable = () => sections.push({
    heading: 'Current inventory', cols: [...vcol, T('Item'), T('Category'), T('Brand'), T('Model'), T('Serial'), T('Location'), T('Installed'), T('Warranty until'), T('Manuals'), T('Link'), T('Notes')],
    rows: get('inventory').sort((a, b) => (a.category || '\uffff').localeCompare(b.category || '\uffff') || a.name.localeCompare(b.name)).map(o => [...vval(o), o.name, o.category || '', o.brand || '', o.model || '', o.serial || '', o.location || '',
      [niceDate(o.installed), o.installer].filter(Boolean).join(', '), niceDate(o.warranty), Vault.list('file', o.vehicleId).filter(f => f.parentId === o.id).map(f => f.caption || f.name).join('; '), o.url || '', o.notes || '']), empty: 'Nothing recorded yet.'
  });
  const videoTable = () => sections.push({
    heading: 'Video library', cols: [...vcol, T('Title'), T('Topic'), T('Link'), T('Notes')],
    rows: sortVideos(get('video')).map(o => [...vval(o), o.title, o.topic || '', o.url || '', o.notes || '']), empty: 'No videos saved yet.'
  });

  if (type === 'parts') partsTable('Parts list', parts);
  if (type === 'tobuy') partsTable('Still to buy', buyNext());
  if (type === 'priority') { priorityTable(); partsTable('Still to buy, most urgent first', buyNext()); }
  if (type === 'pricing') { budgetTable(); groupTable('Parts by category', 'Category', 'category', 'No category'); }
  if (type === 'source') groupTable('Cost by source', 'Source', 'source', 'No source');
  if (type === 'vehicle') vehicleTable();
  if (type === 'owners') ownerTable();
  if (type === 'rentals') rentalTable();
  if (type === 'shops') shopTable();
  if (type === 'inventory') inventoryTable();
  if (type === 'videos') videoTable();
  if (type === 'full') { vehicleTable(); budgetTable(); priorityTable(); groupTable('Parts by category', 'Category', 'category', 'No category');
    groupTable('Cost by source', 'Source', 'source', 'No source'); partsTable('Parts list', parts); rentalTable(); inventoryTable(); ownerTable(); videoTable(); }

  return { title: REPORTS[type][0], subject: type === 'shops' ? 'Shared contacts' : multi ? 'All vehicles' : vehicles[0] ? vehicleName(vehicles[0]) : '', sections };
}
function sortOwners(list) { return list.sort((a, b) => (b.from || b.to || '').localeCompare(a.from || a.to || '')); }

function sortVideos(list) { return list.sort((a, b) => (a.topic || '\uffff').localeCompare(b.topic || '\uffff') || a.title.localeCompare(b.title)); }

// Split text into plain pieces and web links.
function findLinks(text) {
  const out = []; let at = 0;
  for (const m of String(text).matchAll(/\b(?:https?:\/\/|www\.)[^\s<>"]+/gi)) {
    let raw = m[0].slice(0, 2000), end = raw.length, open = 0;
    for (const c of raw) open += c === '(' ? 1 : c === ')' ? -1 : 0;
    // Drop closing punctuation that belongs to the sentence, but keep brackets that belong to the address.
    while (end && (".,;:!?'}]".includes(raw[end - 1]) || (raw[end - 1] === ')' && open < 0))) { if (raw[end - 1] === ')') open++; end--; }
    raw = raw.slice(0, end);
    const url = parseUrl(raw); if (!url) continue;
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ text: raw, url }); at = m.index + raw.length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

const cellText = (c, v) => v == null || v === '' ? '' : c.money ? money(v) : String(v);

function reportCSV(rep) {
  const cell = (c, v) => {
    if (v == null) return '';
    if (c && c.money && typeof v === 'number') return (v / 100).toFixed(2);
    let s = String(v);
    // Stop a spreadsheet from running typed text as a formula; leave plain numbers and phone numbers alone.
    if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s().-]+$/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const many = rep.sections.length > 1, out = [];
  for (const s of rep.sections) {
    if (many) { if (out.length) out.push(''); out.push(cell(null, s.heading)); }
    out.push(s.cols.map(c => cell(null, c.h)).join(','));
    for (const r of s.rows) out.push(r.map((v, i) => cell(s.cols[i], v)).join(','));
    if (s.foot && s.rows.length) out.push(s.foot.map((v, i) => cell(s.cols[i], v)).join(','));
  }
  return '\ufeff' + out.join('\r\n') + '\r\n';
}

// The PDF's built-in font covers Western European letters only.
let pdfLost = false;
function pdfText(s) {
  s = String(s).replace(/[\u202f\u2009\u00a0]/g, ' ').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-').replace(/\u2026/g, '...').replace(/\t/g, ' ');
  return s.replace(/[^\n\x20-\x7e\xa1-\xff\u20ac]/gu, ch => {
    const base = ch.normalize('NFKD').replace(/\p{M}/gu, '');
    if (/^[\x20-\x7e]+$/.test(base)) return base;
    pdfLost = true; return '?';
  });
}
// A PDF cell is one tap target, so it opens the first link it contains.
const cellLink = (s, d) => { const v = s.rows[d.row.index][d.column.index]; return typeof v === 'string' ? findLinks(v).find(p => p.url)?.url : null; };
const PAD = { top: 1.8, right: 1.8, bottom: 1.8, left: 1.8 };
const DOTS = { Critical: [217, 38, 38], High: [245, 124, 0], Moderate: [246, 200, 0], Low: [46, 158, 79], Goals: [30, 111, 217] };
const dotOf = (s, d) => d.section === 'body' && s.rows.length && s.cols[d.column.index].dot && DOTS[String(s.rows[d.row.index][d.column.index]).split(' (')[0]];
function reportPDF(rep) {
  pdfLost = false;
  const wide = rep.sections.some(s => s.cols.length > 7);
  const doc = new jspdf.jsPDF({ orientation: wide ? 'landscape' : 'portrait', unit: 'mm', format: 'letter' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  doc.setProperties({ title: pdfText(rep.title) });
  doc.setFont('helvetica', 'bold').setFontSize(18).setTextColor(20, 32, 30).text(pdfText(rep.title), 14, 18);
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(90);
  const sub = doc.splitTextToSize(pdfText([rep.subject, new Date().toLocaleDateString(undefined, { dateStyle: 'long' })].filter(Boolean).join('  |  ')), W - 28);
  doc.text(sub, 14, 25);
  let y = 28 + sub.length * 4;
  for (const s of rep.sections) {
    if (y > H - 40) { doc.addPage(); y = 18; }
    if (rep.sections.length > 1) { doc.setFont('helvetica', 'bold').setFontSize(12).setTextColor(20, 32, 30).text(pdfText(s.heading), 14, y + 3); y += 6; }
    const conv = (r, c) => r.map((v, i) => pdfText(cellText(c[i], v)));
    doc.autoTable({
      startY: y, margin: { left: 14, right: 14, bottom: 16 }, theme: 'plain',
      head: [s.cols.map(c => ({ content: c.h, styles: { halign: c.right ? 'right' : 'left' } }))],
      body: s.rows.length ? s.rows.map(r => conv(r, s.cols)) : [[{ content: s.empty || '', colSpan: s.cols.length }]],
      foot: s.foot && s.rows.length ? [conv(s.foot, s.cols).map((t, i) => ({ content: t, styles: { halign: s.cols[i].right ? 'right' : 'left' } }))] : undefined,
      didParseCell: d => { if (dotOf(s, d)) d.cell.styles.cellPadding = { ...PAD, left: 5 }; if (d.section === 'body' && s.rows.length && cellLink(s, d)) d.cell.styles.textColor = [18, 89, 140]; },
      didDrawCell: d => { const dot = dotOf(s, d); if (dot) doc.setFillColor(...dot).circle(d.cell.x + 2.8, d.cell.y + 3.2, 1.1, 'F'); const u = d.section === 'body' && s.rows.length && cellLink(s, d); if (u) doc.link(d.cell.x, d.cell.y, d.cell.width, d.cell.height, { url: u }); },
      showFoot: 'lastPage', rowPageBreak: 'avoid',
      styles: { fontSize: wide ? 8 : 9, cellPadding: 1.8, textColor: [30, 40, 38], overflow: 'linebreak', lineColor: [214, 221, 219] },
      bodyStyles: { lineWidth: { bottom: 0.2 } },
      headStyles: { fillColor: [18, 74, 60], textColor: 255 }, footStyles: { fontStyle: 'bold', fillColor: [234, 239, 237] },
      columnStyles: Object.fromEntries(s.cols.map((c, i) => [i, { halign: c.right ? 'right' : 'left', ...(c.w && s.rows.length ? { cellWidth: c.w } : {}) }]))
    });
    y = doc.lastAutoTable.finalY + 9;
  }
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) doc.setPage(i).setFont('helvetica', 'normal').setFontSize(8).setTextColor(120).text(`Page ${i} of ${n}`, W - 14, H - 8, { align: 'right' });
  return { blob: doc.output('blob'), lost: pdfLost };
}
