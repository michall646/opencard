import { useMemo, useState } from 'react'
import {
  Brain,
  Cloud,
  Database,
  Download,
  Globe,
  Keyboard,
  Palette,
  RefreshCw,
  RotateCcw,
  Trash2,
  User,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { db } from '@/db/database'
import { ensureWorkspaceSeed } from '@/db/remRepository'
import {
  exportWorkspaceToJson,
  exportWorkspaceToMarkdown,
  triggerFileDownload,
} from '@/lib/exportWorkspace'
import { LOCALE_OPTIONS } from '@/lib/i18n'
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type EditorDensity,
  type EditorFont,
  type SupportedLocale,
  type ThemeMode,
} from '@/lib/settingsStore'
import { getActiveSyncProviderId } from '@/lib/sync/registry'
import { cn } from '@/lib/utils'
import type { Card, ExamPlan, PomodoroLog, Rem, ReviewLog } from '@/types/domain'

export type SettingsTab =
  | 'profile'
  | 'appearance'
  | 'scheduler'
  | 'language'
  | 'syncing'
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
  lastSyncedAt: number | null
  onOpenSyncModal: () => void
  onRunSync: () => Promise<unknown>
  onResetComplete: (newDocId: string) => void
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
  lastSyncedAt,
  onOpenSyncModal,
  onRunSync,
  onResetComplete,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab)
  const [confirmReset, setConfirmReset] = useState(false)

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

  const activeProvider = getActiveSyncProviderId()

  const navItems: Array<{
    id: SettingsTab
    label: string
    icon: typeof User
  }> = [
    { id: 'profile', label: 'Profile', icon: User },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'scheduler', label: 'Scheduler', icon: Brain },
    { id: 'language', label: 'Language', icon: Globe },
    { id: 'syncing', label: 'Syncing', icon: Cloud },
    { id: 'more', label: 'Data & More', icon: Database },
  ]

  async function handleResetWorkspace() {
    await db.transaction(
      'rw',
      [db.rems, db.remRefs, db.cards, db.reviewLogs, db.exams, db.examItems, db.examPlans, db.pomoLogs],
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
        ])
      },
    )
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
                    { label: 'Total Reviews', value: stats.reviews },
                    { label: 'Focus Mins', value: stats.focusMin },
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

                <label className="flex items-center justify-between rounded-lg border bg-card/50 p-3 cursor-pointer">
                  <div>
                    <div className="text-xs font-medium">
                      Show right-side card count badges
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Inline arrow icons stay visible even when badges are hidden.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.appearance.showInlineCardBadges}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        appearance: {
                          ...settings.appearance,
                          showInlineCardBadges: e.target.checked,
                        },
                      })
                    }
                    className="accent-primary size-4"
                  />
                </label>
              </div>
            )}

            {tab === 'scheduler' && (
              <div className="space-y-5">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-muted-foreground">
                      FSRS Target Retention
                    </span>
                    <span className="font-semibold tabular-nums">
                      {Math.round(settings.scheduler.requestRetention * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.8}
                    max={0.97}
                    step={0.01}
                    value={settings.scheduler.requestRetention}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        scheduler: {
                          ...settings.scheduler,
                          requestRetention: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full accent-primary"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Higher retention schedules shorter intervals and more frequent
                    reviews. Default is 90%.
                  </p>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    Maximum Interval (days)
                  </span>
                  <input
                    type="number"
                    min={7}
                    max={36500}
                    value={settings.scheduler.maximumInterval}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        scheduler: {
                          ...settings.scheduler,
                          maximumInterval: Math.max(
                            7,
                            Math.min(36500, Number(e.target.value) || 36500),
                          ),
                        },
                      })
                    }
                    className="w-full rounded-md border bg-background px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>

                <label className="flex items-center justify-between rounded-lg border bg-card/50 p-3 cursor-pointer">
                  <div>
                    <div className="text-xs font-medium">
                      Bury sibling cards until tomorrow
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Avoids showing forward &amp; reverse (or c1 &amp; c2) from the
                      same bullet in one session.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.scheduler.burySiblings}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        scheduler: {
                          ...settings.scheduler,
                          burySiblings: e.target.checked,
                        },
                      })
                    }
                    className="accent-primary size-4"
                  />
                </label>

                <label className="flex items-center justify-between rounded-lg border bg-card/50 p-3 cursor-pointer">
                  <div>
                    <div className="text-xs font-medium">
                      Enable FSRS interval fuzzing
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Slightly randomizes long intervals to avoid large review
                      spikes on the same day.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.scheduler.enableFuzz}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        scheduler: {
                          ...settings.scheduler,
                          enableFuzz: e.target.checked,
                        },
                      })
                    }
                    className="accent-primary size-4"
                  />
                </label>

                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      scheduler: DEFAULT_SETTINGS.scheduler,
                    })
                  }
                >
                  <RotateCcw className="size-3.5" />
                  <span>Reset Scheduler Defaults</span>
                </Button>
              </div>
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
              <div className="space-y-4">
                <div className="rounded-lg border bg-card/60 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">
                      Active Provider:{' '}
                      {activeProvider === 'github'
                        ? 'GitHub Repository'
                        : activeProvider === 'local-file'
                          ? 'Cloud Folder File'
                          : 'Local Only (IndexedDB)'}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {lastSyncedAt
                      ? `Last synced ${new Date(lastSyncedAt).toLocaleString()}`
                      : 'Not synced with an external provider yet.'}
                  </p>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <Button
                      size="sm"
                      onClick={() => {
                        onClose()
                        onOpenSyncModal()
                      }}
                    >
                      Configure BYOS Sync
                    </Button>
                    {activeProvider && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={syncing}
                        onClick={() => void onRunSync()}
                        className="gap-1.5"
                      >
                        <RefreshCw
                          className={cn(
                            'size-3.5',
                            syncing && 'animate-spin',
                          )}
                        />
                        <span>{syncing ? 'Syncing...' : 'Sync Now'}</span>
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {tab === 'more' && (
              <div className="space-y-5">
                <div className="rounded-lg border bg-card/50 p-4 space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Backup &amp; Export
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
                      onClick={() => {
                        const json = exportWorkspaceToJson({
                          rems: allRems,
                          cards: allCards,
                          examPlans,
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
                  </div>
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
    </div>
  )
}
