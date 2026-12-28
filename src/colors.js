// ---- App color ----
// The person picks one color. Every other shade is worked out from it and moved lighter or darker until text on it is easy to read.
const APP_COLORS = [['Green', ''], ['Teal', '#0b6e77'], ['Blue', '#1d5fbf'], ['Navy', '#1b2f57'], ['Purple', '#5b3a94'], ['Burgundy', '#6d1f32'], ['Red', '#b3202a'], ['Orange', '#d9641e'], ['Yellow', '#f2c230'], ['Brown', '#6b4a2f'], ['Gray', '#5c6670'], ['Black', '#1c1e21']];
const isAppColor = c => /^#[0-9a-f]{6}$/i.test(c || '');
const channels = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
function toHSL(hex) {
  const [r, g, b] = channels(hex), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (!d) return [0, 0, l];
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
}
function fromHSL(h, s, l) {
  const a = s * Math.min(l, 1 - l), f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return '#' + f(0) + f(8) + f(4);
}
// WCAG contrast between two colors, from 1 (the same) to 21 (black on white).
function contrast(a, b) {
  const lum = hex => { const [r, g, b] = channels(hex).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function appPalette(color, dark) {
  const [h, s, l] = toHSL(color), shade = (most, light) => fromHSL(h, Math.min(s, most), light);
  // Starts at a lightness and moves it one way until the color stands out enough from all the backgrounds.
  const readable = (most, from, step, need, on) => { let x = from; while (x > 0 && x < 1 && on.some(b => contrast(shade(most, x), b) < need)) x += step; return shade(most, Math.min(1, Math.max(0, x))); };
  const p = dark
    ? { bg: shade(0.35, 0.08), panel: shade(0.25, 0.125), soft: shade(0.28, 0.18), line: shade(0.2, 0.25), ink: shade(0.2, 0.92), top: shade(0.8, Math.min(l, 0.2)) }
    : { bg: shade(0.4, 0.92), panel: '#ffffff', soft: shade(0.4, 0.875), line: shade(0.25, 0.8), ink: shade(0.25, 0.1), top: color.toLowerCase() };
  const on = [p.bg, p.panel, p.soft];
  p.muted = dark ? readable(0.14, 0.62, 0.01, 5, on) : readable(0.14, 0.38, -0.01, 5, on);
  p.accent = dark ? readable(0.75, Math.max(l, 0.6), 0.01, 6, on) : readable(1, Math.min(l, 0.45), -0.01, 5, on);
  p.on = dark ? shade(0.6, 0.08) : '#ffffff';
  p.topink = contrast('#ffffff', p.top) >= 4.5 ? '#ffffff' : '#000000';
  return p;
}
function appColor() { let c = ''; try { c = localStorage.getItem('color') || ''; } catch {} return isAppColor(c) ? c.toLowerCase() : ''; }
function saveAppColor(c) { try { if (c) localStorage.setItem('color', c); else localStorage.removeItem('color'); } catch {} applyTheme(); }
// Sets the shades on the page. With no color chosen, the stylesheet's own green stays.
function applyColor(color, dark) {
  const p = color ? appPalette(color, dark) : null;
  for (const k of ['bg', 'panel', 'soft', 'line', 'ink', 'muted', 'accent', 'on', 'top', 'topink']) if (p) document.documentElement.style.setProperty('--' + k, p[k]); else document.documentElement.style.removeProperty('--' + k);
  return p ? p.top : dark ? '#101615' : '#123f35';
}
function colorPicker() {
  const now = () => appColor(), name = h('p.hint', { role: 'status' }), box = h('div.swatches', { role: 'group', 'aria-label': 'Main color' });
  const own = h('input', { type: 'color', 'aria-label': 'Pick any main color' }), ownBox = h('label.ownpaint', own, h('span', 'Any color'));
  const buttons = APP_COLORS.map(([label, c]) => h('button', { type: 'button', title: label, 'aria-label': label, onclick: () => { saveAppColor(c); show(); } }));
  buttons.forEach((b, i) => { b.style.background = APP_COLORS[i][1] || '#123f35'; });
  function show() {
    const c = now(), i = APP_COLORS.findIndex(x => x[1] === c);
    buttons.forEach((b, n) => b.setAttribute('aria-pressed', String(n === i)));
    ownBox.classList.toggle('on', i < 0); own.value = c || '#123f35';
    name.textContent = i < 0 ? 'Your own color' : APP_COLORS[i][0] + (i ? '' : ' (original)');
  }
  own.addEventListener('input', () => { saveAppColor(own.value); show(); });
  box.append(...buttons, ownBox); show();
  return h('div', h('h3', 'Main color'), box, name, h('p.hint', 'Text and buttons adjust so they stay easy to read in light and dark. Each device keeps its own color.'));
}
