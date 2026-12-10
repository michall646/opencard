import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import { ExamView } from '@/components/ExamView'
import {
  FlashcardsHome,
  type FlashcardsTab,
} from '@/components/FlashcardsHome'
import { FolderView } from '@/components/FolderView'
import { OnboardingChecklist } from '@/components/onboarding/OnboardingChecklist'
import { OnboardingSpotlight } from '@/components/onboarding/OnboardingSpotlight'
import {
  OnboardingWizard,
  type OnboardingWizardResult,
} from '@/components/onboarding/OnboardingWizard'
import { PomodoroWidget } from '@/components/PomodoroWidget'
import { ReviewView } from '@/components/ReviewView'
import { SettingsModal, type SettingsTab } from '@/components/SettingsModal'
import { Sidebar } from '@/components/Sidebar'
import { SyncStatusPopover } from '@/components/SyncStatusPopover'
import { TeachBackModal } from '@/components/TeachBackModal'
import { TrashModal } from '@/components/TrashModal'
import { Button } from '@/components/ui/button'
import { buildStudyQueue } from '@/db/cardRepository'
import { db } from '@/db/database'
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
  type OnboardingState,
} from '@/lib/onboarding/onboardingStore'
import {
  applyOutlinerIndentCssVars,
  loadAppSettings,
  saveAppSettings,
  type AppSettings,
  type ReviewOrder,
} from '@/lib/settingsStore'
import { getTopLevelTrashedRems } from '@/lib/sidebarTree'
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
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false)

  useEffect(() => {
    if (!mobileDrawerOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileDrawerOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [mobileDrawerOpen])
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
  }>({ open: false, tab: 'profile' })
  const [workspaceReady, setWorkspaceReady] = useState(false)
  const [onboarding, setOnboarding] = useState<OnboardingState | null>(null)
  const [replaySetupOpen, setReplaySetupOpen] = useState(false)
  const [mobileChecklistOpen, setMobileChecklistOpen] = useState(false)
  const initialLanguageRef = useRef(settings.language)
  const [activeRemId, setActiveRemId] = useState<string | null>(() => {
    const initial =
      typeof window !== 'undefined' ? parseHashRoute(window.location.hash) : null
    if (initial?.kind === 'rem') return initial.remId
    return localStorage.getItem(ACTIVE_REM_KEY)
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

  const [allRems, remsLoaded] = useLiveQueryWithStatus<Rem[]>(
    () => db.rems.toArray(),
    [],
    [],
  )
  const [allCards, cardsLoaded] = useLiveQueryWithStatus<Card[]>(
    () => db.cards.toArray(),
    [],
    [],
  )
  const [examPlans, examPlansLoaded] = useLiveQueryWithStatus<ExamPlan[]>(
    () => db.examPlans.toArray(),
    [],
    [],
  )
  const [reviewLogs, reviewLogsLoaded] = useLiveQueryWithStatus<ReviewLog[]>(
    () => db.reviewLogs.toArray(),
    [],
    [],
  )
  const [pomoLogs, pomoLogsLoaded] = useLiveQueryWithStatus<PomodoroLog[]>(
    () => db.pomoLogs.toArray(),
    [],
    [],
  )
  const exams = useLiveQuery<Exam[]>(() => db.exams.toArray(), [], [])
  const pendingOutboxCount = useLiveQuery<number>(() => db.syncOutbox.count(), [], 0)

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

  useEffect(() => {
    let cancelled = false
    async function bootstrapWorkspace() {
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
        setOnboarding(initialOnboarding)
        setWorkspaceReady(true)
        return
      }

      const defaultId = await ensureWorkspaceSeed({
        locale: initialLanguageRef.current,
      })
      if (cancelled) return
      setActiveRemId((current) => current ?? defaultId)
      setOnboarding(initialOnboarding)
      setWorkspaceReady(true)
    }
    void bootstrapWorkspace()
    return () => {
      cancelled = true
    }
  }, [])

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
    if (!onboarding) {
      return evaluateOnboardingChecklist({
        state: createDefaultOnboardingState('completed'),
        allRems: [],
        allCards: [],
        reviewLogs: [],
        pomoLogs: [],
        examPlans: [],
        syncProviderId: null,
      })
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

  async function handleCompleteOnboardingSetup(result: OnboardingWizardResult) {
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
    setMobileDrawerOpen(false)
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
    setMobileDrawerOpen(false)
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
        localStorage.setItem(ACTIVE_REM_KEY, parsed.remId)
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

  function handleSelectRem(id: string) {
    setActiveRemId(id)
    localStorage.setItem(ACTIVE_REM_KEY, id)
    setView({ kind: 'editor' })
  }

  function handleDeletedActiveRem(deletedSubtreeIds: Set<string>) {
    const nextDoc = allRems.find(
      (r) =>
        r.deletedAt === null &&
        r.type === 'document' &&
        !deletedSubtreeIds.has(r.id),
    )
    if (nextDoc) {
      handleSelectRem(nextDoc.id)
    } else {
      setActiveRemId(null)
      localStorage.removeItem(ACTIVE_REM_KEY)
    }
  }

  function handleOpenFlashcards(tab: FlashcardsTab = 'overview') {
    setView({ kind: 'flashcards', tab })
  }

  function handleOpenStudy(
    scopeRemId: string | null,
    initialCram = false,
    returnTo: 'editor' | 'flashcards' | 'exam' = 'editor',
    initialOrder?: ReviewOrder,
  ) {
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
  }

  function handleSelectTag(tag: string) {
    setSearchState({ open: true, initialQuery: `#${tag.replace(/^#/, '')}` })
  }

  function handleStudyTag(tag: string) {
    const due = buildStudyQueue({
      allRems,
      allCards,
      scopeTag: tag,
      activeExamPlans,
      burySiblings: settings.scheduler.burySiblings,
      dailyNewLimit: settings.scheduler.dailyNewLimit,
      dailyReviewLimit: settings.scheduler.dailyReviewLimit,
      reviewOrder: settings.scheduler.reviewOrder,
      newReviewMix: settings.scheduler.newReviewMix,
      dayStartHour: settings.scheduler.dayStartHour,
      todayReviewLogs: reviewLogs,
      buriedCardIds: buriedIds,
    })
    studySessionIdRef.current += 1
    setView({
      kind: 'study',
      sessionId: studySessionIdRef.current,
      scopeRemId: null,
      scopeTag: tag,
      examPlan: null,
      initialCram: due.length === 0,
      returnTo: view.kind === 'flashcards' ? 'flashcards' : 'editor',
    })
  }

  function handleStudyExamPlan(plan: ExamPlan) {
    studySessionIdRef.current += 1
    setView({
      kind: 'study',
      sessionId: studySessionIdRef.current,
      scopeRemId: null,
      scopeTag: null,
      examPlan: plan,
      returnTo: 'exam',
    })
  }

  function handleOpenExam(tab: 'scheduler' | 'quiz' = 'scheduler') {
    markUsedPowerTool()
    setView({ kind: 'exam', tab })
  }

  function handleOpenTeachBack(scope?: TeachBackScope) {
    if (scope) {
      setTeachBackScope(scope)
      return
    }
    if (view.kind === 'editor' && activeEditorRem) {
      if (activeEditorRem.type === 'folder') {
        setTeachBackScope({ kind: 'folder', remId: activeEditorRem.id })
        return
      }
      if (activeEditorRem.type === 'document') {
        setTeachBackScope({ kind: 'document', remId: activeEditorRem.id })
        return
      }
    }
    const upcomingPlan = [...activeExamPlans]
      .filter((p) => p.examDate > Date.now() && p.scopeRemIds.length > 0)
      .sort((a, b) => a.examDate - b.examDate)[0]
    if (upcomingPlan) {
      setTeachBackScope({ kind: 'exam_plan', examPlan: upcomingPlan })
      return
    }
    setTeachBackScope({ kind: 'workspace' })
  }

  function toggleThemeQuick() {
    setSettings((prev) => ({
      ...prev,
      appearance: {
        ...prev.appearance,
        theme: isDark ? 'light' : 'dark',
      },
    }))
  }

  function handleSelectTheme(theme: ThemeDefinition) {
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
  }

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

  return (
    <div className="h-dvh w-full bg-background text-foreground flex overflow-hidden">
      {/* Desktop sidebar */}
      {sidebarOpen && !isStudyMode && (
        <div
          data-onboarding="sidebar"
          className="hidden md:flex h-full shrink-0"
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
            onDeletedRem={(deleted) => setUndoDeleteToast(deleted)}
            onOpenFlashcards={() => handleOpenFlashcards()}
            onOpenExam={() => handleOpenExam()}
            onOpenSearch={() =>
              setSearchState({ open: true, initialQuery: '' })
            }
            onOpenSettings={() =>
              setSettingsState({ open: true, tab: 'profile' })
            }
            onOpenTrash={() => setTrashOpen(true)}
          />
        </div>
      )}

      {/* Full-screen mobile navigation view */}
      {mobileDrawerOpen && !isStudyMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Navigation sidebar"
          className="fixed inset-0 z-40 md:hidden flex bg-sidebar pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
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
            onDeletedRem={(deleted) => setUndoDeleteToast(deleted)}
            onOpenFlashcards={() => handleOpenFlashcards()}
            onOpenExam={() => handleOpenExam()}
            onOpenSearch={() => {
              setMobileDrawerOpen(false)
              openSearchPalette('')
            }}
            onOpenSettings={() =>
              setSettingsState({ open: true, tab: 'profile' })
            }
            onOpenTrash={() => setTrashOpen(true)}
            onCloseMobile={() => setMobileDrawerOpen(false)}
          />
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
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
        <header
          className={cn(
            'min-h-12 border-b px-2 sm:px-4 pt-[env(safe-area-inset-top)] flex items-center justify-between gap-2 shrink-0',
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
              onClick={() => setMobileDrawerOpen(true)}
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
              onOpenSyncSettings={() =>
                setSettingsState({ open: true, tab: 'syncing' })
              }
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
              title="Settings"
              onClick={() => setSettingsState({ open: true, tab: 'profile' })}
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
              onStartStudy={() =>
                handleOpenStudy(activeRemId, dueCount === 0, 'editor')
              }
              onCreateNote={() => void handleChecklistCreateNote()}
              onOpenSearch={() => openSearchPalette('')}
              onOpenExam={() => handleOpenExam('scheduler')}
            />
          )}

        {view.kind === 'study' ? (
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
            pomodoro={{
              running: pomodoro.running,
              phase: pomodoro.phase,
              formattedTime: pomodoro.formattedTime,
              toggleRun: pomodoro.toggleRun,
            }}
            onExit={() => {
              if (view.returnTo === 'flashcards') {
                setView({ kind: 'flashcards', tab: 'overview' })
              } else if (view.returnTo === 'exam') {
                setView({ kind: 'exam', tab: 'scheduler' })
              } else {
                setView({ kind: 'editor' })
              }
            }}
          />
        ) : view.kind === 'flashcards' ? (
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
            onTabChange={(tab) => setView({ kind: 'flashcards', tab })}
            onStartStudy={(scopeRemId, cram = false, order) =>
              handleOpenStudy(scopeRemId, cram, 'flashcards', order)
            }
            onStudyExamPlan={(plan) => {
              studySessionIdRef.current += 1
              setView({
                kind: 'study',
                sessionId: studySessionIdRef.current,
                scopeRemId: null,
                scopeTag: null,
                examPlan: plan,
                returnTo: 'flashcards',
              })
            }}
            onOpenQuizForScope={(scopeRemIds) =>
              setView({ kind: 'exam', tab: 'quiz', scopeRemIds })
            }
            onStartTeachBack={aiConfigured ? handleOpenTeachBack : undefined}
            onOpenRem={handleSelectRem}
            onOpenSchedulerSettings={() =>
              setSettingsState({ open: true, tab: 'scheduler' })
            }
            onOpenStatsSettings={() =>
              setSettingsState({ open: true, tab: 'stats' })
            }
          />
        ) : view.kind === 'exam' ? (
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
            onTabChange={(tab) =>
              setView((cur) =>
                cur.kind === 'exam' ? { ...cur, tab } : { kind: 'exam', tab },
              )
            }
            initialQuizScopeIds={view.scopeRemIds}
            onStudyExamPlan={handleStudyExamPlan}
            onStartTeachBack={aiConfigured ? handleOpenTeachBack : undefined}
            onExit={() => setView({ kind: 'editor' })}
          />
        ) : activeEditorRem?.type === 'folder' ? (
          <FolderView
            folder={activeEditorRem}
            allRems={allRems}
            allCards={allCards}
            examPlans={examPlans}
            reviewLogs={reviewLogs}
            settings={settings}
            onSelectRem={handleSelectRem}
            onStudyScope={(remId, cram = false, order) =>
              handleOpenStudy(remId, cram, 'editor', order)
            }
            onStudyExamPlan={handleStudyExamPlan}
            onStartTeachBack={aiConfigured ? handleOpenTeachBack : undefined}
            onOpenExam={() =>
              setView({ kind: 'flashcards', tab: 'exams' })
            }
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
            onStudyScope={(remId, cram = false, order) =>
              handleOpenStudy(remId, cram, 'editor', order)
            }
            onStudyExamPlan={handleStudyExamPlan}
            onStartTeachBack={aiConfigured ? handleOpenTeachBack : undefined}
            onOpenExam={() =>
              setView({ kind: 'flashcards', tab: 'exams' })
            }
            onSelectTag={handleSelectTag}
          />
        )}
      </div>

      <CommandPalette
        open={searchState.open}
        onOpenChange={(nextOpen) => {
          if (nextOpen) markUsedPowerTool()
          setSearchState((cur) =>
            nextOpen
              ? { ...cur, open: true }
              : { open: false, initialQuery: '' },
          )
        }}
        allRems={allRems}
        allCards={allCards}
        initialQuery={searchState.initialQuery}
        dark={isDark}
        onToggleTheme={toggleThemeQuick}
        themes={allAvailableThemes}
        activeThemeId={activeTheme.id}
        onSelectTheme={handleSelectTheme}
        onSelectRem={handleSelectRem}
        onOpenFlashcards={() => handleOpenFlashcards('overview')}
        onOpenExams={() => handleOpenFlashcards('exams')}
        onOpenQuiz={() => handleOpenExam('quiz')}
        onOpenTrash={() => setTrashOpen(true)}
        onOpenSettings={() =>
          setSettingsState({ open: true, tab: 'profile' })
        }
        onOpenSyncSettings={() =>
          setSettingsState({ open: true, tab: 'syncing' })
        }
        onStudyTag={handleStudyTag}
        onStartTeachBack={
          aiConfigured ? () => handleOpenTeachBack() : undefined
        }
        language={settings.language}
        onReplayTour={() => void handleReplayTour()}
        onReplaySetup={handleReplaySetup}
      />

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
            hasToastAbove={Boolean(undoDeleteToast)}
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
            onStartStudy={() =>
              handleOpenStudy(activeRemId, dueCount === 0, 'editor')
            }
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
    </div>
  )
}

export default App
