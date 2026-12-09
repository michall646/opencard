export type ThemeMode = 'dark' | 'light' | 'system'
export type EditorFont = 'sans' | 'serif' | 'mono'
export type EditorDensity = 'compact' | 'comfortable' | 'large'
export type OutlinerIndent = 'compact' | 'standard' | 'wide'
export type BulletDotsMode = 'off' | 'nested' | 'always'
export type InsertToolbarMode = 'focused' | 'always' | 'off'
export type SupportedLocale = 'en' | 'pl' | 'de' | 'es' | 'fr'
export type ReviewOrder =
  | 'random'
  | 'document_order'
  | 'due_oldest'
  | 'shortest_interval'
export type NewReviewMix = 'reviews_first' | 'new_first' | 'interleave'
export type LeechAction = 'suspend' | 'warn'

export const OUTLINER_INDENT_VARS: Record<
  OutlinerIndent,
  {
    remMl: string
    remPl: string
    portalPl: string
    label: string
    description: string
  }
> = {
  compact: {
    remMl: '-12px',
    remPl: '8px',
    portalPl: '10px',
    label: 'Compact',
    description: 'Tight nesting',
  },
  standard: {
    remMl: '-12px',
    remPl: '16px',
    portalPl: '14px',
    label: 'Standard',
    description: 'Balanced default',
  },
  wide: {
    remMl: '-12px',
    remPl: '26px',
    portalPl: '22px',
    label: 'Wide',
    description: 'Roomy nesting',
  },
}

export const BULLET_DOTS_OPTIONS: Record<
  BulletDotsMode,
  {
    label: string
    description: string
  }
> = {
  off: {
    label: 'Off',
    description: 'Hide all dots',
  },
  nested: {
    label: 'Nested',
    description: 'Indented only',
  },
  always: {
    label: 'Always',
    description: 'All text bullets',
  },
}

export const INSERT_TOOLBAR_OPTIONS: Record<
  InsertToolbarMode,
  {
    label: string
    description: string
  }
> = {
  focused: {
    label: 'Focused',
    description: 'Only while editing',
  },
  always: {
    label: 'Always',
    description: 'Always visible',
  },
  off: {
    label: 'Off',
    description: 'Hidden',
  },
}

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
  newReviewMix: NewReviewMix
  dayStartHour: number
  leechThreshold: number
  leechAction: LeechAction
  inSessionLimitMinutes: number
  customWeights: string
}

export interface StatsSettings {
  trackingEnabled: boolean
  trackResponseTime: boolean
  trackSessionAnalytics: boolean
  trackPomodoroAndExams: boolean
  showStreaksAndGoals: boolean
  dailyMinutesGoal: number
  weeklyDaysGoal: number
  targetRetentionPercent: number
  idleCapSeconds: number
  sessionGapMinutes: number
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
    indentWidth: OutlinerIndent
    bulletDots: BulletDotsMode
    insertToolbarMode: InsertToolbarMode
  }
  scheduler: SchedulerSettings
  stats: StatsSettings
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
    indentWidth: 'standard',
    bulletDots: 'nested',
    insertToolbarMode: 'focused',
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
    reviewOrder: 'random',
    newReviewMix: 'reviews_first',
    dayStartHour: 4,
    leechThreshold: 8,
    leechAction: 'suspend',
    inSessionLimitMinutes: 30,
    customWeights: '',
  },
  stats: {
    trackingEnabled: true,
    trackResponseTime: true,
    trackSessionAnalytics: true,
    trackPomodoroAndExams: true,
    showStreaksAndGoals: true,
    dailyMinutesGoal: 20,
    weeklyDaysGoal: 5,
    targetRetentionPercent: 90,
    idleCapSeconds: 90,
    sessionGapMinutes: 15,
  },
  language: 'en',
}

export interface SchedulerPreset {
  id: string
  label: string
  description: string
  patch: Partial<SchedulerSettings>
}

export const SCHEDULER_PRESETS: SchedulerPreset[] = [
  {
    id: 'balanced',
    label: 'Balanced (90%)',
    description: 'Standard FSRS + 1m, 10m steps',
    patch: {
      requestRetention: 0.9,
      enableShortTerm: true,
      learningSteps: '1m, 10m',
      relearningSteps: '10m',
      burySiblings: true,
    },
  },
  {
    id: 'light',
    label: 'Light (85%)',
    description: 'Fewer reviews, longer intervals',
    patch: {
      requestRetention: 0.85,
      enableShortTerm: true,
      learningSteps: '10m',
      relearningSteps: '10m',
      burySiblings: true,
    },
  },
  {
    id: 'high_recall',
    label: 'High Recall (94%)',
    description: 'Tighter reviews for intense study',
    patch: {
      requestRetention: 0.94,
      enableShortTerm: true,
      learningSteps: '1m, 10m, 1d',
      relearningSteps: '5m, 20m',
      burySiblings: true,
    },
  },
  {
    id: 'pure_fsrs',
    label: 'Pure FSRS',
    description: 'No short-term intra-day steps',
    patch: {
      requestRetention: 0.9,
      enableShortTerm: false,
      burySiblings: true,
    },
  },
]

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

export function formatStepsSummary(raw: string, enabled: boolean): string {
  if (!enabled) {
    return 'Short-term steps disabled: first Good immediately graduates to multi-day FSRS.'
  }
  const steps = parseStepUnits(raw)
  if (steps.length === 0) {
    return 'Enter valid durations like 1m, 10m (m = min, h = hours, d = days).'
  }
  if (steps.length === 1) {
    return `Good checks once at ${steps[0]}, then graduates to multi-day FSRS. Easy skips straight to FSRS.`
  }
  return `Good steps ${steps.join(' → ')}, then graduates to multi-day FSRS. Easy skips straight to FSRS.`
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

export function inspectCustomWeights(raw: string): {
  empty: boolean
  valid: boolean
  count: number
  label: string
} {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { empty: true, valid: true, count: 0, label: 'Using FSRS-6 defaults' }
  }
  const parsed = parseCustomWeights(trimmed)
  if (!parsed) {
    const roughCount = trimmed.split(/[,\s]+/).filter(Boolean).length
    return {
      empty: false,
      valid: false,
      count: roughCount,
      label: `Invalid (${roughCount} values; need 17, 19, or 21 numbers)`,
    }
  }
  const ver =
    parsed.length >= 21
      ? 'FSRS-6 (21 weights)'
      : parsed.length >= 19
        ? 'FSRS-5 (19 weights)'
        : 'FSRS-4.5 (17 weights)'
  return { empty: false, valid: true, count: parsed.length, label: ver }
}

function normalizeOutlinerIndent(value: unknown): OutlinerIndent {
  if (value === 'compact' || value === 'standard' || value === 'wide') {
    return value
  }
  return DEFAULT_SETTINGS.appearance.indentWidth
}

function normalizeBulletDots(value: unknown): BulletDotsMode {
  if (value === 'off' || value === 'nested' || value === 'always') {
    return value
  }
  return DEFAULT_SETTINGS.appearance.bulletDots
}

function normalizeInsertToolbarMode(value: unknown): InsertToolbarMode {
  if (value === 'focused' || value === 'always' || value === 'off') {
    return value
  }
  return DEFAULT_SETTINGS.appearance.insertToolbarMode
}

function normalizeReviewOrder(value: unknown): ReviewOrder {
  if (
    value === 'random' ||
    value === 'due_oldest' ||
    value === 'shortest_interval'
  ) {
    return value
  }
  return DEFAULT_SETTINGS.scheduler.reviewOrder
}

export function applyOutlinerIndentCssVars(
  indentWidth: OutlinerIndent,
  root: HTMLElement | null =
    typeof document !== 'undefined' ? document.documentElement : null,
): void {
  if (!root) return
  const vars =
    OUTLINER_INDENT_VARS[normalizeOutlinerIndent(indentWidth)] ??
    OUTLINER_INDENT_VARS.standard
  root.style.setProperty('--rem-indent-ml', vars.remMl)
  root.style.setProperty('--rem-indent-pl', vars.remPl)
  root.style.setProperty('--rem-portal-indent-pl', vars.portalPl)
}

export function loadAppSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return DEFAULT_SETTINGS
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    return {
      profile: { ...DEFAULT_SETTINGS.profile, ...parsed.profile },
      appearance: {
        ...DEFAULT_SETTINGS.appearance,
        ...parsed.appearance,
        indentWidth: normalizeOutlinerIndent(parsed.appearance?.indentWidth),
        bulletDots: normalizeBulletDots(parsed.appearance?.bulletDots),
        insertToolbarMode: normalizeInsertToolbarMode(
          parsed.appearance?.insertToolbarMode,
        ),
      },
      scheduler: {
        ...DEFAULT_SETTINGS.scheduler,
        ...parsed.scheduler,
        reviewOrder: normalizeReviewOrder(parsed.scheduler?.reviewOrder),
      },
      stats: { ...DEFAULT_SETTINGS.stats, ...parsed.stats },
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
