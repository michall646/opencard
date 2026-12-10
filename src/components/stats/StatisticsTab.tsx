import { useMemo, useState, type ReactNode } from 'react'
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  Brain,
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock,
  Flame,
  GraduationCap,
  Layers,
  PauseCircle,
  Settings,
  Target,
  Timer,
  TrendingUp,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  XAxis,
  YAxis,
} from 'recharts'
import { ActivityHeatmap, type HeatmapDayItem } from '@/components/stats/ActivityHeatmap'
import { Button } from '@/components/ui/button'
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'
import {
  computeDetailedStats,
  type StatsTimeRange,
} from '@/lib/detailedStats'
import type { AppSettings } from '@/lib/settingsStore'
import { buildBreadcrumbs, getDisabledDeckRemIds } from '@/lib/tree'
import { cn } from '@/lib/utils'
import type {
  Card,
  Exam,
  ExamPlan,
  PomodoroLog,
  Rem,
  ReviewLog,
} from '@/types/domain'

export interface StatisticsTabProps {
  allRems: Rem[]
  allCards: Card[]
  reviewLogs: ReviewLog[]
  pomoLogs: PomodoroLog[]
  exams: Exam[]
  activeExamPlans: ExamPlan[]
  settings: AppSettings
  scopeRemId: string | null
  onScopeChange: (remId: string | null) => void
  onOpenStatsSettings: () => void
}

const RANGE_OPTIONS: Array<{ value: StatsTimeRange; label: string }> = [
  { value: '7d', label: '7D' },
  { value: '30d', label: '30D' },
  { value: '90d', label: '90D' },
  { value: 'all', label: 'All' },
]

const RETENTION_CHART_CONFIG = {
  retentionPercent: { label: 'Retention %', color: 'var(--chart-1)' },
  rollingRetentionPercent: { label: '7-pt Rolling Avg', color: 'var(--chart-2)' },
} satisfies ChartConfig

const VOLUME_CHART_CONFIG = {
  reviews: { label: 'Reviews', color: 'var(--chart-2)' },
  studyMinutes: { label: 'Minutes', color: 'var(--chart-3)' },
} satisfies ChartConfig

const RATING_CHART_CONFIG = {
  forgot: { label: 'Forgot', color: 'var(--chart-5)' },
  hard: { label: 'Hard', color: 'var(--chart-3)' },
  good: { label: 'Good', color: 'var(--chart-1)' },
  easy: { label: 'Easy', color: 'var(--chart-2)' },
} satisfies ChartConfig

const FATIGUE_CHART_CONFIG = {
  count: { label: 'Reviews', color: 'var(--chart-2)' },
  retentionPercent: { label: 'Retention %', color: 'var(--chart-1)' },
} satisfies ChartConfig

const TIME_CHART_CONFIG = {
  count: { label: 'Reviews', color: 'var(--chart-2)' },
  retentionPercent: { label: 'Retention %', color: 'var(--chart-1)' },
} satisfies ChartConfig

const SPEED_ACCURACY_CONFIG = {
  retentionPercent: { label: 'Pass %', color: 'var(--chart-1)' },
  easyPercent: { label: 'Easy %', color: 'var(--chart-2)' },
  forgotPercent: { label: 'Forgot %', color: 'var(--chart-5)' },
} satisfies ChartConfig

const SESSION_LENGTH_CONFIG = {
  sessionCount: { label: 'Sessions', color: 'var(--chart-4)' },
  avgRetentionPercent: { label: 'Avg Retention %', color: 'var(--chart-1)' },
} satisfies ChartConfig

const FORECAST_CHART_CONFIG = {
  matureDue: { label: 'Mature Due', color: 'var(--chart-1)' },
  youngDue: { label: 'Young / Learning', color: 'var(--chart-2)' },
} satisfies ChartConfig

const DIST_BAR_CONFIG = {
  count: { label: 'Cards', color: 'var(--chart-2)' },
} satisfies ChartConfig

const STATE_BAR_COLORS: Record<string, string> = {
  mature: 'var(--chart-1)',
  young: 'var(--chart-2)',
  learning: 'var(--chart-3)',
  relearning: 'var(--chart-5)',
  new: 'var(--muted-foreground)',
  suspended: 'var(--border)',
}

function formatMinutes(minutes: number): string {
  if (minutes < 1) return minutes > 0 ? '<1m' : '0m'
  if (minutes < 60) return `${Math.round(minutes)}m`
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return m > 0 ? `${h}h ${m}m` : `${h}h`
}

function formatRetentionDelta(
  value: number | null,
  target: number,
): { text: string; tone: string } {
  if (value === null) {
    return { text: 'No reviews', tone: 'text-muted-foreground' }
  }
  const diff = Math.round((value - target) * 10) / 10
  if (diff >= 0) {
    return {
      text: `+${diff}% vs ${target}% target`,
      tone: 'text-success',
    }
  }
  return {
    text: `${diff}% vs ${target}% target`,
    tone: 'text-warning',
  }
}

interface SectionShellProps {
  id: string
  title: string
  subtitle?: string
  icon: ReactNode
  open: boolean
  onToggle: () => void
  rightSlot?: ReactNode
  children: ReactNode
}

function SectionShell({
  id,
  title,
  subtitle,
  icon,
  open,
  onToggle,
  rightSlot,
  children,
}: SectionShellProps) {
  return (
    <section
      id={id}
      className="rounded-2xl border bg-card/40 overflow-hidden scroll-mt-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 px-3.5 sm:px-4 py-3 border-b border-border/60 bg-card/40">
        <button
          type="button"
          onClick={onToggle}
          className="flex items-center gap-2 text-left min-w-0 flex-1 cursor-pointer"
        >
          {open ? (
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          )}
          <span className="text-muted-foreground shrink-0">{icon}</span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold tracking-tight leading-snug">
              {title}
            </h2>
            {subtitle && (
              <p className="text-[11px] text-muted-foreground leading-snug">
                {subtitle}
              </p>
            )}
          </div>
        </button>
        {rightSlot && <div className="shrink-0">{rightSlot}</div>}
      </div>

      {open && <div className="p-3.5 sm:p-5 space-y-5">{children}</div>}
    </section>
  )
}

function EmptyChartBox({ message }: { message: string }) {
  return (
    <div className="h-[200px] flex items-center justify-center rounded-xl border border-dashed text-xs text-muted-foreground px-4 text-center">
      {message}
    </div>
  )
}

export function StatisticsTab({
  allRems,
  allCards,
  reviewLogs,
  pomoLogs,
  exams,
  activeExamPlans,
  settings,
  scopeRemId,
  onScopeChange,
  onOpenStatsSettings,
}: StatisticsTabProps) {
  const [mountNow] = useState(() => Date.now())
  const [range, setRange] = useState<StatsTimeRange>('30d')
  const [trendMode, setTrendMode] = useState<'retention' | 'volume'>('retention')
  const [fatigueMode, setFatigueMode] = useState<'minutes' | 'position'>('minutes')
  const [timeMode, setTimeMode] = useState<'blocks' | 'hourly'>('blocks')
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    summary: true,
    heatmap: true,
    retention: true,
    tendencies: true,
    distributions: true,
  })

  const scopeOptions = useMemo(() => {
    const disabledRemIds = getDisabledDeckRemIds(allRems)
    const docIdsWithCards = new Set<string>()
    const remById = new Map(allRems.map((r) => [r.id, r]))
    for (const card of allCards) {
      let cur = remById.get(card.remId)
      while (cur) {
        if (cur.type === 'document' && cur.deletedAt === null) {
          docIdsWithCards.add(cur.id)
          break
        }
        cur = cur.parentId ? remById.get(cur.parentId) : undefined
      }
    }

    const items: Array<{ id: string; label: string; kind: 'folder' | 'document' }> = []
    for (const rem of allRems) {
      if (rem.deletedAt !== null) continue
      const disabledSuffix = disabledRemIds.has(rem.id) ? ' (disabled)' : ''
      if (rem.type === 'folder') {
        const path = buildBreadcrumbs(allRems, rem.id)
          .map((r) => r.content || 'Untitled folder')
          .join(' / ')
        items.push({
          id: rem.id,
          label: `[Folder] ${path}${disabledSuffix}`,
          kind: 'folder',
        })
      } else if (rem.type === 'document' && docIdsWithCards.has(rem.id)) {
        const path = buildBreadcrumbs(allRems, rem.id)
          .map((r) => r.content || 'Untitled')
          .join(' / ')
        items.push({
          id: rem.id,
          label: `${path}${disabledSuffix}`,
          kind: 'document',
        })
      }
    }
    return items.sort((a, b) => a.label.localeCompare(b.label))
  }, [allRems, allCards])

  const stats = useMemo(
    () =>
      computeDetailedStats({
        allRems,
        allCards,
        reviewLogs,
        pomoLogs,
        exams,
        activeExamPlans,
        scheduler: settings.scheduler,
        options: {
          range,
          scopeRemId,
          dayStartHour: settings.scheduler.dayStartHour,
          idleCapSeconds: settings.stats.idleCapSeconds,
          sessionGapMinutes: settings.stats.sessionGapMinutes,
          dailyCardGoal: settings.profile.dailyCardGoal,
          dailyMinutesGoal: settings.stats.dailyMinutesGoal,
          weeklyDaysGoal: settings.stats.weeklyDaysGoal,
          targetRetentionPercent: settings.stats.targetRetentionPercent,
          now: mountNow,
        },
      }),
    [
      allRems,
      allCards,
      reviewLogs,
      pomoLogs,
      exams,
      activeExamPlans,
      settings,
      range,
      scopeRemId,
      mountNow,
    ],
  )

  const heatmapItems = useMemo<HeatmapDayItem[]>(
    () =>
      stats.heatmapDays.map((d) => ({
        dateKey: d.isoDate,
        dateLabel: d.label,
        reviews: d.reviews,
        minutes: d.studyMinutes,
        level: d.level,
        goalMet: d.goalMet,
      })),
    [stats.heatmapDays],
  )

  const ratingPieBarData = useMemo(
    () =>
      stats.retention.ratingBreakdownOverall.items.map((item) => ({
        label: item.label,
        count: item.count,
        percent: item.percent,
        fill:
          item.rating === 1
            ? 'var(--chart-5)'
            : item.rating === 2
              ? 'var(--chart-3)'
              : item.rating === 3
                ? 'var(--chart-1)'
                : 'var(--chart-2)',
      })),
    [stats.retention.ratingBreakdownOverall.items],
  )

  const hasReviewsInScope = stats.summary.totalReviews > 0
  const {
    trackingEnabled,
    trackResponseTime,
    trackSessionAnalytics,
    trackPomodoroAndExams,
    showStreaksAndGoals,
    dailyMinutesGoal,
    targetRetentionPercent,
  } = settings.stats
  const dailyCardGoal = Math.max(1, settings.profile.dailyCardGoal)

  function toggleSection(key: string) {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  return (
    <div className="space-y-5">
      {/* Privacy Paused Banner */}
      {!trackingEnabled && (
        <div className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <PauseCircle className="size-4 text-warning shrink-0 mt-0.5" />
            <div className="space-y-0.5 text-xs">
              <div className="font-medium text-foreground">
                Study statistics & activity tracking is paused
              </div>
              <p className="text-muted-foreground">
                New reviews, Pomodoro sessions, and practice quizzes are not logged.
                FSRS card scheduling and current card distributions remain up to date.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-xs shrink-0"
            onClick={onOpenStatsSettings}
          >
            <Settings className="size-3.5" />
            <span>Stats & Privacy</span>
          </Button>
        </div>
      )}

      {/* Top Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <div
            role="group"
            aria-label="Time range"
            className="inline-flex rounded-lg border bg-card/40 p-0.5 max-w-full overflow-x-auto no-scrollbar"
          >
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setRange(opt.value)}
                className={cn(
                  'px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                  range === opt.value
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Scope filter"
            value={scopeRemId ?? ''}
            onChange={(e) => onScopeChange(e.target.value || null)}
            className="h-9 sm:h-8 w-full sm:w-auto sm:max-w-[260px] rounded-lg border border-input bg-background px-2.5 text-base sm:text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">All Decks ({stats.decks.length})</option>
            {scopeOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Quick Section Jump Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5 text-[11px]">
          {[
            { id: 'stats-summary', label: 'Summary' },
            { id: 'stats-heatmap', label: 'Heatmap' },
            { id: 'stats-retention', label: 'Retention' },
            { id: 'stats-tendencies', label: 'Tendencies' },
            { id: 'stats-distributions', label: 'Forecast & FSRS' },
          ].map((sec) => (
            <a
              key={sec.id}
              href={`#${sec.id}`}
              className="rounded-full border bg-card/40 px-2.5 py-1 whitespace-nowrap shrink-0 text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors"
            >
              {sec.label}
            </a>
          ))}
        </div>
      </div>

      {/* 1. Summary, Goals, Streaks & Personal Bests */}
      <SectionShell
        id="stats-summary"
        title="Summary, Goals & Personal Bests"
        subtitle={`${stats.summary.totalReviews.toLocaleString()} reviews in selected range · ${stats.summary.lifetimeReviews.toLocaleString()} lifetime`}
        icon={<Target className="size-4" />}
        open={openSections.summary}
        onToggle={() => toggleSection('summary')}
      >
        {showStreaksAndGoals && (
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="rounded-xl border bg-background/60 p-3.5 space-y-2 min-w-0">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground font-medium truncate">
                  Today&apos;s Cards
                </span>
                <span className="tabular-nums font-semibold shrink-0">
                  {stats.summary.todayCards} / {dailyCardGoal}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full rounded-full bg-success transition-all"
                  style={{
                    width: `${Math.min(100, Math.round((stats.summary.todayCards / dailyCardGoal) * 100))}%`,
                  }}
                />
              </div>
              <div className="text-[11px] text-muted-foreground tabular-nums">
                {formatMinutes(stats.summary.todayMinutes)} / {dailyMinutesGoal}m today
              </div>
            </div>

            <div className="rounded-xl border bg-background/60 p-3.5 space-y-2 min-w-0">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground font-medium truncate">
                  Weekly Consistency
                </span>
                <span className="tabular-nums font-semibold shrink-0">
                  {stats.summary.weeklyGoalProgress.daysStudiedThisWeek} /{' '}
                  {stats.summary.weeklyGoalProgress.weeklyDaysGoal} days
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{
                    width: `${Math.min(100, stats.summary.weeklyGoalProgress.percent)}%`,
                  }}
                />
              </div>
              <div className="text-[11px] text-muted-foreground tabular-nums">
                {stats.summary.activeDaysCount} active{' '}
                {stats.summary.activeDaysCount === 1 ? 'day' : 'days'} in range
              </div>
            </div>

            <div className="rounded-xl border bg-background/60 p-3.5 flex items-center justify-between gap-2 min-w-0">
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs text-muted-foreground font-medium">
                  Current Streak
                </div>
                <div className="text-xl font-semibold tabular-nums flex items-center gap-1.5">
                  <Flame
                    className={cn(
                      'size-4 shrink-0',
                      stats.summary.currentStreakDays > 0
                        ? 'text-warning'
                        : 'text-muted-foreground/50',
                    )}
                  />
                  <span>{stats.summary.currentStreakDays}d</span>
                </div>
                <div className="text-[11px] text-muted-foreground tabular-nums">
                  Best streak: {stats.summary.longestStreakDays}d
                </div>
              </div>
              <Award className="size-7 text-muted-foreground/30 shrink-0" />
            </div>
          </div>
        )}

        {/* Core KPI Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border bg-background/50 p-3.5 space-y-0.5 min-w-0">
            <div className="text-[11px] text-muted-foreground">Total Reviews</div>
            <div className="text-lg font-semibold tabular-nums">
              {stats.summary.totalReviews.toLocaleString()}
            </div>
            <div className="text-[11px] text-muted-foreground tabular-nums truncate">
              {stats.summary.uniqueCardsStudied.toLocaleString()} unique cards
            </div>
          </div>

          <div className="rounded-xl border bg-background/50 p-3.5 space-y-0.5 min-w-0">
            <div className="text-[11px] text-muted-foreground flex items-center gap-1">
              <Clock className="size-3 shrink-0" />
              <span className="truncate">Study Time</span>
            </div>
            <div className="text-lg font-semibold tabular-nums">
              {formatMinutes(stats.summary.totalStudyMinutes)}
            </div>
            <div className="text-[11px] text-muted-foreground tabular-nums truncate">
              {trackResponseTime
                ? `Avg ${stats.summary.avgReviewSeconds.toFixed(1)}s · Med ${stats.summary.medianReviewSeconds.toFixed(1)}s`
                : `Lifetime ${formatMinutes(stats.summary.lifetimeStudyMinutes)}`}
            </div>
          </div>

          <div className="rounded-xl border bg-background/50 p-3.5 space-y-0.5 min-w-0">
            <div className="text-[11px] text-muted-foreground truncate">
              Study Sessions
            </div>
            <div className="text-lg font-semibold tabular-nums">
              {trackSessionAnalytics ? stats.summary.totalSessions : '—'}
            </div>
            <div className="text-[11px] text-muted-foreground tabular-nums truncate">
              {trackSessionAnalytics
                ? `Avg ${stats.summary.avgSessionMinutes.toFixed(1)}m · ${stats.summary.avgCardsPerSession.toFixed(1)} cards`
                : 'Session analytics hidden'}
            </div>
          </div>

          <div className="rounded-xl border bg-background/50 p-3.5 space-y-0.5 min-w-0">
            <div className="text-[11px] text-muted-foreground truncate">
              Personal Best
            </div>
            <div className="text-lg font-semibold tabular-nums">
              {stats.summary.personalBests.bestDayReviews.count} cards
            </div>
            <div className="text-[11px] text-muted-foreground truncate tabular-nums">
              {stats.summary.personalBests.bestDayReviews.count > 0
                ? `${stats.summary.personalBests.bestDayReviews.dateLabel} · Best ${formatMinutes(stats.summary.personalBests.bestDayMinutes.minutes)}`
                : 'No study days yet'}
            </div>
          </div>
        </div>

        {/* Pomodoro & Exam Row */}
        {trackPomodoroAndExams && (
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="rounded-xl border bg-background/50 p-3.5 flex items-center justify-between min-w-0">
              <div className="space-y-0.5 min-w-0">
                <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                  <Timer className="size-3 shrink-0" />
                  <span className="truncate">Pomodoro Focus</span>
                </div>
                <div className="text-base font-semibold tabular-nums">
                  {stats.summary.totalPomodoroSessions} sessions ·{' '}
                  {formatMinutes(stats.summary.totalPomodoroMinutes)}
                </div>
              </div>
            </div>

            <div className="rounded-xl border bg-background/50 p-3.5 flex items-center justify-between min-w-0">
              <div className="space-y-0.5 min-w-0">
                <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                  <GraduationCap className="size-3 shrink-0" />
                  <span className="truncate">Practice Exams</span>
                </div>
                <div className="text-base font-semibold tabular-nums">
                  {stats.summary.totalExamsCompleted} completed
                  {stats.summary.avgExamScore !== null
                    ? ` · ${Math.round(stats.summary.avgExamScore)}% avg`
                    : ''}
                </div>
              </div>
            </div>

            {trackSessionAnalytics && (
              <div className="rounded-xl border bg-background/50 p-3.5 flex items-center justify-between min-w-0">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-[11px] text-muted-foreground">
                    Longest Session
                  </div>
                  <div className="text-base font-semibold tabular-nums">
                    {formatMinutes(stats.summary.longestSessionMinutes)} ·{' '}
                    {stats.summary.longestSessionCards} cards
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </SectionShell>

      {/* 2. 365-Day Activity Heatmap */}
      <SectionShell
        id="stats-heatmap"
        title="Study Activity Heatmap"
        subtitle="Daily review volume & goal completion over the past 365 days"
        icon={<Calendar className="size-4" />}
        open={openSections.heatmap}
        onToggle={() => toggleSection('heatmap')}
      >
        <ActivityHeatmap
          days={heatmapItems}
          dailyCardGoal={dailyCardGoal}
          dailyMinutesGoal={dailyMinutesGoal}
        />
      </SectionShell>

      {/* 3. Retention & Memory Analytics */}
      <SectionShell
        id="stats-retention"
        title="Retention & Memory"
        subtitle={`Pass rate vs ${targetRetentionPercent}% FSRS target · ${stats.retention.trendGranularity} trends`}
        icon={<Brain className="size-4" />}
        open={openSections.retention}
        onToggle={() => toggleSection('retention')}
      >
        {/* Retention Comparison Row */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {[
            {
              label: 'Overall Retention',
              value: stats.retention.overallRetentionPercent,
            },
            {
              label: 'True Retention (Review)',
              value: stats.retention.trueRetentionPercent,
            },
            {
              label: 'Mature Cards',
              value: stats.retention.matureRetentionPercent,
            },
            {
              label: 'Young Cards',
              value: stats.retention.youngRetentionPercent,
            },
            {
              label: 'Learning Cards',
              value: stats.retention.learningRetentionPercent,
            },
          ].map((metric) => {
            const delta = formatRetentionDelta(metric.value, targetRetentionPercent)
            return (
              <div
                key={metric.label}
                className="rounded-xl border bg-background/50 p-3 space-y-0.5 min-w-0"
              >
                <div className="text-[11px] text-muted-foreground truncate">
                  {metric.label}
                </div>
                <div className="text-lg font-semibold tabular-nums">
                  {metric.value !== null ? `${metric.value.toFixed(1)}%` : '—'}
                </div>
                <div className={cn('text-[10px] tabular-nums truncate', delta.tone)}>
                  {delta.text}
                </div>
              </div>
            )
          })}
        </div>

        {/* Longitudinal Trends Chart */}
        <div className="space-y-2.5 min-w-0">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-xs font-semibold flex items-center gap-1.5">
                <TrendingUp className="size-3.5 text-muted-foreground" />
                <span>
                  Longitudinal{' '}
                  {trendMode === 'retention' ? 'Retention' : 'Study Volume'} (
                  {stats.retention.trendGranularity})
                </span>
              </h3>
            </div>
            <div className="inline-flex rounded-md border bg-background p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setTrendMode('retention')}
                className={cn(
                  'px-2 py-1 sm:py-0.5 rounded cursor-pointer',
                  trendMode === 'retention'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Retention %
              </button>
              <button
                type="button"
                onClick={() => setTrendMode('volume')}
                className={cn(
                  'px-2 py-1 sm:py-0.5 rounded cursor-pointer',
                  trendMode === 'volume'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Volume & Time
              </button>
            </div>
          </div>

          {!hasReviewsInScope || stats.retention.longitudinalTrends.length === 0 ? (
            <EmptyChartBox message="Complete reviews in this time range to see retention and volume trends." />
          ) : trendMode === 'retention' ? (
            <ChartContainer
              config={RETENTION_CHART_CONFIG}
              className="h-[230px] w-full aspect-auto min-w-0"
            >
              <ComposedChart
                data={stats.retention.longitudinalTrends}
                margin={{ top: 8, right: 8, left: -10, bottom: 0 }}
              >
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis
                  dataKey="dateLabel"
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                />
                <YAxis
                  domain={[0, 100]}
                  width={40}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `${v}%`}
                />
                <ReferenceLine
                  y={targetRetentionPercent}
                  stroke="var(--chart-3)"
                  strokeDasharray="4 4"
                />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Line
                  type="monotone"
                  dataKey="retentionPercent"
                  stroke="var(--color-retentionPercent)"
                  strokeWidth={2}
                  dot={{ r: 2.5 }}
                  connectNulls
                />
                <Line
                  type="monotone"
                  dataKey="rollingRetentionPercent"
                  stroke="var(--color-rollingRetentionPercent)"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  dot={false}
                  connectNulls
                />
              </ComposedChart>
            </ChartContainer>
          ) : (
            <ChartContainer
              config={VOLUME_CHART_CONFIG}
              className="h-[230px] w-full aspect-auto min-w-0"
            >
              <ComposedChart
                data={stats.retention.longitudinalTrends}
                margin={{ top: 8, right: 4, left: -10, bottom: 0 }}
              >
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis
                  dataKey="dateLabel"
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                />
                <YAxis yAxisId="left" width={36} tickLine={false} axisLine={false} />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  width={36}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `${v}m`}
                />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Bar
                  yAxisId="left"
                  dataKey="reviews"
                  fill="var(--color-reviews)"
                  radius={[4, 4, 0, 0]}
                />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="studyMinutes"
                  stroke="var(--color-studyMinutes)"
                  strokeWidth={2}
                  dot={false}
                />
              </ComposedChart>
            </ChartContainer>
          )}
        </div>

        {/* Rating Breakdown Overall + By Card State */}
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="rounded-xl border bg-background/50 p-3.5 space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <span className="font-semibold">Rating Distribution</span>
              <span className="text-muted-foreground tabular-nums">
                {stats.retention.ratingBreakdownOverall.total} ratings
              </span>
            </div>
            {stats.retention.ratingBreakdownOverall.total === 0 ? (
              <EmptyChartBox message="No review ratings recorded yet." />
            ) : (
              <ChartContainer
                config={RATING_CHART_CONFIG}
                className="h-[190px] w-full aspect-auto min-w-0"
              >
                <BarChart
                  data={ratingPieBarData}
                  margin={{ top: 8, right: 8, left: -14, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} />
                  <YAxis width={36} tickLine={false} axisLine={false} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar dataKey="count" name="Reviews" radius={[4, 4, 0, 0]}>
                    {ratingPieBarData.map((entry) => (
                      <Cell key={entry.label} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ChartContainer>
            )}
          </div>

          <div className="rounded-xl border bg-background/50 p-3.5 space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <span className="font-semibold">Ratings by Card State (%)</span>
              <span className="text-muted-foreground">Forgot / Hard / Good / Easy</span>
            </div>
            {stats.retention.ratingBreakdownOverall.total === 0 ? (
              <EmptyChartBox message="No state rating breakdown yet." />
            ) : (
              <ChartContainer
                config={RATING_CHART_CONFIG}
                className="h-[190px] w-full aspect-auto min-w-0"
              >
                <BarChart
                  data={stats.retention.ratingBreakdownByState}
                  layout="vertical"
                  margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid horizontal={false} strokeDasharray="3 3" />
                  <XAxis
                    type="number"
                    domain={[0, 100]}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `${v}%`}
                  />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={64}
                    tickLine={false}
                    axisLine={false}
                  />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <ChartLegend
                    itemSorter={null}
                    content={<ChartLegendContent nameKey="value" />}
                  />
                  <Bar
                    dataKey="forgotPercent"
                    name="forgot"
                    stackId="r"
                    fill="var(--color-forgot)"
                  />
                  <Bar
                    dataKey="hardPercent"
                    name="hard"
                    stackId="r"
                    fill="var(--color-hard)"
                  />
                  <Bar
                    dataKey="goodPercent"
                    name="good"
                    stackId="r"
                    fill="var(--color-good)"
                  />
                  <Bar
                    dataKey="easyPercent"
                    name="easy"
                    stackId="r"
                    fill="var(--color-easy)"
                    radius={[0, 4, 4, 0]}
                  />
                </BarChart>
              </ChartContainer>
            )}
          </div>
        </div>

        {/* Global Hardest Cards */}
        {stats.globalHardestCards.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold flex items-center gap-1.5">
              <AlertTriangle className="size-3.5 text-warning" />
              <span>Hardest Cards in Scope (Top {stats.globalHardestCards.length})</span>
            </h3>
            <div className="rounded-xl border divide-y bg-background/50 overflow-hidden">
              {stats.globalHardestCards.map((card) => (
                <div
                  key={card.cardId}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium truncate">
                      {card.prompt || 'Untitled card'}
                    </div>
                    <div className="text-[11px] text-muted-foreground truncate">
                      {card.deckTitle}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 text-[11px] text-muted-foreground tabular-nums">
                    <span className="text-destructive font-medium">
                      {card.lapses} {card.lapses === 1 ? 'lapse' : 'lapses'}
                    </span>
                    <span>{card.reps} reps</span>
                    <span>D {card.difficulty.toFixed(1)}</span>
                    <span>S {card.stability.toFixed(1)}d</span>
                    {card.retentionPercent !== null && (
                      <span>{Math.round(card.retentionPercent)}% pass</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </SectionShell>

      {/* 4. User Tendencies & Fatigue */}
      <SectionShell
        id="stats-tendencies"
        title="User Tendencies & Fatigue"
        subtitle="Session fatigue, speed vs accuracy, time-of-day, and weekday patterns"
        icon={<Activity className="size-4" />}
        open={openSections.tendencies}
        onToggle={() => toggleSection('tendencies')}
      >
        {!trackSessionAnalytics ? (
          <div className="rounded-xl border border-dashed p-5 text-center space-y-2">
            <p className="text-xs text-muted-foreground">
              Session & fatigue analytics are hidden by your Stats & Privacy settings.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={onOpenStatsSettings}
            >
              Manage in Stats & Privacy
            </Button>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Session Fatigue + Time of Day */}
            <div className="grid lg:grid-cols-2 gap-4">
              <div className="rounded-xl border bg-background/50 p-3.5 space-y-2.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Session Fatigue Curve</span>
                  <div className="inline-flex rounded-md border bg-background p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setFatigueMode('minutes')}
                      className={cn(
                        'px-2 py-1 sm:py-0.5 rounded cursor-pointer',
                        fatigueMode === 'minutes'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Minutes
                    </button>
                    <button
                      type="button"
                      onClick={() => setFatigueMode('position')}
                      className={cn(
                        'px-2 py-1 sm:py-0.5 rounded cursor-pointer',
                        fatigueMode === 'position'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Card Position
                    </button>
                  </div>
                </div>

                {!hasReviewsInScope ? (
                  <EmptyChartBox message="Study a few sessions to reveal session fatigue curves." />
                ) : (
                  <ChartContainer
                    config={FATIGUE_CHART_CONFIG}
                    className="h-[200px] w-full aspect-auto min-w-0"
                  >
                    <ComposedChart
                      data={
                        fatigueMode === 'minutes'
                          ? stats.tendencies.sessionFatigueByMinutes
                          : stats.tendencies.sessionFatigueByPosition
                      }
                      margin={{ top: 8, right: 4, left: -12, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} />
                      <YAxis yAxisId="left" width={36} tickLine={false} axisLine={false} />
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        width={38}
                        domain={[0, 100]}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v) => `${v}%`}
                      />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <ChartLegend content={<ChartLegendContent />} />
                      <Bar
                        yAxisId="left"
                        dataKey="count"
                        fill="var(--color-count)"
                        radius={[4, 4, 0, 0]}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="retentionPercent"
                        stroke="var(--color-retentionPercent)"
                        strokeWidth={2}
                        dot={{ r: 2.5 }}
                        connectNulls
                      />
                    </ComposedChart>
                  </ChartContainer>
                )}
              </div>

              <div className="rounded-xl border bg-background/50 p-3.5 space-y-2.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Time of Day Performance</span>
                  <div className="inline-flex rounded-md border bg-background p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setTimeMode('blocks')}
                      className={cn(
                        'px-2 py-1 sm:py-0.5 rounded cursor-pointer',
                        timeMode === 'blocks'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Blocks
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimeMode('hourly')}
                      className={cn(
                        'px-2 py-1 sm:py-0.5 rounded cursor-pointer',
                        timeMode === 'hourly'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      24h Hourly
                    </button>
                  </div>
                </div>

                {!hasReviewsInScope ? (
                  <EmptyChartBox message="Complete reviews to see your best study hours." />
                ) : (
                  <ChartContainer
                    config={TIME_CHART_CONFIG}
                    className="h-[200px] w-full aspect-auto min-w-0"
                  >
                    <ComposedChart
                      data={(timeMode === 'blocks'
                        ? stats.tendencies.timeOfDayBlocks
                        : stats.tendencies.hourlyTendencies
                      ).map((item) => ({
                        label: item.label,
                        count: item.count,
                        retentionPercent: item.retentionPercent,
                      }))}
                      margin={{ top: 8, right: 4, left: -12, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <XAxis
                        dataKey="label"
                        tickLine={false}
                        axisLine={false}
                        interval={timeMode === 'hourly' ? 3 : 0}
                      />
                      <YAxis yAxisId="left" width={36} tickLine={false} axisLine={false} />
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        width={38}
                        domain={[0, 100]}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v) => `${v}%`}
                      />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <ChartLegend content={<ChartLegendContent />} />
                      <Bar
                        yAxisId="left"
                        dataKey="count"
                        fill="var(--color-count)"
                        radius={[4, 4, 0, 0]}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="retentionPercent"
                        stroke="var(--color-retentionPercent)"
                        strokeWidth={2}
                        dot={{ r: 2 }}
                        connectNulls
                      />
                    </ComposedChart>
                  </ChartContainer>
                )}
              </div>
            </div>

            {/* Weekday + Speed vs Accuracy + Session Length */}
            <div className="grid lg:grid-cols-3 gap-4">
              <div className="rounded-xl border bg-background/50 p-3.5 space-y-2.5 min-w-0">
                <span className="text-xs font-semibold block">
                  Day of Week Tendencies
                </span>
                {!hasReviewsInScope ? (
                  <EmptyChartBox message="No weekday data yet." />
                ) : (
                  <ChartContainer
                    config={TIME_CHART_CONFIG}
                    className="h-[190px] w-full aspect-auto min-w-0"
                  >
                    <ComposedChart
                      data={stats.tendencies.weekdayTendencies}
                      margin={{ top: 8, right: 4, left: -14, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <XAxis dataKey="shortLabel" tickLine={false} axisLine={false} />
                      <YAxis yAxisId="left" width={36} tickLine={false} axisLine={false} />
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        domain={[0, 100]}
                        tickLine={false}
                        axisLine={false}
                        hide
                      />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Bar
                        yAxisId="left"
                        dataKey="count"
                        fill="var(--color-count)"
                        radius={[4, 4, 0, 0]}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="retentionPercent"
                        stroke="var(--color-retentionPercent)"
                        strokeWidth={2}
                        dot={{ r: 2 }}
                        connectNulls
                      />
                    </ComposedChart>
                  </ChartContainer>
                )}
              </div>

              <div className="rounded-xl border bg-background/50 p-3.5 space-y-2.5 min-w-0">
                <span className="text-xs font-semibold block">
                  Speed vs Accuracy
                </span>
                {!trackResponseTime ? (
                  <EmptyChartBox message="Response time tracking is disabled in Stats & Privacy." />
                ) : !hasReviewsInScope ? (
                  <EmptyChartBox message="No response speed data yet." />
                ) : (
                  <ChartContainer
                    config={SPEED_ACCURACY_CONFIG}
                    className="h-[190px] w-full aspect-auto min-w-0"
                  >
                    <BarChart
                      data={stats.tendencies.speedVsAccuracy}
                      margin={{ top: 8, right: 4, left: -12, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} />
                      <YAxis
                        domain={[0, 100]}
                        width={40}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v) => `${v}%`}
                      />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <ChartLegend content={<ChartLegendContent />} />
                      <Bar
                        dataKey="retentionPercent"
                        fill="var(--color-retentionPercent)"
                        radius={[3, 3, 0, 0]}
                      />
                      <Bar
                        dataKey="forgotPercent"
                        fill="var(--color-forgotPercent)"
                        radius={[3, 3, 0, 0]}
                      />
                    </BarChart>
                  </ChartContainer>
                )}
              </div>

              <div className="rounded-xl border bg-background/50 p-3.5 space-y-2.5 min-w-0">
                <span className="text-xs font-semibold block">
                  Session Length Distribution
                </span>
                {stats.summary.totalSessions === 0 ? (
                  <EmptyChartBox message="No study sessions recorded yet." />
                ) : (
                  <ChartContainer
                    config={SESSION_LENGTH_CONFIG}
                    className="h-[190px] w-full aspect-auto min-w-0"
                  >
                    <ComposedChart
                      data={stats.tendencies.sessionLengthDistribution}
                      margin={{ top: 8, right: 4, left: -14, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} />
                      <YAxis yAxisId="left" width={36} tickLine={false} axisLine={false} />
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        domain={[0, 100]}
                        tickLine={false}
                        axisLine={false}
                        hide
                      />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <ChartLegend content={<ChartLegendContent />} />
                      <Bar
                        yAxisId="left"
                        dataKey="sessionCount"
                        fill="var(--color-sessionCount)"
                        radius={[4, 4, 0, 0]}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="avgRetentionPercent"
                        stroke="var(--color-avgRetentionPercent)"
                        strokeWidth={2}
                        dot={{ r: 2 }}
                        connectNulls
                      />
                    </ComposedChart>
                  </ChartContainer>
                )}
              </div>
            </div>
          </div>
        )}
      </SectionShell>

      {/* 5. Card & FSRS Distributions + 30-Day Future Due Forecast */}
      <SectionShell
        id="stats-distributions"
        title="Card & FSRS Distributions + 30-Day Forecast"
        subtitle="Current FSRS memory states, workload forecast, intervals, stability & difficulty"
        icon={<Layers className="size-4" />}
        open={openSections.distributions}
        onToggle={() => toggleSection('distributions')}
      >
        {/* 30-Day Forecast */}
        <div className="space-y-2.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold flex items-center gap-1.5">
              <BarChart3 className="size-3.5 text-muted-foreground" />
              <span>30-Day Future Due Forecast</span>
            </span>
            <span className="text-muted-foreground tabular-nums">
              {stats.distributions.futureDueForecast.reduce(
                (acc, p) => acc + p.totalDue,
                0,
              )}{' '}
              scheduled reviews
            </span>
          </div>

          {allCards.length === 0 ? (
            <EmptyChartBox message="Create flashcards to forecast your upcoming 30-day review workload." />
          ) : (
            <ChartContainer
              config={FORECAST_CHART_CONFIG}
              className="h-[220px] w-full aspect-auto min-w-0"
            >
              <BarChart
                data={stats.distributions.futureDueForecast}
                margin={{ top: 8, right: 4, left: -12, bottom: 0 }}
              >
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  minTickGap={20}
                />
                <YAxis width={36} tickLine={false} axisLine={false} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Bar
                  dataKey="matureDue"
                  stackId="due"
                  fill="var(--color-matureDue)"
                />
                <Bar
                  dataKey="youngDue"
                  stackId="due"
                  fill="var(--color-youngDue)"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ChartContainer>
          )}
        </div>

        {/* Card States + Type & Direction */}
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="rounded-xl border bg-background/50 p-3.5 space-y-2.5 min-w-0">
            <span className="text-xs font-semibold block">Card States</span>
            {allCards.length === 0 ? (
              <EmptyChartBox message="No cards in scope." />
            ) : (
              <ChartContainer
                config={DIST_BAR_CONFIG}
                className="h-[190px] w-full aspect-auto min-w-0"
              >
                <BarChart
                  data={stats.distributions.stateDistribution}
                  margin={{ top: 8, right: 4, left: -14, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} />
                  <YAxis width={36} tickLine={false} axisLine={false} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar dataKey="count" name="Reviews" radius={[4, 4, 0, 0]}>
                    {stats.distributions.stateDistribution.map((item) => (
                      <Cell
                        key={item.state}
                        fill={STATE_BAR_COLORS[item.state] ?? 'var(--chart-2)'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ChartContainer>
            )}
          </div>

          <div className="rounded-xl border bg-background/50 p-3.5 space-y-3 min-w-0">
            <span className="text-xs font-semibold block">
              Card Types & Directions
            </span>
            {allCards.length === 0 ? (
              <EmptyChartBox message="No cards in scope." />
            ) : (
              <div className="space-y-4 pt-1">
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-muted-foreground">
                    By Type
                  </div>
                  <div className="space-y-1.5">
                    {stats.distributions.cardTypeDistribution.map((item) => (
                      <div key={item.type} className="space-y-1 text-xs">
                        <div className="flex justify-between gap-2 tabular-nums">
                          <span className="truncate">{item.label}</span>
                          <span className="text-muted-foreground shrink-0">
                            {item.count} ({item.percent}%)
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[var(--chart-2)]"
                            style={{ width: `${item.percent}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-muted-foreground">
                    By Direction
                  </div>
                  <div className="space-y-1.5">
                    {stats.distributions.directionDistribution.map((item) => (
                      <div key={item.direction} className="space-y-1 text-xs">
                        <div className="flex justify-between gap-2 tabular-nums">
                          <span className="truncate">{item.label}</span>
                          <span className="text-muted-foreground shrink-0">
                            {item.count} ({item.percent}%)
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[var(--chart-1)]"
                            style={{ width: `${item.percent}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Interval, Stability, Difficulty */}
        <div className="grid lg:grid-cols-3 gap-4">
          {[
            {
              title: 'Interval Distribution',
              data: stats.distributions.intervalDistribution,
              color: 'var(--chart-1)',
            },
            {
              title: 'FSRS Stability (days)',
              data: stats.distributions.stabilityDistribution,
              color: 'var(--chart-2)',
            },
            {
              title: 'FSRS Difficulty (1–10)',
              data: stats.distributions.difficultyDistribution,
              color: 'var(--chart-3)',
            },
          ].map((dist) => (
            <div
              key={dist.title}
              className="rounded-xl border bg-background/50 p-3.5 space-y-2.5 min-w-0"
            >
              <span className="text-xs font-semibold block">{dist.title}</span>
              {allCards.length === 0 ? (
                <EmptyChartBox message="No cards in scope." />
              ) : (
                <ChartContainer
                  config={DIST_BAR_CONFIG}
                  className="h-[180px] w-full aspect-auto min-w-0"
                >
                  <BarChart
                    data={dist.data}
                    margin={{ top: 8, right: 4, left: -14, bottom: 0 }}
                  >
                    <CartesianGrid vertical={false} strokeDasharray="3 3" />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} />
                    <YAxis width={36} tickLine={false} axisLine={false} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Bar dataKey="count" fill={dist.color} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ChartContainer>
              )}
            </div>
          ))}
        </div>
      </SectionShell>
    </div>
  )
}
