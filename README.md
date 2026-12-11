# openCard

Open-source, local-first bullet outliner, FSRS v5 spaced repetition engine, 3-phase Exam Scheduler, Pomodoro timer, and installable PWA.

No central database, no forced accounts, and zero configuration needed to start.

## Live App

Try openCard directly on GitHub Pages: **[https://michall646.github.io/opencard/](https://michall646.github.io/opencard/)** — zero setup required, stored offline in your browser's IndexedDB, and installable as a PWA.

## Quick Start (Zero Config)

```bash
git clone https://github.com/michall646/opencard.git
cd opencard
npm install
npm run dev
```

Open `http://localhost:5173` — everything is stored locally in IndexedDB and works offline.

## Self-Host with Docker (1 Command)

```bash
docker compose up -d --build
```

Then open `http://localhost:8080` (can also be installed as a desktop/mobile PWA).

## Install as a PWA (Mobile & Desktop)

- **Android (Chrome / Edge):** Open the browser menu and tap **Install app** (or **Add to Home screen**) to run openCard offline in its own app window.
- **iOS / iPadOS (Safari):** Tap **Share → Add to Home Screen**.
- **Desktop (Chrome / Edge):** Click the install icon in the address bar.

> **Android Chrome edge-to-edge tip:** Chrome on Android currently keeps installed standalone PWAs out of edge-to-edge mode by default, which shows a solid bar beneath the navigation area. For the best edge-to-edge experience on Android Chrome:
> 1. Open `chrome://flags/#web-app-short-edges-cutout-mode` (or search **Web App Short Edges Cutout Mode** in `chrome://flags`).
> 2. Set it to **Enabled (Standalone also enabled)** (or **Enabled** if only one option is shown).
> 3. Tap **Relaunch**, then reopen openCard from your home screen.

## BYOS Multi-Device Sync (Bring Your Own Storage)

Click **Local / Synced** in the top bar to connect your own storage with zero backend setup:
- **GitHub Repository:** Sync `opencard-sync.json` to your own private GitHub repo using a fine-grained Personal Access Token (stored only in your browser).
- **Cloud Folder / Snapshot Merge:** Link a sync file inside your **Google Drive, Dropbox, iCloud, or Syncthing** folder (Chromium desktop) or export/merge `opencard-sync.json` snapshots on any device/mobile browser using HLC conflict resolution.

### Adding More Sync Providers
All storage backends implement the `SyncAdapter` interface in `src/lib/sync/types.ts` and register in `src/lib/sync/registry.ts`.

## Checks

```bash
npm run lint
npm test
npm run build
```

## Privacy & License

- [Privacy Policy](./PRIVACY.md) — Local-first storage details and optional external connections.
- [MIT License](./LICENSE) — Open-source under the MIT License.
