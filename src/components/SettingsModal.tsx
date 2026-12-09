import { useMemo, useState } from 'react'
import {
  BarChart3,
  Brain,
  Cloud,
  Database,
  Download,
  Globe,
  Keyboard,
  Palette,
  Sparkles,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react'
import { useRef } from 'react'
import { AiSettingsTab } from '@/components/AiSettingsTab'
import { AnkiImportModal } from '@/components/AnkiImportModal'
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
import {
  BULLET_DOTS_OPTIONS,
  INSERT_TOOLBAR_OPTIONS,
  OUTLINER_INDENT_VARS,
  type AppSettings,
  type BulletDotsMode,
  type EditorDensity,
  type EditorFont,
  type InsertToolbarMode,
  type OutlinerIndent,
  type SupportedLocale,
  type ThemeMode,
} from '@/lib/settingsStore'
import { clearGitHubDeltaState } from '@/lib/sync/adapters/githubAdapter'
import type { SyncResult, SyncStatusKind } from '@/lib/sync/types'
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
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab)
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
    icon: typeof User
  }> = [
    { id: 'profile', label: 'Profile', icon: User },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'scheduler', label: 'Scheduler', icon: Brain },
    { id: 'stats', label: 'Stats & Privacy', icon: BarChart3 },
    { id: 'language', label: 'Language', icon: Globe },
    { id: 'syncing', label: 'Syncing', icon: Cloud },
    { id: 'ai', label: 'AI Tutor', icon: Sparkles },
    { id: 'more', label: 'Data & More', icon: Database },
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
    const defaultId = await ensureWorkspaceSeed()
    setConfirmReset(false)
    onResetComplete(defaultId)
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl h-[82vh] max-h-[640px] rounded-xl border bg-popover text-popover-foreground shadow-2xl overflow-hidden flex flex-col sm:flex-row"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Navigation */}
        <div className="sm:w-52 border-b sm:border-b-0 sm:border-r bg-card/40 p-2 sm:p-3 flex sm:flex-col gap-1 overflow-x-auto shrink-0">
          <div className="hidden sm:flex items-center justify-between px-2 py-1.5 mb-1">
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
                  'flex items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer',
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
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          <div className="border-b px-5 py-3 flex items-center justify-between shrink-0">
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

          <div className="flex-1 overflow-y-auto p-5 space-y-6">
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
                  <div className="space-y-1">
                    <div className="text-sm font-semibold">
                      {settings.profile.displayName || 'Student'}
                    </div>
                    <div className="text-xs text-muted-foreground">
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
                      className="w-full rounded-md border bg-background px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-ring"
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
                      className="w-full rounded-md border bg-background px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-ring"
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
                      className="w-full rounded-md border bg-background px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-ring"
                    />
                  </label>

                  <div className="space-y-1.5">
                    <span className="block text-xs font-medium text-muted-foreground">
                      Avatar Color
                    </span>
                    <div className="flex items-center gap-2">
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
                            'size-6 rounded-full cursor-pointer transition-transform',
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
              <div className="space-y-5">
                <div className="space-y-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Theme
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['dark', 'Dark'],
                        ['light', 'Light'],
                        ['system', 'System'],
                      ] as Array<[ThemeMode, string]>
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            ...settings,
                            appearance: { ...settings.appearance, theme: val },
                          })
                        }
                        className={cn(
                          'rounded-md border py-2 text-xs font-medium transition-colors cursor-pointer',
                          settings.appearance.theme === val
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-background text-muted-foreground hover:bg-accent',
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Editor Font
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['sans', 'Sans'],
                        ['serif', 'Serif'],
                        ['mono', 'Mono'],
                      ] as Array<[EditorFont, string]>
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            ...settings,
                            appearance: { ...settings.appearance, font: val },
                          })
                        }
                        className={cn(
                          'rounded-md border py-2 text-xs font-medium transition-colors cursor-pointer',
                          settings.appearance.font === val
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-background text-muted-foreground hover:bg-accent',
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Editor Density
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['compact', 'Compact'],
                        ['comfortable', 'Comfortable'],
                        ['large', 'Large'],
                      ] as Array<[EditorDensity, string]>
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            ...settings,
                            appearance: { ...settings.appearance, density: val },
                          })
                        }
                        className={cn(
                          'rounded-md border py-2 text-xs font-medium transition-colors cursor-pointer',
                          settings.appearance.density === val
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-background text-muted-foreground hover:bg-accent',
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Outliner Indentation
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      ['compact', 'standard', 'wide'] as OutlinerIndent[]
                    ).map((val) => {
                      const preset = OUTLINER_INDENT_VARS[val]
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({
                              ...settings,
                              appearance: {
                                ...settings.appearance,
                                indentWidth: val,
                              },
                            })
                          }
                          className={cn(
                            'rounded-md border px-2 py-2 text-xs font-medium transition-colors cursor-pointer flex flex-col items-center gap-0.5',
                            settings.appearance.indentWidth === val
                              ? 'bg-primary text-primary-foreground border-primary'
                              : 'bg-background text-muted-foreground hover:bg-accent',
                          )}
                        >
                          <span>{preset.label}</span>
                          <span
                            className={cn(
                              'text-[10px] font-normal',
                              settings.appearance.indentWidth === val
                                ? 'text-primary-foreground/80'
                                : 'text-muted-foreground/80',
                            )}
                          >
                            {preset.description}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Bullet Dots
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(['off', 'nested', 'always'] as BulletDotsMode[]).map(
                      (val) => {
                        const option = BULLET_DOTS_OPTIONS[val]
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() =>
                              onUpdateSettings({
                                ...settings,
                                appearance: {
                                  ...settings.appearance,
                                  bulletDots: val,
                                },
                              })
                            }
                            className={cn(
                              'rounded-md border px-2 py-2 text-xs font-medium transition-colors cursor-pointer flex flex-col items-center gap-0.5',
                              settings.appearance.bulletDots === val
                                ? 'bg-primary text-primary-foreground border-primary'
                                : 'bg-background text-muted-foreground hover:bg-accent',
                            )}
                          >
                            <span>{option.label}</span>
                            <span
                              className={cn(
                                'text-[10px] font-normal',
                                settings.appearance.bulletDots === val
                                  ? 'text-primary-foreground/80'
                                  : 'text-muted-foreground/80',
                              )}
                            >
                              {option.description}
                            </span>
                          </button>
                        )
                      },
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Bottom Insert Toolbar
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(['focused', 'always', 'off'] as InsertToolbarMode[]).map(
                      (val) => {
                        const option = INSERT_TOOLBAR_OPTIONS[val]
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() =>
                              onUpdateSettings({
                                ...settings,
                                appearance: {
                                  ...settings.appearance,
                                  insertToolbarMode: val,
                                },
                              })
                            }
                            className={cn(
                              'rounded-md border px-2 py-2 text-xs font-medium transition-colors cursor-pointer flex flex-col items-center gap-0.5',
                              settings.appearance.insertToolbarMode === val
                                ? 'bg-primary text-primary-foreground border-primary'
                                : 'bg-background text-muted-foreground hover:bg-accent',
                            )}
                          >
                            <span>{option.label}</span>
                            <span
                              className={cn(
                                'text-[10px] font-normal',
                                settings.appearance.insertToolbarMode === val
                                  ? 'text-primary-foreground/80'
                                  : 'text-muted-foreground/80',
                              )}
                            >
                              {option.description}
                            </span>
                          </button>
                        )
                      },
                    )}
                  </div>
                </div>
              </div>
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
                          setImportFeedback({
                            kind: 'success',
                            message:
                              res.mediaAssets > 0
                                ? `Merged ${res.rems} rems, ${res.cards} cards, ${res.reviewLogs} reviews, and ${res.mediaAssets} images.`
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
                          : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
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

                <div className="rounded-lg border bg-card/50 p-4 space-y-2">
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
                        className="flex items-center justify-between rounded border bg-background/60 px-2.5 py-1.5 gap-2"
                      >
                        <kbd className="text-[11px] font-mono text-foreground">
                          {keys}
                        </kbd>
                        <span className="text-muted-foreground truncate">
                          {desc}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 space-y-2">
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
                      className="gap-1.5 border-destructive/50 text-destructive hover:bg-destructive/10"
                      onClick={() => setConfirmReset(true)}
                    >
                      <Trash2 className="size-3.5" />
                      <span>Clear Local Workspace</span>
                    </Button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => void handleResetWorkspace()}
                      >
                        Confirm Delete All Local Data
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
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
