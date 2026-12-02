import { useMemo, useState } from 'react'
import {
  BookOpen,
  ChevronRight,
  FileText,
  Flame,
  Play,
  SlidersHorizontal,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { computeFlashcardStats } from '@/lib/flashcardStats'
import type { AppSettings } from '@/lib/settingsStore'
import { cn } from '@/lib/utils'
import type { Card, ExamPlan, Rem, ReviewLog } from '@/types/domain'

interface FlashcardsHomeProps {
  allRems: Rem[]
  allCards: Card[]
  reviewLogs: ReviewLog[]
  activeExamPlans: ExamPlan[]
  settings: AppSettings
  onStartStudy: (scopeRemId: string | null, cram?: boolean) => void
  onOpenSchedulerSettings: () => void
}

export function FlashcardsHome({
  allRems,
  allCards,
  reviewLogs,
  activeExamPlans,
  settings,
  onStartStudy,
  onOpenSchedulerSettings,
}: FlashcardsHomeProps) {
  const [mountNow] = useState(() => Date.now())

  const stats = useMemo(
    () =>
      computeFlashcardStats({
        allRems,
        allCards,
        reviewLogs,
        activeExamPlans,
        scheduler: settings.scheduler,
        now: mountNow,
      }),
    [allRems, allCards, reviewLogs, activeExamPlans, settings.scheduler, mountNow],
  )

  const dailyGoal = Math.max(1, settings.profile.dailyCardGoal)
  const goalPct = Math.min(100, Math.round((stats.reviewedToday / dailyGoal) * 100))
  const maxDayCount = Math.max(1, ...stats.dailyHistory.map((d) => d.count))
  const unsuspendedTotal = Math.max(1, stats.totalCards - stats.suspendedCount)

  return (
    <main className="flex-1 overflow-y-auto">
      <div className="max-w-3xl mx-auto px-5 sm:px-8 py-8 space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BookOpen className="size-4 text-muted-foreground" />
            <h1 className="text-lg font-semibold tracking-tight">Flashcards</h1>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-xs text-muted-foreground hover:text-foreground"
            onClick={onOpenSchedulerSettings}
          >
            <SlidersHorizontal className="size-3.5" />
            <span>Scheduler</span>
          </Button>
        </div>

        {/* Hero Due Card */}
        <section className="rounded-2xl border bg-card/50 p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              {stats.totalDue > 0 ? (
                <>
                  <div className="flex items-baseline gap-2.5">
                    <span className="text-4xl font-semibold tracking-tight tabular-nums">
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
                    {stats.totalCards === 0 ? 'No flashcards yet' : 'All caught up'}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {stats.totalCards === 0
                      ? 'Write a >> or {{cloze}} bullet in any document to create cards.'
                      : `No cards due right now across ${stats.totalCards} cards.`}
                  </p>
                </>
              )}
            </div>

            {stats.totalDue > 0 ? (
              <Button
                size="lg"
                className="gap-2 shrink-0 px-6"
                onClick={() => onStartStudy(null, false)}
              >
                <Play className="size-4 fill-current" />
                <span>Study Now</span>
              </Button>
            ) : (
              stats.totalCards > 0 && (
                <Button
                  variant="outline"
                  className="gap-2 shrink-0"
                  onClick={() => onStartStudy(null, true)}
                >
                  <Play className="size-3.5" />
                  <span>Practice Ahead</span>
                </Button>
              )
            )}
          </div>

          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="tabular-nums">
                Today&apos;s goal: {stats.reviewedToday} / {dailyGoal}
              </span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Flame
                  className={cn(
                    'size-3.5',
                    stats.streakDays > 0
                      ? 'text-amber-500'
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
        </section>

        {/* Key Stats */}
        <section className="grid grid-cols-3 divide-x rounded-xl border bg-card/30">
          <div className="p-4 space-y-0.5">
            <div className="text-[11px] font-medium text-muted-foreground">
              Reviewed Today
            </div>
            <div className="text-lg font-semibold tabular-nums">
              {stats.reviewedToday}
            </div>
            <div className="text-[11px] text-muted-foreground tabular-nums">
              {stats.accuracyToday !== null
                ? `${stats.accuracyToday}% accuracy`
                : 'No reviews yet'}
            </div>
          </div>

          <div className="p-4 space-y-0.5">
            <div className="text-[11px] font-medium text-muted-foreground">
              Study Time
            </div>
            <div className="text-lg font-semibold tabular-nums">
              {stats.studyMinutesToday}m
            </div>
            <div className="text-[11px] text-muted-foreground">today</div>
          </div>

          <div className="p-4 space-y-0.5">
            <div className="text-[11px] font-medium text-muted-foreground">
              Mastered
            </div>
            <div className="text-lg font-semibold tabular-nums">
              {stats.masteredPercent}%
            </div>
            <div className="text-[11px] text-muted-foreground tabular-nums">
              {stats.matureCount} of {stats.totalCards - stats.suspendedCount} active
            </div>
          </div>
        </section>

        {/* Decks by Document */}
        {stats.decks.length > 0 && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Decks
              </h2>
              <span className="text-xs text-muted-foreground tabular-nums">
                {stats.decks.length}{' '}
                {stats.decks.length === 1 ? 'document' : 'documents'}
              </span>
            </div>

            <div className="rounded-xl border divide-y bg-card/30 overflow-hidden">
              {stats.decks.map((deck) => {
                const hasDue = deck.dueCount > 0
                return (
                  <button
                    key={deck.remId}
                    type="button"
                    onClick={() => onStartStudy(deck.remId, !hasDue)}
                    className="w-full flex items-center justify-between gap-4 px-4 py-3 text-left hover:bg-accent/50 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FileText className="size-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">
                          {deck.title}
                        </div>
                        <div className="text-[11px] text-muted-foreground tabular-nums">
                          {deck.totalCards}{' '}
                          {deck.totalCards === 1 ? 'card' : 'cards'}
                          {deck.matureCount > 0
                            ? ` · ${deck.matureCount} mature`
                            : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      {hasDue ? (
                        <span className="rounded-full bg-primary/12 text-foreground px-2.5 py-0.5 text-xs font-medium tabular-nums">
                          {deck.dueCount} due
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
              })}
            </div>
          </section>
        )}

        {/* Activity & Card States */}
        {(stats.totalCards > 0 || reviewLogs.length > 0) && (
          <section className="grid sm:grid-cols-2 gap-4">
            <div className="rounded-xl border bg-card/30 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-muted-foreground">
                  Last 14 Days
                </span>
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
                    className="h-full bg-emerald-500/80"
                    style={{
                      width: `${(stats.matureCount / unsuspendedTotal) * 100}%`,
                    }}
                  />
                )}
                {stats.learningCount > 0 && (
                  <div
                    className="h-full bg-amber-500/75"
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
                  <span className="size-2 rounded-full bg-emerald-500/80" />
                  Mature {stats.matureCount}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-amber-500/75" />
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
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  )
}
