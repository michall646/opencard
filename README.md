<div align="center">
  <img src="./public/pwa-192x192.png" alt="openCard logo" width="72" height="72" />
  <h1>openCard</h1>
  <p><strong>Take notes. Turn them into flashcards as you type. Remember what matters.</strong></p>
  <p>
    A free, open-source, offline-first study workspace — no account, no subscription, and your notes never leave your device unless you choose to sync.
  </p>
  <p>
    <a href="https://michall646.github.io/opencard/"><strong>Try Live App →</strong></a> ·
    <a href="#features">Features</a> ·
    <a href="#install-on-your-phone-or-desktop">Install as an App</a> ·
    <a href="#private-by-default-sync-your-way">Sync & Privacy</a> ·
    <a href="#for-developers--self-hosting">Self-Host</a>
  </p>
</div>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hero-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hero-light.png" />
    <img src="./docs/assets/hero-light.png" alt="openCard workspace showing structured notes, inline flashcards, and math formulas" width="100%" />
  </picture>
</p>

---

## How It Works

Write structured notes like you normally would, add a simple symbol to turn any line into a flashcard on the spot, and click **Study** to start reviewing right away.

<p align="center">
  <img src="./docs/assets/study-flow.gif" alt="openCard workflow: from structured notes into a spaced-repetition review session" width="100%" />
</p>

---

## Features

### Notes & Flashcards, Together

Organize classes and topics in folders, pin your active notes, jot down thoughts in **Daily Notes**, and link related pages together with `[[Page Links]]`, `#tags`, highlights, tables, LaTeX math, and live embeds.

Turn any bullet into a flashcard without switching apps:

| Card Type | How to Write It | What It Creates |
| :--- | :--- | :--- |
| **Basic** | `Question :: Answer` | One front-to-back flashcard |
| **Both Ways** | `Term <> Definition` | Two cards — tests you in both directions |
| **Fill-in-the-Blank (Cloze)** | `During LTP, {{c1::NMDA receptors}} open...` | Hides the bracketed phrase as a blank |
| **Multi-line List** | `Stages :::` *(with nested bullets below)* | Tests you on the nested steps together |
| **Image Occlusion** | Upload an image and draw mask boxes | Hides labels on anatomy, maps, or diagrams |
| **Table Flashcards** | Insert a table and toggle study columns | Quizzes you row-by-row or cell-by-cell |

### Smart Spaced Repetition

openCard schedules each card using adaptive spaced repetition (**FSRS**), bringing concepts back right before you are likely to forget them. Pick a pace that fits your workload (*Light*, *Balanced*, *High Recall*, or *Pure FSRS*), practice with optional **type-in answer checking**, fly through sessions with keyboard shortcuts, and stay focused with the built-in **Pomodoro timer**.

<p align="center">
  <img src="./docs/assets/flashcard-review.png" alt="Flashcard review session showing a revealed LaTeX math card and FSRS rating buttons" width="100%" />
</p>

### Exam Mode & Practice Quizzes

Have an upcoming test? Set your exam date and choose which folders or notes to cover. openCard ramps up your daily reviews ahead of test day with a visual **Study Plan Forecast**, and lets you test yourself anytime with timed **Practice Quizzes** (multiple choice, type-in, or recall).

<p align="center">
  <img src="./docs/assets/exam-scheduler.png" alt="Exam Mode showing countdown, daily study plan forecast chart, and practice quiz launch" width="100%" />
</p>

### Progress & Study Stats

Keep momentum with daily card and study-minute goals, active streaks, a 365-day **Study Activity Heatmap**, retention trends, and deck-by-deck mastery breakdowns.

<p align="center">
  <img src="./docs/assets/stats-dashboard.png" alt="Statistics dashboard with daily goals, streak counter, study metrics, and activity heatmap" width="100%" />
</p>

### Themes & Mobile Experience

Make your workspace comfortable for late-night cramming or bright library sessions with **12 built-in themes** (*Default Light/Dark*, *Warm Paper*, *Nord Snow/Polar*, *Catppuccin Latte/Mocha*, *Solarized Light/Dark*, *OLED True Black*, and *High Contrast*), optional custom CSS snippets, and **5 interface languages** (English, Polish, German, Spanish, and French).

<p align="center">
  <img src="./docs/assets/themes-showcase.png" alt="openCard running in Warm Paper, Nord Polar, Catppuccin Mocha, and Solarized Light themes" width="100%" />
</p>

openCard works offline on your phone, tablet, or laptop with a mobile-friendly editor toolbar, responsive flashcard review, and installable app support.

<p align="center">
  <img src="./docs/assets/mobile-preview.png" alt="openCard mobile PWA views: note editor, active recall review, and decks overview" width="100%" />
</p>

### Optional AI Study Helper (Bring Your Own Key)

AI features are **off by default**. If you want extra help, connect your own API key (OpenAI, Google Gemini, Anthropic Claude, OpenRouter, OpenCode, local Ollama / LM Studio, and more) in Settings to unlock:

- **AI Tutor:** Ask questions about the note or flashcard you are studying.
- **Card Generation:** Draft flashcards from your notes and preview before adding them.
- **Card Doctor & Teach-Back:** Improve tricky cards or explain concepts in your own words for feedback.

---

## Private by Default, Sync Your Way

- **Local-First & Offline:** Everything is stored directly in your browser's database (IndexedDB). No central server, no accounts, no ads, and no tracking.
- **Easy Import & Export:** Bring your existing **Anki (`.apkg`, `.csv`, `.tsv`)**, **Markdown (`.md`)**, or JSON backups right in, and export your full workspace anytime.
- **Optional Multi-Device Sync:** Click **Local / Synced** in the top bar whenever you want to sync across devices using your own storage:
  - **GitHub Repository:** Sync to your own private GitHub repo using a fine-grained Personal Access Token (stored only in your browser).
  - **Cloud Folder / Snapshot File:** Link a sync file in your **Google Drive, Dropbox, iCloud, or Syncthing** folder, or merge snapshot files manually on any browser.

---

## Get Started

### Option 1 — Open in Your Browser (Instant)

Launch the live app directly on GitHub Pages with zero setup:

**[https://michall646.github.io/opencard/](https://michall646.github.io/opencard/)**

### Option 2 — Install on Your Phone or Desktop

Install openCard as an offline app from your browser:

- **Android (Chrome / Edge):** Open the browser menu and tap **Install app** (or **Add to Home screen**).
- **iOS / iPadOS (Safari):** Tap **Share → Add to Home Screen**.
- **Desktop (Chrome / Edge):** Click the install icon in the address bar.

<details>
<summary>Tip for Android Chrome users: full edge-to-edge display</summary>

Chrome on Android currently keeps installed standalone web apps out of edge-to-edge mode by default, showing a solid bar beneath the navigation area. For the best edge-to-edge experience:

1. Open `chrome://flags/#web-app-short-edges-cutout-mode` (or search **Web App Short Edges Cutout Mode** in `chrome://flags`).
2. Set it to **Enabled (Standalone also enabled)** (or **Enabled** if only one option is shown).
3. Tap **Relaunch**, then reopen openCard from your home screen.

</details>

---

## For Developers & Self-Hosting

<details>
<summary>Run locally, self-host with Docker, run checks, or add a sync provider</summary>

### Quick Start (Local Development)

```bash
git clone https://github.com/michall646/opencard.git
cd opencard
npm install
npm run dev
```

Open `http://localhost:5173` — everything runs locally in IndexedDB and works offline.

### Self-Host with Docker (1 Command)

```bash
docker compose up -d --build
```

Then open `http://localhost:8080` (can also be installed as a desktop or mobile PWA).

### Checks

```bash
npm run lint
npm test
npm run build
```

### Adding More Sync Providers

All storage backends implement the `SyncAdapter` interface in [`src/lib/sync/types.ts`](./src/lib/sync/types.ts) and register in [`src/lib/sync/registry.ts`](./src/lib/sync/registry.ts).

</details>

---

## Privacy & License

- [Privacy Policy](./PRIVACY.md) — Local-first storage details and optional external connections.
- [MIT License](./LICENSE) — Open-source under the MIT License.
