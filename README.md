# Restoration Planner

One web app for iPhone, iPad, Android and Windows. It works offline and has no server of its own: your data stays in the browser, encrypted, plus any cloud storage you connect.

## Use it on Windows now
Double-click `docs/index.html` and open it in Edge or Chrome.

## Put it on phones
Phones need the app at an https web address. Upload everything inside `docs/` to any static web host (GitHub Pages, Netlify, Cloudflare Pages). The files hold no personal data. Then open the address and:

- iPhone or iPad: Safari, Share, Add to Home Screen. Do this before entering data, because the installed app has its own storage.
- Android: Chrome menu, Add to Home screen.
- Windows: the install icon in the Edge or Chrome address bar.

If you started with the Windows file, use Settings, Save a backup, then Open a backup in the hosted app.

## Cloud storage
- Dropbox (all devices, automatic): the app pulls on opening and sends changes as you make them, files included. The app key is already built in. To use a different Dropbox app:
  1. At https://www.dropbox.com/developers/apps/create choose Scoped access, then App folder, and any name.
  2. On the Permissions tab turn on `files.metadata.read`, `files.content.read` and `files.content.write`, then Submit.
  3. Copy the App key from the Settings tab into `DROPBOX_KEY` in `src/cloud.js` and rebuild. The key is public; never share the App secret.
- Windows (Edge or Chrome): Settings, Create a synced file, and save it inside your OneDrive, Google Drive, Dropbox or iCloud folder. Changes copy to it while the app is open.
- Phones: Save a backup and pick your cloud app; Open a backup on another device. Devices merge, and the newest edit of each item wins.

## Photos, videos and manuals
- Uploads are encrypted and stored on the device. Limits: 300 MB per video, 100 MB per PDF. Photos are resized to 2400 pixels.
- Save a backup asks whether to include them. The Windows synced file never does, to keep it small.
- PDF manuals open in the built-in reader. Very old or unusual PDFs may need Save a copy.

## Paint colors
- On the Vehicle page, upload a photo, mark the painted body once, then tap a color. Everything runs on the device.
- The marked area is an encrypted black and white picture kept beside the photo (`src/paint.js`).

## Barcodes
- Parts, Scan a barcode: use a USB or Bluetooth scanner, the phone camera, a photo, or type the number. On the Parts page a scanner works without pressing anything.
- Codes are read on the device (zxing-wasm, MIT). Store barcodes hold only a product number; the app remembers what you typed for it.

## Sharing a vehicle
- Vehicle page, Share: makes an encrypted file for one person, view only or view and edit, opened with a 12-digit PIN the app makes up. The other person uses Open a shared vehicle.
- There is no server, so updates and the other person's changes travel as new files. The owner sees a list of changes and accepts them.
- Received records get new ids, so a file cannot touch the person's own vehicles (`src/share.js`). The owner's app refuses changes from a view only share.
- A copy that was sent cannot be taken back.

## License keys
- The app opens only with a license key. Keys are signed (ECDSA P-256) and checked on the device, with no server. `src/license-public.json` holds the public half.
- The creator key is the private half. It is not in this repository and must never be added. Entering it in the app unlocks Settings, Make license keys.
- Keys cannot be tied to one device or canceled after they are sent; give them a last day instead. To replace a leaked creator key, put a new pair in place, which ends every earlier key.
- The check runs in the browser and this code is public, so a programmer could remove it from their own copy.

## Security
- AES-256-GCM encryption. PIN, password and backup password go through PBKDF2-SHA-256 with 600,000 rounds.
- With no PIN or password set, data is still encrypted, but anyone using that browser can open the app.
- Reports, backups, saved copies, synced files and connecting Dropbox all ask for the PIN or password first.
- Changing the backup password also changes the encryption key. Other devices ask for the new password once.
- Do not host other sites on the same github.io address: they would share this app's browser storage.
- Forgotten PINs and passwords cannot be recovered. Keep a backup and write down its password.
- CSV and PDF exports are not encrypted.

## Change the app
`npm install`, edit `src/`, raise `version` in `package.json` (shown in Settings), `npm run build` (writes `docs/`, needs Chrome), `npm test`. `test/security.mjs` holds the attack tests.
PDF output uses jsPDF and jsPDF-AutoTable (MIT). The PDF reader is PDF.js (Apache 2.0).
