import { useMemo, useState } from 'react'
import {
  BarChart3,
  Brain,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Compass,
  Database,
  Download,
  Globe,
  Keyboard,
  Palette,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react'
import { useRef } from 'react'
import { AiSettingsTab } from '@/components/AiSettingsTab'
import { AnkiImportModal } from '@/components/AnkiImportModal'
import { AppearanceSettingsTab } from '@/components/AppearanceSettingsTab'
import { SchedulerSettingsTab } from '@/components/SchedulerSettingsTab'
import { StatsSettingsTab } from '@/components/StatsSettingsTab'
import { SyncSettingsPanel } from '@/components/SyncSettingsPanel'
import { Button } from '@/components/ui/button'
import { db } from '@/db/database'
import { ensureWorkspaceSeed } from '@/db/remRepository'
import {
  exportCardsToAnkiDelimited,
  exportWorkspaceToMarkdown,
  exportWorkspaceWithMediaToJson,
  triggerFileDownload,
} from '@/lib/exportWorkspace'
import {
  commitAnkiImport,
  importJsonBackup,
  importMarkdownFile,
  parseAnkiFile,
  type ParsedAnkiImport,
} from '@/lib/importWorkspace'
import { LOCALE_OPTIONS } from '@/lib/i18n'
import { getOnboardingCopy } from '@/lib/onboarding/onboardingI18n'
import type { AppSettings, SupportedLocale } from '@/lib/settingsStore'
import { clearGitHubDeltaState } from '@/lib/sync/adapters/githubAdapter'
import type { SyncResult, SyncStatusKind } from '@/lib/sync/types'
import {
  loadActiveCssSnippets,
  loadActiveCustomThemes,
} from '@/lib/theme/themeStore'
import type { CssSnippetRecord, CustomThemeRecord } from '@/lib/theme/types'
import { cn } from '@/lib/utils'
import type { Card, ExamPlan, PomodoroLog, Rem, ReviewLog } from '@/types/domain'

export type SettingsTab =
  | 'profile'
  | 'appearance'
  | 'scheduler'
  | 'stats'
  | 'language'
  | 'syncing'
  | 'ai'
  | 'more'

interface SettingsModalProps {
  open: boolean
  initialTab?: SettingsTab
  onClose: () => void
  settings: AppSettings
  onUpdateSettings: (next: AppSettings) => void
  allRems: Rem[]
  allCards: Card[]
  examPlans: ExamPlan[]
  reviewLogs: ReviewLog[]
  pomoLogs: PomodoroLog[]
  syncing: boolean
  syncStatus: SyncStatusKind
  hasPendingChanges: boolean
  lastSyncedAt: number | null
  syncError: string | null
  onClearSyncError: () => void
  onRunSync: () => Promise<SyncResult | void>
  onResetComplete: (newDocId: string) => void
  onSelectRem?: (id: string) => void
  customThemes?: CustomThemeRecord[]
  cssSnippets?: CssSnippetRecord[]
  systemPrefersDark?: boolean
  urlSafeMode?: boolean
  onExitUrlSafeMode?: () => void
  onReplayTour?: () => void
  onReplaySetup?: () => void
}

const ACCENT_COLORS = [
  '#10b981',
  '#3b82f6',
  '#8b5cf6',
  '#f59e0b',
  '#ec4899',
  '#64748b',
]

export function SettingsModal({
  open,
  initialTab = 'profile',
  onClose,
  settings,
  onUpdateSettings,
  allRems,
  allCards,
  examPlans,
  reviewLogs,
  pomoLogs,
  syncing,
  syncStatus,
  hasPendingChanges,
  lastSyncedAt,
  syncError,
  onClearSyncError,
  onRunSync,
  onResetComplete,
  onSelectRem,
  customThemes,
  cssSnippets,
  systemPrefersDark = false,
  urlSafeMode = false,
  onExitUrlSafeMode,
  onReplayTour,
  onReplaySetup,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab)
  const [mobileScreen, setMobileScreen] = useState<'list' | 'detail'>(() =>
    initialTab === 'profile' ? 'list' : 'detail',
  )
  const [confirmReset, setConfirmReset] = useState(false)
  const [importFeedback, setImportFeedback] = useState<{
    kind: 'success' | 'error'
    message: string
    importedDocId?: string
  } | null>(null)
  const [importing, setImporting] = useState(false)
  const [ankiPreview, setAnkiPreview] = useState<ParsedAnkiImport | null>(null)
  const [ankiImportError, setAnkiImportError] = useState<string | null>(null)
  const jsonInputRef = useRef<HTMLInputElement>(null)
  const mdInputRef = useRef<HTMLInputElement>(null)
  const ankiInputRef = useRef<HTMLInputElement>(null)

  const stats = useMemo(() => {
    const docs = allRems.filter(
      (r) => r.deletedAt === null && r.type === 'document',
    ).length
    const cards = allCards.filter(
      (c) => c.deletedAt === null && !c.suspended,
    ).length
    const focusMin = Math.round(
      pomoLogs.reduce((sum, l) => sum + l.durationSec, 0) / 60,
    )
    return {
      docs,
      cards,
      reviews: reviewLogs.length,
      focusMin,
    }
  }, [allRems, allCards, reviewLogs, pomoLogs])

  if (!open) return null

  const navItems: Array<{
    id: SettingsTab
    label: string
    description: string
    icon: typeof User
  }> = [
    {
      id: 'profile',
      label: 'Profile',
      description: 'Name, study goal & daily target',
      icon: User,
    },
    {
      id: 'appearance',
      label: 'Appearance',
      description: 'Themes, colors, layout & CSS',
      icon: Palette,
    },
    {
      id: 'scheduler',
      label: 'Scheduler',
      description: 'FSRS tuning, limits & order',
      icon: Brain,
    },
    {
      id: 'stats',
      label: 'Stats & Privacy',
      description: 'Tracking, goals & review history',
      icon: BarChart3,
    },
    {
      id: 'language',
      label: 'Language',
      description: 'Interface display language',
      icon: Globe,
    },
    {
      id: 'syncing',
      label: 'Syncing',
      description: 'GitHub & local folder sync',
      icon: Cloud,
    },
    {
      id: 'ai',
      label: 'AI Tutor',
      description: 'Provider, model & tutor style',
      icon: Sparkles,
    },
    {
      id: 'more',
      label: 'Data & More',
      description: 'Import, export, shortcuts & reset',
      icon: Database,
    },
  ]

  async function handleResetWorkspace() {
    await db.transaction(
      'rw',
      [
        db.rems,
        db.remRefs,
        db.cards,
        db.reviewLogs,
        db.exams,
        db.examItems,
        db.examPlans,
        db.pomoLogs,
        db.syncOutbox,
        db.mediaAssets,
      ],
      async () => {
        await Promise.all([
          db.rems.clear(),
          db.remRefs.clear(),
          db.cards.clear(),
          db.reviewLogs.clear(),
          db.exams.clear(),
          db.examItems.clear(),
          db.examPlans.clear(),
          db.pomoLogs.clear(),
          db.syncOutbox.clear(),
          db.mediaAssets.clear(),
        ])
      },
    )
    clearGitHubDeltaState()
    const defaultId = await ensureWorkspaceSeed({ locale: settings.language })
    setConfirmReset(false)
    onResetComplete(defaultId)
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="w-screen sm:w-full sm:max-w-4xl h-dvh sm:h-[85dvh] sm:max-h-[720px] rounded-none sm:rounded-xl border-0 sm:border bg-popover text-popover-foreground shadow-2xl overflow-hidden flex flex-col sm:flex-row"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Top Bar */}
        <div className="sm:hidden border-b px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2.5 grid grid-cols-[1fr_auto_1fr] items-center gap-2 shrink-0 bg-card/40">
          {mobileScreen === 'detail' ? (
            <button
              type="button"
              aria-label="Back to settings"
              onClick={() => setMobileScreen('list')}
              className="justify-self-start inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <ChevronLeft className="size-4" />
              <span>Settings</span>
            </button>
          ) : (
            <span className="justify-self-start px-1 text-sm font-semibold">
              Settings
            </span>
          )}

          <span className="text-sm font-semibold truncate text-center">
            {mobileScreen === 'detail'
              ? navItems.find((n) => n.id === tab)?.label
              : ''}
          </span>

          <button
            type="button"
            aria-label="Close settings"
            onClick={onClose}
            className="justify-self-end size-9 rounded-md flex items-center justify-center text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Mobile Category Drill-Down List */}
        {mobileScreen === 'list' && (
          <div className="sm:hidden flex-1 overflow-y-auto px-3 py-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
            <div className="rounded-xl border bg-card/50 divide-y divide-border/60 overflow-hidden">
              {navItems.map((item) => {
                const Icon = item.icon
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id)
                      setMobileScreen('detail')
                    }}
                    className="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-accent/60 active:bg-accent transition-colors cursor-pointer"
                  >
                    <span className="size-8 rounded-lg bg-muted/70 flex items-center justify-center shrink-0 text-muted-foreground">
                      <Icon className="size-4" />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium">
                        {item.label}
                      </span>
                      <span className="block text-xs text-muted-foreground truncate">
                        {item.description}
                      </span>
                    </span>
                    <ChevronRight className="size-4 text-muted-foreground/70 shrink-0" />
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Desktop Left Sidebar */}
        <div className="hidden sm:flex sm:w-52 sm:flex-col border-r bg-card/40 p-3 gap-1 shrink-0">
          <div className="flex items-center justify-between px-2 py-1.5 mb-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Settings
            </span>
          </div>
          {navItems.map((item) => {
            const Icon = item.icon
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={cn(
                  'flex items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                  active
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                )}
              >
                <Icon className="size-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            )
          })}
        </div>

        {/* Right Content */}
        <div
          className={cn(
            'flex-1 flex-col min-w-0 min-h-0',
            mobileScreen === 'detail' ? 'flex' : 'hidden sm:flex',
          )}
        >
          <div className="hidden sm:flex border-b px-5 py-3 items-center justify-between shrink-0">
            <h2 className="text-sm font-semibold capitalize">
              {navItems.find((n) => n.id === tab)?.label}
            </h2>
            <button
              type="button"
              aria-label="Close settings"
              onClick={onClose}
              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-5 space-y-6">
            {tab === 'profile' && (
              <div className="space-y-5">
                <div className="flex items-center gap-4">
                  <div
                    style={{ backgroundColor: settings.profile.accentColor }}
                    className="size-12 rounded-full flex items-center justify-center text-white font-semibold text-lg shrink-0"
                  >
                    {(settings.profile.displayName || 'S')
                      .trim()
                      .slice(0, 2)
                      .toUpperCase()}
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="text-sm font-semibold truncate">
                      {settings.profile.displayName || 'Student'}
                    </div>
                    <div className="text-xs text-muted-foreground truncate">
                      {settings.profile.studyGoal || 'Daily Active Recall'}
                    </div>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">
                      Display Name
                    </span>
                    <input
                      value={settings.profile.displayName}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          profile: {
                            ...settings.profile,
                            displayName: e.target.value,
                          },
                        })
                      }
                      className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 text-base sm:text-sm outline-none focus:ring-2 focus:ring-ring"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">
                      Study Focus / Goal
                    </span>
                    <input
                      value={settings.profile.studyGoal}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          profile: {
                            ...settings.profile,
                            studyGoal: e.target.value,
                          },
                        })
                      }
                      className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 text-base sm:text-sm outline-none focus:ring-2 focus:ring-ring"
                    />
                  </label>
                </div>

                <div className="grid sm:grid-cols-2 gap-3 items-end">
                  <label className="space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">
                      Daily Review Goal (cards)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={settings.profile.dailyCardGoal}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          profile: {
                            ...settings.profile,
                            dailyCardGoal: Math.max(1, Number(e.target.value) || 30),
                          },
                        })
                      }
                      className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 text-base sm:text-sm outline-none focus:ring-2 focus:ring-ring"
                    />
                  </label>

                  <div className="space-y-1.5">
                    <span className="block text-xs font-medium text-muted-foreground">
                      Avatar Color
                    </span>
                    <div className="flex flex-wrap items-center gap-2.5 sm:gap-2">
                      {ACCENT_COLORS.map((color) => (
                        <button
                          key={color}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({
                              ...settings,
                              profile: { ...settings.profile, accentColor: color },
                            })
                          }
                          style={{ backgroundColor: color }}
                          className={cn(
                            'size-7 sm:size-6 rounded-full cursor-pointer transition-transform',
                            settings.profile.accentColor === color &&
                              'ring-2 ring-ring ring-offset-2 ring-offset-background scale-110',
                          )}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                  {[
                    { label: 'Documents', value: stats.docs },
                    { label: 'Flashcards', value: stats.cards },
                    {
                      label: 'Total Reviews',
                      value: stats.reviews,
                      paused: !settings.stats.trackingEnabled,
                    },
                    {
                      label: 'Focus Mins',
                      value: stats.focusMin,
                      paused:
                        !settings.stats.trackingEnabled ||
                        !settings.stats.trackPomodoroAndExams,
                    },
                  ].map((s) => (
                    <div
                      key={s.label}
                      className="rounded-lg border bg-card/60 p-3 text-center"
                    >
                      <div className="text-lg font-semibold tabular-nums">
                        {s.value}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {s.label}
                        {s.paused ? ' (paused)' : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'appearance' && (
              <AppearanceSettingsTab
                appearance={settings.appearance}
                onChangeAppearance={(nextAppearance) =>
                  onUpdateSettings({
                    ...settings,
                    appearance: nextAppearance,
                  })
                }
                customThemes={customThemes ?? loadActiveCustomThemes()}
                cssSnippets={cssSnippets ?? loadActiveCssSnippets()}
                systemPrefersDark={systemPrefersDark}
                urlSafeMode={urlSafeMode}
                onExitUrlSafeMode={onExitUrlSafeMode}
              />
            )}

            {tab === 'scheduler' && (
              <SchedulerSettingsTab
                scheduler={settings.scheduler}
                onChange={(nextScheduler) =>
                  onUpdateSettings({ ...settings, scheduler: nextScheduler })
                }
              />
            )}

            {tab === 'stats' && (
              <StatsSettingsTab
                stats={settings.stats}
                dailyCardGoal={settings.profile.dailyCardGoal}
                onChangeStats={(nextStats) =>
                  onUpdateSettings({ ...settings, stats: nextStats })
                }
                onChangeDailyCardGoal={(nextGoal) =>
                  onUpdateSettings({
                    ...settings,
                    profile: { ...settings.profile, dailyCardGoal: nextGoal },
                  })
                }
                historyCounts={{
                  reviews: reviewLogs.length,
                  pomos: pomoLogs.length,
                }}
              />
            )}

            {tab === 'language' && (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Choose the interface language for navigation, buttons, and
                  flashcard review controls.
                </p>
                <div className="grid sm:grid-cols-2 gap-2">
                  {LOCALE_OPTIONS.map((loc) => (
                    <button
                      key={loc.code}
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          ...settings,
                          language: loc.code as SupportedLocale,
                        })
                      }
                      className={cn(
                        'flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-left transition-colors cursor-pointer',
                        settings.language === loc.code
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background hover:bg-accent',
                      )}
                    >
                      <span className="text-sm font-medium">
                        {loc.nativeName}
                      </span>
                      <span
                        className={cn(
                          'text-xs uppercase',
                          settings.language === loc.code
                            ? 'text-primary-foreground/80'
                            : 'text-muted-foreground',
                        )}
                      >
                        {loc.code}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {tab === 'syncing' && (
              <SyncSettingsPanel
                syncing={syncing}
                syncStatus={syncStatus}
                hasPendingChanges={hasPendingChanges}
                lastSyncedAt={lastSyncedAt}
                lastError={syncError}
                onRunSync={onRunSync}
                onClearError={onClearSyncError}
              />
            )}

            {tab === 'ai' && <AiSettingsTab appLanguage={settings.language} />}

            {tab === 'more' && (
              <div className="space-y-5">
                <div className="rounded-lg border bg-card/50 p-4 space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Backup, Export &amp; Import
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => {
                        const md = exportWorkspaceToMarkdown(allRems)
                        triggerFileDownload(
                          'opencard-workspace.md',
                          md,
                          'text/markdown;charset=utf-8',
                        )
                      }}
                    >
                      <Download className="size-3.5" />
                      <span>Export All Markdown (.md)</span>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={async () => {
                        const json = await exportWorkspaceWithMediaToJson({
                          rems: allRems,
                          cards: allCards,
                          examPlans,
                          reviewLogs,
                          pomoLogs,
                          customThemes: customThemes ?? loadActiveCustomThemes(),
                          cssSnippets: cssSnippets ?? loadActiveCssSnippets(),
                        })
                        triggerFileDownload(
                          'opencard-backup.json',
                          json,
                          'application/json;charset=utf-8',
                        )
                      }}
                    >
                      <Download className="size-3.5" />
                      <span>Export Full JSON Backup</span>
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      disabled={importing}
                      className="gap-1.5"
                      onClick={() => jsonInputRef.current?.click()}
                    >
                      <Upload className="size-3.5" />
                      <span>Import JSON Backup</span>
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      disabled={importing}
                      className="gap-1.5"
                      onClick={() => mdInputRef.current?.click()}
                    >
                      <Upload className="size-3.5" />
                      <span>Import Markdown (.md)</span>
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      disabled={importing}
                      className="gap-1.5"
                      onClick={() => ankiInputRef.current?.click()}
                    >
                      <Upload className="size-3.5" />
                      <span>Import Anki (.apkg / CSV / TSV)</span>
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => {
                        const res = exportCardsToAnkiDelimited({
                          allRems,
                          allCards,
                          format: 'tsv',
                        })
                        if (res.cardCount === 0) {
                          setImportFeedback({
                            kind: 'error',
                            message:
                              res.skippedCount > 0
                                ? `No text flashcards to export (${res.skippedCount} image occlusion card(s) skipped).`
                                : 'No active flashcards to export yet.',
                          })
                          return
                        }
                        triggerFileDownload(
                          'opencard-anki.tsv',
                          res.content,
                          'text/tab-separated-values;charset=utf-8',
                        )
                        if (res.skippedCount > 0) {
                          setImportFeedback({
                            kind: 'success',
                            message: `Exported ${res.cardCount} cards to Anki TSV (${res.skippedCount} image occlusion card(s) skipped).`,
                          })
                        }
                      }}
                    >
                      <Download className="size-3.5" />
                      <span>Export Anki (.tsv)</span>
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => {
                        const res = exportCardsToAnkiDelimited({
                          allRems,
                          allCards,
                          format: 'csv',
                        })
                        if (res.cardCount === 0) {
                          setImportFeedback({
                            kind: 'error',
                            message:
                              res.skippedCount > 0
                                ? `No text flashcards to export (${res.skippedCount} image occlusion card(s) skipped).`
                                : 'No active flashcards to export yet.',
                          })
                          return
                        }
                        triggerFileDownload(
                          'opencard-anki.csv',
                          res.content,
                          'text/csv;charset=utf-8',
                        )
                        if (res.skippedCount > 0) {
                          setImportFeedback({
                            kind: 'success',
                            message: `Exported ${res.cardCount} cards to Anki CSV (${res.skippedCount} image occlusion card(s) skipped).`,
                          })
                        }
                      }}
                    >
                      <Download className="size-3.5" />
                      <span>Export Anki (.csv)</span>
                    </Button>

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
                          const extras: string[] = []
                          if (res.mediaAssets > 0) extras.push(`${res.mediaAssets} images`)
                          if (res.customThemes > 0) extras.push(`${res.customThemes} themes`)
                          if (res.cssSnippets > 0) extras.push(`${res.cssSnippets} snippets`)
                          setImportFeedback({
                            kind: 'success',
                            message:
                              extras.length > 0
                                ? `Merged ${res.rems} rems, ${res.cards} cards, ${res.reviewLogs} reviews, and ${extras.join(', ')}.`
                                : `Merged ${res.rems} rems, ${res.cards} cards, and ${res.reviewLogs} reviews.`,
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
                  </div>

                  {importFeedback && (
                    <div
                      className={cn(
                        'flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs',
                        importFeedback.kind === 'error'
                          ? 'border-destructive/40 bg-destructive/10 text-destructive'
                          : 'border-success/40 bg-success/10 text-success',
                      )}
                    >
                      <span>{importFeedback.message}</span>
                      {importFeedback.importedDocId && onSelectRem && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectRem(importFeedback.importedDocId!)
                            onClose()
                          }}
                          className="font-medium underline underline-offset-2 shrink-0 cursor-pointer"
                        >
                          Open Note
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="rounded-lg border bg-card/50 p-3.5 sm:p-4 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    <Keyboard className="size-3.5" />
                    <span>Keyboard Shortcuts</span>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-1.5 text-xs">
                    {[
                      ['Ctrl / Cmd + K', 'Command palette & search'],
                      ['Tab / Shift + Tab', 'Indent / Outdent bullet'],
                      ['Alt + ↑ / ↓', 'Move bullet up / down'],
                      ['Ctrl + Shift + C', 'Wrap selection as cloze'],
                      ['[[', 'Link or create Rem'],
                      ['Space / 1–4', 'Reveal & rate flashcard'],
                      ['B / ← / E', 'Hide card / Previous / Edit'],
                    ].map(([keys, desc]) => (
                      <div
                        key={keys}
                        className="flex items-center justify-between rounded border bg-background/60 px-2.5 py-1.5 gap-2 min-w-0"
                      >
                        <kbd className="text-[11px] font-mono text-foreground shrink-0">
                          {keys}
                        </kbd>
                        <span className="text-muted-foreground truncate min-w-0">
                          {desc}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {(onReplayTour || onReplaySetup) && (() => {
                  const onboardingCopy = getOnboardingCopy(settings.language)
                  return (
                    <div className="rounded-lg border bg-card/50 p-3.5 sm:p-4 space-y-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          <Compass className="size-3.5" />
                          <span>{onboardingCopy.replay.sectionTitle}</span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {onboardingCopy.replay.sectionDescription}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {onReplayTour && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid="settings-replay-tour-btn"
                            className="gap-1.5"
                            onClick={() => {
                              onClose()
                              onReplayTour()
                            }}
                          >
                            <Compass className="size-3.5" />
                            <span>{onboardingCopy.replay.replayTourBtn}</span>
                          </Button>
                        )}
                        {onReplaySetup && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid="settings-replay-setup-btn"
                            className="gap-1.5"
                            onClick={() => {
                              onClose()
                              onReplaySetup()
                            }}
                          >
                            <RotateCcw className="size-3.5" />
                            <span>{onboardingCopy.replay.replaySetupBtn}</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })()}

                <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3.5 sm:p-4 space-y-2">
                  <div className="text-xs font-semibold text-destructive">
                    Danger Zone
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Clear all local IndexedDB notes, cards, and exam schedules on
                    this device and reset to the starter document.
                  </p>
                  {!confirmReset ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-9 sm:h-8 gap-1.5 border-destructive/50 text-destructive hover:bg-destructive/10"
                      onClick={() => setConfirmReset(true)}
                    >
                      <Trash2 className="size-3.5" />
                      <span>Clear Local Workspace</span>
                    </Button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="destructive"
                        size="sm"
                        className="h-9 sm:h-8"
                        onClick={() => void handleResetWorkspace()}
                      >
                        Confirm Delete All Local Data
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-9 sm:h-8"
                        onClick={() => setConfirmReset(false)}
                      >
                        Cancel
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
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
            const parts = [
              `Imported ${summary.notesImported} notes (${summary.cardsCreated} cards) across ${summary.documentsCreated} deck document${summary.documentsCreated === 1 ? '' : 's'}`,
            ]
            if (summary.mediaImported > 0) {
              parts.push(`${summary.mediaImported} images`)
            }
            if (summary.skippedCount > 0) {
              parts.push(`${summary.skippedCount} skipped`)
            }
            setImportFeedback({
              kind: 'success',
              message: `${parts.join(', ')}.`,
              importedDocId: summary.firstDocId ?? undefined,
            })
          } catch (err) {
            setAnkiImportError(
              err instanceof Error ? err.message : 'Failed to import Anki deck.',
            )
          } finally {
            setImporting(false)
          }
        }}
      />
    </div>
  )
}
