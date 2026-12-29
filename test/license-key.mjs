// Tests run on builds that trust a throwaway key pair made by the test build. This opens every test browser with a license from it.
import { chromium as real } from 'playwright-core'; import fs from 'node:fs'; import crypto from 'node:crypto';
const pair = JSON.parse(fs.readFileSync('test-build/license-test-pair.json', 'utf8')), L = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const code = bytes => { let bits = ''; for (const b of bytes) bits += b.toString(2).padStart(8, '0'); return bits.match(/.{1,5}/g).map(x => L[parseInt(x.padEnd(5, '0'), 2)]).join('').match(/.{1,5}/g).join('-'); };
export const creatorKey = 'RPC-' + code(Buffer.from(pair.d, 'base64url'));
export const makeKey = ({ name = 'Tester', issued = 20000, expires = 0, kind = 0, jwk = pair } = {}) => {
  const body = Buffer.concat([Buffer.from([1, kind, issued >> 8, issued & 255, expires >> 8, expires & 255]), crypto.randomBytes(4), Buffer.from(name)]);
  const sig = crypto.sign('sha256', Buffer.concat([Buffer.from('restoration-planner-license:'), body]), { key: crypto.createPrivateKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return 'RPK-' + code(Buffer.concat([body, sig]));
};
const key = makeKey();
export const chromium = { launch: async o => {
  const b = await real.launch(o), make = b.newContext.bind(b);
  b.newContext = async (opts = {}) => { const { unlicensed, ...rest } = opts, c = await make(rest); if (!unlicensed) await c.addInitScript(k => { try { if (!localStorage.getItem('license')) localStorage.setItem('license', k); } catch { /* sandboxed frame */ } }, key); return c; };
  return b;
} };
// The version that is live now, for upgrade tests, made to trust the test pair.
export const previous = () => { if (!fs.existsSync('/tmp/old.html')) return null; const pub = JSON.parse(fs.readFileSync('src/license-public.json')); return Buffer.from(fs.readFileSync('/tmp/old.html', 'utf8').replace(pub.x, pair.x).replace(pub.y, pair.y).replace(/script-src [^;]*;/, "script-src 'unsafe-inline' 'wasm-unsafe-eval';")); };
