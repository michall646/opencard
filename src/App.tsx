import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Search,
  Settings,
  Sun,
  X,
} from 'lucide-react'
import { CommandPalette } from '@/components/CommandPalette'
import { DocumentEditor } from '@/components/DocumentEditor'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { ExamView } from '@/components/ExamView'
import {
  FlashcardsHome,
  type FlashcardsTab,
} from '@/components/FlashcardsHome'
import { FolderView } from '@/components/FolderView'
import {
  MobileSidebarView,
  type MobileSidebarViewState,
} from '@/components/MobileSidebarView'
import { OnboardingChecklist } from '@/components/onboarding/OnboardingChecklist'
import { OnboardingSpotlight } from '@/components/onboarding/OnboardingSpotlight'
import {
  OnboardingWizard,
  type OnboardingWizardResult,
} from '@/components/onboarding/OnboardingWizard'
import { PomodoroWidget } from '@/components/PomodoroWidget'
import { PwaUpdatePrompt } from '@/components/PwaUpdatePrompt'
import { ReviewView } from '@/components/ReviewView'
import { SettingsModal, type SettingsTab } from '@/components/SettingsModal'
import { Sidebar } from '@/components/Sidebar'
import { StartupErrorScreen } from '@/components/StartupErrorScreen'
import { SyncStatusPopover } from '@/components/SyncStatusPopover'
import { TeachBackModal } from '@/components/TeachBackModal'
import { TrashModal } from '@/components/TrashModal'
import { Button } from '@/components/ui/button'
import { buildStudyQueue, getScopeQueueStatus } from '@/db/cardRepository'
import {
  db,
  ensureDatabaseOpen,
  resetLocalDatabase,
} from '@/db/database'
import {
  createRem,
  ensureWorkspaceSeed,
  restoreRemSubtree,
  seedOnboardingWorkspace,
} from '@/db/remRepository'
import { useLiveQuery, useLiveQueryWithStatus } from '@/db/useLiveQuery'
import { useIsAiConfigured } from '@/lib/ai/config'
import type { TeachBackScope } from '@/lib/ai/teachBack'
import { useBuriedCardIds } from '@/lib/buriedCards'
import { formatHashRoute, parseHashRoute } from '@/lib/hashRoute'
import { t } from '@/lib/i18n'
import {
  buildOnboardingBaseline,
  createDefaultOnboardingState,
  evaluateOnboardingChecklist,
  resolveInitialOnboardingState,
  saveOnboardingState,
  type ChecklistEvaluation,
  type OnboardingState,
} from '@/lib/onboarding/onboardingStore'
import { usePwaUpdate } from '@/lib/pwaUpdate'
import {
  applyOutlinerIndentCssVars,
  loadAppSettings,
  saveAppSettings,
  type AppSettings,
  type ReviewOrder,
} from '@/lib/settingsStore'
import { getTopLevelTrashedRems } from '@/lib/sidebarTree'
import {
  classifyIndexedDbError,
  formatQuotaExceededMessage,
  isQuotaExceededError,
  reportStorageError,
  requestPersistentStorage,
  safeLocalStorageGet,
  safeLocalStorageRemove,
  safeLocalStorageSet,
  subscribeStorageErrors,
  type StartupErrorInfo,
  type StorageErrorEvent,
} from '@/lib/storageHealth'
import { useAutoSync } from '@/lib/sync/useAutoSync'
import { BUILTIN_THEMES } from '@/lib/theme/presets'
import {
  applyThemeToDocument,
  clearUrlSafeModeParam,
  isUrlSafeModeActive,
  resolveActiveTheme,
  resolveEffectiveAppearanceLayout,
} from '@/lib/theme/themeEngine'
import {
  loadAllCssSnippetRecords,
  loadAllCustomThemeRecords,
  subscribeThemeStoreChange,
} from '@/lib/theme/themeStore'
import type { ThemeDefinition } from '@/lib/theme/types'
import { usePomodoro } from '@/lib/usePomodoro'
import { cn } from '@/lib/utils'
import type { Card, Exam, ExamPlan, PomodoroLog, Rem, ReviewLog } from '@/types/domain'

const ACTIVE_REM_KEY = 'opencard-active-rem'

const EMPTY_CHECKLIST_EVALUATION: ChecklistEvaluation = {
  items: [
    { id: 'create_card', done: true },
    { id: 'first_review', done: true },
    { id: 'create_note', done: true },
    { id: 'explore_power_tool', done: true },
  ],
  completedCount: 4,
  totalCount: 4,
  allDone: true,
}

function getIsDesktopViewport(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return true
  return window.matchMedia('(min-width: 768px)').matches
}

const DesktopSidebarContainer = memo(function DesktopSidebarContainer({
  open,
  children,
}: {
  open: boolean
  children: ReactNode
}) {
  const [mounted, setMounted] = useState(open)
  const [animatingIn, setAnimatingIn] = useState(open)

  useEffect(() => {
    if (open && (!mounted || !animatingIn)) {
      const raf = window.requestAnimationFrame(() => {
        setMounted(true)
        setAnimatingIn(true)
      })
      return () => window.cancelAnimationFrame(raf)
    }

    if (!open && mounted) {
      const timer = window.setTimeout(() => {
        setMounted(false)
        setAnimatingIn(false)
      }, 220)
      return () => window.clearTimeout(timer)
    }
  }, [open, mounted, animatingIn])

  if (!open && !mounted) return null

  const visualOpen = open && mounted && animatingIn

  return (
    <div
      data-onboarding={open ? 'sidebar' : undefined}
      data-open={visualOpen ? 'true' : 'false'}
      onTransitionEnd={(e) => {
        if (
          !open &&
          e.target === e.currentTarget &&
          e.propertyName === 'width'
        ) {
          setMounted(false)
          setAnimatingIn(false)
        }
      }}
      className="hidden md:flex h-full shrink-0 sidebar-desktop-shell"
    >
      <div className="sidebar-desktop-inner">{children}</div>
    </div>
  )
})

type ActiveView =
  | { kind: 'editor' }
  | { kind: 'flashcards'; tab: FlashcardsTab }
  | {
      kind: 'study'
      sessionId: number
      scopeRemId: string | null
      scopeTag?: string | null
      examPlan?: ExamPlan | null
      initialCram?: boolean
      initialOrder?: ReviewOrder
      returnTo?: 'editor' | 'flashcards' | 'exam'
    }
  | {
      kind: 'exam'
      tab: 'scheduler' | 'quiz'
      scopeRemIds?: string[]
    }

export function App() {
  const aiConfigured = useIsAiConfigured()
  const pwaUpdate = usePwaUpdate()
  const [settings, setSettings] = useState<AppSettings>(loadAppSettings)
  const { buriedIds } = useBuriedCardIds(settings.scheduler.dayStartHour)
  const [systemPrefersDark, setSystemPrefersDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true,
  )
  const [customThemeRecords, setCustomThemeRecords] = useState(
    loadAllCustomThemeRecords,
  )
  const [cssSnippetRecords, setCssSnippetRecords] = useState(
    loadAllCssSnippetRecords,
  )
  const [urlSafeMode, setUrlSafeMode] = useState(() => isUrlSafeModeActive())
  const [teachBackScope, setTeachBackScope] = useState<TeachBackScope | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [mobileDrawerState, setMobileDrawerState] =
    useState<MobileSidebarViewState>('closed')
  const [isDesktop, setIsDesktop] = useState(getIsDesktopViewport)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(min-width: 768px)')
    const onChange = () => setIsDesktop(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    if (mobileDrawerState !== 'open') return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileDrawerState('closing')
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [mobileDrawerState])
  const [searchState, setSearchState] = useState<{
    open: boolean
    initialQuery: string
  }>({ open: false, initialQuery: '' })
  const [trashOpen, setTrashOpen] = useState(false)
  const [undoDeleteToast, setUndoDeleteToast] = useState<{
    id: string
    title: string
    type: 'folder' | 'document'
  } | null>(null)
  const [settingsState, setSettingsState] = useState<{
    open: boolean
    tab: SettingsTab
  }>({ open: false, tab: 'general' })
  const [workspaceReady, setWorkspaceReady] = useState(false)
  const [startupError, setStartupError] = useState<StartupErrorInfo | null>(null)
  const [retryingBootstrap, setRetryingBootstrap] = useState(false)
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0)
  const [storageErrorBanner, setStorageErrorBanner] =
    useState<StorageErrorEvent | null>(null)
  const [onboarding, setOnboarding] = useState<OnboardingState | null>(null)
  const [replaySetupOpen, setReplaySetupOpen] = useState(false)
  const [mobileChecklistOpen, setMobileChecklistOpen] = useState(false)
  const initialLanguageRef = useRef(settings.language)
  const workspaceReadyRef = useRef(workspaceReady)
  const [activeRemId, setActiveRemId] = useState<string | null>(() => {
    const initial =
      typeof window !== 'undefined' ? parseHashRoute(window.location.hash) : null
    if (initial?.kind === 'rem') return initial.remId
    return safeLocalStorageGet(ACTIVE_REM_KEY)
  })
  const [view, setView] = useState<ActiveView>(() => {
    const initial =
      typeof window !== 'undefined' ? parseHashRoute(window.location.hash) : null
    if (initial?.kind === 'flashcards') {
      return { kind: 'flashcards', tab: initial.tab }
    }
    if (initial?.kind === 'exam') {
      return { kind: 'exam', tab: initial.tab }
    }
    return { kind: 'editor' }
  })
  const suppressNextHashWriteRef = useRef(false)
  const studySessionIdRef = useRef(0)

  useEffect(() => {
    workspaceReadyRef.current = workspaceReady
  }, [workspaceReady])

  const handleLiveQueryError = useCallback((err: unknown) => {
    if (!workspaceReadyRef.current) {
      setStartupError((prev) => prev ?? classifyIndexedDbError(err))
    }
  }, [])

  const [allRems, remsLoaded] = useLiveQueryWithStatus<Rem[]>(
    () => db.rems.toArray(),
    [bootstrapAttempt],
    [],
    { onError: handleLiveQueryError },
  )
  const [allCards, cardsLoaded] = useLiveQueryWithStatus<Card[]>(
    () => db.cards.toArray(),
    [bootstrapAttempt],
    [],
    { onError: handleLiveQueryError },
  )
  const [examPlans, examPlansLoaded] = useLiveQueryWithStatus<ExamPlan[]>(
    () => db.examPlans.toArray(),
    [bootstrapAttempt],
    [],
    { onError: handleLiveQueryError },
  )
  const [reviewLogs, reviewLogsLoaded] = useLiveQueryWithStatus<ReviewLog[]>(
    () => db.reviewLogs.toArray(),
    [bootstrapAttempt],
    [],
    { onError: handleLiveQueryError },
  )
  const [pomoLogs, pomoLogsLoaded] = useLiveQueryWithStatus<PomodoroLog[]>(
    () => db.pomoLogs.toArray(),
    [bootstrapAttempt],
    [],
    { onError: handleLiveQueryError },
  )
  const exams = useLiveQuery<Exam[]>(
    () => db.exams.toArray(),
    [bootstrapAttempt],
    [],
  )
  const pendingOutboxCount = useLiveQuery<number>(
    () => db.syncOutbox.count(),
    [bootstrapAttempt],
    0,
  )

  const syncStats = useMemo(
    () => ({
      notes: allRems.filter(
        (r) =>
          r.deletedAt === null &&
          (r.type === 'document' || r.type === 'folder'),
      ).length,
      cards: allCards.filter((c) => c.deletedAt === null).length,
      reviews: reviewLogs.length,
    }),
    [allRems, allCards, reviewLogs],
  )

  const dataLoaded =
    remsLoaded &&
    cardsLoaded &&
    examPlansLoaded &&
    reviewLogsLoaded &&
    pomoLogsLoaded

  const {
    providerId: syncProviderId,
    syncStatus,
    hasPendingChanges,
    syncing,
    syncError,
    lastSyncedAt,
    runSync,
    clearSyncError,
  } = useAutoSync({
    workspaceReady,
    dataLoaded,
    rems: allRems,
    cards: allCards,
    examPlans,
    reviewLogs,
    pomoLogs,
    customThemes: customThemeRecords,
    cssSnippets: cssSnippetRecords,
  })

  const activeExamPlans = useMemo(
    () => examPlans.filter((p) => p.isActive),
    [examPlans],
  )

  const [nowClock, setNowClock] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNowClock(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])

  const soonestExamDaysLeft = useMemo(() => {
    const upcoming = activeExamPlans
      .filter((p) => p.examDate > nowClock && p.scopeRemIds.length > 0)
      .sort((a, b) => a.examDate - b.examDate)
    if (upcoming.length === 0) return null
    return Math.max(
      1,
      Math.ceil((upcoming[0].examDate - nowClock) / 86_400_000),
    )
  }, [activeExamPlans, nowClock])

  const pomodoro = usePomodoro({
    activeRemId,
    trackingEnabled:
      settings.stats.trackingEnabled && settings.stats.trackPomodoroAndExams,
    pomoLogs,
    reviewLogs,
  })

  const trashedCount = useMemo(
    () => getTopLevelTrashedRems(allRems).length,
    [allRems],
  )

  const activeEditorRem = useMemo(
    () =>
      allRems.find((r) => r.id === activeRemId && r.deletedAt === null) ?? null,
    [allRems, activeRemId],
  )

  useEffect(() => {
    if (!undoDeleteToast) return
    const timer = window.setTimeout(() => {
      setUndoDeleteToast(null)
    }, 6000)
    return () => window.clearTimeout(timer)
  }, [undoDeleteToast])

  const dueCount = useMemo(
    () =>
      buildStudyQueue({
        allRems,
        allCards,
        activeExamPlans,
        burySiblings: settings.scheduler.burySiblings,
        dailyNewLimit: settings.scheduler.dailyNewLimit,
        dailyReviewLimit: settings.scheduler.dailyReviewLimit,
        reviewOrder: settings.scheduler.reviewOrder,
        newReviewMix: settings.scheduler.newReviewMix,
        dayStartHour: settings.scheduler.dayStartHour,
        todayReviewLogs: reviewLogs,
        buriedCardIds: buriedIds,
      }).length,
    [
      allRems,
      allCards,
      activeExamPlans,
      reviewLogs,
      buriedIds,
      settings.scheduler.burySiblings,
      settings.scheduler.dailyNewLimit,
      settings.scheduler.dailyReviewLimit,
      settings.scheduler.reviewOrder,
      settings.scheduler.newReviewMix,
      settings.scheduler.dayStartHour,
    ],
  )

  const activeCustomThemes = useMemo(
    () => customThemeRecords.filter((t) => t.deletedAt === null),
    [customThemeRecords],
  )
  const activeCssSnippets = useMemo(
    () => cssSnippetRecords.filter((s) => s.deletedAt === null),
    [cssSnippetRecords],
  )
  const allAvailableThemes = useMemo(
    () => [...BUILTIN_THEMES, ...activeCustomThemes],
    [activeCustomThemes],
  )

  const { theme: activeTheme, isDark } = useMemo(
    () =>
      resolveActiveTheme(
        settings.appearance,
        activeCustomThemes,
        systemPrefersDark,
      ),
    [settings.appearance, activeCustomThemes, systemPrefersDark],
  )
  const effectiveDensity = useMemo(
    () =>
      resolveEffectiveAppearanceLayout(activeTheme, settings.appearance).density,
    [activeTheme, settings.appearance],
  )
  const isStudyMode = view.kind === 'study'

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e: MediaQueryListEvent) => {
      setSystemPrefersDark(e.matches)
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    return subscribeThemeStoreChange(() => {
      setCustomThemeRecords(loadAllCustomThemeRecords())
      setCssSnippetRecords(loadAllCssSnippetRecords())
    })
  }, [])

  useEffect(() => {
    saveAppSettings(settings)
    document.documentElement.lang = settings.language
    applyOutlinerIndentCssVars(settings.appearance.indentWidth)
    applyThemeToDocument({
      appearance: settings.appearance,
      customThemes: customThemeRecords,
      cssSnippets: cssSnippetRecords,
      systemPrefersDark,
      urlSafeMode,
    })
  }, [settings, customThemeRecords, cssSnippetRecords, systemPrefersDark, urlSafeMode])

  const handleRunSync = useCallback(
    () => runSync({ manual: true }),
    [runSync],
  )

  const handleRetryBootstrap = useCallback(() => {
    setBootstrapAttempt((n) => n + 1)
  }, [])

  const handleResetLocalDatabase = useCallback(async () => {
    try {
      await resetLocalDatabase()
      setBootstrapAttempt((n) => n + 1)
    } catch (err) {
      setStartupError(classifyIndexedDbError(err))
    }
  }, [])

  useEffect(() => {
    const unsubscribe = subscribeStorageErrors((event) => {
      setStorageErrorBanner(event)
    })
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      if (isQuotaExceededError(event.reason)) {
        event.preventDefault()
        reportStorageError(formatQuotaExceededMessage('storage'), 'quota')
      }
    }
    window.addEventListener('unhandledrejection', handleUnhandledRejection)
    return () => {
      unsubscribe()
      window.removeEventListener('unhandledrejection', handleUnhandledRejection)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    async function bootstrapWorkspace() {
      setRetryingBootstrap(true)
      try {
        await ensureDatabaseOpen()
        const [activeRemCount, reviewLogCount] = await Promise.all([
          db.rems.filter((r) => r.deletedAt === null).count(),
          db.reviewLogs.count(),
        ])
        if (cancelled) return

        const initialOnboarding = resolveInitialOnboardingState({
          activeRemCount,
          reviewLogCount,
        })

        if (initialOnboarding.phase === 'setup' && activeRemCount === 0) {
          setStartupError(null)
          setOnboarding(initialOnboarding)
          setWorkspaceReady(true)
          void requestPersistentStorage()
          return
        }

        const defaultId = await ensureWorkspaceSeed({
          locale: initialLanguageRef.current,
        })
        if (cancelled) return
        setStartupError(null)
        setActiveRemId((current) => current ?? defaultId)
        setOnboarding(initialOnboarding)
        setWorkspaceReady(true)
        void requestPersistentStorage()
      } catch (err) {
        if (cancelled) return
        console.error('Failed to initialize workspace:', err)
        setWorkspaceReady(false)
        setStartupError(classifyIndexedDbError(err))
      } finally {
        if (!cancelled) {
          setRetryingBootstrap(false)
        }
      }
    }
    void bootstrapWorkspace()
    return () => {
      cancelled = true
    }
  }, [bootstrapAttempt])

  useEffect(() => {
    if (onboarding) {
      saveOnboardingState(onboarding)
    }
  }, [onboarding])

  const markUsedPowerTool = useCallback(() => {
    setOnboarding((prev) =>
      prev && prev.phase !== 'completed' && !prev.signals.usedPowerTool
        ? { ...prev, signals: { ...prev.signals, usedPowerTool: true } }
        : prev,
    )
  }, [])

  const openSearchPalette = useCallback(
    (initialQuery = '') => {
      markUsedPowerTool()
      setSearchState({ open: true, initialQuery })
    },
    [markUsedPowerTool],
  )

  const checklistEvaluation = useMemo(() => {
    if (
      !onboarding ||
      onboarding.phase !== 'checklist' ||
      onboarding.checklistDismissed
    ) {
      return EMPTY_CHECKLIST_EVALUATION
    }
    const effectiveState: OnboardingState =
      searchState.open ||
      view.kind === 'exam' ||
      pomodoro.running ||
      syncProviderId !== null
        ? {
            ...onboarding,
            signals: { ...onboarding.signals, usedPowerTool: true },
          }
        : onboarding
    return evaluateOnboardingChecklist({
      state: effectiveState,
      allRems,
      allCards,
      reviewLogs,
      pomoLogs,
      examPlans,
      syncProviderId,
    })
  }, [
    onboarding,
    searchState.open,
    view.kind,
    pomodoro.running,
    allRems,
    allCards,
    reviewLogs,
    pomoLogs,
    examPlans,
    syncProviderId,
  ])

  const handleSelectRem = useCallback((id: string) => {
    setActiveRemId(id)
    safeLocalStorageSet(ACTIVE_REM_KEY, id)
    setView({ kind: 'editor' })
  }, [])

  async function handleCompleteOnboardingSetup(result: OnboardingWizardResult) {
    void requestPersistentStorage()
    if (result.path === 'replay') {
      setReplaySetupOpen(false)
      if (result.addStarterDoc) {
        const seed = await seedOnboardingWorkspace({
          locale: settings.language,
          mode: 'starter',
          forceNewDoc: true,
        })
        handleSelectRem(seed.docId)
      } else if (view.kind !== 'editor') {
        setView({ kind: 'editor' })
      }
      const [freshRems, freshCards, freshReviews] = await Promise.all([
        db.rems.toArray(),
        db.cards.toArray(),
        db.reviewLogs.toArray(),
      ])
      setOnboarding((prev) => {
        const existingBaseline = prev?.baseline
        const hasBaseline =
          existingBaseline &&
          (existingBaseline.starterRemIds.length > 0 ||
            existingBaseline.initialDocCount > 0 ||
            existingBaseline.initialCardCount > 0)
        const baseline = hasBaseline
          ? existingBaseline
          : buildOnboardingBaseline({
              allRems: freshRems,
              allCards: freshCards,
              reviewLogs: freshReviews,
            })
        return {
          version: 1,
          phase: result.startSpotlight ? 'spotlight' : 'checklist',
          setupCompleted: true,
          spotlightCompleted: !result.startSpotlight,
          checklistDismissed: false,
          checklistCollapsed: false,
          startPath: prev?.startPath ?? null,
          baseline,
          signals: prev?.signals ?? { usedPowerTool: false },
        }
      })
      return
    }

    if (result.path === 'starter' || result.path === 'blank') {
      const seed = await seedOnboardingWorkspace({
        locale: settings.language,
        mode: result.path,
      })
      handleSelectRem(seed.docId)
      const [freshRems, freshCards, freshReviews] = await Promise.all([
        db.rems.toArray(),
        db.cards.toArray(),
        db.reviewLogs.toArray(),
      ])
      const baseline = buildOnboardingBaseline({
        allRems: freshRems,
        allCards: freshCards,
        reviewLogs: freshReviews,
        starterRemIds: seed.remIds,
        starterCardIds: seed.cardIds,
      })
      setOnboarding({
        version: 1,
        phase: 'spotlight',
        setupCompleted: true,
        spotlightCompleted: false,
        checklistDismissed: false,
        checklistCollapsed: false,
        startPath: result.path,
        baseline,
        signals: { usedPowerTool: false },
      })
      return
    }

    // Import or Sync: never seed starter clutter; pick imported/synced doc if present
    const [freshRems, freshCards, freshReviews] = await Promise.all([
      db.rems.toArray(),
      db.cards.toArray(),
      db.reviewLogs.toArray(),
    ])
    const activeDocs = freshRems.filter(
      (r) => r.deletedAt === null && r.type === 'document',
    )
    const targetDocId =
      result.path === 'import' && result.importedDocId
        ? result.importedDocId
        : activeDocs[0]?.id ?? null
    if (targetDocId) {
      handleSelectRem(targetDocId)
    } else {
      const fallbackSeed = await seedOnboardingWorkspace({
        locale: settings.language,
        mode: 'blank',
      })
      handleSelectRem(fallbackSeed.docId)
    }
    const baseline = buildOnboardingBaseline({
      allRems: freshRems,
      allCards: freshCards,
      reviewLogs: freshReviews,
    })
    setOnboarding({
      version: 1,
      phase: 'checklist',
      setupCompleted: true,
      spotlightCompleted: true,
      checklistDismissed: false,
      checklistCollapsed: true,
      startPath: result.path,
      baseline,
      signals: {
        usedPowerTool: result.path === 'sync',
      },
    })
  }

  async function handleSkipOnboardingSetup() {
    void requestPersistentStorage()
    if (replaySetupOpen) {
      setReplaySetupOpen(false)
      return
    }
    const activeCount = await db.rems
      .filter((r) => r.deletedAt === null)
      .count()
    if (activeCount === 0) {
      const seed = await seedOnboardingWorkspace({
        locale: settings.language,
        mode: 'starter',
      })
      handleSelectRem(seed.docId)
    } else if (!activeRemId) {
      const firstDoc = await db.rems
        .filter((r) => r.deletedAt === null && r.type === 'document')
        .first()
      if (firstDoc) handleSelectRem(firstDoc.id)
    }
    setOnboarding({
      ...createDefaultOnboardingState('completed'),
      setupCompleted: true,
      spotlightCompleted: true,
      checklistDismissed: true,
    })
  }

  function handleCompleteSpotlight() {
    setOnboarding((prev) =>
      prev
        ? {
            ...prev,
            phase: prev.checklistDismissed ? 'completed' : 'checklist',
            spotlightCompleted: true,
          }
        : prev,
    )
  }

  function handleSkipSpotlight() {
    setOnboarding((prev) =>
      prev
        ? {
            ...prev,
            phase: prev.checklistDismissed ? 'completed' : 'checklist',
            spotlightCompleted: true,
          }
        : prev,
    )
  }

  async function handleReplayTour() {
    setMobileDrawerState('closed')
    setView({ kind: 'editor' })
    if (!activeRemId) {
      const firstDoc = allRems.find(
        (r) => r.deletedAt === null && r.type === 'document',
      )
      if (firstDoc) handleSelectRem(firstDoc.id)
    }
    setOnboarding((prev) => {
      const base = prev ?? createDefaultOnboardingState('spotlight')
      const hasBaseline =
        base.baseline.starterRemIds.length > 0 ||
        base.baseline.initialDocCount > 0 ||
        base.baseline.initialCardCount > 0
      const baseline = hasBaseline
        ? base.baseline
        : buildOnboardingBaseline({
            allRems,
            allCards,
            reviewLogs,
          })
      return {
        ...base,
        phase: 'spotlight',
        setupCompleted: true,
        spotlightCompleted: false,
        checklistDismissed: false,
        checklistCollapsed: false,
        baseline,
      }
    })
  }

  function handleReplaySetup() {
    setMobileDrawerState('closed')
    setReplaySetupOpen(true)
  }

  async function handleChecklistCreateNote() {
    const doc = await createRem({
      parentId: null,
      type: 'document',
      content: 'Untitled Document',
    })
    await createRem({
      parentId: doc.id,
      type: 'bullet',
      content: '',
    })
    handleSelectRem(doc.id)
  }

  function handleChecklistFocusEditor() {
    setView({ kind: 'editor' })
    window.requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(
        '.notion-tiptap .ProseMirror',
      )
      el?.focus()
    })
  }

  useEffect(() => {
    function handleHashChange() {
      const parsed = parseHashRoute(window.location.hash)
      if (!parsed) return
      suppressNextHashWriteRef.current = true
      if (parsed.kind === 'rem') {
        setActiveRemId(parsed.remId)
        safeLocalStorageSet(ACTIVE_REM_KEY, parsed.remId)
        setView({ kind: 'editor' })
      } else if (parsed.kind === 'flashcards') {
        setView({ kind: 'flashcards', tab: parsed.tab })
      } else {
        setView({ kind: 'exam', tab: parsed.tab })
      }
    }
    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [])

  useEffect(() => {
    let desiredHash: string | null = null
    if (view.kind === 'flashcards') {
      desiredHash = formatHashRoute({ kind: 'flashcards', tab: view.tab })
    } else if (view.kind === 'exam') {
      desiredHash = formatHashRoute({ kind: 'exam', tab: view.tab })
    } else if (view.kind === 'editor' && activeRemId) {
      desiredHash = formatHashRoute({ kind: 'rem', remId: activeRemId })
    }

    if (!desiredHash) return
    if (suppressNextHashWriteRef.current) {
      suppressNextHashWriteRef.current = false
      return
    }
    if (window.location.hash === desiredHash) return
    if (!window.location.hash) {
      window.history.replaceState(null, '', desiredHash)
    } else {
      window.location.hash = desiredHash
    }
  }, [view, activeRemId])

  const allRemsRef = useRef(allRems)
  const allCardsRef = useRef(allCards)
  const activeExamPlansRef = useRef(activeExamPlans)
  const reviewLogsRef = useRef(reviewLogs)
  const buriedIdsRef = useRef(buriedIds)
  const settingsRef = useRef(settings)
  const viewRef = useRef(view)
  const activeEditorRemRef = useRef(activeEditorRem)
  const isDarkRef = useRef(isDark)

  useEffect(() => {
    allRemsRef.current = allRems
    allCardsRef.current = allCards
    activeExamPlansRef.current = activeExamPlans
    reviewLogsRef.current = reviewLogs
    buriedIdsRef.current = buriedIds
    settingsRef.current = settings
    viewRef.current = view
    activeEditorRemRef.current = activeEditorRem
    isDarkRef.current = isDark
  })

  const handleReplayTourRef = useRef(handleReplayTour)
  useEffect(() => {
    handleReplayTourRef.current = handleReplayTour
  })

  const handleDeletedActiveRem = useCallback(
    (deletedSubtreeIds: Set<string>) => {
      const nextDoc = allRemsRef.current.find(
        (r) =>
          r.deletedAt === null &&
          r.type === 'document' &&
          !deletedSubtreeIds.has(r.id),
      )
      if (nextDoc) {
        handleSelectRem(nextDoc.id)
      } else {
        setActiveRemId(null)
        safeLocalStorageRemove(ACTIVE_REM_KEY)
      }
    },
    [handleSelectRem],
  )

  const handleDeletedRem = useCallback(
    (deleted: { id: string; title: string; type: 'folder' | 'document' }) => {
      setUndoDeleteToast(deleted)
    },
    [],
  )

  const handleOpenFlashcards = useCallback((tab: FlashcardsTab = 'overview') => {
    setView({ kind: 'flashcards', tab })
  }, [])

  const handleOpenFlashcardsRoot = useCallback(
    () => handleOpenFlashcards('overview'),
    [handleOpenFlashcards],
  )

  const handleOpenFlashcardsExams = useCallback(
    () => setView({ kind: 'flashcards', tab: 'exams' }),
    [],
  )

  const handleFlashcardsTabChange = useCallback(
    (tab: FlashcardsTab) => setView({ kind: 'flashcards', tab }),
    [],
  )

  const handleOpenStudy = useCallback(
    (
      scopeRemId: string | null,
      initialCram = false,
      returnTo: 'editor' | 'flashcards' | 'exam' = 'editor',
      initialOrder?: ReviewOrder,
    ) => {
      studySessionIdRef.current += 1
      setView({
        kind: 'study',
        sessionId: studySessionIdRef.current,
        scopeRemId,
        scopeTag: null,
        examPlan: null,
        initialCram,
        initialOrder,
        returnTo,
      })
    },
    [],
  )

  const handleFlashcardsStartStudy = useCallback(
    (scopeRemId: string | null, cram = false, order?: ReviewOrder) =>
      handleOpenStudy(scopeRemId, cram, 'flashcards', order),
    [handleOpenStudy],
  )

  const handleEditorStudyScope = useCallback(
    (remId: string, cram = false, order?: ReviewOrder) =>
      handleOpenStudy(remId, cram, 'editor', order),
    [handleOpenStudy],
  )

  const handleChecklistStartStudy = useCallback(() => {
    const currentSettings = settingsRef.current
    const commonParams = {
      allRems: allRemsRef.current,
      allCards: allCardsRef.current,
      activeExamPlans: activeExamPlansRef.current,
      burySiblings: currentSettings.scheduler.burySiblings,
      dailyNewLimit: currentSettings.scheduler.dailyNewLimit,
      dailyReviewLimit: currentSettings.scheduler.dailyReviewLimit,
      reviewOrder: currentSettings.scheduler.reviewOrder,
      newReviewMix: currentSettings.scheduler.newReviewMix,
      dayStartHour: currentSettings.scheduler.dayStartHour,
      todayReviewLogs: reviewLogsRef.current,
      buriedCardIds: buriedIdsRef.current,
    }
    if (activeRemId) {
      const status = getScopeQueueStatus({
        ...commonParams,
        scopeRemId: activeRemId,
      })
      if (status.totalActiveCards > 0) {
        handleOpenStudy(activeRemId, status.dueCount === 0, 'editor')
        return
      }
    }
    const wsStatus = getScopeQueueStatus(commonParams)
    handleOpenStudy(null, wsStatus.dueCount === 0, 'editor')
  }, [activeRemId, handleOpenStudy])

  const handleSelectTag = useCallback((tag: string) => {
    setSearchState({ open: true, initialQuery: `#${tag.replace(/^#/, '')}` })
  }, [])

  const handleStudyTag = useCallback((tag: string) => {
    const currentSettings = settingsRef.current
    const due = buildStudyQueue({
      allRems: allRemsRef.current,
      allCards: allCardsRef.current,
      scopeTag: tag,
      activeExamPlans: activeExamPlansRef.current,
      burySiblings: currentSettings.scheduler.burySiblings,
      dailyNewLimit: currentSettings.scheduler.dailyNewLimit,
      dailyReviewLimit: currentSettings.scheduler.dailyReviewLimit,
      reviewOrder: currentSettings.scheduler.reviewOrder,
      newReviewMix: currentSettings.scheduler.newReviewMix,
      dayStartHour: currentSettings.scheduler.dayStartHour,
      todayReviewLogs: reviewLogsRef.current,
      buriedCardIds: buriedIdsRef.current,
    })
    studySessionIdRef.current += 1
    setView({
      kind: 'study',
      sessionId: studySessionIdRef.current,
      scopeRemId: null,
      scopeTag: tag,
      examPlan: null,
      initialCram: due.length === 0,
      returnTo: viewRef.current.kind === 'flashcards' ? 'flashcards' : 'editor',
    })
  }, [])

  const handleStudyExamPlan = useCallback((plan: ExamPlan) => {
    studySessionIdRef.current += 1
    setView({
      kind: 'study',
      sessionId: studySessionIdRef.current,
      scopeRemId: null,
      scopeTag: null,
      examPlan: plan,
      returnTo: 'exam',
    })
  }, [])

  const handleFlashcardsStudyExamPlan = useCallback((plan: ExamPlan) => {
    studySessionIdRef.current += 1
    setView({
      kind: 'study',
      sessionId: studySessionIdRef.current,
      scopeRemId: null,
      scopeTag: null,
      examPlan: plan,
      returnTo: 'flashcards',
    })
  }, [])

  const handleOpenQuizForScope = useCallback(
    (scopeRemIds: string[]) =>
      setView({ kind: 'exam', tab: 'quiz', scopeRemIds }),
    [],
  )

  const handleOpenExam = useCallback(
    (tab: 'scheduler' | 'quiz' = 'scheduler') => {
      markUsedPowerTool()
      setView({ kind: 'exam', tab })
    },
    [markUsedPowerTool],
  )

  const handleOpenExamRoot = useCallback(
    () => handleOpenExam('scheduler'),
    [handleOpenExam],
  )

  const handleOpenQuizFromPalette = useCallback(
    () => handleOpenExam('quiz'),
    [handleOpenExam],
  )

  const handleExamTabChange = useCallback(
    (tab: 'scheduler' | 'quiz') =>
      setView((cur) =>
        cur.kind === 'exam' ? { ...cur, tab } : { kind: 'exam', tab },
      ),
    [],
  )

  const handleExitToEditor = useCallback(() => setView({ kind: 'editor' }), [])

  const handleReviewExit = useCallback(() => {
    const cur = viewRef.current
    if (cur.kind === 'study' && cur.returnTo === 'flashcards') {
      setView({ kind: 'flashcards', tab: 'overview' })
    } else if (cur.kind === 'study' && cur.returnTo === 'exam') {
      setView({ kind: 'exam', tab: 'scheduler' })
    } else {
      setView({ kind: 'editor' })
    }
  }, [])

  const handleOpenTeachBack = useCallback((scope?: TeachBackScope) => {
    if (scope) {
      setTeachBackScope(scope)
      return
    }
    const editorRem = activeEditorRemRef.current
    if (viewRef.current.kind === 'editor' && editorRem) {
      if (editorRem.type === 'folder') {
        setTeachBackScope({ kind: 'folder', remId: editorRem.id })
        return
      }
      if (editorRem.type === 'document') {
        setTeachBackScope({ kind: 'document', remId: editorRem.id })
        return
      }
    }
    const upcomingPlan = [...activeExamPlansRef.current]
      .filter((p) => p.examDate > Date.now() && p.scopeRemIds.length > 0)
      .sort((a, b) => a.examDate - b.examDate)[0]
    if (upcomingPlan) {
      setTeachBackScope({ kind: 'exam_plan', examPlan: upcomingPlan })
      return
    }
    setTeachBackScope({ kind: 'workspace' })
  }, [])

  const handleStartTeachBackFromPalette = useCallback(
    () => handleOpenTeachBack(),
    [handleOpenTeachBack],
  )

  const toggleThemeQuick = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      appearance: {
        ...prev.appearance,
        theme: isDarkRef.current ? 'light' : 'dark',
      },
    }))
  }, [])

  const handleSelectTheme = useCallback((theme: ThemeDefinition) => {
    setSettings((prev) => ({
      ...prev,
      appearance: {
        ...prev.appearance,
        theme: theme.colorScheme,
        ...(theme.colorScheme === 'dark'
          ? { darkThemeId: theme.id }
          : { lightThemeId: theme.id }),
      },
    }))
  }, [])

  const handleOpenSearchRoot = useCallback(
    () => setSearchState({ open: true, initialQuery: '' }),
    [],
  )

  const handleOpenMobileSearch = useCallback(() => {
    setMobileDrawerState('closed')
    openSearchPalette('')
  }, [openSearchPalette])

  const handleOpenSettingsRoot = useCallback(
    () => setSettingsState({ open: true, tab: 'general' }),
    [],
  )

  const handleOpenSyncSettings = useCallback(
    () => setSettingsState({ open: true, tab: 'syncing' }),
    [],
  )

  const handleOpenSchedulerSettings = useCallback(
    () => setSettingsState({ open: true, tab: 'scheduler' }),
    [],
  )

  const handleOpenStatsSettings = useCallback(
    () => setSettingsState({ open: true, tab: 'stats' }),
    [],
  )

  const handleOpenTrashRoot = useCallback(() => setTrashOpen(true), [])

  const handleOpenMobileDrawer = useCallback(
    () => setMobileDrawerState('open'),
    [],
  )

  const handleCloseMobile = useCallback(
    () => setMobileDrawerState((s) => (s === 'open' ? 'closing' : s)),
    [],
  )

  const handleMobileDrawerClosed = useCallback(
    () => setMobileDrawerState((s) => (s === 'closing' ? 'closed' : s)),
    [],
  )

  const handleCommandPaletteOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) markUsedPowerTool()
      setSearchState((cur) =>
        nextOpen
          ? { ...cur, open: true }
          : { open: false, initialQuery: '' },
      )
    },
    [markUsedPowerTool],
  )

  const handleReplayTourStable = useCallback(() => {
    void handleReplayTourRef.current()
  }, [])

  const handleReplaySetupStable = useCallback(() => {
    setMobileDrawerState('closed')
    setReplaySetupOpen(true)
  }, [])

  const reviewPomodoroProp = useMemo(
    () => ({
      running: pomodoro.running,
      phase: pomodoro.phase,
      toggleRun: pomodoro.toggleRun,
      subscribeClock: pomodoro.subscribeClock,
      getSecondsLeft: pomodoro.getSecondsLeft,
    }),
    [
      pomodoro.running,
      pomodoro.phase,
      pomodoro.toggleRun,
      pomodoro.subscribeClock,
      pomodoro.getSecondsLeft,
    ],
  )

  useEffect(() => {
    function handleGlobalSettingsShortcut(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault()
        setSettingsState((prev) =>
          prev.open
            ? { ...prev, open: false }
            : { open: true, tab: 'general' },
        )
      }
    }
    window.addEventListener('keydown', handleGlobalSettingsShortcut)
    return () =>
      window.removeEventListener('keydown', handleGlobalSettingsShortcut)
  }, [])

  function handleExitUrlSafeMode() {
    clearUrlSafeModeParam()
    setUrlSafeMode(false)
  }

  const mobileHeaderTitle =
    view.kind === 'flashcards'
      ? t(settings.language, 'nav.flashcards')
      : view.kind === 'exam'
        ? t(settings.language, 'nav.examMode')
        : view.kind === 'editor'
          ? activeEditorRem?.content || 'openCard'
          : 'openCard'

  if (startupError) {
    return (
      <>
        <StartupErrorScreen
          error={startupError}
          retrying={retryingBootstrap}
          onRetry={handleRetryBootstrap}
          onResetDatabase={handleResetLocalDatabase}
        />
        <PwaUpdatePrompt
          visible={pwaUpdate.needRefresh}
          updating={pwaUpdate.updating}
          onReload={() => void pwaUpdate.applyUpdate()}
          onDismiss={pwaUpdate.dismissUpdate}
        />
      </>
    )
  }

  return (
    <div className="fixed inset-0 bg-background text-foreground flex overflow-hidden">
      {/* Desktop sidebar */}
      {isDesktop && !isStudyMode && (
        <DesktopSidebarContainer open={sidebarOpen}>
          <Sidebar
            allRems={allRems}
            dueCount={dueCount}
            soonestExamDaysLeft={soonestExamDaysLeft}
            trashedCount={trashedCount}
            activeRemId={activeRemId}
            activeMode={view.kind}
            settings={settings}
            isDark={isDark}
            onToggleTheme={toggleThemeQuick}
            onSelectRem={handleSelectRem}
            onDeletedActiveRem={handleDeletedActiveRem}
            onDeletedRem={handleDeletedRem}
            onOpenFlashcards={handleOpenFlashcardsRoot}
            onOpenExam={handleOpenExamRoot}
            onOpenSearch={handleOpenSearchRoot}
            onOpenSettings={handleOpenSettingsRoot}
            onOpenTrash={handleOpenTrashRoot}
          />
        </DesktopSidebarContainer>
      )}

      {/* Full-screen mobile navigation view */}
      <MobileSidebarView
        state={!isDesktop && !isStudyMode ? mobileDrawerState : 'closed'}
        onClosed={handleMobileDrawerClosed}
      >
        <Sidebar
          allRems={allRems}
          dueCount={dueCount}
          soonestExamDaysLeft={soonestExamDaysLeft}
          trashedCount={trashedCount}
          activeRemId={activeRemId}
          activeMode={view.kind}
          settings={settings}
          isDark={isDark}
          onToggleTheme={toggleThemeQuick}
          onSelectRem={handleSelectRem}
          onDeletedActiveRem={handleDeletedActiveRem}
          onDeletedRem={handleDeletedRem}
          onOpenFlashcards={handleOpenFlashcardsRoot}
          onOpenExam={handleOpenExamRoot}
          onOpenSearch={handleOpenMobileSearch}
          onOpenSettings={handleOpenSettingsRoot}
          onOpenTrash={handleOpenTrashRoot}
          onCloseMobile={handleCloseMobile}
        />
      </MobileSidebarView>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {urlSafeMode && (
          <div className="bg-warning/15 border-b border-warning/30 px-3 py-1.5 text-xs flex flex-wrap items-center justify-between gap-2 shrink-0">
            <span className="font-medium">
              Safe Mode active: custom CSS snippets are paused.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setSettingsState({ open: true, tab: 'appearance' })
                }
                className="underline underline-offset-2 font-medium cursor-pointer"
              >
                Open Appearance
              </button>
              <button
                type="button"
                onClick={handleExitUrlSafeMode}
                className="rounded border border-warning/40 px-2 py-0.5 font-medium hover:bg-warning/20 cursor-pointer"
              >
                Exit Safe Mode
              </button>
            </div>
          </div>
        )}
        {storageErrorBanner && (
          <div
            role="alert"
            data-testid="storage-error-banner"
            className="bg-destructive/12 border-b border-destructive/30 px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 shrink-0 text-destructive"
          >
            <span className="font-medium leading-relaxed">
              {storageErrorBanner.message}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSettingsState({ open: true, tab: 'data' })}
                className="underline underline-offset-2 font-medium cursor-pointer"
              >
                Storage &amp; Backups
              </button>
              <button
                type="button"
                onClick={() => setTrashOpen(true)}
                className="underline underline-offset-2 font-medium cursor-pointer"
              >
                Open Trash
              </button>
              <button
                type="button"
                aria-label="Dismiss storage error"
                onClick={() => setStorageErrorBanner(null)}
                className="rounded p-1 hover:bg-destructive/15 cursor-pointer"
              >
                <X className="size-3.5" />
              </button>
            </div>
          </div>
        )}
        <header
          className={cn(
            'min-h-[calc(3rem+env(safe-area-inset-top))] border-b px-2 sm:px-4 pt-[env(safe-area-inset-top)] flex items-center justify-between gap-2 shrink-0',
            isStudyMode && 'hidden',
          )}
        >
          <div className="flex items-center gap-1 min-w-0 flex-1">
            <Button
              variant="ghost"
              size="icon"
              data-onboarding="mobile-menu"
              className="md:hidden size-9 shrink-0"
              aria-label="Open menu"
              onClick={handleOpenMobileDrawer}
            >
              <Menu className="size-4" />
            </Button>

            <span className="md:hidden text-sm font-medium text-muted-foreground truncate">
              {mobileHeaderTitle}
            </span>

            <Button
              variant="ghost"
              size="icon"
              data-onboarding="sidebar-toggle"
              className="hidden md:inline-flex size-8 shrink-0"
              aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              onClick={() => setSidebarOpen((prev) => !prev)}
            >
              {sidebarOpen ? (
                <PanelLeftClose className="size-4" />
              ) : (
                <PanelLeftOpen className="size-4" />
              )}
            </Button>
          </div>

          <div
            data-onboarding="header-tools"
            className="flex items-center gap-0.5 sm:gap-2 shrink-0"
          >
            <SyncStatusPopover
              status={syncStatus}
              hasPendingChanges={hasPendingChanges}
              lastSyncedAt={lastSyncedAt}
              syncError={syncError}
              providerId={syncProviderId}
              syncing={syncing}
              pendingCount={pendingOutboxCount}
              stats={syncStats}
              language={settings.language}
              onRunSync={handleRunSync}
              onOpenSyncSettings={handleOpenSyncSettings}
            />

            <PomodoroWidget
              controller={pomodoro}
              trackingEnabled={
                settings.stats.trackingEnabled &&
                settings.stats.trackPomodoroAndExams
              }
            />

            <Button
              variant="outline"
              size="sm"
              className="size-9 px-0 border-transparent bg-transparent shadow-none sm:border-input sm:bg-background sm:shadow-xs sm:w-auto sm:h-8 sm:px-2.5 gap-2 text-xs text-muted-foreground"
              aria-label={t(settings.language, 'nav.search')}
              title={`${t(settings.language, 'nav.search')} (Ctrl+K)`}
              onClick={() => openSearchPalette('')}
            >
              <Search className="size-4 sm:size-3.5" />
              <span className="hidden sm:inline">
                {t(settings.language, 'nav.search')}
              </span>
              <kbd className="hidden sm:inline rounded border px-1 text-[10px]">
                Ctrl+K
              </kbd>
            </Button>

            <Button
              variant="ghost"
              size="icon"
              className="hidden md:inline-flex size-8"
              aria-label="Toggle theme"
              onClick={toggleThemeQuick}
            >
              {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>

            <Button
              variant="ghost"
              size="icon"
              className="hidden md:inline-flex size-8"
              aria-label="Settings"
              title="Settings (Ctrl+,)"
              onClick={() => setSettingsState({ open: true, tab: 'general' })}
            >
              <Settings className="size-4" />
            </Button>
          </div>
        </header>

        {!isStudyMode &&
          onboarding?.phase === 'checklist' &&
          !onboarding.checklistDismissed && (
            <OnboardingChecklist
              variant="mobile"
              language={settings.language}
              evaluation={checklistEvaluation}
              collapsed={!mobileChecklistOpen}
              onToggleCollapsed={() => setMobileChecklistOpen((v) => !v)}
              onCollapse={() => setMobileChecklistOpen(false)}
              onDismiss={() =>
                setOnboarding((prev) =>
                  prev
                    ? { ...prev, phase: 'completed', checklistDismissed: true }
                    : prev,
                )
              }
              onReplayTour={() => void handleReplayTour()}
              onFocusEditor={handleChecklistFocusEditor}
              onStartStudy={handleChecklistStartStudy}
              onCreateNote={() => void handleChecklistCreateNote()}
              onOpenSearch={() => openSearchPalette('')}
              onOpenExam={() => handleOpenExam('scheduler')}
            />
          )}

        {view.kind === 'study' ? (
          <ErrorBoundary
            variant="panel"
            panelName="Review Session"
            resetKey={`study-${view.sessionId}`}
            exitLabel="Back to Notes"
            onExitPanel={handleReviewExit}
          >
            <ReviewView
              key={view.sessionId}
              allRems={allRems}
              allCards={allCards}
              reviewLogs={reviewLogs}
              activeExamPlans={activeExamPlans}
              settings={settings}
              scopeRemId={view.scopeRemId}
              scopeTag={view.scopeTag ?? null}
              focusedExamPlan={view.examPlan ?? null}
              initialCram={view.initialCram ?? false}
              initialOrder={view.initialOrder}
              onOpenRem={handleSelectRem}
              pomodoro={reviewPomodoroProp}
              onExit={handleReviewExit}
            />
          </ErrorBoundary>
        ) : view.kind === 'flashcards' ? (
          <ErrorBoundary
            variant="panel"
            panelName="Flashcards"
            resetKey={`flashcards-${view.tab}`}
            exitLabel="Back to Notes"
            onExitPanel={handleExitToEditor}
          >
            <FlashcardsHome
              allRems={allRems}
              allCards={allCards}
              reviewLogs={reviewLogs}
              pomoLogs={pomoLogs}
              exams={exams}
              examPlans={examPlans}
              activeExamPlans={activeExamPlans}
              settings={settings}
              activeTab={view.tab}
              onTabChange={handleFlashcardsTabChange}
              onStartStudy={handleFlashcardsStartStudy}
              onStudyExamPlan={handleFlashcardsStudyExamPlan}
              onOpenQuizForScope={handleOpenQuizForScope}
              onStartTeachBack={aiConfigured ? handleOpenTeachBack : undefined}
              onOpenRem={handleSelectRem}
              onOpenSchedulerSettings={handleOpenSchedulerSettings}
              onOpenStatsSettings={handleOpenStatsSettings}
            />
          </ErrorBoundary>
        ) : view.kind === 'exam' ? (
          <ErrorBoundary
            variant="panel"
            panelName="Exam Mode"
            resetKey={`exam-${view.tab}-${(view.scopeRemIds ?? []).join(',')}`}
            exitLabel="Back to Notes"
            onExitPanel={handleExitToEditor}
          >
            <ExamView
              key={`exam-${(view.scopeRemIds ?? []).join(',')}`}
              allRems={allRems}
              allCards={allCards}
              examPlans={examPlans}
              trackingEnabled={
                settings.stats.trackingEnabled &&
                settings.stats.trackPomodoroAndExams
              }
              appLanguage={settings.language}
              activeTab={view.tab}
              onTabChange={handleExamTabChange}
              initialQuizScopeIds={view.scopeRemIds}
              onStudyExamPlan={handleStudyExamPlan}
              onStartTeachBack={aiConfigured ? handleOpenTeachBack : undefined}
              onExit={handleExitToEditor}
            />
          </ErrorBoundary>
        ) : activeEditorRem?.type === 'folder' ? (
          <FolderView
            folder={activeEditorRem}
            allRems={allRems}
            allCards={allCards}
            examPlans={examPlans}
            reviewLogs={reviewLogs}
            settings={settings}
            onSelectRem={handleSelectRem}
            onStudyScope={handleEditorStudyScope}
            onStudyExamPlan={handleStudyExamPlan}
            onStartTeachBack={aiConfigured ? handleOpenTeachBack : undefined}
            onOpenExam={handleOpenFlashcardsExams}
          />
        ) : (
          <DocumentEditor
            allRems={allRems}
            allCards={allCards}
            examPlans={examPlans}
            reviewLogs={reviewLogs}
            pomoLogs={pomoLogs}
            settings={settings}
            effectiveDensity={effectiveDensity}
            activeRemId={activeRemId}
            onSelectRem={handleSelectRem}
            onStudyScope={handleEditorStudyScope}
            onStudyExamPlan={handleStudyExamPlan}
            onStartTeachBack={aiConfigured ? handleOpenTeachBack : undefined}
            onOpenExam={handleOpenFlashcardsExams}
            onSelectTag={handleSelectTag}
          />
        )}
      </div>

      <CommandPalette
        open={searchState.open}
        onOpenChange={handleCommandPaletteOpenChange}
        allRems={allRems}
        allCards={allCards}
        initialQuery={searchState.initialQuery}
        dark={isDark}
        onToggleTheme={toggleThemeQuick}
        themes={allAvailableThemes}
        activeThemeId={activeTheme.id}
        onSelectTheme={handleSelectTheme}
        onSelectRem={handleSelectRem}
        onOpenFlashcards={handleOpenFlashcardsRoot}
        onOpenExams={handleOpenFlashcardsExams}
        onOpenQuiz={handleOpenQuizFromPalette}
        onOpenTrash={handleOpenTrashRoot}
        onOpenSettings={handleOpenSettingsRoot}
        onOpenSyncSettings={handleOpenSyncSettings}
        onStudyTag={handleStudyTag}
        onStartTeachBack={
          aiConfigured ? handleStartTeachBackFromPalette : undefined
        }
        language={settings.language}
        onReplayTour={handleReplayTourStable}
        onReplaySetup={handleReplaySetupStable}
      />

      <ErrorBoundary
        variant="panel"
        panelName="Settings"
        modal
        resetKey={`settings-${settingsState.tab}-${settingsState.open}`}
        exitLabel="Close Settings"
        onExitPanel={() => setSettingsState((s) => ({ ...s, open: false }))}
      >
        {settingsState.open && (
          <SettingsModal
            open={settingsState.open}
            initialTab={settingsState.tab}
            onClose={() => setSettingsState((s) => ({ ...s, open: false }))}
            settings={settings}
            onUpdateSettings={setSettings}
            allRems={allRems}
            allCards={allCards}
            examPlans={examPlans}
            reviewLogs={reviewLogs}
            pomoLogs={pomoLogs}
            syncing={syncing}
            syncStatus={syncStatus}
            hasPendingChanges={hasPendingChanges}
            lastSyncedAt={lastSyncedAt}
            syncError={syncError}
            onClearSyncError={clearSyncError}
            onRunSync={handleRunSync}
            onResetComplete={(newDocId) => handleSelectRem(newDocId)}
            onSelectRem={(id) => handleSelectRem(id)}
            customThemes={activeCustomThemes}
            cssSnippets={activeCssSnippets}
            systemPrefersDark={systemPrefersDark}
            urlSafeMode={urlSafeMode}
            onExitUrlSafeMode={handleExitUrlSafeMode}
            onReplayTour={() => void handleReplayTour()}
            onReplaySetup={handleReplaySetup}
          />
        )}
      </ErrorBoundary>

      {trashOpen && (
        <TrashModal
          open={trashOpen}
          onClose={() => setTrashOpen(false)}
          allRems={allRems}
          onRestored={(remId) => {
            handleSelectRem(remId)
            setTrashOpen(false)
          }}
        />
      )}

      {aiConfigured && teachBackScope !== null && (
        <TeachBackModal
          open
          initialScope={teachBackScope}
          allRems={allRems}
          allCards={allCards}
          examPlans={examPlans}
          appLanguage={settings.language}
          onClose={() => setTeachBackScope(null)}
          onOpenRem={handleSelectRem}
        />
      )}

      {undoDeleteToast && (
        <div className="fixed inset-x-3 bottom-[max(1rem,env(safe-area-inset-bottom))] sm:inset-x-auto sm:right-4 z-50 flex items-center justify-between sm:justify-start gap-3 rounded-lg border bg-popover px-3.5 py-2.5 text-xs text-popover-foreground shadow-xl">
          <span className="min-w-0 flex-1 sm:flex-initial sm:max-w-56 truncate">
            Moved &ldquo;{undoDeleteToast.title}&rdquo; to Trash
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={async () => {
                const targetId = undoDeleteToast.id
                setUndoDeleteToast(null)
                const ok = await restoreRemSubtree(targetId)
                if (ok) handleSelectRem(targetId)
              }}
              className="inline-flex items-center gap-1 rounded px-1.5 py-1 font-medium text-primary hover:underline cursor-pointer"
            >
              <RotateCcw className="size-3" />
              <span>Undo</span>
            </button>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => setUndoDeleteToast(null)}
              className="rounded p-1.5 -mr-1 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      {!isStudyMode &&
        onboarding?.phase === 'checklist' &&
        !onboarding.checklistDismissed && (
          <OnboardingChecklist
            variant="desktop"
            language={settings.language}
            evaluation={checklistEvaluation}
            collapsed={onboarding.checklistCollapsed}
            hasToastAbove={Boolean(undoDeleteToast || pwaUpdate.needRefresh)}
            onToggleCollapsed={() =>
              setOnboarding((prev) =>
                prev
                  ? { ...prev, checklistCollapsed: !prev.checklistCollapsed }
                  : prev,
              )
            }
            onCollapse={() =>
              setOnboarding((prev) =>
                prev ? { ...prev, checklistCollapsed: true } : prev,
              )
            }
            onDismiss={() =>
              setOnboarding((prev) =>
                prev
                  ? { ...prev, phase: 'completed', checklistDismissed: true }
                  : prev,
              )
            }
            onReplayTour={() => void handleReplayTour()}
            onFocusEditor={handleChecklistFocusEditor}
            onStartStudy={handleChecklistStartStudy}
            onCreateNote={() => void handleChecklistCreateNote()}
            onOpenSearch={() =>
              setSearchState({ open: true, initialQuery: '' })
            }
            onOpenExam={() => handleOpenExam('scheduler')}
          />
        )}

      <OnboardingSpotlight
        open={onboarding?.phase === 'spotlight' && !isStudyMode}
        language={settings.language}
        onEnsureSidebarOpen={() => setSidebarOpen(true)}
        onComplete={handleCompleteSpotlight}
        onSkip={handleSkipSpotlight}
      />

      <OnboardingWizard
        open={
          workspaceReady &&
          (onboarding?.phase === 'setup' || replaySetupOpen)
        }
        isReplay={replaySetupOpen}
        settings={settings}
        onUpdateSettings={setSettings}
        systemPrefersDark={systemPrefersDark}
        syncing={syncing}
        syncStatus={syncStatus}
        hasPendingChanges={hasPendingChanges}
        lastSyncedAt={lastSyncedAt}
        syncError={syncError}
        onClearSyncError={clearSyncError}
        onRunSync={handleRunSync}
        syncedNoteCount={syncStats.notes}
        onComplete={handleCompleteOnboardingSetup}
        onSkip={handleSkipOnboardingSetup}
      />

      <PwaUpdatePrompt
        visible={pwaUpdate.needRefresh}
        updating={pwaUpdate.updating}
        hasToastBelow={Boolean(undoDeleteToast)}
        onReload={() => void pwaUpdate.applyUpdate()}
        onDismiss={pwaUpdate.dismissUpdate}
      />
    </div>
  )
}

export default App
