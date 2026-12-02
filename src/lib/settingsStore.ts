export type ThemeMode = 'dark' | 'light' | 'system'
export type EditorFont = 'sans' | 'serif' | 'mono'
export type EditorDensity = 'compact' | 'comfortable' | 'large'
export type SupportedLocale = 'en' | 'pl' | 'de' | 'es' | 'fr'
export type ReviewOrder = 'due_oldest' | 'shortest_interval' | 'random'

export interface SchedulerSettings {
  requestRetention: number
  maximumInterval: number
  enableFuzz: boolean
  enableShortTerm: boolean
  learningSteps: string
  relearningSteps: string
  burySiblings: boolean
  dailyNewLimit: number
  dailyReviewLimit: number
  reviewOrder: ReviewOrder
  leechThreshold: number
  customWeights: string
}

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
  scheduler: SchedulerSettings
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
    enableShortTerm: true,
    learningSteps: '1m, 10m',
    relearningSteps: '10m',
    burySiblings: true,
    dailyNewLimit: 0,
    dailyReviewLimit: 0,
    reviewOrder: 'due_oldest',
    leechThreshold: 8,
    customWeights: '',
  },
  language: 'en',
}

export type StepUnitToken = `${number}${'m' | 'h' | 'd'}`

const STEP_TOKEN_REGEX = /^(\d+)(m|h|d)$/i

export function parseStepUnits(raw: string): StepUnitToken[] {
  const parts = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)

  const valid: StepUnitToken[] = []
  for (const part of parts) {
    const match = part.match(STEP_TOKEN_REGEX)
    if (match) {
      const amount = Number.parseInt(match[1], 10)
      const unit = match[2] as 'm' | 'h' | 'd'
      if (amount > 0) {
        valid.push(`${amount}${unit}`)
      }
    }
  }
  return valid
}

export function parseCustomWeights(raw: string): number[] | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const nums = trimmed
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number)

  if (nums.length < 17 || nums.some((n) => !Number.isFinite(n))) {
    return null
  }
  return nums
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
