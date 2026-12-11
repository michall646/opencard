import {
  safeLocalStorageGet,
  safeLocalStorageSet,
} from '@/lib/storageHealth'
import { isValidCssColor } from '@/lib/theme/colorUtils'
import { legacyEditorFontToFontId } from '@/lib/theme/fonts'
import {
  DEFAULT_DARK_THEME_ID,
  DEFAULT_LIGHT_THEME_ID,
} from '@/lib/theme/presets'
import type { ThemeQuickOptions } from '@/lib/theme/types'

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
    lightThemeId: string
    darkThemeId: string
    font: EditorFont
    uiFont: string
    editorFont: string
    monoFont: string
    allowOnlineFonts: boolean
    baseFontSizePx: number | null
    lineHeight: number | null
    editorMaxWidthPx: number
    snippetsSafeMode: boolean
    themeOptionsById: Record<string, ThemeQuickOptions>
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
const SETTINGS_SCHEMA_VERSION = 2

export const DEFAULT_SETTINGS: AppSettings = {
  profile: {
    displayName: 'Student',
    studyGoal: 'Daily Active Recall',
    dailyCardGoal: 30,
    accentColor: '#10b981',
  },
  appearance: {
    theme: 'dark',
    lightThemeId: DEFAULT_LIGHT_THEME_ID,
    darkThemeId: DEFAULT_DARK_THEME_ID,
    font: 'sans',
    uiFont: 'system-sans',
    editorFont: 'system-sans',
    monoFont: 'system-mono',
    allowOnlineFonts: false,
    baseFontSizePx: null,
    lineHeight: null,
    editorMaxWidthPx: 768,
    snippetsSafeMode: false,
    themeOptionsById: {},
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

function normalizeThemeMode(value: unknown): ThemeMode {
  if (value === 'dark' || value === 'light' || value === 'system') {
    return value
  }
  return DEFAULT_SETTINGS.appearance.theme
}

function normalizeEditorFont(value: unknown): EditorFont {
  if (value === 'sans' || value === 'serif' || value === 'mono') {
    return value
  }
  return DEFAULT_SETTINGS.appearance.font
}

function normalizeEditorDensity(value: unknown): EditorDensity {
  if (value === 'compact' || value === 'comfortable' || value === 'large') {
    return value
  }
  return DEFAULT_SETTINGS.appearance.density
}

function normalizeFontId(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim()) {
    return value.trim().slice(0, 120)
  }
  return fallback
}

function normalizeBaseFontSizePx(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(12, Math.min(22, Math.round(value)))
  }
  return null
}

function normalizeLineHeight(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(1.2, Math.min(2.2, Number(value.toFixed(2))))
  }
  return null
}

function normalizeEditorMaxWidthPx(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_SETTINGS.appearance.editorMaxWidthPx
  }
  if (value === 0) return 0
  return Math.max(520, Math.min(1400, Math.round(value)))
}

function normalizeThemeOptionsById(
  value: unknown,
): Record<string, ThemeQuickOptions> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {}
  }
  const out: Record<string, ThemeQuickOptions> = {}
  for (const [id, raw] of Object.entries(value)) {
    if (!id.trim() || typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      continue
    }
    const obj = raw as Record<string, unknown>
    const entry: ThemeQuickOptions = {}
    if (typeof obj.accentColor === 'string' && isValidCssColor(obj.accentColor)) {
      entry.accentColor = obj.accentColor.trim()
    }
    if (
      typeof obj.radius === 'string' &&
      /^\d+(?:\.\d+)?(?:px|rem|em)?$/i.test(obj.radius.trim())
    ) {
      entry.radius = obj.radius.trim()
    }
    if (
      obj.sidebarStyle === 'default' ||
      obj.sidebarStyle === 'flat' ||
      obj.sidebarStyle === 'tinted'
    ) {
      entry.sidebarStyle = obj.sidebarStyle
    }
    if (Object.keys(entry).length > 0) {
      out[id] = entry
    }
  }
  return out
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
    const raw = safeLocalStorageGet(SETTINGS_KEY)
    if (!raw) return DEFAULT_SETTINGS
    const parsed = JSON.parse(raw) as Partial<AppSettings> & {
      _version?: unknown
    }
    const schemaVersion =
      typeof parsed._version === 'number' ? parsed._version : 1
    const migratedLegacyOrder =
      schemaVersion < 2 && parsed.scheduler?.reviewOrder === 'due_oldest'
    const rawApp = parsed.appearance as Partial<AppSettings['appearance']> | undefined
    const legacyFont = normalizeEditorFont(rawApp?.font)
    const resolvedEditorFont =
      typeof rawApp?.editorFont === 'string' && rawApp.editorFont.trim()
        ? rawApp.editorFont.trim().slice(0, 120)
        : rawApp?.font !== undefined
          ? legacyEditorFontToFontId(legacyFont)
          : DEFAULT_SETTINGS.appearance.editorFont

    const loaded: AppSettings = {
      profile: { ...DEFAULT_SETTINGS.profile, ...parsed.profile },
      appearance: {
        ...DEFAULT_SETTINGS.appearance,
        ...rawApp,
        theme: normalizeThemeMode(rawApp?.theme),
        lightThemeId: normalizeFontId(
          rawApp?.lightThemeId,
          DEFAULT_SETTINGS.appearance.lightThemeId,
        ),
        darkThemeId: normalizeFontId(
          rawApp?.darkThemeId,
          DEFAULT_SETTINGS.appearance.darkThemeId,
        ),
        font: legacyFont,
        uiFont: normalizeFontId(
          rawApp?.uiFont,
          DEFAULT_SETTINGS.appearance.uiFont,
        ),
        editorFont: resolvedEditorFont,
        monoFont: normalizeFontId(
          rawApp?.monoFont,
          DEFAULT_SETTINGS.appearance.monoFont,
        ),
        allowOnlineFonts: Boolean(rawApp?.allowOnlineFonts),
        baseFontSizePx: normalizeBaseFontSizePx(rawApp?.baseFontSizePx),
        lineHeight: normalizeLineHeight(rawApp?.lineHeight),
        editorMaxWidthPx: normalizeEditorMaxWidthPx(rawApp?.editorMaxWidthPx),
        snippetsSafeMode: Boolean(rawApp?.snippetsSafeMode),
        themeOptionsById: normalizeThemeOptionsById(rawApp?.themeOptionsById),
        density: normalizeEditorDensity(rawApp?.density),
        indentWidth: normalizeOutlinerIndent(rawApp?.indentWidth),
        bulletDots: normalizeBulletDots(rawApp?.bulletDots),
        insertToolbarMode: normalizeInsertToolbarMode(
          rawApp?.insertToolbarMode,
        ),
      },
      scheduler: {
        ...DEFAULT_SETTINGS.scheduler,
        ...parsed.scheduler,
        reviewOrder: migratedLegacyOrder
          ? DEFAULT_SETTINGS.scheduler.reviewOrder
          : normalizeReviewOrder(parsed.scheduler?.reviewOrder),
      },
      stats: { ...DEFAULT_SETTINGS.stats, ...parsed.stats },
      language: parsed.language ?? DEFAULT_SETTINGS.language,
    }
    if (migratedLegacyOrder) {
      try {
        saveAppSettings(loaded)
      } catch {
        // Ignore storage write errors during migration
      }
    }
    return loaded
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveAppSettings(settings: AppSettings): void {
  safeLocalStorageSet(
    SETTINGS_KEY,
    JSON.stringify({ ...settings, _version: SETTINGS_SCHEMA_VERSION }),
    { context: 'storage' },
  )
}

export function resolveIsDark(theme: ThemeMode): boolean {
  if (theme === 'dark') return true
  if (theme === 'light') return false
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  }
  return true
}
