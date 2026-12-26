# Restoration Planner

One web app for iPhone, iPad, Android and Windows. It works offline and has no server: your data stays in the browser, encrypted.

## Use it on Windows now
Double-click `docs/index.html` and open it in Edge or Chrome.

## Put it on phones
Phones need the app at an https web address. Upload everything inside `docs/` to any static web host (GitHub Pages, Netlify, Cloudflare Pages). The files hold no personal data. Then open the address and:

- iPhone or iPad: Safari, Share, Add to Home Screen. Do this before entering data, because the installed app has its own storage.
- Android: Chrome menu, Add to Home screen.
- Windows: the install icon in the Edge or Chrome address bar.

If you started with the Windows file, use Settings, Save a backup, then Open a backup in the hosted app.

## Cloud storage
- Windows (Edge or Chrome): Settings, Create a synced file, and save it inside your OneDrive, Google Drive, Dropbox or iCloud folder. Changes copy to it while the app is open.
- Phones: Save a backup and pick your cloud app; Open a backup on another device. Devices merge, and the newest edit of each item wins.

## Security
- AES-256-GCM encryption. PIN, password and backup password go through PBKDF2-SHA-256 with 600,000 rounds.
- With no PIN or password set, data is still encrypted, but anyone using that browser can open the app.
- Forgotten PINs and passwords cannot be recovered. Keep a backup and write down its password.
- CSV and PDF exports are not encrypted.

## Change the app
`npm install`, edit `src/`, `npm run build` (writes `docs/`, needs Chrome), `npm test`.
PDF output uses jsPDF and jsPDF-AutoTable (MIT).
