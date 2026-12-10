import {
  getLogicalDayStartMs,
  getScopeQueueStatus,
  type QueueDeferralReason,
} from '@/db/cardRepository'
import { DEFAULT_SETTINGS, type SchedulerSettings } from '@/lib/settingsStore'
import {
  buildBreadcrumbs,
  collectSubtreeIds,
  getDeckDisabledState,
  getDisabledDeckRemIds,
  todayIsoDate,
} from '@/lib/tree'
import type {
  Card,
  CardDirection,
  CardType,
  Exam,
  ExamPlan,
  FsrsCardState,
  PomodoroLog,
  Rem,
  RemColor,
  ReviewLog,
} from '@/types/domain'

const DAY_MS = 86_400_000

export type StatsTimeRange = '7d' | '30d' | '90d' | 'all'

export interface StatsQueryOptions {
  range: StatsTimeRange
  scopeRemId: string | null
  dayStartHour: number
  idleCapSeconds: number
  sessionGapMinutes: number
  dailyCardGoal: number
  dailyMinutesGoal: number
  weeklyDaysGoal: number
  targetRetentionPercent: number
  now?: number
}

export const DEFAULT_STATS_QUERY_OPTIONS: Omit<StatsQueryOptions, 'now'> = {
  range: '30d',
  scopeRemId: null,
  dayStartHour: 4,
  idleCapSeconds: 90,
  sessionGapMinutes: 15,
  dailyCardGoal: 30,
  dailyMinutesGoal: 20,
  weeklyDaysGoal: 5,
  targetRetentionPercent: 90,
}

export interface DetailedStatsInput {
  allRems: Rem[]
  allCards: Card[]
  reviewLogs: ReviewLog[]
  pomoLogs?: PomodoroLog[]
  exams?: Exam[]
  activeExamPlans?: ExamPlan[]
  scheduler?: Partial<SchedulerSettings>
  buriedCardIds?: Set<string>
  options?: Partial<StatsQueryOptions>
}

export interface PersonalBestReviews {
  dateLabel: string
  isoDate: string
  count: number
}

export interface PersonalBestMinutes {
  dateLabel: string
  isoDate: string
  minutes: number
}

export interface WeeklyGoalProgress {
  daysStudiedThisWeek: number
  weeklyDaysGoal: number
  percent: number
}

export interface StatsSummary {
  totalReviews: number
  uniqueCardsStudied: number
  totalStudyMs: number
  rawTotalStudyMs: number
  totalStudyMinutes: number
  avgReviewSeconds: number
  medianReviewSeconds: number
  totalSessions: number
  avgSessionMinutes: number
  avgCardsPerSession: number
  longestSessionMinutes: number
  longestSessionCards: number
  totalPomodoroSessions: number
  totalPomodoroMinutes: number
  totalExamsCompleted: number
  avgExamScore: number | null
  currentStreakDays: number
  longestStreakDays: number
  activeDaysCount: number
  weeklyGoalProgress: WeeklyGoalProgress
  todayCards: number
  todayMinutes: number
  lifetimeReviews: number
  lifetimeStudyMinutes: number
  personalBests: {
    bestDayReviews: PersonalBestReviews
    bestDayMinutes: PersonalBestMinutes
  }
}

export interface HardestCardStat {
  cardId: string
  remId: string
  deckRemId: string | null
  deckTitle: string
  prompt: string
  lapses: number
  reps: number
  difficulty: number
  stability: number
  retentionPercent: number | null
}

export interface DeckKnowledgeStat {
  remId: string
  title: string
  folderPath: string[]
  folderRemId: string | null
  folderSelfDisabled: boolean
  folderInheritedDisabledFromTitle: string | null
  icon?: string | null
  iconColor?: RemColor | null
  folderColor?: RemColor | null
  totalCards: number
  activeCards: number
  newCount: number
  learningCount: number
  youngCount: number
  matureCount: number
  suspendedCount: number
  dueCount: number
  deferredByExamCount: number
  deferredByDailyLimitCount: number
  deferralReason: QueueDeferralReason
  isDisabled: boolean
  selfDisabled: boolean
  disabledByFolderId: string | null
  disabledByFolderTitle: string | null
  masteryPercent: number
  avgRetrievabilityPercent: number
  knowledgeScorePercent: number
  retentionPercent: number | null
  avgStabilityDays: number
  avgDifficulty: number
  totalTimeMinutes: number
  avgResponseSeconds: number
  hardestCards: HardestCardStat[]
}

export interface RatingBreakdownItem {
  rating: 1 | 2 | 3 | 4
  label: 'Forgot' | 'Hard' | 'Good' | 'Easy'
  count: number
  percent: number
}

export interface RatingBreakdownOverall {
  total: number
  forgot: RatingBreakdownItem
  hard: RatingBreakdownItem
  good: RatingBreakdownItem
  easy: RatingBreakdownItem
  items: RatingBreakdownItem[]
}

export interface StateRatingBreakdown {
  state: FsrsCardState
  label: string
  total: number
  forgot: number
  hard: number
  good: number
  easy: number
  forgotPercent: number
  hardPercent: number
  goodPercent: number
  easyPercent: number
  retentionPercent: number | null
}

export interface LongitudinalTrendPoint {
  bucketStartMs: number
  dateLabel: string
  reviews: number
  passCount: number
  retentionPercent: number | null
  rollingRetentionPercent: number | null
  avgResponseSeconds: number
  studyMinutes: number
  cumulativeUniqueCards: number
}

export interface RetentionAnalytics {
  overallRetentionPercent: number | null
  matureRetentionPercent: number | null
  youngRetentionPercent: number | null
  learningRetentionPercent: number | null
  trueRetentionPercent: number | null
  ratingBreakdownOverall: RatingBreakdownOverall
  ratingBreakdownByState: StateRatingBreakdown[]
  longitudinalTrends: LongitudinalTrendPoint[]
  trendGranularity: 'daily' | 'weekly'
}

export interface TendencyBin {
  label: string
  count: number
  passCount: number
  retentionPercent: number | null
  avgResponseSeconds: number
}

export interface TimeOfDayBlock {
  key: 'morning' | 'afternoon' | 'evening' | 'night'
  label: string
  hourRange: string
  count: number
  passCount: number
  retentionPercent: number | null
  avgResponseSeconds: number
}

export interface HourlyTendencyPoint {
  hour: number
  label: string
  count: number
  passCount: number
  retentionPercent: number | null
  avgResponseSeconds: number
}

export interface WeekdayTendencyPoint {
  weekdayIndex: number
  label: string
  shortLabel: string
  count: number
  passCount: number
  retentionPercent: number | null
  avgResponseSeconds: number
  studyMinutes: number
}

export interface SpeedAccuracyBin {
  label: string
  count: number
  retentionPercent: number | null
  easyPercent: number
  forgotPercent: number
}

export interface SessionLengthBin {
  label: string
  sessionCount: number
  avgRetentionPercent: number | null
}

export interface BehavioralTendencies {
  sessionFatigueByMinutes: TendencyBin[]
  sessionFatigueByPosition: TendencyBin[]
  timeOfDayBlocks: TimeOfDayBlock[]
  hourlyTendencies: HourlyTendencyPoint[]
  weekdayTendencies: WeekdayTendencyPoint[]
  speedVsAccuracy: SpeedAccuracyBin[]
  sessionLengthDistribution: SessionLengthBin[]
}

export interface HeatmapDay {
  dayStartMs: number
  isoDate: string
  label: string
  reviews: number
  studyMinutes: number
  goalMet: boolean
  level: 0 | 1 | 2 | 3 | 4
}

export interface StateDistributionItem {
  state: 'new' | 'learning' | 'relearning' | 'young' | 'mature' | 'suspended'
  label: string
  count: number
  percent: number
}

export interface DistributionBin {
  label: string
  count: number
  percent: number
}

export interface CardTypeDistributionItem {
  type: CardType
  label: string
  count: number
  percent: number
}

export interface DirectionDistributionItem {
  direction: CardDirection
  label: string
  count: number
  percent: number
}

export interface FutureDuePoint {
  dayIndex: number
  dayStartMs: number
  label: string
  matureDue: number
  youngDue: number
  totalDue: number
}

export interface CardDistributions {
  stateDistribution: StateDistributionItem[]
  intervalDistribution: DistributionBin[]
  stabilityDistribution: DistributionBin[]
  difficultyDistribution: DistributionBin[]
  cardTypeDistribution: CardTypeDistributionItem[]
  directionDistribution: DirectionDistributionItem[]
  futureDueForecast: FutureDuePoint[]
}

export interface DetailedStats {
  options: StatsQueryOptions & { now: number }
  summary: StatsSummary
  decks: DeckKnowledgeStat[]
  globalHardestCards: HardestCardStat[]
  retention: RetentionAnalytics
  tendencies: BehavioralTendencies
  heatmapDays: HeatmapDay[]
  distributions: CardDistributions
}

interface StudySession {
  startMs: number
  endMs: number
  durationMs: number
  logs: ReviewLog[]
  passCount: number
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function roundPct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0
  return Math.round((numerator / denominator) * 1000) / 10
}

function retentionPct(passCount: number, total: number): number | null {
  if (total <= 0) return null
  return Math.round((passCount / total) * 1000) / 10
}

function prevLogicalDayStart(dayStartMs: number, dayStartHour: number): number {
  return getLogicalDayStartMs(dayStartMs - DAY_MS / 2, dayStartHour)
}

function nextLogicalDayStart(dayStartMs: number, dayStartHour: number): number {
  return getLogicalDayStartMs(dayStartMs + DAY_MS * 1.5, dayStartHour)
}

function stepBackLogicalDays(
  dayStartMs: number,
  days: number,
  dayStartHour: number,
): number {
  let cursor = dayStartMs
  for (let i = 0; i < days; i++) {
    cursor = prevLogicalDayStart(cursor, dayStartHour)
  }
  return cursor
}

function formatShortDay(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })
}

function formatFullDay(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function getMondayStartMs(dayStartMs: number, dayStartHour: number): number {
  const dow = new Date(dayStartMs).getDay()
  const daysSinceMonday = (dow + 6) % 7
  return stepBackLogicalDays(dayStartMs, daysSinceMonday, dayStartHour)
}

function capElapsedMs(elapsedMs: number, idleCapMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0
  return Math.min(elapsedMs, idleCapMs)
}

function avgResponseSecondsForLogs(logs: ReviewLog[], idleCapMs: number): number {
  let sumMs = 0
  let timedCount = 0
  for (const log of logs) {
    if (log.elapsedMs > 0) {
      sumMs += capElapsedMs(log.elapsedMs, idleCapMs)
      timedCount += 1
    }
  }
  if (timedCount === 0) return 0
  return round1(sumMs / timedCount / 1000)
}

function medianResponseSecondsForLogs(logs: ReviewLog[], idleCapMs: number): number {
  const values: number[] = []
  for (const log of logs) {
    if (log.elapsedMs > 0) {
      values.push(capElapsedMs(log.elapsedMs, idleCapMs) / 1000)
    }
  }
  if (values.length === 0) return 0
  values.sort((a, b) => a - b)
  const mid = Math.floor(values.length / 2)
  if (values.length % 2 === 1) return round1(values[mid])
  return round1((values[mid - 1] + values[mid]) / 2)
}

function buildSessions(
  sortedLogs: ReviewLog[],
  sessionGapMs: number,
  idleCapMs: number,
): StudySession[] {
  if (sortedLogs.length === 0) return []
  const sessions: StudySession[] = []
  let currentLogs: ReviewLog[] = [sortedLogs[0]]

  const finalize = (logs: ReviewLog[]) => {
    const startMs = logs[0].reviewedAt
    const endMs = logs[logs.length - 1].reviewedAt
    let cappedSum = 0
    let passCount = 0
    for (const l of logs) {
      cappedSum += capElapsedMs(l.elapsedMs, idleCapMs)
      if (l.rating >= 2) passCount += 1
    }
    const durationMs = cappedSum > 0 ? cappedSum : Math.max(0, endMs - startMs)
    sessions.push({
      startMs,
      endMs,
      durationMs,
      logs,
      passCount,
    })
  }

  for (let i = 1; i < sortedLogs.length; i++) {
    const prev = sortedLogs[i - 1]
    const curr = sortedLogs[i]
    if (curr.reviewedAt - prev.reviewedAt <= sessionGapMs) {
      currentLogs.push(curr)
    } else {
      finalize(currentLogs)
      currentLogs = [curr]
    }
  }
  finalize(currentLogs)
  return sessions
}

/**
 * FSRS-4.5/5 forgetting curve R(t, S) = (1 + (19/81) * t / S)^(-0.5)
 * Returns a probability in [0, 1].
 */
export function computeCardRetrievability(card: Card, now = Date.now()): number {
  if (card.fsrsState === 'new' || (card.reps === 0 && card.lastReviewedAt === null)) {
    return 0
  }
  if (card.stability > 0 && card.lastReviewedAt !== null) {
    const elapsedDays = Math.max(0, (now - card.lastReviewedAt) / DAY_MS)
    const r = Math.pow(1 + (19 / 81) * (elapsedDays / card.stability), -0.5)
    return Math.max(0, Math.min(1, r))
  }
  if (card.fsrsState === 'learning') return 0.6
  if (card.fsrsState === 'relearning') return 0.4
  return 0
}

function buildRatingBreakdown(logs: ReviewLog[]): RatingBreakdownOverall {
  const counts: Record<1 | 2 | 3 | 4, number> = { 1: 0, 2: 0, 3: 0, 4: 0 }
  for (const log of logs) {
    counts[log.rating] += 1
  }
  const total = logs.length
  const forgot: RatingBreakdownItem = {
    rating: 1,
    label: 'Forgot',
    count: counts[1],
    percent: roundPct(counts[1], total),
  }
  const hard: RatingBreakdownItem = {
    rating: 2,
    label: 'Hard',
    count: counts[2],
    percent: roundPct(counts[2], total),
  }
  const good: RatingBreakdownItem = {
    rating: 3,
    label: 'Good',
    count: counts[3],
    percent: roundPct(counts[3], total),
  }
  const easy: RatingBreakdownItem = {
    rating: 4,
    label: 'Easy',
    count: counts[4],
    percent: roundPct(counts[4], total),
  }
  return {
    total,
    forgot,
    hard,
    good,
    easy,
    items: [forgot, hard, good, easy],
  }
}

function computeHeatmapLevel(
  reviews: number,
  dailyCardGoal: number,
  maxActiveReviews: number,
): 0 | 1 | 2 | 3 | 4 {
  if (reviews <= 0) return 0
  const reference =
    dailyCardGoal > 0
      ? Math.min(dailyCardGoal, Math.max(4, maxActiveReviews))
      : Math.max(4, maxActiveReviews)
  if (reviews >= reference * 1.2) return 4
  if (reviews >= reference * 0.7) return 3
  if (reviews >= reference * 0.35) return 2
  return 1
}

function buildDistributionBins(
  labels: string[],
  counts: number[],
  total: number,
): DistributionBin[] {
  return labels.map((label, idx) => ({
    label,
    count: counts[idx],
    percent: roundPct(counts[idx], total),
  }))
}

function buildEmptyTendencyBin(label: string): {
  label: string
  logs: ReviewLog[]
  passCount: number
} {
  return { label, logs: [], passCount: 0 }
}

function finalizeTendencyBins(
  bins: Array<{ label: string; logs: ReviewLog[]; passCount: number }>,
  idleCapMs: number,
): TendencyBin[] {
  return bins.map((b) => ({
    label: b.label,
    count: b.logs.length,
    passCount: b.passCount,
    retentionPercent: retentionPct(b.passCount, b.logs.length),
    avgResponseSeconds: avgResponseSecondsForLogs(b.logs, idleCapMs),
  }))
}

export function computeDetailedStats(input: DetailedStatsInput): DetailedStats {
  const rawOpts = input.options ?? {}
  const now = rawOpts.now ?? Date.now()
  const options: StatsQueryOptions & { now: number } = {
    range: rawOpts.range ?? DEFAULT_STATS_QUERY_OPTIONS.range,
    scopeRemId:
      rawOpts.scopeRemId !== undefined
        ? rawOpts.scopeRemId
        : DEFAULT_STATS_QUERY_OPTIONS.scopeRemId,
    dayStartHour: rawOpts.dayStartHour ?? DEFAULT_STATS_QUERY_OPTIONS.dayStartHour,
    idleCapSeconds: Math.max(
      1,
      rawOpts.idleCapSeconds ?? DEFAULT_STATS_QUERY_OPTIONS.idleCapSeconds,
    ),
    sessionGapMinutes: Math.max(
      1,
      rawOpts.sessionGapMinutes ?? DEFAULT_STATS_QUERY_OPTIONS.sessionGapMinutes,
    ),
    dailyCardGoal: Math.max(
      1,
      rawOpts.dailyCardGoal ?? DEFAULT_STATS_QUERY_OPTIONS.dailyCardGoal,
    ),
    dailyMinutesGoal: Math.max(
      1,
      rawOpts.dailyMinutesGoal ?? DEFAULT_STATS_QUERY_OPTIONS.dailyMinutesGoal,
    ),
    weeklyDaysGoal: Math.max(
      1,
      Math.min(7, rawOpts.weeklyDaysGoal ?? DEFAULT_STATS_QUERY_OPTIONS.weeklyDaysGoal),
    ),
    targetRetentionPercent:
      rawOpts.targetRetentionPercent ?? DEFAULT_STATS_QUERY_OPTIONS.targetRetentionPercent,
    now,
  }

  const idleCapMs = options.idleCapSeconds * 1000
  const sessionGapMs = options.sessionGapMinutes * 60_000
  const todayStartMs = getLogicalDayStartMs(now, options.dayStartHour)

  const schedulerSettings: SchedulerSettings = {
    ...DEFAULT_SETTINGS.scheduler,
    ...input.scheduler,
    dayStartHour: options.dayStartHour,
  }

  const allRems = input.allRems
  const allCards = input.allCards
  const activeCards = allCards.filter((c) => c.deletedAt === null)
  const disabledRemIds = getDisabledDeckRemIds(allRems)
  const cardById = new Map<string, Card>(allCards.map((c) => [c.id, c]))

  // Scope subtree filtering
  const scopedSubtree = options.scopeRemId
    ? new Set(collectSubtreeIds(allRems, options.scopeRemId))
    : null

  const scopedCards = scopedSubtree
    ? activeCards.filter((c) => scopedSubtree.has(c.remId))
    : activeCards

  const scopedLogsAllTime = (
    scopedSubtree
      ? input.reviewLogs.filter((l) => {
          const card = cardById.get(l.cardId)
          return card ? scopedSubtree.has(card.remId) : false
        })
      : input.reviewLogs
  )
    .slice()
    .sort((a, b) => a.reviewedAt - b.reviewedAt)

  const scopedPomoAllTime = scopedSubtree
    ? (input.pomoLogs ?? []).filter(
        (p) => p.targetRemId !== null && scopedSubtree.has(p.targetRemId),
      )
    : (input.pomoLogs ?? [])

  const scopedExamsAllTime = (input.exams ?? []).filter((e) => {
    if (e.completedAt === null) return false
    if (!scopedSubtree) return true
    return e.scopeRemIds.some((id) => scopedSubtree.has(id))
  })

  // Time range cutoff
  let rangeStartMs = -Infinity
  if (options.range === '7d') {
    rangeStartMs = stepBackLogicalDays(todayStartMs, 6, options.dayStartHour)
  } else if (options.range === '30d') {
    rangeStartMs = stepBackLogicalDays(todayStartMs, 29, options.dayStartHour)
  } else if (options.range === '90d') {
    rangeStartMs = stepBackLogicalDays(todayStartMs, 89, options.dayStartHour)
  }

  const filteredLogs = scopedLogsAllTime.filter((l) => l.reviewedAt >= rangeStartMs)
  const filteredPomos = scopedPomoAllTime.filter((p) => p.completedAt >= rangeStartMs)
  const filteredExams = scopedExamsAllTime.filter(
    (e) => (e.completedAt ?? e.startedAt) >= rangeStartMs,
  )

  // All-time daily buckets for streaks, personal bests, weekly goal, and 365-day heatmap
  const allTimeDayStats = new Map<number, { count: number; cappedMs: number }>()
  let lifetimeStudyMs = 0
  for (const log of scopedLogsAllTime) {
    const capped = capElapsedMs(log.elapsedMs, idleCapMs)
    lifetimeStudyMs += capped
    const dayMs = getLogicalDayStartMs(log.reviewedAt, options.dayStartHour)
    const entry = allTimeDayStats.get(dayMs) ?? { count: 0, cappedMs: 0 }
    entry.count += 1
    entry.cappedMs += capped
    allTimeDayStats.set(dayMs, entry)
  }

  // Current streak
  let currentStreakDays = 0
  let streakCursor = allTimeDayStats.has(todayStartMs)
    ? todayStartMs
    : prevLogicalDayStart(todayStartMs, options.dayStartHour)
  while (allTimeDayStats.has(streakCursor)) {
    currentStreakDays += 1
    streakCursor = prevLogicalDayStart(streakCursor, options.dayStartHour)
  }

  // Longest streak
  const sortedActiveDays = Array.from(allTimeDayStats.keys()).sort((a, b) => a - b)
  let longestStreakDays = 0
  let runLength = 0
  let prevDay: number | null = null
  for (const day of sortedActiveDays) {
    if (prevDay !== null && prevLogicalDayStart(day, options.dayStartHour) === prevDay) {
      runLength += 1
    } else {
      runLength = 1
    }
    if (runLength > longestStreakDays) longestStreakDays = runLength
    prevDay = day
  }

  // Weekly goal progress (Mon..Sun of current logical week)
  const weekStartMs = getMondayStartMs(todayStartMs, options.dayStartHour)
  let daysStudiedThisWeek = 0
  for (const day of sortedActiveDays) {
    if (day >= weekStartMs && day <= todayStartMs) {
      daysStudiedThisWeek += 1
    }
  }
  const weeklyGoalProgress: WeeklyGoalProgress = {
    daysStudiedThisWeek,
    weeklyDaysGoal: options.weeklyDaysGoal,
    percent: Math.min(100, Math.round((daysStudiedThisWeek / options.weeklyDaysGoal) * 100)),
  }

  // Today stats
  const todayStats = allTimeDayStats.get(todayStartMs)
  const todayCards = todayStats?.count ?? 0
  const todayMinutes = round1((todayStats?.cappedMs ?? 0) / 60_000)

  // Personal bests (over scoped all-time)
  let bestDayReviews: PersonalBestReviews = { dateLabel: '—', isoDate: '', count: 0 }
  let bestDayMinutes: PersonalBestMinutes = { dateLabel: '—', isoDate: '', minutes: 0 }
  for (const [dayMs, st] of allTimeDayStats.entries()) {
    if (st.count > bestDayReviews.count) {
      bestDayReviews = {
        dateLabel: formatFullDay(dayMs),
        isoDate: todayIsoDate(new Date(dayMs)),
        count: st.count,
      }
    }
    const mins = round1(st.cappedMs / 60_000)
    if (mins > bestDayMinutes.minutes) {
      bestDayMinutes = {
        dateLabel: formatFullDay(dayMs),
        isoDate: todayIsoDate(new Date(dayMs)),
        minutes: mins,
      }
    }
  }

  // Filtered summary totals
  let totalStudyMs = 0
  let rawTotalStudyMs = 0
  const uniqueCardIds = new Set<string>()
  const filteredDaySet = new Set<number>()
  for (const log of filteredLogs) {
    uniqueCardIds.add(log.cardId)
    totalStudyMs += capElapsedMs(log.elapsedMs, idleCapMs)
    rawTotalStudyMs += Math.max(0, log.elapsedMs)
    filteredDaySet.add(getLogicalDayStartMs(log.reviewedAt, options.dayStartHour))
  }

  const sessions = buildSessions(filteredLogs, sessionGapMs, idleCapMs)
  const totalSessions = sessions.length
  let sumSessionMs = 0
  let longestSessionMs = 0
  let longestSessionCards = 0
  for (const s of sessions) {
    sumSessionMs += s.durationMs
    if (s.durationMs > longestSessionMs) longestSessionMs = s.durationMs
    if (s.logs.length > longestSessionCards) longestSessionCards = s.logs.length
  }

  const totalPomodoroSessions = filteredPomos.length
  const totalPomodoroMinutes = round1(
    filteredPomos.reduce((sum, p) => sum + Math.max(0, p.durationSec), 0) / 60,
  )

  const totalExamsCompleted = filteredExams.length
  const scoredExams = filteredExams.filter((e) => e.score !== null)
  const avgExamScore =
    scoredExams.length > 0
      ? round1(
          scoredExams.reduce((sum, e) => sum + (e.score ?? 0), 0) / scoredExams.length,
        )
      : null

  const summary: StatsSummary = {
    totalReviews: filteredLogs.length,
    uniqueCardsStudied: uniqueCardIds.size,
    totalStudyMs,
    rawTotalStudyMs,
    totalStudyMinutes: round1(totalStudyMs / 60_000),
    avgReviewSeconds: avgResponseSecondsForLogs(filteredLogs, idleCapMs),
    medianReviewSeconds: medianResponseSecondsForLogs(filteredLogs, idleCapMs),
    totalSessions,
    avgSessionMinutes:
      totalSessions > 0 ? round1(sumSessionMs / totalSessions / 60_000) : 0,
    avgCardsPerSession:
      totalSessions > 0 ? round1(filteredLogs.length / totalSessions) : 0,
    longestSessionMinutes: round1(longestSessionMs / 60_000),
    longestSessionCards,
    totalPomodoroSessions,
    totalPomodoroMinutes,
    totalExamsCompleted,
    avgExamScore,
    currentStreakDays,
    longestStreakDays,
    activeDaysCount: filteredDaySet.size,
    weeklyGoalProgress,
    todayCards,
    todayMinutes,
    lifetimeReviews: scopedLogsAllTime.length,
    lifetimeStudyMinutes: round1(lifetimeStudyMs / 60_000),
    personalBests: {
      bestDayReviews,
      bestDayMinutes,
    },
  }

  // Per-card all-time logs & filtered logs lookup for deck stats & hardest cards
  const allTimeLogsByCard = new Map<string, ReviewLog[]>()
  for (const log of scopedLogsAllTime) {
    const arr = allTimeLogsByCard.get(log.cardId)
    if (arr) arr.push(log)
    else allTimeLogsByCard.set(log.cardId, [log])
  }

  const filteredLogsByCard = new Map<string, ReviewLog[]>()
  for (const log of filteredLogs) {
    const arr = filteredLogsByCard.get(log.cardId)
    if (arr) arr.push(log)
    else filteredLogsByCard.set(log.cardId, [log])
  }

  // 2. Deck & Folder Knowledge
  const documents = allRems.filter(
    (r) =>
      r.deletedAt === null &&
      r.type === 'document' &&
      (!scopedSubtree || scopedSubtree.has(r.id)),
  )

  const decks: DeckKnowledgeStat[] = []
  const cardDeckLookup = new Map<string, { remId: string; title: string }>()

  for (const doc of documents) {
    const docSubtree = new Set(collectSubtreeIds(allRems, doc.id))
    const docCards = activeCards.filter((c) => docSubtree.has(c.remId))
    if (docCards.length === 0) continue

    const docTitle = doc.content.trim() || 'Untitled'
    for (const c of docCards) {
      cardDeckLookup.set(c.id, { remId: doc.id, title: docTitle })
    }

    const folderCrumbs = buildBreadcrumbs(allRems, doc.parentId)
    const folderPath = folderCrumbs.map(
      (anc) => anc.content.trim() || 'Untitled',
    )
    const leafFolder = folderCrumbs.at(-1) ?? null
    const leafFolderState = leafFolder
      ? getDeckDisabledState(allRems, leafFolder.id)
      : null
    const disabledState = getDeckDisabledState(allRems, doc.id)
    const folderColor = leafFolder?.iconColor ?? null

    let suspendedCount = 0
    let newCount = 0
    let learningCount = 0
    let youngCount = 0
    let matureCount = 0
    let retrievabilitySum = 0
    let stabilitySum = 0
    let stabilityCount = 0
    let difficultySum = 0
    let difficultyCount = 0

    for (const c of docCards) {
      if (c.suspended) {
        suspendedCount += 1
        continue
      }
      if (c.fsrsState === 'new') {
        newCount += 1
      } else if (c.fsrsState === 'learning' || c.fsrsState === 'relearning') {
        learningCount += 1
      } else if (c.scheduledDays >= 21) {
        matureCount += 1
      } else {
        youngCount += 1
      }

      retrievabilitySum += computeCardRetrievability(c, now)
      if (c.reps > 0 && c.stability > 0) {
        stabilitySum += c.stability
        stabilityCount += 1
      }
      if (c.reps > 0 && c.difficulty > 0) {
        difficultySum += c.difficulty
        difficultyCount += 1
      }
    }

    const unsuspendedDocCards = docCards.length - suspendedCount
    const masteryPercent =
      unsuspendedDocCards > 0
        ? round1((matureCount / unsuspendedDocCards) * 100)
        : 0
    const avgRetrievabilityPercent =
      unsuspendedDocCards > 0
        ? round1((retrievabilitySum / unsuspendedDocCards) * 100)
        : 0

    const docQueueStatus = getScopeQueueStatus({
      allRems,
      allCards,
      scopeRemId: doc.id,
      activeExamPlans: input.activeExamPlans ?? [],
      burySiblings: schedulerSettings.burySiblings,
      dailyNewLimit: schedulerSettings.dailyNewLimit,
      dailyReviewLimit: schedulerSettings.dailyReviewLimit,
      reviewOrder: schedulerSettings.reviewOrder,
      newReviewMix: schedulerSettings.newReviewMix,
      dayStartHour: options.dayStartHour,
      todayReviewLogs: input.reviewLogs,
      buriedCardIds: input.buriedCardIds,
      now,
    })
    const docQueue = docQueueStatus.queue

    const docLogs: ReviewLog[] = []
    let docPasses = 0
    let docStudyMs = 0
    for (const c of docCards) {
      const cLogs = filteredLogsByCard.get(c.id)
      if (!cLogs) continue
      for (const l of cLogs) {
        docLogs.push(l)
        if (l.rating >= 2) docPasses += 1
        docStudyMs += capElapsedMs(l.elapsedMs, idleCapMs)
      }
    }

    const docRetention = retentionPct(docPasses, docLogs.length)

    // Weighted blend of maturity, retrievability, and retention
    const knowledgeScorePercent =
      docRetention !== null
        ? round1(
            0.45 * masteryPercent +
              0.35 * avgRetrievabilityPercent +
              0.2 * docRetention,
          )
        : round1(0.55 * masteryPercent + 0.45 * avgRetrievabilityPercent)

    const deckHardestCards: HardestCardStat[] = docCards
      .filter((c) => c.reps > 0 || c.lapses > 0)
      .sort(
        (a, b) =>
          b.lapses - a.lapses ||
          b.difficulty - a.difficulty ||
          a.stability - b.stability ||
          a.id.localeCompare(b.id),
      )
      .slice(0, 5)
      .map((c) => {
        const cardLogs = allTimeLogsByCard.get(c.id) ?? []
        const cardPasses = cardLogs.filter((l) => l.rating >= 2).length
        return {
          cardId: c.id,
          remId: c.remId,
          deckRemId: doc.id,
          deckTitle: docTitle,
          prompt: c.prompt,
          lapses: c.lapses,
          reps: c.reps,
          difficulty: round1(c.difficulty),
          stability: round1(c.stability),
          retentionPercent: retentionPct(cardPasses, cardLogs.length),
        }
      })

    decks.push({
      remId: doc.id,
      title: docTitle,
      folderPath,
      folderRemId: leafFolder?.id ?? null,
      folderSelfDisabled: leafFolderState?.selfDisabled ?? false,
      folderInheritedDisabledFromTitle: leafFolderState?.inheritedFrom
        ? leafFolderState.inheritedFrom.content.trim() || 'Untitled'
        : null,
      icon: doc.icon ?? null,
      iconColor: doc.iconColor ?? null,
      folderColor,
      totalCards: docCards.length,
      activeCards: disabledState.isDisabled ? 0 : unsuspendedDocCards,
      newCount,
      learningCount,
      youngCount,
      matureCount,
      suspendedCount,
      dueCount: docQueue.length,
      deferredByExamCount: docQueueStatus.deferredByExamCount,
      deferredByDailyLimitCount: docQueueStatus.deferredByDailyLimitCount,
      deferralReason: docQueueStatus.deferralReason,
      isDisabled: disabledState.isDisabled,
      selfDisabled: disabledState.selfDisabled,
      disabledByFolderId: disabledState.inheritedFrom?.id ?? null,
      disabledByFolderTitle: disabledState.inheritedFrom
        ? disabledState.inheritedFrom.content.trim() || 'Untitled'
        : null,
      masteryPercent,
      avgRetrievabilityPercent,
      knowledgeScorePercent,
      retentionPercent: docRetention,
      avgStabilityDays: stabilityCount > 0 ? round1(stabilitySum / stabilityCount) : 0,
      avgDifficulty: difficultyCount > 0 ? round1(difficultySum / difficultyCount) : 0,
      totalTimeMinutes: round1(docStudyMs / 60_000),
      avgResponseSeconds: avgResponseSecondsForLogs(docLogs, idleCapMs),
      hardestCards: deckHardestCards,
    })
  }

  decks.sort(
    (a, b) =>
      Number(a.isDisabled) - Number(b.isDisabled) ||
      b.dueCount - a.dueCount ||
      b.totalCards - a.totalCards ||
      a.title.localeCompare(b.title),
  )

  const globalHardestCards: HardestCardStat[] = scopedCards
    .filter((c) => c.reps > 0 || c.lapses > 0)
    .sort(
      (a, b) =>
        b.lapses - a.lapses ||
        b.difficulty - a.difficulty ||
        a.stability - b.stability ||
        a.id.localeCompare(b.id),
    )
    .slice(0, 10)
    .map((c) => {
      const cardLogs = allTimeLogsByCard.get(c.id) ?? []
      const cardPasses = cardLogs.filter((l) => l.rating >= 2).length
      const deckInfo = cardDeckLookup.get(c.id)
      return {
        cardId: c.id,
        remId: c.remId,
        deckRemId: deckInfo?.remId ?? null,
        deckTitle: deckInfo?.title ?? 'Unassigned',
        prompt: c.prompt,
        lapses: c.lapses,
        reps: c.reps,
        difficulty: round1(c.difficulty),
        stability: round1(c.stability),
        retentionPercent: retentionPct(cardPasses, cardLogs.length),
      }
    })

  // 3. Retention & Memory Analytics
  let totalPass = 0
  let reviewStateCount = 0
  let reviewStatePass = 0
  let matureCountLogs = 0
  let maturePassLogs = 0
  let youngCountLogs = 0
  let youngPassLogs = 0
  let learningCountLogs = 0
  let learningPassLogs = 0

  const stateRatingCounts: Record<
    FsrsCardState,
    { 1: number; 2: number; 3: number; 4: number; total: number }
  > = {
    new: { 1: 0, 2: 0, 3: 0, 4: 0, total: 0 },
    learning: { 1: 0, 2: 0, 3: 0, 4: 0, total: 0 },
    review: { 1: 0, 2: 0, 3: 0, 4: 0, total: 0 },
    relearning: { 1: 0, 2: 0, 3: 0, 4: 0, total: 0 },
  }

  for (const log of filteredLogs) {
    const passed = log.rating >= 2
    if (passed) totalPass += 1

    const stBucket = stateRatingCounts[log.stateBefore]
    stBucket[log.rating] += 1
    stBucket.total += 1

    if (log.stateBefore === 'review') {
      reviewStateCount += 1
      if (passed) reviewStatePass += 1
      const card = cardById.get(log.cardId)
      if (card && card.scheduledDays >= 21) {
        matureCountLogs += 1
        if (passed) maturePassLogs += 1
      } else {
        youngCountLogs += 1
        if (passed) youngPassLogs += 1
      }
    } else {
      learningCountLogs += 1
      if (passed) learningPassLogs += 1
    }
  }

  const stateLabels: Record<FsrsCardState, string> = {
    new: 'New',
    learning: 'Learning',
    review: 'Review',
    relearning: 'Relearning',
  }
  const ratingBreakdownByState: StateRatingBreakdown[] = (
    ['new', 'learning', 'review', 'relearning'] as FsrsCardState[]
  ).map((state) => {
    const b = stateRatingCounts[state]
    const passes = b[2] + b[3] + b[4]
    return {
      state,
      label: stateLabels[state],
      total: b.total,
      forgot: b[1],
      hard: b[2],
      good: b[3],
      easy: b[4],
      forgotPercent: roundPct(b[1], b.total),
      hardPercent: roundPct(b[2], b.total),
      goodPercent: roundPct(b[3], b.total),
      easyPercent: roundPct(b[4], b.total),
      retentionPercent: retentionPct(passes, b.total),
    }
  })

  // Longitudinal trends
  let trendStartDayMs = todayStartMs
  if (options.range === '7d') {
    trendStartDayMs = stepBackLogicalDays(todayStartMs, 6, options.dayStartHour)
  } else if (options.range === '30d') {
    trendStartDayMs = stepBackLogicalDays(todayStartMs, 29, options.dayStartHour)
  } else if (options.range === '90d') {
    trendStartDayMs = stepBackLogicalDays(todayStartMs, 89, options.dayStartHour)
  } else if (filteredLogs.length > 0) {
    trendStartDayMs = getLogicalDayStartMs(
      filteredLogs[0].reviewedAt,
      options.dayStartHour,
    )
  } else {
    trendStartDayMs = stepBackLogicalDays(todayStartMs, 13, options.dayStartHour)
  }

  const approxSpanDays = Math.max(
    1,
    Math.round((todayStartMs - trendStartDayMs) / DAY_MS) + 1,
  )
  const useWeekly =
    options.range === '90d' || (options.range === 'all' && approxSpanDays > 45)
  const trendGranularity: 'daily' | 'weekly' = useWeekly ? 'weekly' : 'daily'

  const bucketStarts: number[] = []
  if (!useWeekly) {
    let cur = trendStartDayMs
    while (cur <= todayStartMs) {
      bucketStarts.push(cur)
      cur = nextLogicalDayStart(cur, options.dayStartHour)
    }
  } else {
    let cur = getMondayStartMs(trendStartDayMs, options.dayStartHour)
    const lastWeek = getMondayStartMs(todayStartMs, options.dayStartHour)
    while (cur <= lastWeek) {
      bucketStarts.push(cur)
      cur = getLogicalDayStartMs(cur + 7.5 * DAY_MS, options.dayStartHour)
      cur = getMondayStartMs(cur, options.dayStartHour)
    }
  }

  const logsByTrendBucket = new Map<number, ReviewLog[]>()
  for (const log of filteredLogs) {
    const dayMs = getLogicalDayStartMs(log.reviewedAt, options.dayStartHour)
    const bucketKey = useWeekly
      ? getMondayStartMs(dayMs, options.dayStartHour)
      : dayMs
    const arr = logsByTrendBucket.get(bucketKey)
    if (arr) arr.push(log)
    else logsByTrendBucket.set(bucketKey, [log])
  }

  const seenTrendCards = new Set<string>()
  const rawTrendPoints = bucketStarts.map((bucketMs) => {
    const bLogs = logsByTrendBucket.get(bucketMs) ?? []
    let passCount = 0
    let studyMs = 0
    for (const l of bLogs) {
      if (l.rating >= 2) passCount += 1
      studyMs += capElapsedMs(l.elapsedMs, idleCapMs)
      seenTrendCards.add(l.cardId)
    }
    return {
      bucketStartMs: bucketMs,
      dateLabel: formatShortDay(bucketMs),
      reviews: bLogs.length,
      passCount,
      retentionPercent: retentionPct(passCount, bLogs.length),
      avgResponseSeconds: avgResponseSecondsForLogs(bLogs, idleCapMs),
      studyMinutes: round1(studyMs / 60_000),
      cumulativeUniqueCards: seenTrendCards.size,
    }
  })

  const longitudinalTrends: LongitudinalTrendPoint[] = rawTrendPoints.map((pt, idx) => {
    const winStart = Math.max(0, idx - 6)
    let winReviews = 0
    let winPasses = 0
    for (let j = winStart; j <= idx; j++) {
      winReviews += rawTrendPoints[j].reviews
      winPasses += rawTrendPoints[j].passCount
    }
    return {
      ...pt,
      rollingRetentionPercent: retentionPct(winPasses, winReviews),
    }
  })

  const retention: RetentionAnalytics = {
    overallRetentionPercent: retentionPct(totalPass, filteredLogs.length),
    matureRetentionPercent: retentionPct(maturePassLogs, matureCountLogs),
    youngRetentionPercent: retentionPct(youngPassLogs, youngCountLogs),
    learningRetentionPercent: retentionPct(learningPassLogs, learningCountLogs),
    trueRetentionPercent: retentionPct(reviewStatePass, reviewStateCount),
    ratingBreakdownOverall: buildRatingBreakdown(filteredLogs),
    ratingBreakdownByState,
    longitudinalTrends,
    trendGranularity,
  }

  // 4. User Tendencies & Behavioral Analytics
  const fatigueMinuteBins = [
    buildEmptyTendencyBin('0-5m'),
    buildEmptyTendencyBin('5-10m'),
    buildEmptyTendencyBin('10-15m'),
    buildEmptyTendencyBin('15-25m'),
    buildEmptyTendencyBin('25-40m'),
    buildEmptyTendencyBin('40m+'),
  ]

  const fatiguePositionBins = [
    buildEmptyTendencyBin('1-10'),
    buildEmptyTendencyBin('11-20'),
    buildEmptyTendencyBin('21-35'),
    buildEmptyTendencyBin('36-50'),
    buildEmptyTendencyBin('51+'),
  ]

  const sessionLenBuckets: Array<{
    label: string
    sessionCount: number
    reviews: number
    passes: number
  }> = [
    { label: '<5m', sessionCount: 0, reviews: 0, passes: 0 },
    { label: '5-15m', sessionCount: 0, reviews: 0, passes: 0 },
    { label: '15-30m', sessionCount: 0, reviews: 0, passes: 0 },
    { label: '30-60m', sessionCount: 0, reviews: 0, passes: 0 },
    { label: '60m+', sessionCount: 0, reviews: 0, passes: 0 },
  ]

  for (const session of sessions) {
    const durMin = session.durationMs / 60_000
    const lenIdx =
      durMin < 5 ? 0 : durMin < 15 ? 1 : durMin < 30 ? 2 : durMin < 60 ? 3 : 4
    sessionLenBuckets[lenIdx].sessionCount += 1
    sessionLenBuckets[lenIdx].reviews += session.logs.length
    sessionLenBuckets[lenIdx].passes += session.passCount

    for (let i = 0; i < session.logs.length; i++) {
      const log = session.logs[i]
      const passed = log.rating >= 2 ? 1 : 0
      const minsIn = (log.reviewedAt - session.startMs) / 60_000
      const minIdx =
        minsIn < 5 ? 0 : minsIn < 10 ? 1 : minsIn < 15 ? 2 : minsIn < 25 ? 3 : minsIn < 40 ? 4 : 5
      fatigueMinuteBins[minIdx].logs.push(log)
      fatigueMinuteBins[minIdx].passCount += passed

      const pos = i + 1
      const posIdx = pos <= 10 ? 0 : pos <= 20 ? 1 : pos <= 35 ? 2 : pos <= 50 ? 3 : 4
      fatiguePositionBins[posIdx].logs.push(log)
      fatiguePositionBins[posIdx].passCount += passed
    }
  }

  const timeBlockBuckets: Array<{
    key: TimeOfDayBlock['key']
    label: string
    hourRange: string
    logs: ReviewLog[]
    passCount: number
  }> = [
    { key: 'morning', label: 'Morning', hourRange: '5:00–11:59', logs: [], passCount: 0 },
    { key: 'afternoon', label: 'Afternoon', hourRange: '12:00–16:59', logs: [], passCount: 0 },
    { key: 'evening', label: 'Evening', hourRange: '17:00–21:59', logs: [], passCount: 0 },
    { key: 'night', label: 'Night', hourRange: '22:00–4:59', logs: [], passCount: 0 },
  ]

  const hourBuckets = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    logs: [] as ReviewLog[],
    passCount: 0,
  }))

  const weekdayNames: Array<[string, string]> = [
    ['Monday', 'Mon'],
    ['Tuesday', 'Tue'],
    ['Wednesday', 'Wed'],
    ['Thursday', 'Thu'],
    ['Friday', 'Fri'],
    ['Saturday', 'Sat'],
    ['Sunday', 'Sun'],
  ]
  const weekdayBuckets = weekdayNames.map(([label, shortLabel], weekdayIndex) => ({
    weekdayIndex,
    label,
    shortLabel,
    logs: [] as ReviewLog[],
    passCount: 0,
    studyMs: 0,
  }))

  const speedBuckets: Array<{ label: string; logs: ReviewLog[]; passCount: number; easyCount: number; forgotCount: number }> = [
    { label: '<3s', logs: [], passCount: 0, easyCount: 0, forgotCount: 0 },
    { label: '3-6s', logs: [], passCount: 0, easyCount: 0, forgotCount: 0 },
    { label: '6-12s', logs: [], passCount: 0, easyCount: 0, forgotCount: 0 },
    { label: '12-25s', logs: [], passCount: 0, easyCount: 0, forgotCount: 0 },
    { label: '25s+', logs: [], passCount: 0, easyCount: 0, forgotCount: 0 },
  ]

  for (const log of filteredLogs) {
    const dt = new Date(log.reviewedAt)
    const hour = dt.getHours()
    const passed = log.rating >= 2 ? 1 : 0

    const blockIdx =
      hour >= 5 && hour <= 11
        ? 0
        : hour >= 12 && hour <= 16
          ? 1
          : hour >= 17 && hour <= 21
            ? 2
            : 3
    timeBlockBuckets[blockIdx].logs.push(log)
    timeBlockBuckets[blockIdx].passCount += passed

    hourBuckets[hour].logs.push(log)
    hourBuckets[hour].passCount += passed

    const wdIdx = (dt.getDay() + 6) % 7
    weekdayBuckets[wdIdx].logs.push(log)
    weekdayBuckets[wdIdx].passCount += passed
    weekdayBuckets[wdIdx].studyMs += capElapsedMs(log.elapsedMs, idleCapMs)

    if (log.elapsedMs > 0) {
      const sec = log.elapsedMs / 1000
      const spIdx = sec < 3 ? 0 : sec < 6 ? 1 : sec < 12 ? 2 : sec < 25 ? 3 : 4
      speedBuckets[spIdx].logs.push(log)
      speedBuckets[spIdx].passCount += passed
      if (log.rating === 4) speedBuckets[spIdx].easyCount += 1
      if (log.rating === 1) speedBuckets[spIdx].forgotCount += 1
    }
  }

  const tendencies: BehavioralTendencies = {
    sessionFatigueByMinutes: finalizeTendencyBins(fatigueMinuteBins, idleCapMs),
    sessionFatigueByPosition: finalizeTendencyBins(fatiguePositionBins, idleCapMs),
    timeOfDayBlocks: timeBlockBuckets.map((b) => ({
      key: b.key,
      label: b.label,
      hourRange: b.hourRange,
      count: b.logs.length,
      passCount: b.passCount,
      retentionPercent: retentionPct(b.passCount, b.logs.length),
      avgResponseSeconds: avgResponseSecondsForLogs(b.logs, idleCapMs),
    })),
    hourlyTendencies: hourBuckets.map((h) => ({
      hour: h.hour,
      label: h.label,
      count: h.logs.length,
      passCount: h.passCount,
      retentionPercent: retentionPct(h.passCount, h.logs.length),
      avgResponseSeconds: avgResponseSecondsForLogs(h.logs, idleCapMs),
    })),
    weekdayTendencies: weekdayBuckets.map((w) => ({
      weekdayIndex: w.weekdayIndex,
      label: w.label,
      shortLabel: w.shortLabel,
      count: w.logs.length,
      passCount: w.passCount,
      retentionPercent: retentionPct(w.passCount, w.logs.length),
      avgResponseSeconds: avgResponseSecondsForLogs(w.logs, idleCapMs),
      studyMinutes: round1(w.studyMs / 60_000),
    })),
    speedVsAccuracy: speedBuckets.map((s) => ({
      label: s.label,
      count: s.logs.length,
      retentionPercent: retentionPct(s.passCount, s.logs.length),
      easyPercent: roundPct(s.easyCount, s.logs.length),
      forgotPercent: roundPct(s.forgotCount, s.logs.length),
    })),
    sessionLengthDistribution: sessionLenBuckets.map((s) => ({
      label: s.label,
      sessionCount: s.sessionCount,
      avgRetentionPercent: retentionPct(s.passes, s.reviews),
    })),
  }

  // 5. Calendar Heatmap (last 365 logical days)
  const rawHeatmap: Array<{ dayStartMs: number; reviews: number; cappedMs: number }> = []
  let hmCursor = todayStartMs
  let maxHeatmapReviews = 0
  for (let i = 0; i < 365; i++) {
    const st = allTimeDayStats.get(hmCursor)
    const reviews = st?.count ?? 0
    if (reviews > maxHeatmapReviews) maxHeatmapReviews = reviews
    rawHeatmap.unshift({
      dayStartMs: hmCursor,
      reviews,
      cappedMs: st?.cappedMs ?? 0,
    })
    hmCursor = prevLogicalDayStart(hmCursor, options.dayStartHour)
  }

  const heatmapDays: HeatmapDay[] = rawHeatmap.map((d) => ({
    dayStartMs: d.dayStartMs,
    isoDate: todayIsoDate(new Date(d.dayStartMs)),
    label: formatFullDay(d.dayStartMs),
    reviews: d.reviews,
    studyMinutes: round1(d.cappedMs / 60_000),
    goalMet: d.reviews >= options.dailyCardGoal,
    level: computeHeatmapLevel(d.reviews, options.dailyCardGoal, maxHeatmapReviews),
  }))

  // 6. Card & FSRS Distributions + 30-Day Workload Forecast
  const stateCounts = {
    new: 0,
    learning: 0,
    relearning: 0,
    young: 0,
    mature: 0,
    suspended: 0,
  }
  const intervalCounts = [0, 0, 0, 0, 0, 0, 0]
  const stabilityCounts = [0, 0, 0, 0, 0]
  const difficultyCounts = [0, 0, 0, 0, 0]
  let reviewedActiveCount = 0
  let difficultyTotalCount = 0

  const cardTypeCounts: Record<CardType, number> = {
    basic: 0,
    cloze: 0,
    multiline: 0,
    list: 0,
    ordered_list: 0,
    image_occlusion: 0,
    table: 0,
  }
  const directionCounts: Record<CardDirection, number> = {
    forward: 0,
    reverse: 0,
    bidirectional: 0,
  }

  // Forecast setup
  const forecastDayStarts: number[] = []
  let fCursor = todayStartMs
  for (let i = 0; i < 30; i++) {
    forecastDayStarts.push(fCursor)
    fCursor = nextLogicalDayStart(fCursor, options.dayStartHour)
  }
  const todayEndMs = forecastDayStarts[1]
  const forecastMap = new Map<number, { matureDue: number; youngDue: number }>()
  for (const ds of forecastDayStarts) {
    forecastMap.set(ds, { matureDue: 0, youngDue: 0 })
  }

  for (const c of scopedCards) {
    cardTypeCounts[c.cardType] += 1
    directionCounts[c.direction] += 1

    if (c.suspended) {
      stateCounts.suspended += 1
      continue
    }

    if (c.fsrsState === 'new') {
      stateCounts.new += 1
    } else if (c.fsrsState === 'learning') {
      stateCounts.learning += 1
    } else if (c.fsrsState === 'relearning') {
      stateCounts.relearning += 1
    } else if (c.scheduledDays >= 21) {
      stateCounts.mature += 1
    } else {
      stateCounts.young += 1
    }

    if (c.reps > 0) {
      reviewedActiveCount += 1
      const iv = c.scheduledDays
      const ivIdx =
        iv < 1
          ? 0
          : iv <= 3
            ? 1
            : iv <= 7
              ? 2
              : iv <= 21
                ? 3
                : iv <= 60
                  ? 4
                  : iv <= 180
                    ? 5
                    : 6
      intervalCounts[ivIdx] += 1

      const st = c.stability
      const stIdx = st < 1 ? 0 : st < 7 ? 1 : st < 30 ? 2 : st < 90 ? 3 : 4
      stabilityCounts[stIdx] += 1

      if (c.difficulty > 0) {
        difficultyTotalCount += 1
        const diff = c.difficulty
        const dIdx = diff < 3 ? 0 : diff < 5 ? 1 : diff < 7 ? 2 : diff < 9 ? 3 : 4
        difficultyCounts[dIdx] += 1
      }
    }

    if (c.fsrsState !== 'new' && !disabledRemIds.has(c.remId)) {
      const isMature = c.fsrsState === 'review' && c.scheduledDays >= 21
      const bucketDayMs =
        c.dueAt < todayEndMs
          ? todayStartMs
          : getLogicalDayStartMs(c.dueAt, options.dayStartHour)
      const fBucket = forecastMap.get(bucketDayMs)
      if (fBucket) {
        if (isMature) fBucket.matureDue += 1
        else fBucket.youngDue += 1
      }
    }
  }

  const totalScopedCards = scopedCards.length
  const stateDistribution: StateDistributionItem[] = (
    [
      ['mature', 'Mature'],
      ['young', 'Young'],
      ['learning', 'Learning'],
      ['relearning', 'Relearning'],
      ['new', 'New'],
      ['suspended', 'Suspended'],
    ] as Array<[StateDistributionItem['state'], string]>
  ).map(([state, label]) => ({
    state,
    label,
    count: stateCounts[state],
    percent: roundPct(stateCounts[state], totalScopedCards),
  }))

  const intervalDistribution = buildDistributionBins(
    ['<1d', '1-3d', '4-7d', '8-21d', '22-60d', '61-180d', '180d+'],
    intervalCounts,
    reviewedActiveCount,
  )
  const stabilityDistribution = buildDistributionBins(
    ['<1d', '1-7d', '7-30d', '30-90d', '90d+'],
    stabilityCounts,
    reviewedActiveCount,
  )
  const difficultyDistribution = buildDistributionBins(
    ['1-2', '3-4', '5-6', '7-8', '9-10'],
    difficultyCounts,
    difficultyTotalCount,
  )

  const cardTypeDistribution: CardTypeDistributionItem[] = (
    [
      ['basic', 'Basic'],
      ['cloze', 'Cloze'],
      ['multiline', 'Multiline'],
      ['list', 'List'],
      ['ordered_list', 'Ordered List'],
      ['image_occlusion', 'Image Occlusion'],
      ['table', 'Table'],
    ] as Array<[CardType, string]>
  ).map(([type, label]) => ({
    type,
    label,
    count: cardTypeCounts[type],
    percent: roundPct(cardTypeCounts[type], totalScopedCards),
  }))

  const directionDistribution: DirectionDistributionItem[] = (
    [
      ['forward', 'Forward'],
      ['reverse', 'Reverse'],
      ['bidirectional', 'Bidirectional'],
    ] as Array<[CardDirection, string]>
  ).map(([direction, label]) => ({
    direction,
    label,
    count: directionCounts[direction],
    percent: roundPct(directionCounts[direction], totalScopedCards),
  }))

  const futureDueForecast: FutureDuePoint[] = forecastDayStarts.map((dayStartMs, dayIndex) => {
    const counts = forecastMap.get(dayStartMs) ?? { matureDue: 0, youngDue: 0 }
    return {
      dayIndex,
      dayStartMs,
      label: dayIndex === 0 ? 'Today' : formatShortDay(dayStartMs),
      matureDue: counts.matureDue,
      youngDue: counts.youngDue,
      totalDue: counts.matureDue + counts.youngDue,
    }
  })

  return {
    options,
    summary,
    decks,
    globalHardestCards,
    retention,
    tendencies,
    heatmapDays,
    distributions: {
      stateDistribution,
      intervalDistribution,
      stabilityDistribution,
      difficultyDistribution,
      cardTypeDistribution,
      directionDistribution,
      futureDueForecast,
    },
  }
}
