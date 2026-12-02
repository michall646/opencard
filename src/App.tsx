import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Cloud,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  Sun,
  X,
} from 'lucide-react'
import { CommandPalette } from '@/components/CommandPalette'
import { DocumentEditor } from '@/components/DocumentEditor'
import { ExamView } from '@/components/ExamView'
import { FlashcardsHome } from '@/components/FlashcardsHome'
import { PomodoroWidget } from '@/components/PomodoroWidget'
import { ReviewView } from '@/components/ReviewView'
import { SettingsModal, type SettingsTab } from '@/components/SettingsModal'
import { Sidebar } from '@/components/Sidebar'
import { SyncModal } from '@/components/SyncModal'
import { Button } from '@/components/ui/button'
import { buildStudyQueue } from '@/db/cardRepository'
import { db } from '@/db/database'
import { ensureWorkspaceSeed } from '@/db/remRepository'
import { useLiveQuery } from '@/db/useLiveQuery'
import { t } from '@/lib/i18n'
import {
  loadAppSettings,
  resolveIsDark,
  saveAppSettings,
  type AppSettings,
} from '@/lib/settingsStore'
import {
  getActiveSyncProviderId,
  getSyncAdapterById,
} from '@/lib/sync/registry'
import { runSyncWithAdapter } from '@/lib/sync/syncEngine'
import { cn } from '@/lib/utils'
import type { Card, ExamPlan, PomodoroLog, Rem, ReviewLog } from '@/types/domain'

const ACTIVE_REM_KEY = 'opencard-active-rem'
const LAST_SYNCED_KEY = 'opencard-last-synced'

type ActiveView =
  | { kind: 'editor' }
  | { kind: 'flashcards' }
  | {
      kind: 'study'
      scopeRemId: string | null
      examPlan?: ExamPlan | null
      initialCram?: boolean
      returnTo?: 'editor' | 'flashcards' | 'exam'
    }
  | { kind: 'exam' }

export function App() {
  const [settings, setSettings] = useState<AppSettings>(loadAppSettings)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [syncOpen, setSyncOpen] = useState(false)
  const [settingsState, setSettingsState] = useState<{
    open: boolean
    tab: SettingsTab
  }>({ open: false, tab: 'profile' })
  const [syncing, setSyncing] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(() => {
    const raw = localStorage.getItem(LAST_SYNCED_KEY)
    return raw ? Number(raw) : null
  })
  const [activeRemId, setActiveRemId] = useState<string | null>(() =>
    localStorage.getItem(ACTIVE_REM_KEY),
  )
  const [view, setView] = useState<ActiveView>({ kind: 'editor' })

  const allRems = useLiveQuery<Rem[]>(() => db.rems.toArray(), [], [])
  const allCards = useLiveQuery<Card[]>(() => db.cards.toArray(), [], [])
  const examPlans = useLiveQuery<ExamPlan[]>(() => db.examPlans.toArray(), [], [])
  const reviewLogs = useLiveQuery<ReviewLog[]>(() => db.reviewLogs.toArray(), [], [])
  const pomoLogs = useLiveQuery<PomodoroLog[]>(() => db.pomoLogs.toArray(), [], [])

  const activeExamPlans = useMemo(
    () => examPlans.filter((p) => p.isActive),
    [examPlans],
  )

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
      }).length,
    [
      allRems,
      allCards,
      activeExamPlans,
      reviewLogs,
      settings.scheduler.burySiblings,
      settings.scheduler.dailyNewLimit,
      settings.scheduler.dailyReviewLimit,
      settings.scheduler.reviewOrder,
      settings.scheduler.newReviewMix,
      settings.scheduler.dayStartHour,
    ],
  )

  const isDark = resolveIsDark(settings.appearance.theme)

  useEffect(() => {
    saveAppSettings(settings)
    document.documentElement.classList.toggle('dark', isDark)
    document.documentElement.lang = settings.language
  }, [settings, isDark])

  const handleRunSync = useCallback(async () => {
    const providerId = getActiveSyncProviderId()
    const adapter = getSyncAdapterById(providerId)
    if (!adapter || !adapter.isConfigured()) return

    setSyncing(true)
    setSyncError(null)
    try {
      const result = await runSyncWithAdapter(adapter)
      setLastSyncedAt(result.syncedAt)
      localStorage.setItem(LAST_SYNCED_KEY, String(result.syncedAt))
      return result
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Sync failed.')
    } finally {
      setSyncing(false)
    }
  }, [])

  useEffect(() => {
    void ensureWorkspaceSeed().then((defaultId) => {
      setActiveRemId((current) => current ?? defaultId)
      const providerId = getActiveSyncProviderId()
      if (providerId === 'github' && navigator.onLine) {
        void handleRunSync()
      }
    })
  }, [handleRunSync])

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

  function handleOpenFlashcards() {
    setView({ kind: 'flashcards' })
  }

  function handleOpenStudy(
    scopeRemId: string | null,
    initialCram = false,
    returnTo: 'editor' | 'flashcards' | 'exam' = 'editor',
  ) {
    setView({ kind: 'study', scopeRemId, examPlan: null, initialCram, returnTo })
  }

  function handleStudyExamPlan(plan: ExamPlan) {
    setView({
      kind: 'study',
      scopeRemId: null,
      examPlan: plan,
      returnTo: 'exam',
    })
  }

  function handleOpenExam() {
    setView({ kind: 'exam' })
  }

  function toggleThemeQuick() {
    setSettings((prev) => ({
      ...prev,
      appearance: {
        ...prev.appearance,
        theme: resolveIsDark(prev.appearance.theme) ? 'light' : 'dark',
      },
    }))
  }

  return (
    <div className="h-dvh w-full bg-background text-foreground flex overflow-hidden">
      {/* Desktop sidebar */}
      {sidebarOpen && (
        <div className="hidden md:flex h-full shrink-0">
          <Sidebar
            allRems={allRems}
            dueCount={dueCount}
            activeRemId={activeRemId}
            activeMode={view.kind}
            settings={settings}
            onSelectRem={handleSelectRem}
            onDeletedActiveRem={handleDeletedActiveRem}
            onOpenFlashcards={handleOpenFlashcards}
            onOpenExam={handleOpenExam}
            onOpenSearch={() => setSearchOpen(true)}
            onOpenSettings={() =>
              setSettingsState({ open: true, tab: 'profile' })
            }
          />
        </div>
      )}

      {/* Mobile slide-over sidebar */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative z-50 h-full bg-background shadow-xl flex">
            <Sidebar
              allRems={allRems}
              dueCount={dueCount}
              activeRemId={activeRemId}
              activeMode={view.kind}
              settings={settings}
              onSelectRem={handleSelectRem}
              onDeletedActiveRem={handleDeletedActiveRem}
              onOpenFlashcards={handleOpenFlashcards}
              onOpenExam={handleOpenExam}
              onOpenSearch={() => {
                setMobileDrawerOpen(false)
                setSearchOpen(true)
              }}
              onOpenSettings={() =>
                setSettingsState({ open: true, tab: 'profile' })
              }
              onCloseMobile={() => setMobileDrawerOpen(false)}
            />
            <button
              type="button"
              aria-label="Close sidebar"
              onClick={() => setMobileDrawerOpen(false)}
              className="absolute top-3 right-3 p-1 rounded text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-12 border-b px-3 sm:px-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden size-8"
              aria-label="Open menu"
              onClick={() => setMobileDrawerOpen(true)}
            >
              <Menu className="size-4" />
            </Button>

            <Button
              variant="ghost"
              size="icon"
              className="hidden md:inline-flex size-8"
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

          <div className="flex items-center gap-1.5 sm:gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              title="BYOS Sync Settings"
              onClick={() => setSyncOpen(true)}
            >
              {syncing ? (
                <RefreshCw className="size-3.5 animate-spin text-muted-foreground" />
              ) : (
                <Cloud
                  className={cn(
                    'size-3.5',
                    syncError
                      ? 'text-destructive'
                      : getActiveSyncProviderId()
                        ? 'text-emerald-500'
                        : 'text-muted-foreground',
                  )}
                />
              )}
              <span className="hidden sm:inline">
                {syncing
                  ? t(settings.language, 'sync.syncing')
                  : syncError
                    ? t(settings.language, 'sync.error')
                    : getActiveSyncProviderId()
                      ? t(settings.language, 'sync.synced')
                      : t(settings.language, 'sync.local')}
              </span>
            </Button>

            <PomodoroWidget activeRemId={activeRemId} />

            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-2 text-xs text-muted-foreground"
              onClick={() => setSearchOpen(true)}
            >
              <Search className="size-3.5" />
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
              className="size-8"
              aria-label="Toggle theme"
              onClick={toggleThemeQuick}
            >
              {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>

            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label="Settings"
              title="Settings"
              onClick={() => setSettingsState({ open: true, tab: 'profile' })}
            >
              <Settings className="size-4" />
            </Button>
          </div>
        </header>

        {view.kind === 'study' ? (
          <ReviewView
            allRems={allRems}
            allCards={allCards}
            reviewLogs={reviewLogs}
            activeExamPlans={activeExamPlans}
            settings={settings}
            scopeRemId={view.scopeRemId}
            focusedExamPlan={view.examPlan ?? null}
            initialCram={view.initialCram ?? false}
            onExit={() => setView({ kind: view.returnTo ?? 'editor' })}
          />
        ) : view.kind === 'flashcards' ? (
          <FlashcardsHome
            allRems={allRems}
            allCards={allCards}
            reviewLogs={reviewLogs}
            activeExamPlans={activeExamPlans}
            settings={settings}
            onStartStudy={(scopeRemId, cram = false) =>
              handleOpenStudy(scopeRemId, cram, 'flashcards')
            }
            onOpenSchedulerSettings={() =>
              setSettingsState({ open: true, tab: 'scheduler' })
            }
          />
        ) : view.kind === 'exam' ? (
          <ExamView
            allRems={allRems}
            allCards={allCards}
            examPlans={examPlans}
            onStudyExamPlan={handleStudyExamPlan}
            onExit={() => setView({ kind: 'editor' })}
          />
        ) : (
          <DocumentEditor
            allRems={allRems}
            allCards={allCards}
            examPlans={examPlans}
            settings={settings}
            activeRemId={activeRemId}
            onSelectRem={handleSelectRem}
            onStudyScope={handleOpenStudy}
          />
        )}
      </div>

      <CommandPalette
        open={searchOpen}
        onOpenChange={setSearchOpen}
        allRems={allRems}
        dark={isDark}
        onToggleTheme={toggleThemeQuick}
        onSelectRem={handleSelectRem}
      />

      <SyncModal
        open={syncOpen}
        onClose={() => setSyncOpen(false)}
        syncing={syncing}
        lastSyncedAt={lastSyncedAt}
        lastError={syncError}
        onRunSync={handleRunSync}
        onStatusMessage={(msg) => {
          setSyncError(null)
          if (msg) setLastSyncedAt(Date.now())
        }}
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
          lastSyncedAt={lastSyncedAt}
          onOpenSyncModal={() => setSyncOpen(true)}
          onRunSync={handleRunSync}
          onResetComplete={(newDocId) => handleSelectRem(newDocId)}
        />
      )}
    </div>
  )
}

export default App
