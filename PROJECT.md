# openCard — Project Plan

Open-source, local-first bullet outliner + FSRS spaced repetition + exam & Pomodoro PWA.

## Architecture Decisions (Frozen Contracts)
1. **Local-First Storage:** IndexedDB via Dexie (`src/db/database.ts`) is the primary client read/write source.
2. **Unified Tree Model:** Folders, Documents, Bullets, and Live Embeds share a unified node tree table (`src/types/domain.ts`) ordered by fractional indexing (`orderKey`) and soft-deleted via `deletedAt` tombstones.
3. **Spaced Repetition:** FSRS v5 via `ts-fsrs`.
4. **UI & Mobile:** React + Tailwind CSS v4 + shadcn/ui (`new-york`) + `vite-plugin-pwa`.

---

## Vertical Slices Checklist

- [x] **Slice 0 — Repo Foundation:** Vite + React + TS, Tailwind v4 + shadcn/ui, Dexie schema, domain types, PWA config, Vitest.
- [x] **Slice 1 — Walking Skeleton:** Collapsible folder/document sidebar, Daily Notes, command palette (`Ctrl+K`), basic bullet editing persisted to Dexie, light/dark mode.
- [x] **Slice 2 — Core Study Loop:** Outliner (`Tab`/`Shift+Tab`, `Alt+Up/Down`, reorder, collapse, zoom/hoist, mobile keyboard bar) + flashcard parser (`::`, `>>`, `==`, `<<`, `<>`, `:::`, `{{cloze}}`) + FSRS review queue (`Forgot`/`Hard`/`Good`/`Easy`, `b` bury, `ArrowLeft` previous, edit-in-place).
- [x] **Slice 3 — Exam & Pomodoro:** Exam Date Scheduler (alters FSRS retention + clamps intervals before exam date, pulls future cards forward) + Practice Quiz tab + persistent Pomodoro pill + study telemetry.
- [x] **Slice 4 — Power Features:** `[[References]]`, backlinks panel, live Embeds (transclusion), Markdown/JSON export.
- [x] **Slice 5 — Multi-Device Sync (BYOS):** Pluggable `SyncAdapter` architecture, HLC snapshot merge + tombstones, GitHub Private Repo sync adapter, Cloud Folder / Snapshot merge adapter, Docker + README setup.

## Pure Logic Test Targets (Vitest)
- Tree operations & fractional index generation
- Inline flashcard syntax parser (`::`, `<<`, `<>`, `:::`, `{{c1::...}}`)
- FSRS scheduling & sibling burying
- Sync merge / HLC conflict resolution
