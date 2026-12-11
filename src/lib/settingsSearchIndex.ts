export type SettingsTabId =
  | 'general'
  | 'appearance'
  | 'editor'
  | 'scheduler'
  | 'stats'
  | 'syncing'
  | 'ai'
  | 'data'

export type LegacySettingsTab = 'profile' | 'language' | 'more'
export type SettingsTab = SettingsTabId | LegacySettingsTab

export function normalizeSettingsTab(tab?: SettingsTab): SettingsTabId {
  if (!tab || tab === 'profile' || tab === 'language') return 'general'
  if (tab === 'more') return 'data'
  return tab
}

export type AppearanceSubTab = 'themes' | 'customize' | 'snippets'

export interface SettingsSearchItem {
  id: string
  tab: SettingsTabId
  subTab?: AppearanceSubTab
  expandAdvanced?: boolean
  title: string
  description: string
  keywords: string[]
}

export const SETTINGS_TAB_LABELS: Record<SettingsTabId, string> = {
  general: 'General',
  appearance: 'Appearance',
  editor: 'Editor & Reading',
  scheduler: 'Scheduler',
  stats: 'Stats & Privacy',
  syncing: 'Syncing',
  ai: 'AI Tutor',
  data: 'Data & More',
}

export const SETTINGS_SEARCH_INDEX: SettingsSearchItem[] = [
  // General
  {
    id: 'display-name',
    tab: 'general',
    title: 'Display Name',
    description: 'Your name shown in the sidebar and profile header.',
    keywords: ['profile', 'name', 'student', 'user', 'account'],
  },
  {
    id: 'study-goal',
    tab: 'general',
    title: 'Study Focus / Goal',
    description: 'Personal study tagline displayed under your profile name.',
    keywords: ['profile', 'goal', 'focus', 'tagline', 'motto'],
  },
  {
    id: 'avatar-color',
    tab: 'general',
    title: 'Avatar Color',
    description: 'Accent color for your profile avatar badge.',
    keywords: ['profile', 'avatar', 'color', 'badge', 'initials'],
  },
  {
    id: 'daily-card-goal',
    tab: 'general',
    title: 'Daily Study Goal (Cards)',
    description: 'Adjust your daily flashcards goal with a slider or exact target.',
    keywords: ['daily goal', 'cards', 'target', 'slider', 'pace'],
  },
  {
    id: 'language',
    tab: 'general',
    title: 'Interface Language',
    description: 'Language for menus, buttons, and flashcard review controls.',
    keywords: ['locale', 'translation', 'english', 'polish', 'german', 'spanish', 'french', 'i18n'],
  },
  {
    id: 'pwa-install',
    tab: 'general',
    title: 'Install App (PWA) & Android Edge-to-Edge Tip',
    description:
      'Install openCard to your home screen and enable Chrome Android edge-to-edge display.',
    keywords: [
      'pwa',
      'install',
      'app',
      'android',
      'chrome',
      'flags',
      'edge to edge',
      'edge-to-edge',
      'home screen',
      'standalone',
      'navigation bar',
      'experimental',
    ],
  },
  {
    id: 'onboarding-replay',
    tab: 'general',
    title: 'Replay Tour & Setup Wizard',
    description: 'Reopen the interactive product walkthrough or initial setup wizard.',
    keywords: ['tour', 'onboarding', 'setup', 'wizard', 'guide', 'help'],
  },

  // Appearance
  {
    id: 'color-mode',
    tab: 'appearance',
    subTab: 'themes',
    title: 'Color Mode',
    description: 'Switch between Light, Dark, or automatic System theme.',
    keywords: ['dark', 'light', 'system', 'theme', 'mode'],
  },
  {
    id: 'theme-options',
    tab: 'appearance',
    subTab: 'themes',
    title: 'Accent Color, Corner Radius & Sidebar Surface',
    description: 'Quickly adjust accent color, roundness, and sidebar contrast for the active theme.',
    keywords: ['accent', 'radius', 'rounded', 'sharp', 'sidebar', 'flat', 'tinted'],
  },
  {
    id: 'theme-presets',
    tab: 'appearance',
    subTab: 'themes',
    title: 'Theme Presets & Custom Themes',
    description: 'Choose built-in themes, fork presets, or import/export theme JSON.',
    keywords: ['themes', 'presets', 'catppuccin', 'nord', 'oled', 'fork', 'custom theme'],
  },
  {
    id: 'theme-customize',
    tab: 'appearance',
    subTab: 'customize',
    title: 'Theme Token Customizer',
    description: 'Edit surface, semantic, cloze, highlight, and chart colors with WCAG contrast checks.',
    keywords: ['tokens', 'colors', 'wcag', 'contrast', 'cloze', 'highlights', 'rating'],
  },
  {
    id: 'css-snippets',
    tab: 'appearance',
    subTab: 'snippets',
    title: 'Custom CSS Snippets',
    description: 'Write, toggle, import, and export custom CSS rules.',
    keywords: ['css', 'snippets', 'custom styles', 'stylesheet'],
  },
  {
    id: 'safe-mode',
    tab: 'appearance',
    subTab: 'snippets',
    title: 'Safe Mode (Disable All CSS Snippets)',
    description: 'Temporarily bypass all custom CSS snippets without deleting them.',
    keywords: ['safe mode', 'css', 'bypass', 'reset styles'],
  },

  // Editor & Reading
  {
    id: 'allow-online-fonts',
    tab: 'editor',
    title: 'Allow Online Google Fonts',
    description: 'Opt in to loading Google Fonts when online; off by default for zero external requests.',
    keywords: ['google fonts', 'privacy', 'offline', 'web fonts', 'typography'],
  },
  {
    id: 'fonts',
    tab: 'editor',
    title: 'UI, Editor & Monospace Fonts',
    description: 'Choose system, Google, or custom CSS font families for UI, notes, and code.',
    keywords: ['font', 'typography', 'sans', 'serif', 'mono', 'inter', 'jetbrains'],
  },
  {
    id: 'editor-font-size',
    tab: 'editor',
    title: 'Base Editor Size & Line Height',
    description: 'Fine-tune reading font size (12–22px) and line spacing.',
    keywords: ['font size', 'text size', 'line height', 'leading', 'zoom', 'reading'],
  },
  {
    id: 'editor-max-width',
    tab: 'editor',
    title: 'Editor Max Width',
    description: 'Control document line measure from narrow (640px) to full width.',
    keywords: ['width', 'column', 'measure', 'narrow', 'wide', 'full width'],
  },
  {
    id: 'editor-density',
    tab: 'editor',
    title: 'Editor Density',
    description: 'Adjust vertical breathing room and scale (Compact, Comfortable, Large).',
    keywords: ['density', 'spacing', 'compact', 'comfortable', 'large'],
  },
  {
    id: 'outliner-indent',
    tab: 'editor',
    title: 'Outliner Indentation',
    description: 'Set how far nested bullets and embeds indent.',
    keywords: ['indent', 'indentation', 'nesting', 'outliner', 'bullets'],
  },
  {
    id: 'bullet-dots',
    tab: 'editor',
    title: 'Bullet Dots',
    description: 'Show bullet dots on all text lines, nested only, or hide them.',
    keywords: ['bullets', 'dots', 'outliner', 'hide dots'],
  },
  {
    id: 'insert-toolbar',
    tab: 'editor',
    title: 'Bottom Insert Toolbar',
    description: 'Control when the bottom block-insert bar appears (Focused, Always, Off).',
    keywords: ['toolbar', 'insert', 'bottom bar', 'floating'],
  },

  // Scheduler
  {
    id: 'scheduler-preset',
    tab: 'scheduler',
    title: 'Scheduler Preset',
    description: 'Pick Balanced (90%), Light (85%), High Recall (94%), or Pure FSRS.',
    keywords: ['fsrs', 'preset', 'balanced', 'high recall', 'light'],
  },
  {
    id: 'target-retention',
    tab: 'scheduler',
    title: 'Target Retention',
    description: 'Desired recall probability (75%–97%) driving FSRS intervals.',
    keywords: ['retention', 'fsrs', 'recall', 'interval', 'percentage'],
  },
  {
    id: 'daily-limits',
    tab: 'scheduler',
    title: 'Daily New & Review Limits',
    description: 'Cap new cards and maximum reviews per day (0 for unlimited).',
    keywords: ['new cards', 'max reviews', 'daily limit', 'cap', 'quota'],
  },
  {
    id: 'queue-order',
    tab: 'scheduler',
    title: 'Queue Order & New/Review Mix',
    description: 'Order due cards (Random, Most Overdue, Shortest) and mix new cards.',
    keywords: ['order', 'queue', 'random', 'overdue', 'interleave', 'reviews first'],
  },
  {
    id: 'learning-steps',
    tab: 'scheduler',
    title: 'Short-term Learning & Relearning Steps',
    description: 'Same-day warm-up intervals (e.g. 1m, 10m) before multi-day FSRS.',
    keywords: ['learning steps', 'relearning', 'short-term', 'intra-day', '1m', '10m'],
  },
  {
    id: 'advanced-scheduler',
    tab: 'scheduler',
    expandAdvanced: true,
    title: 'Max Interval, Day Start Hour & Session Limit',
    description: 'Configure maximum interval days, day rollover hour, and in-session timer.',
    keywords: ['maximum interval', 'day start', 'rollover', 'session limit'],
  },
  {
    id: 'leech-settings',
    tab: 'scheduler',
    expandAdvanced: true,
    title: 'Leech Threshold & Action',
    description: 'Detect repeatedly forgotten cards and suspend or warn on leeches.',
    keywords: ['leech', 'suspend', 'warn', 'lapses'],
  },
  {
    id: 'bury-siblings',
    tab: 'scheduler',
    expandAdvanced: true,
    title: 'Bury Sibling Cards & Interval Fuzzing',
    description: 'Defer sibling clozes/cards until tomorrow and randomize interval fuzz.',
    keywords: ['siblings', 'bury', 'cloze', 'fuzz', 'fuzzing'],
  },
  {
    id: 'custom-weights',
    tab: 'scheduler',
    expandAdvanced: true,
    title: 'Custom FSRS Weights',
    description: 'Paste 17, 19, or 21 custom FSRS optimizer weights.',
    keywords: ['fsrs weights', 'optimizer', 'w', 'parameters'],
  },

  // Stats & Privacy
  {
    id: 'tracking-enabled',
    tab: 'stats',
    title: 'Enable Study Statistics & Activity Tracking',
    description: 'Master toggle for recording review, Pomodoro, and exam history logs.',
    keywords: ['stats', 'tracking', 'privacy', 'analytics', 'pause'],
  },
  {
    id: 'privacy-controls',
    tab: 'stats',
    title: 'Response Timing, Session Analytics & Streaks',
    description: 'Granular toggles for per-card timing, fatigue charts, Pomodoro/Exam logs, and streaks.',
    keywords: ['response time', 'fatigue', 'pomodoro', 'exam', 'streaks', 'privacy'],
  },
  {
    id: 'goal-targets',
    tab: 'stats',
    title: 'Daily & Weekly Study Goal Targets',
    description: 'Set daily card goal, daily study minutes, weekly days, and retention benchmark.',
    keywords: ['daily goal', 'cards goal', 'minutes goal', 'weekly', 'retention benchmark'],
  },
  {
    id: 'stats-calibration',
    tab: 'stats',
    title: 'Idle Time Cap & Session Gap',
    description: 'Calibrate AFK outlier capping (seconds) and session split inactivity gap (minutes).',
    keywords: ['idle', 'afk', 'outlier', 'session gap', 'calibration'],
  },
  {
    id: 'clear-stats-history',
    tab: 'stats',
    title: 'Clear Study & Stats History',
    description: 'Delete recorded review, Pomodoro, and quiz logs without deleting notes or cards.',
    keywords: ['clear history', 'delete logs', 'reset stats'],
  },
  {
    id: 'privacy-policy',
    tab: 'stats',
    title: 'Privacy Policy & License',
    description: 'Local-first storage, optional external connections, and MIT License details.',
    keywords: ['privacy policy', 'legal', 'license', 'mit', 'gdpr', 'telemetry', 'cookies', 'data'],
  },

  // Syncing
  {
    id: 'sync-provider',
    tab: 'syncing',
    title: 'Sync Provider (GitHub / Cloud Folder / Snapshot)',
    description: 'Configure BYOS sync via GitHub repository, local cloud folder, or snapshot merge.',
    keywords: ['sync', 'github', 'byos', 'cloud', 'google drive', 'dropbox', 'icloud', 'snapshot'],
  },
  {
    id: 'github-sync-config',
    tab: 'syncing',
    title: 'GitHub Repository & Personal Access Token',
    description: 'Set owner, repo, branch, path, PAT, and contribution graph exclusion.',
    keywords: ['github', 'token', 'pat', 'branch', 'commit', 'delta'],
  },

  // AI Tutor
  {
    id: 'ai-provider',
    tab: 'ai',
    title: 'AI Provider & API Key (BYOK)',
    description: 'Connect OpenAI, Gemini, Anthropic, OpenRouter, OpenCode, Ollama, or custom endpoints.',
    keywords: ['ai', 'byok', 'api key', 'openai', 'gemini', 'claude', 'anthropic', 'ollama', 'openrouter', 'lm studio'],
  },
  {
    id: 'ai-model',
    tab: 'ai',
    title: 'AI Base URL & Model Picker',
    description: 'Configure custom endpoint URL, browse live models, and choose a chat model.',
    keywords: ['model', 'base url', 'endpoint', 'tutor', 'card generation'],
  },
  {
    id: 'ai-preferences',
    tab: 'ai',
    title: 'Tutor Style & AI Response Language',
    description: 'Pick Socratic, Concise, or Detailed style and override AI response language.',
    keywords: ['socratic', 'concise', 'detailed', 'tutor style', 'ai language'],
  },

  // Data & More
  {
    id: 'local-storage',
    tab: 'data',
    title: 'Local Storage & Persistence',
    description: 'View browser storage usage, quota, and persistent storage protection status.',
    keywords: ['storage', 'quota', 'persistent', 'indexeddb', 'disk', 'usage', 'images', 'space', 'eviction'],
  },
  {
    id: 'export',
    tab: 'data',
    title: 'Export Workspace (JSON, Markdown, Anki)',
    description: 'Download full backups with media, Markdown notes, or Anki TSV/CSV decks.',
    keywords: ['export', 'backup', 'download', 'markdown', 'json', 'anki', 'csv', 'tsv'],
  },
  {
    id: 'import',
    tab: 'data',
    title: 'Import Backup, Markdown or Anki Deck',
    description: 'Merge JSON backups, import Markdown files, or import .apkg / CSV / TSV decks.',
    keywords: ['import', 'restore', 'merge', 'apkg', 'anki', 'markdown', 'json'],
  },
  {
    id: 'shortcuts',
    tab: 'data',
    title: 'Keyboard Shortcuts',
    description: 'Reference for navigation, outliner editing, cloze creation, and card review keys.',
    keywords: ['keyboard', 'shortcuts', 'hotkeys', 'ctrl', 'cmd', 'keybindings'],
  },
  {
    id: 'danger-zone',
    tab: 'data',
    title: 'Clear Local Workspace',
    description: 'Delete all local IndexedDB notes, cards, and schedules on this device.',
    keywords: ['danger zone', 'reset', 'wipe', 'delete workspace', 'clear local'],
  },
]

export function searchSettings(query: string): SettingsSearchItem[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  if (tokens.length === 0) return []

  return SETTINGS_SEARCH_INDEX.filter((item) => {
    const haystack = [
      item.title,
      item.description,
      SETTINGS_TAB_LABELS[item.tab],
      ...item.keywords,
    ]
      .join(' ')
      .toLowerCase()
    return tokens.every((tok) => haystack.includes(tok))
  })
}
