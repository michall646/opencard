import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Cloud,
  Compass,
  FileText,
  FolderUp,
  Layers,
  Monitor,
  Moon,
  Sparkles,
  Sun,
  Upload,
} from 'lucide-react'
import { AnkiImportModal } from '@/components/AnkiImportModal'
import { SyncSettingsPanel } from '@/components/SyncSettingsPanel'
import { Button } from '@/components/ui/button'
import { LOCALE_OPTIONS } from '@/lib/i18n'
import {
  commitAnkiImport,
  importJsonBackup,
  importMarkdownFile,
  parseAnkiFile,
  type ParsedAnkiImport,
} from '@/lib/importWorkspace'
import {
  simulatePresetSchedule,
  type PresetSchedulePreview,
} from '@/lib/fsrsEngine'
import { getOnboardingCopy } from '@/lib/onboarding/onboardingI18n'
import type { OnboardingStartPath } from '@/lib/onboarding/onboardingStore'
import {
  SCHEDULER_PRESETS,
  type AppSettings,
  type SupportedLocale,
  type ThemeMode,
} from '@/lib/settingsStore'
import type { SyncResult, SyncStatusKind } from '@/lib/sync/types'
import { BUILTIN_THEMES } from '@/lib/theme/presets'
import type { ThemeDefinition } from '@/lib/theme/types'
import { cn } from '@/lib/utils'

export type OnboardingWizardResult =
  | { path: 'starter' }
  | { path: 'blank' }
  | { path: 'import'; importedDocId?: string }
  | { path: 'sync' }
  | { path: 'replay'; addStarterDoc: boolean; startSpotlight: boolean }

export interface OnboardingWizardProps {
  open: boolean
  isReplay?: boolean
  settings: AppSettings
  onUpdateSettings: (
    updater: AppSettings | ((prev: AppSettings) => AppSettings),
  ) => void
  systemPrefersDark: boolean
  syncing: boolean
  syncStatus: SyncStatusKind
  hasPendingChanges: boolean
  lastSyncedAt: number | null
  syncError: string | null
  onClearSyncError: () => void
  onRunSync: () => Promise<SyncResult | void>
  syncedNoteCount: number
  onComplete: (result: OnboardingWizardResult) => Promise<void> | void
  onSkip: () => Promise<void> | void
}

type WizardStep = 1 | 2 | 3 | 4 | 5

const TOTAL_STEPS = 5

const ACCENT_COLORS = [
  '#10b981',
  '#3b82f6',
  '#8b5cf6',
  '#f59e0b',
  '#ec4899',
  '#64748b',
]

const DAILY_GOAL_PRESETS = [15, 30, 50, 100]

const PRESET_SCHEDULE_WINDOW_DAYS = 30

const PACE_BAR_HEIGHTS = [35, 55, 78, 100] as const

const PACE_INTENSITY_BARS: Record<string, readonly boolean[]> = {
  light: [true, false, false, false],
  balanced: [true, true, false, false],
  high_recall: [true, true, true, true],
  pure_fsrs: [false, true, true, false],
}

const PRESET_SCHEDULE_PREVIEWS: Record<string, PresetSchedulePreview> =
  Object.fromEntries(
    SCHEDULER_PRESETS.map((preset) => [
      preset.id,
      simulatePresetSchedule(preset.patch, PRESET_SCHEDULE_WINDOW_DAYS, 4),
    ]),
  )

function getAvatarForeground(hex: string): string {
  const clean = hex.replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#ffffff'
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255
  const toLinear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
  return lum > 0.36 ? '#18181b' : '#ffffff'
}

function getActiveSchedulerPresetId(settings: AppSettings): string | null {
  for (const preset of SCHEDULER_PRESETS) {
    const match = Object.entries(preset.patch).every(([key, value]) => {
      const current =
        settings.scheduler[key as keyof AppSettings['scheduler']]
      return current === value
    })
    if (match) return preset.id
  }
  return null
}

function HeroCardShowcase({
  front,
  back,
  showAnswerLabel,
  card1Syntax,
  card2Syntax,
  clozeBefore,
  clozeAnswer,
  clozeAfter,
  ratings,
}: {
  front: string
  back: string
  showAnswerLabel: string
  card1Syntax: string
  card2Syntax: string
  clozeBefore: string
  clozeAnswer: string
  clozeAfter: string
  ratings: {
    forgot: { label: string; interval: string }
    hard: { label: string; interval: string }
    good: { label: string; interval: string }
    easy: { label: string; interval: string }
  }
}) {
  const [cardIndex, setCardIndex] = useState<0 | 1>(0)
  const [deckAnimCount, setDeckAnimCount] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [ratedFeedback, setRatedFeedback] = useState<
    'forgot' | 'hard' | 'good' | 'easy' | null
  >(null)
  const userInteractedRef = useRef(false)
  const advanceTimerRef = useRef<number | null>(null)

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (prefersReduced) return

    const timer = window.setTimeout(() => {
      if (!userInteractedRef.current) {
        setRevealed(true)
      }
    }, 1150)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current)
      }
    }
  }, [])

  function handleToggleReveal() {
    if (ratedFeedback) return
    userInteractedRef.current = true
    setRevealed((cur) => !cur)
  }

  function handleRate(rating: 'forgot' | 'hard' | 'good' | 'easy') {
    if (!revealed || ratedFeedback) return
    userInteractedRef.current = true
    setRatedFeedback(rating)
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current)
    }
    advanceTimerRef.current = window.setTimeout(() => {
      if (rating !== 'forgot') {
        setCardIndex((cur) => (cur === 0 ? 1 : 0))
        setDeckAnimCount((c) => c + 1)
      }
      setRevealed(false)
      setRatedFeedback(null)
    }, 220)
  }

  const ratingButtons: Array<{
    id: 'forgot' | 'hard' | 'good' | 'easy'
    btnClass: string
    labelClass: string
    label: string
    interval: string
  }> = [
    {
      id: 'forgot',
      btnClass: 'rating-btn-forgot',
      labelClass: 'rating-label-forgot',
      label: ratings.forgot.label,
      interval: ratings.forgot.interval,
    },
    {
      id: 'hard',
      btnClass: 'rating-btn-hard',
      labelClass: 'rating-label-hard',
      label: ratings.hard.label,
      interval: ratings.hard.interval,
    },
    {
      id: 'good',
      btnClass: 'rating-btn-good',
      labelClass: 'rating-label-good',
      label: ratings.good.label,
      interval: ratings.good.interval,
    },
    {
      id: 'easy',
      btnClass: 'rating-btn-easy',
      labelClass: 'rating-label-easy',
      label: ratings.easy.label,
      interval: ratings.easy.interval,
    },
  ]

  return (
    <div className="relative w-full max-w-[440px] mx-auto onboarding-hero-in pb-2">
      {/* Subtle borderless ambient radial glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-8 -inset-y-5 -z-10"
        style={{
          background:
            'radial-gradient(ellipse at center, color-mix(in oklab, var(--primary) 12%, transparent), transparent 70%)',
        }}
      />

      {/* Stacked deck depth layer */}
      <div
        aria-hidden="true"
        className="absolute inset-x-3.5 bottom-0 h-8 rounded-2xl border border-border/55 bg-card/55"
      />

      {/* Active flashcard */}
      <div
        key={deckAnimCount}
        className={cn(
          'relative rounded-2xl border border-border/85 bg-card text-card-foreground shadow-lg overflow-hidden',
          deckAnimCount > 0 && 'onboarding-deck-advance',
        )}
      >
        {/* Top micro-header */}
        <div className="px-4 py-2 bg-muted/30 border-b border-border/50 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <div className="inline-flex items-center gap-1.5 min-w-0">
            <span
              aria-hidden="true"
              className="size-1.5 rounded-full bg-primary shrink-0"
            />
            <span className="font-mono text-[11px] truncate">
              {cardIndex === 0 ? card1Syntax : card2Syntax}
            </span>
          </div>
          <span className="tabular-nums font-medium shrink-0">
            {cardIndex + 1} / 2
          </span>
        </div>

        {/* Interactive card stage */}
        <button
          type="button"
          data-testid="onboarding-hero-card"
          aria-pressed={revealed}
          onClick={handleToggleReveal}
          className="w-full px-5 py-4 sm:py-5 text-left cursor-pointer hover:bg-accent/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {cardIndex === 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-foreground leading-snug">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full bg-primary shrink-0"
                />
                <span>{front}</span>
                <span
                  aria-hidden="true"
                  className="inline-flex items-center justify-center rounded border border-border/80 bg-muted/70 px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground shrink-0"
                >
                  ::
                </span>
              </div>

              <div className="min-h-[32px] flex items-center pl-4">
                {revealed ? (
                  <span className="inline-flex items-center rounded-lg border px-2.5 py-1 text-sm font-semibold cloze-slot-revealed-default onboarding-answer-reveal">
                    {back}
                  </span>
                ) : (
                  <span
                    aria-hidden="true"
                    className="inline-flex items-center justify-center h-7 w-24 rounded-lg border border-dashed border-border/90 bg-muted/45 text-xs font-medium text-muted-foreground tracking-widest"
                  >
                    •••
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2.5 text-[15px] leading-relaxed text-foreground min-h-[66px]">
              <span
                aria-hidden="true"
                className="mt-2.5 size-2 rounded-full bg-primary shrink-0"
              />
              <p className="font-medium">
                {clozeBefore}
                {revealed ? (
                  <span className="inline-flex items-center rounded-md border px-2 py-0.5 text-sm font-semibold cloze-slot-revealed-default study-cloze-reveal align-baseline">
                    {clozeAnswer}
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold cloze-slot-hidden-default align-baseline">
                    •••
                  </span>
                )}
                {clozeAfter}
              </p>
            </div>
          )}
        </button>

        {/* Interactive recall / FSRS footer */}
        <div className="border-t border-border/60 bg-muted/20 px-3.5 py-2.5">
          {!revealed ? (
            <button
              type="button"
              data-testid="onboarding-hero-reveal-btn"
              onClick={handleToggleReveal}
              className="w-full h-9 rounded-lg border border-border/80 bg-background hover:bg-accent text-xs font-medium text-foreground transition-colors cursor-pointer"
            >
              {showAnswerLabel}
            </button>
          ) : (
            <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
              {ratingButtons.map((btn) => {
                const selected = ratedFeedback === btn.id
                return (
                  <button
                    key={btn.id}
                    type="button"
                    data-testid={`onboarding-hero-rate-${btn.id}`}
                    onClick={() => handleRate(btn.id)}
                    className={cn(
                      'h-10 rounded-lg border bg-background px-1 sm:px-2 flex flex-col items-center justify-center leading-tight transition-all cursor-pointer hover:bg-accent/60 min-w-0',
                      btn.btnClass,
                      selected && 'scale-[0.97] bg-accent',
                    )}
                  >
                    <span
                      className={cn(
                        'text-[11px] sm:text-xs font-semibold truncate max-w-full',
                        btn.labelClass,
                      )}
                    >
                      {btn.label}
                    </span>
                    <span className="text-[10px] text-muted-foreground tabular-nums">
                      {btn.interval}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function ThemeMiniPreview({
  theme,
  active,
}: {
  theme: ThemeDefinition
  active: boolean
}) {
  return (
    <div
      aria-hidden="true"
      className="w-full h-14 rounded-lg overflow-hidden border flex"
      style={{
        backgroundColor: theme.colors.background,
        borderColor: active ? theme.colors.primary : theme.colors.border,
      }}
    >
      {/* Mini Sidebar */}
      <div
        className="w-7 h-full p-1.5 flex flex-col gap-1 border-r shrink-0"
        style={{
          backgroundColor: theme.colors.sidebar,
          borderColor: theme.colors.sidebarBorder,
        }}
      >
        <span
          className="h-1 w-4 rounded-full opacity-60"
          style={{ backgroundColor: theme.colors.sidebarForeground }}
        />
        <span
          className="h-1 w-3 rounded-full opacity-35"
          style={{ backgroundColor: theme.colors.sidebarForeground }}
        />
        <span
          className="h-1 w-3.5 rounded-full opacity-35"
          style={{ backgroundColor: theme.colors.sidebarForeground }}
        />
      </div>

      {/* Mini Editor Surface */}
      <div className="flex-1 p-2 flex flex-col justify-between min-w-0">
        <div className="space-y-1">
          <div
            className="h-1.5 w-10 rounded-full opacity-85"
            style={{ backgroundColor: theme.colors.foreground }}
          />
          <div
            className="h-1 w-14 rounded-full opacity-35"
            style={{ backgroundColor: theme.colors.foreground }}
          />
        </div>
        <div className="flex items-center justify-end">
          <span
            className="h-2 w-5 rounded-full"
            style={{ backgroundColor: theme.colors.primary }}
          />
        </div>
      </div>
    </div>
  )
}

function OnboardingWizardContent({
  isReplay = false,
  settings,
  onUpdateSettings,
  systemPrefersDark,
  syncing,
  syncStatus,
  hasPendingChanges,
  lastSyncedAt,
  syncError,
  onClearSyncError,
  onRunSync,
  syncedNoteCount,
  onComplete,
  onSkip,
}: Omit<OnboardingWizardProps, 'open'>) {
  const [step, setStep] = useState<WizardStep>(1)
  const [direction, setDirection] = useState<'forward' | 'backward'>('forward')
  const [maxVisitedStep, setMaxVisitedStep] = useState<WizardStep>(1)
  const [startPath, setStartPath] = useState<OnboardingStartPath>('starter')
  const [submitting, setSubmitting] = useState(false)

  // Replay options
  const [addStarterDoc, setAddStarterDoc] = useState(false)
  const [startSpotlight, setStartSpotlight] = useState(true)
  const [replayInlinePanel, setReplayInlinePanel] = useState<
    'none' | 'import' | 'sync'
  >('none')

  // Inline import state
  const [importing, setImporting] = useState(false)
  const [importFeedback, setImportFeedback] = useState<{
    kind: 'success' | 'error'
    message: string
    importedDocId?: string
  } | null>(null)
  const [hasImportedData, setHasImportedData] = useState(false)
  const [lastImportedDocId, setLastImportedDocId] = useState<
    string | undefined
  >(undefined)
  const [ankiPreview, setAnkiPreview] = useState<ParsedAnkiImport | null>(null)
  const [ankiImportError, setAnkiImportError] = useState<string | null>(null)

  const ankiInputRef = useRef<HTMLInputElement>(null)
  const mdInputRef = useRef<HTMLInputElement>(null)
  const jsonInputRef = useRef<HTMLInputElement>(null)

  const copy = getOnboardingCopy(settings.language)

  const effectiveScheme =
    settings.appearance.theme === 'dark'
      ? 'dark'
      : settings.appearance.theme === 'light'
        ? 'light'
        : systemPrefersDark
          ? 'dark'
          : 'light'

  const themeOptionsForScheme = useMemo(
    () =>
      BUILTIN_THEMES.filter((theme) => theme.colorScheme === effectiveScheme),
    [effectiveScheme],
  )

  const activeThemeId =
    effectiveScheme === 'dark'
      ? settings.appearance.darkThemeId
      : settings.appearance.lightThemeId

  const activePresetId = getActiveSchedulerPresetId(settings)

  const syncReady =
    syncedNoteCount > 0 || (syncStatus === 'synced' && lastSyncedAt !== null)

  const themeModeIndex =
    settings.appearance.theme === 'system'
      ? 0
      : settings.appearance.theme === 'light'
        ? 1
        : 2

  function goToStep(next: WizardStep) {
    if (next === step) return
    setDirection(next > step ? 'forward' : 'backward')
    setStep(next)
    setMaxVisitedStep((prev) => (next > prev ? next : prev))
  }

  function handleLanguageSelect(locale: SupportedLocale) {
    onUpdateSettings((prev) => ({
      ...prev,
      language: locale,
    }))
  }

  function handleThemeModeSelect(mode: ThemeMode) {
    onUpdateSettings((prev) => ({
      ...prev,
      appearance: {
        ...prev.appearance,
        theme: mode,
      },
    }))
  }

  function handleThemePresetSelect(theme: ThemeDefinition) {
    onUpdateSettings((prev) => ({
      ...prev,
      appearance: {
        ...prev.appearance,
        theme: theme.colorScheme,
        ...(theme.colorScheme === 'dark'
          ? { darkThemeId: theme.id }
          : { lightThemeId: theme.id }),
      },
    }))
  }

  async function handleFinish() {
    if (submitting) return
    setSubmitting(true)
    try {
      if (isReplay) {
        await onComplete({
          path: 'replay',
          addStarterDoc,
          startSpotlight,
        })
        return
      }
      if (startPath === 'import') {
        await onComplete({
          path: 'import',
          importedDocId: lastImportedDocId,
        })
      } else {
        await onComplete({ path: startPath })
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function handleSkipClick() {
    if (submitting) return
    setSubmitting(true)
    try {
      await onSkip()
    } finally {
      setSubmitting(false)
    }
  }

  const canFinishStep5 = isReplay
    ? true
    : startPath === 'starter' ||
      startPath === 'blank' ||
      (startPath === 'import' && hasImportedData) ||
      (startPath === 'sync' && syncReady)

  const primaryCtaLabel = isReplay
    ? startSpotlight
      ? copy.wizard.replayPanel.startTourCta
      : copy.wizard.openWorkspace
    : startPath === 'starter'
      ? copy.wizard.finishStarter
      : startPath === 'blank'
        ? copy.wizard.finishBlank
        : copy.wizard.openWorkspace

  const showImportSection =
    (!isReplay && startPath === 'import') ||
    (isReplay && replayInlinePanel === 'import')
  const showSyncSection =
    (!isReplay && startPath === 'sync') ||
    (isReplay && replayInlinePanel === 'sync')

  const initials =
    (settings.profile.displayName || copy.wizard.displayNamePlaceholder)
      .trim()
      .slice(0, 2)
      .toUpperCase() || 'S'

  const stepAnimClass =
    direction === 'forward'
      ? 'onboarding-step-forward'
      : 'onboarding-step-backward'

  return (
    <div
      className="fixed inset-0 z-50 bg-background md:bg-black/55 md:backdrop-blur-xs md:flex md:items-center md:justify-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-wizard-title"
    >
      <div className="h-dvh w-full flex flex-col bg-background md:h-auto md:min-h-[540px] md:max-h-[88vh] md:max-w-[600px] md:rounded-2xl md:border md:border-border/80 md:bg-popover md:text-popover-foreground md:shadow-2xl overflow-hidden onboarding-fade-in">
        {/* Clean Single Header + Hairline Progress */}
        <div className="relative shrink-0 border-b border-border/70">
          <div className="px-5 py-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] md:px-7 md:pt-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <div className="size-7 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                <Layers className="size-4" />
              </div>
              <span className="text-sm font-semibold tracking-tight">
                openCard
              </span>
              {isReplay && (
                <span className="hidden sm:inline rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  {copy.wizard.replayBadge}
                </span>
              )}
            </div>

            {/* 5-step interactive progress pills */}
            <div
              className="flex items-center gap-1.5"
              aria-label={copy.wizard.stepOf(step, TOTAL_STEPS)}
            >
              {([1, 2, 3, 4, 5] as const).map((n) => {
                const isActive = n === step
                const canJump = n <= maxVisitedStep && !isActive
                return (
                  <button
                    key={n}
                    type="button"
                    disabled={!canJump}
                    aria-label={copy.wizard.stepOf(n, TOTAL_STEPS)}
                    onClick={() => {
                      if (canJump) goToStep(n)
                    }}
                    className={cn(
                      'h-1.5 rounded-full transition-all duration-300',
                      isActive
                        ? 'w-6 bg-primary'
                        : n < step
                          ? 'w-2 bg-primary/55 hover:bg-primary/80 cursor-pointer'
                          : n <= maxVisitedStep
                            ? 'w-2 bg-muted-foreground/35 hover:bg-muted-foreground/60 cursor-pointer'
                            : 'w-2 bg-muted',
                    )}
                  />
                )
              })}
            </div>

            <button
              type="button"
              data-testid="onboarding-skip-btn"
              disabled={submitting}
              onClick={() => void handleSkipClick()}
              className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors px-2 py-1 rounded-md hover:bg-accent cursor-pointer shrink-0"
            >
              {copy.wizard.skipSetup}
            </button>
          </div>

          {/* Continuous GPU-scaled hairline indicator */}
          <div
            aria-hidden="true"
            className="h-[2px] w-full bg-border/30 overflow-hidden"
          >
            <div
              className="h-full w-full bg-primary origin-left transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
              style={{ transform: `scaleX(${step / TOTAL_STEPS})` }}
            />
          </div>
        </div>

        {/* Scrollable Step Viewport */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-5 py-6 sm:px-8 sm:py-7">
          <div key={step} className={cn('min-h-full flex flex-col', stepAnimClass)}>
            {step === 1 && (
              <div className="flex-1 flex flex-col items-center justify-center text-center space-y-6 py-1">
                <HeroCardShowcase
                  front={copy.wizard.heroNoteFront}
                  back={copy.wizard.heroNoteBack}
                  showAnswerLabel={copy.wizard.heroShowAnswer}
                  card1Syntax={copy.wizard.heroCard1Syntax}
                  card2Syntax={copy.wizard.heroCard2Syntax}
                  clozeBefore={copy.wizard.heroClozeBefore}
                  clozeAnswer={copy.wizard.heroClozeAnswer}
                  clozeAfter={copy.wizard.heroClozeAfter}
                  ratings={copy.wizard.heroRatings}
                />

                <div className="space-y-2 max-w-md">
                  <h1
                    id="onboarding-wizard-title"
                    className="text-2xl sm:text-[28px] font-semibold tracking-[-0.025em] text-balance"
                  >
                    {copy.wizard.step1Title}
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {copy.wizard.step1Subtitle}
                  </p>
                </div>

                {/* Quiet Language Row */}
                <div className="space-y-2 w-full max-w-md">
                  <div className="text-xs font-medium text-muted-foreground">
                    {copy.wizard.languageLabel}
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {LOCALE_OPTIONS.map((loc) => {
                      const active = settings.language === loc.code
                      return (
                        <button
                          key={loc.code}
                          type="button"
                          data-testid={`onboarding-lang-${loc.code}`}
                          onClick={() => handleLanguageSelect(loc.code)}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                            active
                              ? 'border-primary bg-primary/10 text-foreground'
                              : 'border-border/80 bg-card/50 text-muted-foreground hover:bg-accent hover:text-foreground',
                          )}
                        >
                          <span>{loc.nativeName}</span>
                          {active && (
                            <Check className="size-3.5 text-primary onboarding-check-pop" />
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-6">
                <div className="space-y-1.5">
                  <h1
                    id="onboarding-wizard-title"
                    className="text-2xl sm:text-[26px] font-semibold tracking-[-0.025em] text-balance"
                  >
                    {copy.wizard.step2ThemeTitle}
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed max-w-[54ch]">
                    {copy.wizard.step2ThemeSubtitle}
                  </p>
                </div>

                {/* Sliding Segmented Theme Mode Control */}
                <div className="space-y-2.5">
                  <div className="text-xs font-medium text-muted-foreground">
                    {copy.wizard.appearanceLabel}
                  </div>
                  <div className="relative grid grid-cols-3 rounded-xl border border-border/70 bg-muted/60 p-1">
                    <div
                      aria-hidden="true"
                      className="absolute inset-y-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-lg bg-background shadow-sm border border-border/60 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] pointer-events-none"
                      style={{ transform: `translateX(${themeModeIndex * 100}%)` }}
                    />
                    {(
                      [
                        {
                          id: 'system',
                          label: copy.wizard.themeModes.system,
                          icon: Monitor,
                        },
                        {
                          id: 'light',
                          label: copy.wizard.themeModes.light,
                          icon: Sun,
                        },
                        {
                          id: 'dark',
                          label: copy.wizard.themeModes.dark,
                          icon: Moon,
                        },
                      ] as const
                    ).map((mode) => {
                      const Icon = mode.icon
                      const active = settings.appearance.theme === mode.id
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          data-testid={`onboarding-theme-mode-${mode.id}`}
                          onClick={() => handleThemeModeSelect(mode.id)}
                          className={cn(
                            'relative z-10 flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer',
                            active
                              ? 'text-foreground'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <Icon className="size-3.5 shrink-0" />
                          <span>{mode.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Mini Workspace Preview Theme Cards */}
                <div className="space-y-2.5">
                  <div className="text-xs font-medium text-muted-foreground">
                    {copy.wizard.themePresetsLabel}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {themeOptionsForScheme.map((theme) => {
                      const active = activeThemeId === theme.id
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          data-testid={`onboarding-theme-preset-${theme.id}`}
                          onClick={() => handleThemePresetSelect(theme)}
                          className={cn(
                            'group rounded-xl border p-2.5 text-left transition-all duration-150 cursor-pointer space-y-2',
                            active
                              ? 'border-primary bg-primary/8 text-foreground shadow-xs'
                              : 'border-border/80 bg-card/40 text-muted-foreground hover:border-border hover:bg-accent/60 hover:text-foreground',
                          )}
                        >
                          <ThemeMiniPreview theme={theme} active={active} />
                          <div className="flex items-center justify-between gap-1.5 px-0.5">
                            <span className="text-xs font-medium truncate">
                              {theme.name}
                            </span>
                            {active && (
                              <Check className="size-3.5 text-primary shrink-0 onboarding-check-pop" />
                            )}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-7">
                <div className="space-y-1.5">
                  <h1
                    id="onboarding-wizard-title"
                    className="text-2xl sm:text-[26px] font-semibold tracking-[-0.025em] text-balance"
                  >
                    {copy.wizard.step3ProfileTitle}
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed max-w-[54ch]">
                    {copy.wizard.step3ProfileSubtitle}
                  </p>
                </div>

                {/* Avatar + Name + Accent Swatches */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-5">
                  <div
                    style={{
                      backgroundColor: settings.profile.accentColor,
                      color: getAvatarForeground(settings.profile.accentColor),
                    }}
                    className="size-16 rounded-2xl flex items-center justify-center font-semibold text-xl shrink-0 transition-colors duration-200 shadow-xs"
                  >
                    {initials}
                  </div>

                  <div className="flex-1 space-y-4">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-muted-foreground">
                        {copy.wizard.displayNameLabel}
                      </span>
                      <input
                        data-testid="onboarding-display-name"
                        value={settings.profile.displayName}
                        placeholder={copy.wizard.displayNamePlaceholder}
                        onChange={(e) =>
                          onUpdateSettings((prev) => ({
                            ...prev,
                            profile: {
                              ...prev.profile,
                              displayName: e.target.value,
                            },
                          }))
                        }
                        className="w-full rounded-lg border bg-background px-3.5 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
                      />
                    </label>

                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <span className="text-xs font-medium text-muted-foreground">
                        {copy.wizard.accentLabel}
                      </span>
                      <div className="flex items-center gap-2.5">
                        {ACCENT_COLORS.map((color) => {
                          const active = settings.profile.accentColor === color
                          return (
                            <button
                              key={color}
                              type="button"
                              aria-label={color}
                              onClick={() =>
                                onUpdateSettings((prev) => ({
                                  ...prev,
                                  profile: {
                                    ...prev.profile,
                                    accentColor: color,
                                  },
                                }))
                              }
                              style={{ backgroundColor: color }}
                              className={cn(
                                'size-6 rounded-full transition-transform duration-150 cursor-pointer',
                                active
                                  ? 'ring-2 ring-foreground ring-offset-2 ring-offset-background scale-110'
                                  : 'opacity-80 hover:opacity-100 hover:scale-105',
                              )}
                            />
                          )
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Hairline divider + Daily Review Goal */}
                <div className="border-t border-border/60 pt-6 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {copy.wizard.dailyGoalLabel}
                    </span>
                    <span className="text-xs font-semibold tabular-nums text-foreground">
                      {settings.profile.dailyCardGoal} {copy.wizard.cardsPerDay}
                    </span>
                  </div>

                  <div className="grid grid-cols-5 gap-2">
                    {DAILY_GOAL_PRESETS.map((goal) => {
                      const active = settings.profile.dailyCardGoal === goal
                      return (
                        <button
                          key={goal}
                          type="button"
                          data-testid={`onboarding-goal-${goal}`}
                          onClick={() =>
                            onUpdateSettings((prev) => ({
                              ...prev,
                              profile: {
                                ...prev.profile,
                                dailyCardGoal: goal,
                              },
                            }))
                          }
                          className={cn(
                            'rounded-xl border py-2.5 text-sm font-semibold tabular-nums transition-colors cursor-pointer',
                            active
                              ? 'border-primary bg-primary/10 text-foreground'
                              : 'border-border/80 bg-card/40 text-muted-foreground hover:bg-accent hover:text-foreground',
                          )}
                        >
                          {goal}
                        </button>
                      )
                    })}
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      aria-label={copy.wizard.dailyGoalLabel}
                      value={settings.profile.dailyCardGoal}
                      onChange={(e) =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          profile: {
                            ...prev.profile,
                            dailyCardGoal: Math.max(
                              1,
                              Number(e.target.value) || 30,
                            ),
                          },
                        }))
                      }
                      className="rounded-xl border bg-background px-2 py-2.5 text-center text-sm font-medium tabular-nums outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-6">
                <div className="space-y-1.5">
                  <h1
                    id="onboarding-wizard-title"
                    className="text-2xl sm:text-[26px] font-semibold tracking-[-0.025em] text-balance"
                  >
                    {copy.wizard.step4PaceTitle}
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed max-w-[54ch]">
                    {copy.wizard.step4PaceSubtitle}
                  </p>
                </div>

                <div className="space-y-2.5">
                  {SCHEDULER_PRESETS.map((preset) => {
                    const active = activePresetId === preset.id
                    const localized =
                      copy.wizard.fsrsPresets[
                        preset.id as keyof typeof copy.wizard.fsrsPresets
                      ]
                    const preview =
                      PRESET_SCHEDULE_PREVIEWS[preset.id] ??
                      simulatePresetSchedule(
                        preset.patch,
                        PRESET_SCHEDULE_WINDOW_DAYS,
                        4,
                      )
                    const activeBars =
                      PACE_INTENSITY_BARS[preset.id] ?? [true, true, false, false]

                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={preview.intervals.join(' → ')}
                        data-testid={`onboarding-fsrs-${preset.id}`}
                        onClick={() =>
                          onUpdateSettings((prev) => ({
                            ...prev,
                            scheduler: {
                              ...prev.scheduler,
                              ...preset.patch,
                            },
                          }))
                        }
                        className={cn(
                          'w-full flex items-center justify-between gap-4 rounded-xl border px-4 py-3.5 text-left transition-colors cursor-pointer',
                          active
                            ? 'border-primary bg-primary/8 text-foreground'
                            : 'border-border/80 bg-card/40 text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                        )}
                      >
                        <div className="space-y-0.5 min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-foreground">
                              {localized?.label ?? preset.label}
                            </span>
                            <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
                              {localized?.badge ?? ''}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground leading-snug">
                            {localized?.description ?? preset.description}
                          </p>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <div
                            aria-hidden="true"
                            className="flex items-end gap-0.5 h-4"
                          >
                            {PACE_BAR_HEIGHTS.map((height, idx) => {
                              const filled = activeBars[idx]
                              return (
                                <span
                                  key={height}
                                  className={cn(
                                    'w-1 rounded-full transition-colors',
                                    filled
                                      ? active
                                        ? 'bg-primary'
                                        : 'bg-foreground/65'
                                      : 'bg-muted-foreground/20',
                                  )}
                                  style={{ height: `${height}%` }}
                                />
                              )
                            })}
                          </div>
                          <span
                            className={cn(
                              'size-5 rounded-full border flex items-center justify-center transition-colors',
                              active
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-border',
                            )}
                          >
                            {active && (
                              <Check className="size-3 onboarding-check-pop" />
                            )}
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {step === 5 && (
              <div className="space-y-5">
                <div className="space-y-1.5">
                  <h1
                    id="onboarding-wizard-title"
                    className="text-2xl sm:text-[26px] font-semibold tracking-[-0.025em] text-balance"
                  >
                    {isReplay
                      ? copy.wizard.replayPanel.title
                      : copy.wizard.step5StartTitle}
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed max-w-[54ch]">
                    {isReplay
                      ? copy.wizard.replayPanel.description
                      : copy.wizard.step5StartSubtitle}
                  </p>
                </div>

                {isReplay ? (
                  <div className="space-y-4">
                    <div className="space-y-2.5">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={startSpotlight}
                        data-testid="onboarding-replay-toggle-tour"
                        onClick={() => setStartSpotlight((cur) => !cur)}
                        className={cn(
                          'w-full flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors cursor-pointer',
                          startSpotlight
                            ? 'border-primary/60 bg-primary/8'
                            : 'border-border/80 bg-card/40 hover:bg-accent/60',
                        )}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={cn(
                              'size-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 transition-colors',
                              startSpotlight
                                ? 'bg-primary/15 text-primary'
                                : 'bg-muted text-muted-foreground',
                            )}
                          >
                            <Compass className="size-4" />
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-sm font-medium text-foreground leading-snug">
                              {copy.wizard.replayPanel.startTourLabel}
                            </div>
                            <p className="text-xs text-muted-foreground leading-snug">
                              {copy.wizard.replayPanel.startTourDesc}
                            </p>
                          </div>
                        </div>

                        <span
                          aria-hidden="true"
                          className={cn(
                            'w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center',
                            startSpotlight ? 'bg-primary' : 'bg-muted',
                          )}
                        >
                          <span
                            className={cn(
                              'size-5 rounded-full bg-background shadow-xs transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]',
                              startSpotlight ? 'translate-x-4' : 'translate-x-0',
                            )}
                          />
                        </span>
                      </button>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={addStarterDoc}
                        data-testid="onboarding-replay-toggle-starter"
                        onClick={() => setAddStarterDoc((cur) => !cur)}
                        className={cn(
                          'w-full flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors cursor-pointer',
                          addStarterDoc
                            ? 'border-primary/60 bg-primary/8'
                            : 'border-border/80 bg-card/40 hover:bg-accent/60',
                        )}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={cn(
                              'size-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 transition-colors',
                              addStarterDoc
                                ? 'bg-primary/15 text-primary'
                                : 'bg-muted text-muted-foreground',
                            )}
                          >
                            <BookOpen className="size-4" />
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-sm font-medium text-foreground leading-snug">
                              {copy.wizard.replayPanel.addStarterLabel}
                            </div>
                            <p className="text-xs text-muted-foreground leading-snug">
                              {copy.wizard.replayPanel.addStarterDesc}
                            </p>
                          </div>
                        </div>

                        <span
                          aria-hidden="true"
                          className={cn(
                            'w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center',
                            addStarterDoc ? 'bg-primary' : 'bg-muted',
                          )}
                        >
                          <span
                            className={cn(
                              'size-5 rounded-full bg-background shadow-xs transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]',
                              addStarterDoc ? 'translate-x-4' : 'translate-x-0',
                            )}
                          />
                        </span>
                      </button>
                    </div>

                    <div className="border-t border-border/60 pt-4 space-y-2.5">
                      <div className="text-xs font-medium text-muted-foreground">
                        {copy.wizard.replayPanel.toolsSectionLabel}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <button
                          type="button"
                          data-testid="onboarding-replay-import-btn"
                          aria-expanded={replayInlinePanel === 'import'}
                          onClick={() =>
                            setReplayInlinePanel((cur) =>
                              cur === 'import' ? 'none' : 'import',
                            )
                          }
                          className={cn(
                            'flex items-start gap-3 rounded-xl border p-4 text-left transition-all cursor-pointer',
                            replayInlinePanel === 'import'
                              ? 'border-primary bg-primary/10 text-foreground shadow-xs'
                              : 'border-border/80 bg-card/55 text-muted-foreground hover:border-border hover:bg-accent/70 hover:text-foreground',
                          )}
                        >
                          <div
                            className={cn(
                              'size-10 rounded-xl flex items-center justify-center shrink-0 transition-colors',
                              replayInlinePanel === 'import'
                                ? 'bg-primary text-primary-foreground'
                                : 'bg-primary/12 text-primary',
                            )}
                          >
                            <FolderUp className="size-5" />
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-foreground">
                                {copy.wizard.paths.import.title}
                              </span>
                              <ChevronDown
                                className={cn(
                                  'size-4 text-muted-foreground shrink-0 transition-transform duration-200',
                                  replayInlinePanel === 'import' && 'rotate-180',
                                )}
                              />
                            </div>
                            <p className="text-xs text-muted-foreground leading-snug">
                              {copy.wizard.paths.import.description}
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          data-testid="onboarding-replay-sync-btn"
                          aria-expanded={replayInlinePanel === 'sync'}
                          onClick={() =>
                            setReplayInlinePanel((cur) =>
                              cur === 'sync' ? 'none' : 'sync',
                            )
                          }
                          className={cn(
                            'flex items-start gap-3 rounded-xl border p-4 text-left transition-all cursor-pointer',
                            replayInlinePanel === 'sync'
                              ? 'border-primary bg-primary/10 text-foreground shadow-xs'
                              : 'border-border/80 bg-card/55 text-muted-foreground hover:border-border hover:bg-accent/70 hover:text-foreground',
                          )}
                        >
                          <div
                            className={cn(
                              'size-10 rounded-xl flex items-center justify-center shrink-0 transition-colors',
                              replayInlinePanel === 'sync'
                                ? 'bg-primary text-primary-foreground'
                                : 'bg-primary/12 text-primary',
                            )}
                          >
                            <Cloud className="size-5" />
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-foreground">
                                {copy.wizard.paths.sync.title}
                              </span>
                              <ChevronDown
                                className={cn(
                                  'size-4 text-muted-foreground shrink-0 transition-transform duration-200',
                                  replayInlinePanel === 'sync' && 'rotate-180',
                                )}
                              />
                            </div>
                            <p className="text-xs text-muted-foreground leading-snug">
                              {copy.wizard.paths.sync.description}
                            </p>
                          </div>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(
                      [
                        {
                          id: 'starter',
                          icon: BookOpen,
                          title: copy.wizard.paths.starter.title,
                          description: copy.wizard.paths.starter.description,
                          badge: copy.wizard.recommendedBadge,
                        },
                        {
                          id: 'blank',
                          icon: FileText,
                          title: copy.wizard.paths.blank.title,
                          description: copy.wizard.paths.blank.description,
                        },
                        {
                          id: 'import',
                          icon: FolderUp,
                          title: copy.wizard.paths.import.title,
                          description: copy.wizard.paths.import.description,
                        },
                        {
                          id: 'sync',
                          icon: Cloud,
                          title: copy.wizard.paths.sync.title,
                          description: copy.wizard.paths.sync.description,
                        },
                      ] as const
                    ).map((option) => {
                      const Icon = option.icon
                      const active = startPath === option.id
                      return (
                        <button
                          key={option.id}
                          type="button"
                          data-testid={`onboarding-path-${option.id}`}
                          onClick={() => setStartPath(option.id)}
                          className={cn(
                            'flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors cursor-pointer',
                            active
                              ? 'border-primary bg-primary/8 text-foreground'
                              : 'border-border/80 bg-card/40 text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                          )}
                        >
                          <div
                            className={cn(
                              'size-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 transition-colors',
                              active
                                ? 'bg-primary text-primary-foreground'
                                : 'bg-muted text-muted-foreground',
                            )}
                          >
                            <Icon className="size-4" />
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-semibold text-foreground">
                                {option.title}
                              </span>
                              {'badge' in option && option.badge && (
                                <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                  {option.badge}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground leading-snug">
                              {option.description}
                            </p>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}

                {/* Inline Import Panel */}
                {showImportSection && (
                  <div className="rounded-xl border border-border/80 bg-card/50 p-4 space-y-3 onboarding-reveal-expand">
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-foreground">
                        {copy.wizard.importPanel.title}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {copy.wizard.importPanel.subtitle}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={importing}
                        onClick={() => ankiInputRef.current?.click()}
                        className="gap-1.5 text-xs"
                      >
                        <Upload className="size-3.5" />
                        <span>
                          {importing
                            ? copy.wizard.importPanel.importing
                            : copy.wizard.importPanel.ankiButton}
                        </span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={importing}
                        onClick={() => mdInputRef.current?.click()}
                        className="gap-1.5 text-xs"
                      >
                        <Upload className="size-3.5" />
                        <span>{copy.wizard.importPanel.markdownButton}</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={importing}
                        onClick={() => jsonInputRef.current?.click()}
                        className="gap-1.5 text-xs"
                      >
                        <Upload className="size-3.5" />
                        <span>{copy.wizard.importPanel.jsonButton}</span>
                      </Button>
                    </div>

                    {importFeedback ? (
                      <div
                        className={cn(
                          'rounded-lg border px-3 py-2 text-xs',
                          importFeedback.kind === 'error'
                            ? 'border-destructive/40 bg-destructive/10 text-destructive'
                            : 'border-success/40 bg-success/10 text-success',
                        )}
                      >
                        {importFeedback.message}
                      </div>
                    ) : (
                      !isReplay && (
                        <p className="text-xs text-muted-foreground">
                          {copy.wizard.importPanel.readyHint}
                        </p>
                      )
                    )}

                    <input
                      ref={ankiInputRef}
                      type="file"
                      accept=".apkg,.csv,.tsv,.txt"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0]
                        if (!file) return
                        setImporting(true)
                        setImportFeedback(null)
                        setAnkiImportError(null)
                        try {
                          const parsed = await parseAnkiFile(file)
                          setAnkiPreview(parsed)
                        } catch (err) {
                          setImportFeedback({
                            kind: 'error',
                            message:
                              err instanceof Error
                                ? err.message
                                : 'Failed to parse Anki file.',
                          })
                        } finally {
                          setImporting(false)
                          e.target.value = ''
                        }
                      }}
                    />

                    <input
                      ref={mdInputRef}
                      type="file"
                      accept=".md,.markdown,.txt"
                      multiple
                      className="hidden"
                      onChange={async (e) => {
                        const files = Array.from(e.target.files ?? [])
                        if (files.length === 0) return
                        setImporting(true)
                        setImportFeedback(null)
                        try {
                          let lastDocId: string | undefined
                          let totalBullets = 0
                          for (const file of files) {
                            const text = await file.text()
                            const res = await importMarkdownFile(file.name, text)
                            lastDocId = res.docId
                            totalBullets += res.bulletCount
                          }
                          setHasImportedData(true)
                          if (lastDocId) setLastImportedDocId(lastDocId)
                          setImportFeedback({
                            kind: 'success',
                            message:
                              files.length === 1
                                ? `Imported note with ${totalBullets} bullets.`
                                : `Imported ${files.length} Markdown notes (${totalBullets} bullets).`,
                            importedDocId: lastDocId,
                          })
                        } catch (err) {
                          setImportFeedback({
                            kind: 'error',
                            message:
                              err instanceof Error
                                ? err.message
                                : 'Failed to import Markdown file.',
                          })
                        } finally {
                          setImporting(false)
                          e.target.value = ''
                        }
                      }}
                    />

                    <input
                      ref={jsonInputRef}
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0]
                        if (!file) return
                        setImporting(true)
                        setImportFeedback(null)
                        try {
                          const text = await file.text()
                          const res = await importJsonBackup(text, 'merge')
                          setHasImportedData(true)
                          setImportFeedback({
                            kind: 'success',
                            message: `Merged ${res.rems} notes, ${res.cards} cards, and ${res.reviewLogs} reviews.`,
                          })
                        } catch (err) {
                          setImportFeedback({
                            kind: 'error',
                            message:
                              err instanceof Error
                                ? err.message
                                : 'Failed to import JSON backup.',
                          })
                        } finally {
                          setImporting(false)
                          e.target.value = ''
                        }
                      }}
                    />
                  </div>
                )}

                {/* Inline Sync Panel */}
                {showSyncSection && (
                  <div className="rounded-xl border border-border/80 bg-card/50 p-4 space-y-3 onboarding-reveal-expand">
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-foreground">
                        {copy.wizard.syncPanel.title}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {copy.wizard.syncPanel.subtitle}
                      </p>
                    </div>

                    {syncReady ? (
                      <div className="rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-xs text-success">
                        {copy.wizard.syncPanel.syncedStatus(syncedNoteCount)}
                      </div>
                    ) : (
                      !isReplay && (
                        <p className="text-xs text-muted-foreground">
                          {copy.wizard.syncPanel.waitingHint}
                        </p>
                      )
                    )}

                    <div className="max-h-64 overflow-y-auto pr-1">
                      <SyncSettingsPanel
                        syncing={syncing}
                        syncStatus={syncStatus}
                        hasPendingChanges={hasPendingChanges}
                        lastSyncedAt={lastSyncedAt}
                        lastError={syncError}
                        onClearError={onClearSyncError}
                        onRunSync={onRunSync}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="border-t border-border/70 bg-background/95 md:bg-popover/95 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-8 md:py-4 flex items-center justify-between gap-3 shrink-0">
          {step > 1 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="onboarding-back-btn"
              disabled={submitting}
              onClick={() => goToStep((step - 1) as WizardStep)}
              className="gap-1.5 text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" />
              <span>{copy.wizard.back}</span>
            </Button>
          ) : (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Sparkles className="size-3.5 text-primary shrink-0" />
              <span>FSRS v5 · Local-first</span>
            </div>
          )}

          {step < TOTAL_STEPS ? (
            <Button
              type="button"
              size="sm"
              data-testid="onboarding-next-btn"
              onClick={() => goToStep((step + 1) as WizardStep)}
              className="gap-1.5 px-4"
            >
              <span>
                {step === 1 ? copy.wizard.getStartedCta : copy.wizard.next}
              </span>
              <ArrowRight className="size-3.5" />
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              data-testid="onboarding-finish-btn"
              disabled={submitting || !canFinishStep5}
              onClick={() => void handleFinish()}
              className="gap-1.5 px-4"
            >
              <span>{primaryCtaLabel}</span>
              <ArrowRight className="size-3.5" />
            </Button>
          )}
        </div>
      </div>

      <AnkiImportModal
        key={ankiPreview?.sourceFilename ?? 'none'}
        parsed={ankiPreview}
        importing={importing}
        error={ankiImportError}
        onCancel={() => {
          setAnkiPreview(null)
          setAnkiImportError(null)
        }}
        onConfirm={async (options) => {
          if (!ankiPreview) return
          setImporting(true)
          setAnkiImportError(null)
          try {
            const summary = await commitAnkiImport(ankiPreview, options)
            setAnkiPreview(null)
            setHasImportedData(true)
            if (summary.firstDocId) setLastImportedDocId(summary.firstDocId)
            setImportFeedback({
              kind: 'success',
              message: `Imported ${summary.notesImported} notes (${summary.cardsCreated} cards) across ${summary.documentsCreated} deck document${summary.documentsCreated === 1 ? '' : 's'}.`,
              importedDocId: summary.firstDocId ?? undefined,
            })
          } catch (err) {
            setAnkiImportError(
              err instanceof Error
                ? err.message
                : 'Failed to import Anki deck.',
            )
          } finally {
            setImporting(false)
          }
        }}
      />
    </div>
  )
}

export function OnboardingWizard(props: OnboardingWizardProps) {
  if (!props.open) return null
  return <OnboardingWizardContent {...props} />
}
