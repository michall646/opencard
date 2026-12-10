import { memo, useEffect, useMemo, useState } from 'react'
import {
  BarChart3,
  BookOpen,
  CalendarClock,
  ChevronRight,
  Flame,
  FolderKanban,
  Layers,
  LayoutDashboard,
  PauseCircle,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react'
import { RemIcon } from '@/components/RemIcon'
import { StudySplitButton } from '@/components/StudySplitButton'
import { CardsTab } from '@/components/stats/CardsTab'
import { DecksTab } from '@/components/stats/DecksTab'
import { ExamsTab } from '@/components/stats/ExamsTab'
import { StatisticsTab } from '@/components/stats/StatisticsTab'
import { Button } from '@/components/ui/button'
import { setRemDeckDisabled } from '@/db/remRepository'
import { computeDetailedStats } from '@/lib/detailedStats'
import type { TeachBackScope } from '@/lib/ai/teachBack'
import { useBuriedCardIds } from '@/lib/buriedCards'
import { computeFlashcardStats } from '@/lib/flashcardStats'
import type { AppSettings, ReviewOrder } from '@/lib/settingsStore'
import { cn } from '@/lib/utils'
import type {
  Card,
  Exam,
  ExamPlan,
  PomodoroLog,
  Rem,
  ReviewLog,
} from '@/types/domain'

export type FlashcardsTab =
  | 'overview'
  | 'statistics'
  | 'decks'
  | 'exams'
  | 'cards'

export interface FlashcardsHomeProps {
  allRems: Rem[]
  allCards: Card[]
  reviewLogs: ReviewLog[]
  pomoLogs?: PomodoroLog[]
  exams?: Exam[]
  examPlans: ExamPlan[]
  activeExamPlans: ExamPlan[]
  settings: AppSettings
  initialTab?: FlashcardsTab
  activeTab?: FlashcardsTab
  onTabChange?: (tab: FlashcardsTab) => void
  onStartStudy: (
    scopeRemId: string | null,
    cram?: boolean,
    order?: ReviewOrder,
  ) => void
  onStudyExamPlan: (plan: ExamPlan) => void
  onOpenQuizForScope: (scopeRemIds: string[]) => void
  onStartTeachBack?: (scope: TeachBackScope) => void
  onOpenRem: (remId: string) => void
  onOpenSchedulerSettings: () => void
  onOpenStatsSettings?: () => void
}

export const FlashcardsHome = memo(function FlashcardsHome({
  allRems,
  allCards,
  reviewLogs,
  pomoLogs = [],
  exams = [],
  examPlans,
  activeExamPlans,
  settings,
  initialTab = 'overview',
  activeTab: controlledActiveTab,
  onTabChange,
  onStartStudy,
  onStudyExamPlan,
  onOpenQuizForScope,
  onStartTeachBack,
  onOpenRem,
  onOpenSchedulerSettings,
  onOpenStatsSettings,
}: FlashcardsHomeProps) {
  const [now, setNow] = useState(() => Date.now())
  const [internalTab, setInternalTab] = useState<FlashcardsTab>(initialTab)
  const activeTab = controlledActiveTab ?? internalTab
  const handleSelectTab = (next: FlashcardsTab) => {
    setInternalTab(next)
    onTabChange?.(next)
  }
  const [statsScopeRemId, setStatsScopeRemId] = useState<string | null>(null)
  const { buriedIds } = useBuriedCardIds(settings.scheduler.dayStartHour)

  useEffect(() => {
    const refresh = () => setNow(Date.now())
    const id = window.setInterval(refresh, 30_000)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  const stats = useMemo(
    () =>
      computeFlashcardStats({
        allRems,
        allCards,
        reviewLogs,
        activeExamPlans,
        scheduler: settings.scheduler,
        buriedCardIds: buriedIds,
        now,
      }),
    [allRems, allCards, reviewLogs, activeExamPlans, settings.scheduler, buriedIds, now],
  )

  const detailedForDecks = useMemo(() => {
    if (activeTab !== 'decks') return null
    return computeDetailedStats({
      allRems,
      allCards,
      reviewLogs,
      pomoLogs,
      exams,
      activeExamPlans,
      scheduler: settings.scheduler,
      buriedCardIds: buriedIds,
      options: {
        range: 'all',
        scopeRemId: null,
        dayStartHour: settings.scheduler.dayStartHour,
        idleCapSeconds: settings.stats.idleCapSeconds,
        sessionGapMinutes: settings.stats.sessionGapMinutes,
        dailyCardGoal: settings.profile.dailyCardGoal,
        dailyMinutesGoal: settings.stats.dailyMinutesGoal,
        weeklyDaysGoal: settings.stats.weeklyDaysGoal,
        targetRetentionPercent: settings.stats.targetRetentionPercent,
        now,
      },
    })
  }, [
    activeTab,
    allRems,
    allCards,
    reviewLogs,
    pomoLogs,
    exams,
    activeExamPlans,
    settings,
    buriedIds,
    now,
  ])

  const dailyGoal = Math.max(1, settings.profile.dailyCardGoal)
  const goalPct = Math.min(100, Math.round((stats.reviewedToday / dailyGoal) * 100))
  const maxDayCount = Math.max(1, ...stats.dailyHistory.map((d) => d.count))
  const unsuspendedTotal = Math.max(1, stats.activeCards)
  const enabledDecks = useMemo(
    () => stats.decks.filter((d) => !d.isDisabled),
    [stats.decks],
  )

  const openStatsSettings = onOpenStatsSettings ?? onOpenSchedulerSettings

  return (
    <main className="flex-1 overflow-y-auto">
      <div
        className={cn(
          'mx-auto px-3.5 sm:px-8 pt-3 pb-8 sm:py-8 space-y-4 sm:space-y-6 transition-[max-width]',
          activeTab === 'overview' ? 'max-w-3xl' : 'max-w-5xl',
        )}
      >
        {/* Header & Tab Shell */}
        <div className="flex flex-col-reverse md:flex-col gap-2.5 md:gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 md:gap-3">
            <div className="hidden md:flex items-center gap-2">
              <BookOpen className="size-4 text-muted-foreground" />
              <h1 className="text-lg font-semibold tracking-tight">Flashcards</h1>
            </div>

            <div className="flex items-center justify-end gap-1 w-full md:w-auto">
              {onOpenStatsSettings && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 sm:h-8 px-2 gap-1.5 text-[11px] sm:text-xs text-muted-foreground hover:text-foreground"
                  onClick={onOpenStatsSettings}
                >
                  <ShieldCheck className="size-3.5" />
                  <span>Stats & Privacy</span>
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="h-7 sm:h-8 px-2 gap-1.5 text-[11px] sm:text-xs text-muted-foreground hover:text-foreground"
                onClick={onOpenSchedulerSettings}
              >
                <SlidersHorizontal className="size-3.5" />
                <span>Scheduler</span>
              </Button>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Flashcards sections"
            className="grid grid-cols-5 sm:flex w-full sm:w-fit max-w-full rounded-xl border bg-card/40 p-1 gap-0.5 sm:gap-1"
          >
            {(
              [
                {
                  id: 'overview',
                  label: 'Overview',
                  icon: <LayoutDashboard className="size-4 sm:size-3.5 shrink-0" />,
                },
                {
                  id: 'statistics',
                  label: 'Statistics',
                  icon: <BarChart3 className="size-4 sm:size-3.5 shrink-0" />,
                },
                {
                  id: 'decks',
                  label: 'Decks',
                  icon: <FolderKanban className="size-4 sm:size-3.5 shrink-0" />,
                },
                {
                  id: 'exams',
                  label: 'Exams',
                  icon: <CalendarClock className="size-4 sm:size-3.5 shrink-0" />,
                },
                {
                  id: 'cards',
                  label: 'Cards',
                  icon: <Layers className="size-4 sm:size-3.5 shrink-0" />,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={activeTab === tab.id}
                onClick={() => handleSelectTab(tab.id)}
                className={cn(
                  'flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 rounded-lg px-0.5 min-[360px]:px-1 sm:px-3 py-1.5 text-[9px] min-[360px]:text-[10px] sm:text-xs font-medium transition-colors cursor-pointer min-w-0',
                  activeTab === tab.id
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/50',
                )}
              >
                {tab.icon}
                {tab.id === 'statistics' ? (
                  <>
                    <span className="sm:hidden truncate max-w-full">Stats</span>
                    <span className="hidden sm:inline">Statistics</span>
                  </>
                ) : (
                  <span className="truncate max-w-full">{tab.label}</span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Tab Body */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {!settings.stats.trackingEnabled && (
              <div className="rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 text-xs">
                <div className="flex items-start sm:items-center gap-2 min-w-0 flex-1">
                  <PauseCircle className="size-4 text-warning shrink-0 mt-0.5 sm:mt-0" />
                  <span className="text-muted-foreground min-w-0">
                    Study statistics tracking is paused. Reviews still update FSRS scheduling.
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 sm:h-7 text-[11px] shrink-0"
                  onClick={openStatsSettings}
                >
                  Settings
                </Button>
              </div>
            )}

            {/* Hero Due Card */}
            <section className="rounded-2xl border bg-card/50 p-4 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  {stats.totalDue > 0 ? (
                    <>
                      <div className="flex items-baseline gap-2.5">
                        <span className="text-3xl sm:text-4xl font-semibold tracking-tight tabular-nums">
                          {stats.totalDue}
                        </span>
                        <span className="text-sm text-muted-foreground">
                          {stats.totalDue === 1 ? 'card due today' : 'cards due today'}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {stats.dueReviewCount} review{stats.dueReviewCount === 1 ? '' : 's'} ·{' '}
                        {stats.dueNewCount} new
                      </p>
                    </>
                  ) : (
                    <>
                      <h2 className="text-xl font-semibold tracking-tight">
                        {stats.totalCards === 0
                          ? 'No flashcards yet'
                          : stats.deferralReason === 'deck_disabled'
                            ? 'All decks disabled'
                            : stats.deferralReason === 'all_suspended'
                              ? 'All cards suspended'
                              : stats.deferralReason === 'daily_limit'
                                ? 'Daily limit reached'
                                : stats.deferralReason === 'exam_scheduled'
                                  ? 'Scheduled for exam'
                                  : 'All caught up'}
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        {stats.totalCards === 0
                          ? 'Write a >> or {{cloze}} bullet in any document to create cards.'
                          : stats.deferralReason === 'deck_disabled'
                            ? `All ${stats.totalCards} ${stats.totalCards === 1 ? 'card is' : 'cards are'} in disabled decks. Enable a deck to resume studying.`
                            : stats.deferralReason === 'all_suspended'
                              ? `All ${stats.totalCards} cards are currently suspended.`
                              : stats.deferralReason === 'daily_limit'
                                ? `${stats.deferredByDailyLimitCount} ${stats.deferredByDailyLimitCount === 1 ? 'card' : 'cards'} waiting behind your daily limit — practice ahead anytime.`
                                : stats.deferralReason === 'exam_scheduled'
                                  ? `${stats.deferredByExamCount} ${stats.deferredByExamCount === 1 ? 'card' : 'cards'} queued for upcoming exam prep days.`
                                  : `No cards due right now across ${stats.activeCards} cards.`}
                      </p>
                    </>
                  )}
                </div>

                {stats.activeCards > 0 ? (
                  <StudySplitButton
                    dueCount={stats.totalDue}
                    totalCards={stats.activeCards}
                    onStudy={(cram, order) => onStartStudy(null, cram, order)}
                    label="Study Now"
                    practiceLabel="Practice Ahead"
                    size="lg"
                    icon="play"
                    className="w-full sm:w-auto shrink-0"
                  />
                ) : (
                  stats.deferralReason === 'deck_disabled' && (
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      onClick={() => handleSelectTab('decks')}
                      className="shrink-0"
                    >
                      Manage Decks
                    </Button>
                  )
                )}
              </div>

              {settings.stats.showStreaksAndGoals && (
                <div className="space-y-2 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span className="tabular-nums">
                      Today&apos;s goal: {stats.reviewedToday} / {dailyGoal}
                    </span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Flame
                        className={cn(
                          'size-3.5',
                          stats.streakDays > 0
                            ? 'text-warning'
                            : 'text-muted-foreground/60',
                        )}
                      />
                      {stats.streakDays} {stats.streakDays === 1 ? 'day' : 'days'} streak
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-300"
                      style={{ width: `${goalPct}%` }}
                    />
                  </div>
                </div>
              )}
            </section>

            {/* Key Stats */}
            <section className="grid grid-cols-1 min-[360px]:grid-cols-3 divide-y min-[360px]:divide-y-0 min-[360px]:divide-x rounded-xl border bg-card/30">
              <div className="flex items-baseline justify-between gap-2 min-[360px]:block p-3 min-[360px]:p-2.5 sm:p-4 min-[360px]:space-y-0.5 min-w-0">
                <div className="text-[11px] font-medium text-muted-foreground min-w-0 leading-tight">
                  Reviewed Today
                </div>
                <div className="flex items-baseline gap-2 min-[360px]:block shrink-0 min-[360px]:shrink">
                  <div className="text-base sm:text-lg font-semibold tabular-nums">
                    {stats.reviewedToday}
                  </div>
                  <div className="text-[11px] text-muted-foreground tabular-nums leading-tight">
                    {stats.accuracyToday !== null
                      ? `${stats.accuracyToday}% accuracy`
                      : 'No reviews yet'}
                  </div>
                </div>
              </div>

              <div className="flex items-baseline justify-between gap-2 min-[360px]:block p-3 min-[360px]:p-2.5 sm:p-4 min-[360px]:space-y-0.5 min-w-0">
                <div className="text-[11px] font-medium text-muted-foreground min-w-0 leading-tight">
                  Study Time
                </div>
                <div className="flex items-baseline gap-2 min-[360px]:block shrink-0 min-[360px]:shrink">
                  <div className="text-base sm:text-lg font-semibold tabular-nums">
                    {stats.studyMinutesToday}m
                  </div>
                  <div className="text-[11px] text-muted-foreground leading-tight">
                    today
                  </div>
                </div>
              </div>

              <div className="flex items-baseline justify-between gap-2 min-[360px]:block p-3 min-[360px]:p-2.5 sm:p-4 min-[360px]:space-y-0.5 min-w-0">
                <div className="text-[11px] font-medium text-muted-foreground min-w-0 leading-tight">
                  Mastered
                </div>
                <div className="flex items-baseline gap-2 min-[360px]:block shrink-0 min-[360px]:shrink">
                  <div className="text-base sm:text-lg font-semibold tabular-nums">
                    {stats.masteredPercent}%
                  </div>
                  <div className="text-[11px] text-muted-foreground tabular-nums leading-tight">
                    {stats.matureCount} of {stats.activeCards} active
                  </div>
                </div>
              </div>
            </section>

            {/* Decks by Document */}
            {stats.decks.length > 0 && (
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                  <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Decks
                  </h2>
                  <button
                    type="button"
                    onClick={() => handleSelectTab('decks')}
                    className="text-xs text-muted-foreground hover:text-foreground transition-colors tabular-nums cursor-pointer"
                  >
                    {stats.disabledDeckCount > 0
                      ? `${enabledDecks.length} active · ${stats.disabledDeckCount} disabled · Manage →`
                      : `${stats.decks.length} ${stats.decks.length === 1 ? 'document' : 'documents'} · View details →`}
                  </button>
                </div>

                <div className="rounded-xl border divide-y bg-card/30 overflow-hidden">
                  {enabledDecks.length === 0 ? (
                    <div className="px-4 py-4 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                      <span>
                        All {stats.disabledDeckCount}{' '}
                        {stats.disabledDeckCount === 1 ? 'deck is' : 'decks are'}{' '}
                        currently disabled.
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs shrink-0"
                        onClick={() => handleSelectTab('decks')}
                      >
                        Manage Decks
                      </Button>
                    </div>
                  ) : (
                    enabledDecks.slice(0, 6).map((deck) => {
                      const hasDue = deck.dueCount > 0
                      return (
                        <button
                          key={deck.remId}
                          type="button"
                          onClick={() => onStartStudy(deck.remId, !hasDue)}
                          className="w-full flex items-center justify-between gap-2.5 sm:gap-4 px-3 sm:px-4 py-2.5 text-left hover:bg-accent/50 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                            <RemIcon
                              rem={{
                                type: 'document',
                                icon: deck.icon ?? null,
                                iconColor: deck.iconColor ?? null,
                              }}
                              className="size-4 shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="text-sm font-medium truncate">
                                {deck.title}
                              </div>
                              <div className="text-[11px] text-muted-foreground tabular-nums truncate">
                                {deck.totalCards}{' '}
                                {deck.totalCards === 1 ? 'card' : 'cards'}
                                {deck.matureCount > 0
                                  ? ` · ${deck.matureCount} mature`
                                  : ''}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
                            {hasDue ? (
                              <span className="rounded-full bg-primary/12 text-foreground px-2.5 py-0.5 text-xs font-medium tabular-nums">
                                {deck.dueCount} due
                              </span>
                            ) : deck.deferralReason === 'exam_scheduled' ? (
                              <span
                                title={`${deck.deferredByExamCount} cards queued for exam prep`}
                                className="rounded-full border border-border bg-muted/60 text-muted-foreground px-2 py-0.5 text-[11px] font-medium tabular-nums"
                              >
                                {deck.deferredByExamCount} queued
                              </span>
                            ) : deck.deferralReason === 'daily_limit' ? (
                              <span
                                title={`${deck.deferredByDailyLimitCount} cards capped by daily limit`}
                                className="text-xs text-muted-foreground whitespace-nowrap"
                              >
                                Daily limit
                              </span>
                            ) : deck.deferralReason === 'all_suspended' ? (
                              <span className="text-xs text-muted-foreground whitespace-nowrap">
                                Suspended
                              </span>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                Caught up
                              </span>
                            )}
                            <ChevronRight className="size-4 text-muted-foreground" />
                          </div>
                        </button>
                      )
                    })
                  )}
                  {(enabledDecks.length > 6 ||
                    (enabledDecks.length > 0 && stats.disabledDeckCount > 0)) && (
                    <button
                      type="button"
                      onClick={() => handleSelectTab('decks')}
                      className="w-full px-4 py-2 text-xs text-muted-foreground hover:text-foreground hover:bg-accent/40 transition-colors text-center cursor-pointer"
                    >
                      Manage all {stats.decks.length} decks
                    </button>
                  )}
                </div>
              </section>
            )}

            {/* Activity & Card States */}
            {(stats.totalCards > 0 || reviewLogs.length > 0) && (
              <section className="grid sm:grid-cols-2 gap-4">
                <div className="rounded-xl border bg-card/30 p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={() => handleSelectTab('statistics')}
                      className="font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                    >
                      Last 14 Days →
                    </button>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {stats.dailyHistory.reduce((sum, d) => sum + d.count, 0)} reviews
                    </span>
                  </div>
                  <div className="h-14 flex items-end gap-1">
                    {stats.dailyHistory.map((day, idx) => {
                      const pct =
                        day.count > 0
                          ? Math.max(12, Math.round((day.count / maxDayCount) * 100))
                          : 6
                      const isToday = idx === stats.dailyHistory.length - 1
                      return (
                        <div
                          key={day.dayStartMs}
                          title={`${day.label}: ${day.count} review${day.count === 1 ? '' : 's'}`}
                          className="flex-1 h-full flex items-end"
                        >
                          <div
                            className={cn(
                              'w-full rounded-sm transition-all',
                              day.count === 0
                                ? 'bg-muted/70'
                                : isToday
                                  ? 'bg-primary'
                                  : 'bg-primary/55',
                            )}
                            style={{ height: `${pct}%` }}
                          />
                        </div>
                      )
                    })}
                  </div>
                </div>

                <div className="rounded-xl border bg-card/30 p-4 flex flex-col justify-between gap-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-muted-foreground">
                      Card States
                    </span>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {stats.totalCards} total
                    </span>
                  </div>

                  <div className="h-2 w-full rounded-full bg-muted overflow-hidden flex">
                    {stats.matureCount > 0 && (
                      <div
                        className="h-full bg-success/80"
                        style={{
                          width: `${(stats.matureCount / unsuspendedTotal) * 100}%`,
                        }}
                      />
                    )}
                    {stats.learningCount > 0 && (
                      <div
                        className="h-full bg-warning/80"
                        style={{
                          width: `${(stats.learningCount / unsuspendedTotal) * 100}%`,
                        }}
                      />
                    )}
                    {stats.newCount > 0 && (
                      <div
                        className="h-full bg-primary/45"
                        style={{
                          width: `${(stats.newCount / unsuspendedTotal) * 100}%`,
                        }}
                      />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-full bg-success/80" />
                      Mature {stats.matureCount}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-full bg-warning/80" />
                      Learning {stats.learningCount}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-full bg-primary/45" />
                      New {stats.newCount}
                    </span>
                    {stats.suspendedCount > 0 && (
                      <span className="text-muted-foreground/80">
                        · {stats.suspendedCount} suspended
                      </span>
                    )}
                    {stats.disabledCount > 0 && (
                      <span className="text-muted-foreground/80">
                        · {stats.disabledCount} disabled
                      </span>
                    )}
                  </div>
                </div>
              </section>
            )}
          </div>
        )}

        {activeTab === 'statistics' && (
          <StatisticsTab
            allRems={allRems}
            allCards={allCards}
            reviewLogs={reviewLogs}
            pomoLogs={pomoLogs}
            exams={exams}
            activeExamPlans={activeExamPlans}
            settings={settings}
            scopeRemId={statsScopeRemId}
            onScopeChange={setStatsScopeRemId}
            onOpenStatsSettings={openStatsSettings}
          />
        )}

        {activeTab === 'decks' && detailedForDecks && (
          <DecksTab
            decks={detailedForDecks.decks}
            onStartStudy={onStartStudy}
            onOpenRem={onOpenRem}
            onToggleDeckDisabled={(remId, disabled) =>
              void setRemDeckDisabled(remId, disabled)
            }
            onViewDeckStats={(remId) => {
              setStatsScopeRemId(remId)
              handleSelectTab('statistics')
            }}
          />
        )}

        {activeTab === 'exams' && (
          <ExamsTab
            allRems={allRems}
            allCards={allCards}
            examPlans={examPlans}
            now={now}
            onStudyExamPlan={onStudyExamPlan}
            onOpenQuizForScope={onOpenQuizForScope}
            onStartTeachBack={onStartTeachBack}
            onOpenRem={onOpenRem}
          />
        )}

        {activeTab === 'cards' && (
          <CardsTab
            allRems={allRems}
            allCards={allCards}
            examPlans={examPlans}
            settings={settings}
            now={now}
            onOpenRem={onOpenRem}
          />
        )}
      </div>
    </main>
  )
})
