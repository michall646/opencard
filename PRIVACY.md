# Privacy Policy for openCard

**Effective Date:** December 2026

## Overview (Local-First by Default)

openCard is a local-first web application and Progressive Web App (PWA) designed to run entirely in your browser. By default:

- There is **no central backend server** operated by openCard for storing your notes or study history.
- There are **no user accounts** required to use the app.
- There are **no advertisements, no third-party analytics, and no tracking cookies**.

## Data Stored Locally on Your Device

All workspace data is stored locally inside your browser and never leaves your device unless you explicitly enable an external integration or export a file:

- **IndexedDB (`opencard-db`):** Stores your folders, notes, flashcards, FSRS scheduling state, review logs, exam plans and quiz history, Pomodoro logs, sync outbox records, and offline image media assets.
- **`localStorage` / `sessionStorage`:** Stores your app settings, theme preferences, custom CSS snippets, onboarding progress, and—when configured by you—GitHub sync credentials and AI provider API keys. When **Session only** is enabled for AI Tutor settings, your AI key and configuration are stored in `sessionStorage` rather than `localStorage`.

## Optional User-Initiated External Connections

openCard makes **zero outbound network requests** by default. External connections happen only when you explicitly configure and trigger them:

1. **GitHub Repository Sync (BYOS):** If you configure GitHub sync, your browser connects directly to `https://api.github.com` using the repository details and fine-grained Personal Access Token (PAT) you provide to read and write your sync snapshot/delta files. Data stored in your GitHub repository is governed by GitHub's Privacy Statement.
2. **AI Tutor & Card Generation (BYOK):** AI features are disabled by default. When enabled and triggered by you, relevant note or card context is sent directly to the AI provider endpoint you select (such as OpenAI, Google Gemini, Anthropic, OpenRouter, OpenCode, xAI, Groq, Mistral, DeepSeek, Together AI, Fireworks AI, local Ollama / LM Studio, or a custom OpenAI-compatible URL). Your prompts and context are governed by that provider's terms and privacy policy. Note that when `/api/opencode` (or a configured OpenCode proxy such as the GitHub Pages deployment's proxy) is used, OpenCode requests pass through that reverse proxy (nginx, Vite, or Vercel).
3. **Online Google Fonts (Opt-in):** Off by default. If you enable **Allow online Google Fonts** in *Settings → Editor & Reading*, your browser requests font stylesheets and font files from Google Fonts (`https://fonts.googleapis.com`).
4. **Local Cloud Folder / Snapshot Sync & Import/Export:** Manual snapshot merge, File System Access folder sync, Markdown/JSON export, and Anki (`.apkg`, `.csv`, `.tsv`) import/export operate strictly on local browser files and downloads; openCard does not connect directly to Google Drive, Dropbox, or iCloud APIs.

## Your Controls & Data Deletion

You have full control over your local data inside openCard:

- **Export anytime:** Download a full JSON backup (including media), Markdown notes, or Anki-compatible TSV/CSV files in *Settings → Data & More*.
- **Pause or clear study statistics:** Disable activity tracking or delete review, Pomodoro, and exam history logs in *Settings → Stats & Privacy*.
- **Delete all local data:** Erase all IndexedDB workspace data via *Settings → Data & More → Clear Local Workspace*, or clear site storage in your browser settings.

## Security Notes

- API keys and GitHub Personal Access Tokens saved in browser storage are readable by scripts running on the same origin and anyone with access to your device/browser profile.
- Use fine-grained, least-privilege tokens (scoped only to your private sync repository), enable **Session only** for AI keys on shared devices, and only import custom CSS snippets from sources you trust.

## AI Output & Warranty Disclaimer

- AI-generated explanations, hints, grading, and flashcards are produced by third-party models and may contain inaccuracies; always verify important study material.
- openCard is provided **"AS IS"**, without warranty of any kind, under the [MIT License](./LICENSE).

## Self-Hosted Instances & Contact

If you access openCard hosted by a third party rather than running it locally yourself, that host operator controls web server access logs and any server-side proxy configuration.

For privacy questions or to report issues in the openCard project, please open an issue at `https://github.com/michall646/opencard/issues`.
