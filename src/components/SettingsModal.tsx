import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Brain,
  Check,
  ChevronRight,
  Cloud,
  Database,
  Palette,
  Search,
  Sparkles,
  Type,
  User,
  X,
} from 'lucide-react'
import { AiSettingsTab } from '@/components/AiSettingsTab'
import { AppearanceSettingsTab } from '@/components/AppearanceSettingsTab'
import { EditorSettingsTab } from '@/components/EditorSettingsTab'
import { SchedulerSettingsTab } from '@/components/SchedulerSettingsTab'
import { DataSettingsTab } from '@/components/settings/DataSettingsTab'
import { GeneralSettingsTab } from '@/components/settings/GeneralSettingsTab'
import { StatsSettingsTab } from '@/components/StatsSettingsTab'
import { SyncSettingsPanel } from '@/components/SyncSettingsPanel'
import { Button } from '@/components/ui/button'
import { useIsAiConfigured } from '@/lib/ai/config'
import { LOCALE_OPTIONS } from '@/lib/i18n'
import {
  normalizeSettingsTab,
  searchSettings,
  SETTINGS_TAB_LABELS,
  type AppearanceSubTab,
  type SettingsSearchItem,
  type SettingsTab,
  type SettingsTabId,
} from '@/lib/settingsSearchIndex'
import type { AppSettings } from '@/lib/settingsStore'
import { getActiveSyncProviderId } from '@/lib/sync/registry'
import type { SyncResult, SyncStatusKind } from '@/lib/sync/types'
import { resolveActiveTheme } from '@/lib/theme/themeEngine'
import {
  loadActiveCssSnippets,
  loadActiveCustomThemes,
} from '@/lib/theme/themeStore'
import type { CssSnippetRecord, CustomThemeRecord } from '@/lib/theme/types'
import { cn } from '@/lib/utils'
import type { Card, ExamPlan, PomodoroLog, Rem, ReviewLog } from '@/types/domain'

export type { SettingsTab } from '@/lib/settingsSearchIndex'

interface SettingsModalProps {
  open: boolean
  initialTab?: SettingsTab
  openToDetailOnMobile?: boolean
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

interface NavGroup {
  label: string
  items: Array<{
    id: SettingsTabId
    label: string
    icon: typeof User
  }>
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'General',
    items: [{ id: 'general', label: 'General', icon: User }],
  },
  {
    label: 'Workspace',
    items: [
      { id: 'appearance', label: 'Appearance', icon: Palette },
      { id: 'editor', label: 'Editor & Reading', icon: Type },
    ],
  },
  {
    label: 'Study',
    items: [
      { id: 'scheduler', label: 'Scheduler', icon: Brain },
      { id: 'stats', label: 'Stats & Privacy', icon: BarChart3 },
    ],
  },
  {
    label: 'Connections & Data',
    items: [
      { id: 'syncing', label: 'Syncing', icon: Cloud },
      { id: 'ai', label: 'AI Tutor', icon: Sparkles },
      { id: 'data', label: 'Data & More', icon: Database },
    ],
  },
]

const TAB_DESCRIPTIONS: Record<SettingsTabId, string> = {
  general: 'Profile, language, PWA install tips, and onboarding guides.',
  appearance: 'Color mode, themes, token customization, and CSS snippets.',
  editor: 'Fonts, typography scale, density, and outliner controls.',
  scheduler: 'FSRS retention targets, daily limits, queue order, and steps.',
  stats: 'Activity tracking, privacy controls, and study goals.',
  syncing: 'GitHub BYOS, cloud folder linking, and snapshot merge.',
  ai: 'Connect an AI provider key or local server for tutor features.',
  data: 'Export, import, keyboard shortcuts, and local reset.',
}

type PendingNavigation =
  | { kind: 'close' }
  | { kind: 'mobile-home' }
  | { kind: 'tab'; tab: SettingsTabId }
  | { kind: 'search'; item: SettingsSearchItem }

export function SettingsModal({
  open,
  initialTab = 'general',
  openToDetailOnMobile,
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
  const normalizedInitialTab = normalizeSettingsTab(initialTab)
  const resolvedOpenToDetail =
    openToDetailOnMobile ?? normalizedInitialTab !== 'general'

  const [tab, setTab] = useState<SettingsTabId>(normalizedInitialTab)
  const [mobileView, setMobileView] = useState<'home' | 'detail'>(
    resolvedOpenToDetail ? 'detail' : 'home',
  )
  const [searchQuery, setSearchQuery] = useState('')
  const [appearanceSubTab, setAppearanceSubTab] =
    useState<AppearanceSubTab>('themes')
  const [schedulerExpandAdvanced, setSchedulerExpandAdvanced] = useState(false)
  const [highlightedSettingId, setHighlightedSettingId] = useState<
    string | null
  >(null)
  const [savedPulse, setSavedPulse] = useState(false)
  const [activeTabDirty, setActiveTabDirty] = useState(false)
  const [pendingNav, setPendingNav] = useState<PendingNavigation | null>(null)

  const headingId = useId()
  const searchInputRef = useRef<HTMLInputElement>(null)
  const contentScrollRef = useRef<HTMLDivElement>(null)
  const mouseDownOnBackdropRef = useRef(false)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const savedTimerRef = useRef<number | null>(null)
  const highlightTimerRef = useRef<number | null>(null)

  const aiConfigured = useIsAiConfigured()

  const resolvedCustomThemes = useMemo(
    () => customThemes ?? loadActiveCustomThemes(),
    [customThemes],
  )
  const resolvedSnippets = useMemo(
    () => cssSnippets ?? loadActiveCssSnippets(),
    [cssSnippets],
  )
  const { theme: activeTheme } = useMemo(
    () =>
      resolveActiveTheme(
        settings.appearance,
        resolvedCustomThemes,
        systemPrefersDark,
      ),
    [settings.appearance, resolvedCustomThemes, systemPrefersDark],
  )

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

  const searchResults = useMemo(
    () => searchSettings(searchQuery),
    [searchQuery],
  )

  useEffect(() => {
    if (!open) return
    previousFocusRef.current = document.activeElement as HTMLElement | null
    return () => {
      const prev = previousFocusRef.current
      if (prev && typeof prev.focus === 'function') {
        prev.focus()
      }
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current)
      if (highlightTimerRef.current)
        window.clearTimeout(highlightTimerRef.current)
    }
  }, [open])

  const triggerSavedPulse = useCallback(() => {
    setSavedPulse(true)
    if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current)
    savedTimerRef.current = window.setTimeout(() => {
      setSavedPulse(false)
    }, 1500)
  }, [])

  const handleUpdateSettings = useCallback(
    (next: AppSettings) => {
      onUpdateSettings(next)
      triggerSavedPulse()
    },
    [onUpdateSettings, triggerSavedPulse],
  )

  const focusAndHighlightSetting = useCallback((id: string) => {
    setHighlightedSettingId(id)
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current)
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedSettingId(null)
    }, 1600)

    window.setTimeout(() => {
      const target = contentScrollRef.current?.querySelector(
        `[data-setting-id="${id}"]`,
      ) as HTMLElement | null
      target?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    }, 40)
  }, [])

  const executeNavigation = useCallback(
    (nav: PendingNavigation) => {
      setPendingNav(null)
      setActiveTabDirty(false)
      if (nav.kind === 'close') {
        onClose()
        return
      }
      if (nav.kind === 'mobile-home') {
        setMobileView('home')
        return
      }
      if (nav.kind === 'tab') {
        setTab(nav.tab)
        setMobileView('detail')
        setHighlightedSettingId(null)
        return
      }
      if (nav.kind === 'search') {
        const item = nav.item
        setTab(item.tab)
        setMobileView('detail')
        if (item.tab === 'appearance' && item.subTab) {
          setAppearanceSubTab(item.subTab)
        }
        if (item.tab === 'scheduler' && item.expandAdvanced) {
          setSchedulerExpandAdvanced(true)
        }
        setSearchQuery('')
        focusAndHighlightSetting(item.id)
      }
    },
    [focusAndHighlightSetting, onClose],
  )

  const attemptNavigation = useCallback(
    (nav: PendingNavigation) => {
      if (
        nav.kind === 'tab' &&
        nav.tab === tab &&
        mobileView === 'detail'
      ) {
        return
      }
      if (activeTabDirty) {
        setPendingNav(nav)
        return
      }
      executeNavigation(nav)
    },
    [activeTabDirty, executeNavigation, mobileView, tab],
  )

  useEffect(() => {
    if (!open) return
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return
        // Do not intercept Escape if a nested dialog (e.g. AnkiImportModal) is open
        const dialogs = document.querySelectorAll('[role="dialog"]')
        if (dialogs.length > 1) return

        e.preventDefault()
        if (searchQuery.trim()) {
          setSearchQuery('')
          return
        }
        attemptNavigation({ kind: 'close' })
        return
      }

      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement | null
        const tag = target?.tagName
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target?.isContentEditable
        ) {
          return
        }
        e.preventDefault()
        if (mobileView === 'detail' && !activeTabDirty) {
          setMobileView('home')
        }
        window.setTimeout(() => searchInputRef.current?.focus(), 0)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeTabDirty, attemptNavigation, mobileView, open, searchQuery])

  if (!open) return null

  const activeProvider = getActiveSyncProviderId()
  const localeLabel =
    LOCALE_OPTIONS.find((l) => l.code === settings.language)?.nativeName ??
    settings.language.toUpperCase()

  const mobileSubtitles: Record<SettingsTabId, string> = {
    general: `${settings.profile.displayName || 'Student'} · ${localeLabel}`,
    appearance: `${settings.appearance.theme === 'system' ? 'System' : settings.appearance.theme === 'dark' ? 'Dark' : 'Light'} · ${activeTheme.name}`,
    editor: `${settings.appearance.density} · ${settings.appearance.editorMaxWidthPx === 0 ? 'Full' : `${settings.appearance.editorMaxWidthPx}px`}`,
    scheduler: `${Math.round(settings.scheduler.requestRetention * 100)}% retention`,
    stats: settings.stats.trackingEnabled
      ? `${settings.profile.dailyCardGoal} cards/day`
      : 'Tracking paused',
    syncing:
      activeProvider === 'github'
        ? `GitHub · ${syncStatus}`
        : activeProvider === 'local-file'
          ? `Cloud Folder · ${syncStatus}`
          : 'Local only',
    ai: aiConfigured ? 'Configured' : 'Disabled',
    data: 'Export, import & shortcuts',
  }

  function renderStatusDot(id: SettingsTabId) {
    if (id === 'syncing') {
      if (syncStatus === 'error') {
        return <span className="size-2 rounded-full bg-destructive shrink-0" />
      }
      if (syncStatus === 'synced') {
        return <span className="size-2 rounded-full bg-success shrink-0" />
      }
      if (
        syncStatus === 'pending' ||
        syncStatus === 'offline' ||
        syncStatus === 'unlinked'
      ) {
        return <span className="size-2 rounded-full bg-warning shrink-0" />
      }
    }
    if (id === 'ai' && aiConfigured) {
      return <span className="size-2 rounded-full bg-success shrink-0" />
    }
    if (
      id === 'appearance' &&
      (settings.appearance.snippetsSafeMode || urlSafeMode)
    ) {
      return <span className="size-2 rounded-full bg-warning shrink-0" />
    }
    return null
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-stretch md:items-center justify-center md:p-4"
      onMouseDown={(e) => {
        mouseDownOnBackdropRef.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && mouseDownOnBackdropRef.current) {
          attemptNavigation({ kind: 'close' })
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        data-mobile-view={mobileView}
        className="w-full h-[100dvh] md:h-[min(86vh,780px)] md:max-w-5xl md:rounded-xl md:border bg-background md:bg-popover text-foreground shadow-2xl overflow-hidden flex flex-col md:flex-row pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:pt-0 md:pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Navigation Rail (Desktop) / Settings Home Index (Mobile) */}
        <aside
          aria-label="Settings navigation"
          className={cn(
            'md:flex md:w-64 md:shrink-0 md:border-r md:bg-sidebar md:text-sidebar-foreground flex-col min-h-0',
            mobileView === 'home' ? 'flex flex-1 md:flex-initial' : 'hidden',
          )}
        >
          {/* Mobile Home Header */}
          <div className="flex md:hidden items-center justify-between px-4 py-3 border-b shrink-0">
            <h1 className="text-base font-semibold tracking-tight">Settings</h1>
            <button
              type="button"
              aria-label="Close settings"
              onClick={() => attemptNavigation({ kind: 'close' })}
              className="inline-flex items-center justify-center size-11 -mr-2 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <X className="size-5" />
            </button>
          </div>

          {/* Desktop Rail Header */}
          <div className="hidden md:flex items-center justify-between px-4 pt-4 pb-2 shrink-0">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Settings
            </span>
            <kbd className="rounded border bg-background/60 px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
              Ctrl+,
            </kbd>
          </div>

          {/* Search Input */}
          <div className="px-3.5 md:px-3 py-2.5 md:py-2 shrink-0">
            <div className="relative">
              <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                aria-label="Search settings"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search settings..."
                className="w-full rounded-md border border-input bg-background pl-8 pr-7 py-1.5 min-h-10 md:min-h-8 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Navigation Groups or Search Results */}
          <nav className="flex-1 overflow-y-auto px-3 md:px-2.5 pb-4 space-y-4">
            {searchQuery.trim() ? (
              searchResults.length === 0 ? (
                <div className="px-3 py-8 text-center text-xs text-muted-foreground">
                  No settings match &ldquo;{searchQuery.trim()}&rdquo;.
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Matches ({searchResults.length})
                  </div>
                  {searchResults.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      data-search-result={item.id}
                      onClick={() =>
                        attemptNavigation({ kind: 'search', item })
                      }
                      className="w-full rounded-md px-2.5 py-2 text-left hover:bg-accent hover:text-accent-foreground transition-colors cursor-pointer space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-foreground truncate">
                          {item.title}
                        </span>
                        <span className="text-[10px] text-muted-foreground shrink-0">
                          {SETTINGS_TAB_LABELS[item.tab]}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground line-clamp-1">
                        {item.description}
                      </p>
                    </button>
                  ))}
                </div>
              )
            ) : (
              NAV_GROUPS.map((group) => (
                <div key={group.label} className="space-y-1">
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {group.label}
                  </div>
                  <div className="rounded-lg border md:border-0 bg-card/45 md:bg-transparent divide-y divide-border/60 md:divide-y-0 md:space-y-0.5 overflow-hidden">
                    {group.items.map((item) => {
                      const Icon = item.icon
                      const active = tab === item.id
                      const statusDot = renderStatusDot(item.id)
                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-settings-nav={item.id}
                          onClick={() =>
                            attemptNavigation({ kind: 'tab', tab: item.id })
                          }
                          className={cn(
                            'w-full flex items-center justify-between gap-3 px-3 md:px-2.5 py-3 md:py-2 md:rounded-md text-left transition-colors cursor-pointer',
                            active
                              ? 'md:bg-accent md:text-accent-foreground'
                              : 'text-foreground md:text-muted-foreground md:hover:bg-accent/60 md:hover:text-foreground',
                          )}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Icon className="size-4 md:size-3.5 shrink-0 text-muted-foreground" />
                            <div className="min-w-0">
                              <div className="text-xs font-medium truncate">
                                {item.label}
                              </div>
                              <div className="md:hidden text-[11px] text-muted-foreground truncate">
                                {mobileSubtitles[item.id]}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {statusDot}
                            <ChevronRight className="size-4 text-muted-foreground md:hidden" />
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))
            )}
          </nav>
        </aside>

        {/* Right Detail Content Pane */}
        <div
          className={cn(
            'flex-1 flex-col min-w-0 min-h-0 bg-background',
            mobileView === 'detail' ? 'flex' : 'hidden md:flex',
          )}
        >
          {/* Sticky Header */}
          <div className="border-b px-3 md:px-6 py-2.5 md:py-3.5 flex items-center justify-between gap-2 shrink-0 bg-background">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                aria-label="Back to settings"
                onClick={() => attemptNavigation({ kind: 'mobile-home' })}
                className="md:hidden inline-flex items-center gap-1 min-h-11 px-2 -ml-1 rounded-md text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer shrink-0"
              >
                <ArrowLeft className="size-4" />
                <span>Settings</span>
              </button>

              <div className="min-w-0">
                <h2
                  id={headingId}
                  className="text-sm font-semibold truncate"
                >
                  {SETTINGS_TAB_LABELS[tab]}
                </h2>
                <p className="hidden md:block text-[11px] text-muted-foreground truncate">
                  {TAB_DESCRIPTIONS[tab]}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {savedPulse && (
                <span
                  role="status"
                  className="inline-flex items-center gap-1 rounded-full bg-success/12 px-2 py-0.5 text-[11px] font-medium text-success"
                >
                  <Check className="size-3" />
                  <span>Saved</span>
                </span>
              )}

              <button
                type="button"
                aria-label="Close settings"
                onClick={() => attemptNavigation({ kind: 'close' })}
                className="inline-flex items-center justify-center size-11 md:size-8 -mr-1.5 md:mr-0 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          {/* Unsaved Changes Guard Banner */}
          {pendingNav && (
            <div
              role="alertdialog"
              aria-label="Unsaved changes confirmation"
              className="border-b border-warning/40 bg-warning/10 px-4 md:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
            >
              <div className="flex items-center gap-2 text-foreground">
                <AlertTriangle className="size-4 text-warning shrink-0" />
                <span>
                  You have unsaved changes. Discard them and leave this section?
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => setPendingNav(null)}
                >
                  Keep Editing
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => executeNavigation(pendingNav)}
                >
                  Discard Changes
                </Button>
              </div>
            </div>
          )}

          {/* Scrollable Tab Body */}
          <div
            ref={contentScrollRef}
            className="flex-1 overflow-y-auto px-4 py-4 md:px-6 md:py-5"
          >
            <div
              className={cn(
                'mx-auto',
                tab === 'appearance' ? 'max-w-3xl' : 'max-w-2xl',
              )}
            >
              {tab === 'general' && (
                <GeneralSettingsTab
                  settings={settings}
                  onUpdateSettings={handleUpdateSettings}
                  stats={stats}
                  highlightedSettingId={highlightedSettingId}
                  onNavigateTab={(nextTab) =>
                    attemptNavigation({ kind: 'tab', tab: nextTab })
                  }
                  onClose={() => attemptNavigation({ kind: 'close' })}
                  onReplayTour={onReplayTour}
                  onReplaySetup={onReplaySetup}
                />
              )}

              {tab === 'appearance' && (
                <AppearanceSettingsTab
                  appearance={settings.appearance}
                  onChangeAppearance={(nextAppearance) =>
                    handleUpdateSettings({
                      ...settings,
                      appearance: nextAppearance,
                    })
                  }
                  customThemes={resolvedCustomThemes}
                  cssSnippets={resolvedSnippets}
                  systemPrefersDark={systemPrefersDark}
                  urlSafeMode={urlSafeMode}
                  onExitUrlSafeMode={onExitUrlSafeMode}
                  initialSubTab={appearanceSubTab}
                  highlightedSettingId={highlightedSettingId}
                />
              )}

              {tab === 'editor' && (
                <EditorSettingsTab
                  appearance={settings.appearance}
                  onChangeAppearance={(nextAppearance) =>
                    handleUpdateSettings({
                      ...settings,
                      appearance: nextAppearance,
                    })
                  }
                  highlightedSettingId={highlightedSettingId}
                />
              )}

              {tab === 'scheduler' && (
                <SchedulerSettingsTab
                  scheduler={settings.scheduler}
                  onChange={(nextScheduler) =>
                    handleUpdateSettings({
                      ...settings,
                      scheduler: nextScheduler,
                    })
                  }
                  forceExpandAdvanced={schedulerExpandAdvanced}
                  highlightedSettingId={highlightedSettingId}
                />
              )}

              {tab === 'stats' && (
                <StatsSettingsTab
                  stats={settings.stats}
                  dailyCardGoal={settings.profile.dailyCardGoal}
                  onChangeStats={(nextStats) =>
                    handleUpdateSettings({ ...settings, stats: nextStats })
                  }
                  onChangeDailyCardGoal={(nextGoal) =>
                    handleUpdateSettings({
                      ...settings,
                      profile: { ...settings.profile, dailyCardGoal: nextGoal },
                    })
                  }
                  historyCounts={{
                    reviews: reviewLogs.length,
                    pomos: pomoLogs.length,
                  }}
                  highlightedSettingId={highlightedSettingId}
                />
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
                  onDirtyChange={setActiveTabDirty}
                  highlightedSettingId={highlightedSettingId}
                />
              )}

              {tab === 'ai' && (
                <AiSettingsTab
                  appLanguage={settings.language}
                  onDirtyChange={setActiveTabDirty}
                  highlightedSettingId={highlightedSettingId}
                />
              )}

              {tab === 'data' && (
                <DataSettingsTab
                  language={settings.language}
                  allRems={allRems}
                  allCards={allCards}
                  examPlans={examPlans}
                  reviewLogs={reviewLogs}
                  pomoLogs={pomoLogs}
                  customThemes={customThemes}
                  cssSnippets={cssSnippets}
                  highlightedSettingId={highlightedSettingId}
                  onResetComplete={onResetComplete}
                  onSelectRem={onSelectRem}
                  onClose={() => attemptNavigation({ kind: 'close' })}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
