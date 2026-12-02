export type ThemeMode = 'dark' | 'light' | 'system'
export type EditorFont = 'sans' | 'serif' | 'mono'
export type EditorDensity = 'compact' | 'comfortable' | 'large'
export type SupportedLocale = 'en' | 'pl' | 'de' | 'es' | 'fr'

export interface AppSettings {
  profile: {
    displayName: string
    studyGoal: string
    dailyCardGoal: number
    accentColor: string
  }
  appearance: {
    theme: ThemeMode
    font: EditorFont
    density: EditorDensity
    showInlineCardBadges: boolean
  }
  scheduler: {
    requestRetention: number
    maximumInterval: number
    enableFuzz: boolean
    burySiblings: boolean
  }
  language: SupportedLocale
}

const SETTINGS_KEY = 'opencard-settings-v1'

export const DEFAULT_SETTINGS: AppSettings = {
  profile: {
    displayName: 'Student',
    studyGoal: 'Daily Active Recall',
    dailyCardGoal: 30,
    accentColor: '#10b981',
  },
  appearance: {
    theme: 'dark',
    font: 'sans',
    density: 'comfortable',
    showInlineCardBadges: true,
  },
  scheduler: {
    requestRetention: 0.9,
    maximumInterval: 36500,
    enableFuzz: false,
    burySiblings: true,
  },
  language: 'en',
}

export function loadAppSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return DEFAULT_SETTINGS
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    return {
      profile: { ...DEFAULT_SETTINGS.profile, ...parsed.profile },
      appearance: { ...DEFAULT_SETTINGS.appearance, ...parsed.appearance },
      scheduler: { ...DEFAULT_SETTINGS.scheduler, ...parsed.scheduler },
      language: parsed.language ?? DEFAULT_SETTINGS.language,
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveAppSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
}

export function resolveIsDark(theme: ThemeMode): boolean {
  if (theme === 'dark') return true
  if (theme === 'light') return false
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  }
  return true
}
