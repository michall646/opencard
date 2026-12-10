import {
  getLogicalDayStartMs,
  getScopeQueueStatus,
  type QueueDeferralReason,
} from '@/db/cardRepository'
import type { SchedulerSettings } from '@/lib/settingsStore'
import {
  buildActiveChildrenMap,
  collectSubtreeIds,
  getDeckDisabledState,
  getDisabledDeckRemIds,
} from '@/lib/tree'
import type { Card, ExamPlan, Rem, RemColor, ReviewLog } from '@/types/domain'

export interface DeckStat {
  remId: string
  title: string
  icon?: string | null
  iconColor?: RemColor | null
  totalCards: number
  activeCards: number
  dueCount: number
  dueNewCount: number
  dueReviewCount: number
  matureCount: number
  deferredByExamCount: number
  deferredByDailyLimitCount: number
  deferralReason: QueueDeferralReason
  isDisabled: boolean
  selfDisabled: boolean
  disabledByFolderId: string | null
  disabledByFolderTitle: string | null
}

export interface DailyActivityPoint {
  dayStartMs: number
  label: string
  count: number
}

export interface FlashcardStats {
  totalDue: number
  dueNewCount: number
  dueReviewCount: number
  deferredByExamCount: number
  deferredByDailyLimitCount: number
  deferralReason: QueueDeferralReason
  reviewedToday: number
  accuracyToday: number | null
  studyMinutesToday: number
  streakDays: number
  totalCards: number
  activeCards: number
  matureCount: number
  learningCount: number
  newCount: number
  suspendedCount: number
  disabledCount: number
  disabledDeckCount: number
  masteredPercent: number
  dailyHistory: DailyActivityPoint[]
  decks: DeckStat[]
}

const DAY_MS = 86_400_000

function prevLogicalDayStart(dayStartMs: number, dayStartHour: number): number {
  // Stepping back 12h lands cleanly inside the previous calendar day regardless of DST.
  return getLogicalDayStartMs(dayStartMs - DAY_MS / 2, dayStartHour)
}

function formatShortDay(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })
}

export function computeFlashcardStats(params: {
  allRems: Rem[]
  allCards: Card[]
  reviewLogs: ReviewLog[]
  activeExamPlans: ExamPlan[]
  scheduler: SchedulerSettings
  buriedCardIds?: Set<string>
  now?: number
}): FlashcardStats {
  const now = params.now ?? Date.now()
  const { allRems, allCards, reviewLogs, activeExamPlans, scheduler, buriedCardIds } = params
  const dayStartHour = scheduler.dayStartHour ?? 4
  const todayStartMs = getLogicalDayStartMs(now, dayStartHour)

  const queueStatus = getScopeQueueStatus({
    allRems,
    allCards,
    activeExamPlans,
    burySiblings: scheduler.burySiblings,
    dailyNewLimit: scheduler.dailyNewLimit,
    dailyReviewLimit: scheduler.dailyReviewLimit,
    reviewOrder: scheduler.reviewOrder,
    newReviewMix: scheduler.newReviewMix,
    dayStartHour,
    todayReviewLogs: reviewLogs,
    buriedCardIds,
    now,
  })
  const queue = queueStatus.queue

  const dueNewCount = queue.filter((c) => c.reps === 0).length
  const dueReviewCount = queue.length - dueNewCount

  const todayLogs = reviewLogs.filter((l) => l.reviewedAt >= todayStartMs)
  const reviewedToday = todayLogs.length
  const passedToday = todayLogs.filter((l) => l.rating >= 2).length
  const accuracyToday =
    reviewedToday > 0 ? Math.round((passedToday / reviewedToday) * 100) : null
  const studyMinutesToday = Math.round(
    todayLogs.reduce((sum, l) => sum + Math.max(0, l.elapsedMs), 0) / 60_000,
  )

  const dayCounts = new Map<number, number>()
  for (const log of reviewLogs) {
    const bucket = getLogicalDayStartMs(log.reviewedAt, dayStartHour)
    dayCounts.set(bucket, (dayCounts.get(bucket) ?? 0) + 1)
  }

  let streakDays = 0
  let cursor = dayCounts.has(todayStartMs)
    ? todayStartMs
    : prevLogicalDayStart(todayStartMs, dayStartHour)
  while (dayCounts.has(cursor)) {
    streakDays += 1
    cursor = prevLogicalDayStart(cursor, dayStartHour)
  }

  const dailyHistory: DailyActivityPoint[] = []
  let histCursor = todayStartMs
  for (let i = 0; i < 14; i++) {
    dailyHistory.unshift({
      dayStartMs: histCursor,
      label: formatShortDay(histCursor),
      count: dayCounts.get(histCursor) ?? 0,
    })
    histCursor = prevLogicalDayStart(histCursor, dayStartHour)
  }

  const activeCards = allCards.filter((c) => c.deletedAt === null)
  const disabledRemIds = getDisabledDeckRemIds(allRems)
  let matureCount = 0
  let learningCount = 0
  let newCount = 0
  let suspendedCount = 0
  let disabledCount = 0

  for (const card of activeCards) {
    if (disabledRemIds.has(card.remId)) {
      disabledCount += 1
    } else if (card.suspended) {
      suspendedCount += 1
    } else if (card.fsrsState === 'new') {
      newCount += 1
    } else if (card.fsrsState === 'review' && card.scheduledDays >= 21) {
      matureCount += 1
    } else {
      learningCount += 1
    }
  }

  const activeStudyCards = activeCards.length - suspendedCount - disabledCount
  const masteredPercent =
    activeStudyCards > 0
      ? Math.round((matureCount / activeStudyCards) * 100)
      : 0

  const activeChildrenMap = buildActiveChildrenMap(allRems)
  const documents = allRems.filter(
    (r) => r.deletedAt === null && r.type === 'document',
  )
  const decks: DeckStat[] = []

  for (const doc of documents) {
    const subtree = new Set(
      collectSubtreeIds(allRems, doc.id, activeChildrenMap),
    )
    const docCards = activeCards.filter((c) => subtree.has(c.remId))
    if (docCards.length === 0) continue

    const docQueueStatus = getScopeQueueStatus({
      allRems,
      allCards,
      scopeRemId: doc.id,
      activeExamPlans,
      burySiblings: scheduler.burySiblings,
      dailyNewLimit: scheduler.dailyNewLimit,
      dailyReviewLimit: scheduler.dailyReviewLimit,
      reviewOrder: scheduler.reviewOrder,
      newReviewMix: scheduler.newReviewMix,
      dayStartHour,
      todayReviewLogs: reviewLogs,
      buriedCardIds,
      now,
      childrenByParent: activeChildrenMap,
      disabledRemIds,
    })
    const docQueue = docQueueStatus.queue

    const docDueNew = docQueue.filter((c) => c.reps === 0).length
    const docMature = docCards.filter(
      (c) => !c.suspended && c.fsrsState === 'review' && c.scheduledDays >= 21,
    ).length

    const disabledState = getDeckDisabledState(allRems, doc.id)

    decks.push({
      remId: doc.id,
      title: doc.content.trim() || 'Untitled',
      icon: doc.icon ?? null,
      iconColor: doc.iconColor ?? null,
      totalCards: docCards.length,
      activeCards: docQueueStatus.totalActiveCards,
      dueCount: docQueue.length,
      dueNewCount: docDueNew,
      dueReviewCount: docQueue.length - docDueNew,
      matureCount: docMature,
      deferredByExamCount: docQueueStatus.deferredByExamCount,
      deferredByDailyLimitCount: docQueueStatus.deferredByDailyLimitCount,
      deferralReason: docQueueStatus.deferralReason,
      isDisabled: disabledState.isDisabled,
      selfDisabled: disabledState.selfDisabled,
      disabledByFolderId: disabledState.inheritedFrom?.id ?? null,
      disabledByFolderTitle: disabledState.inheritedFrom
        ? disabledState.inheritedFrom.content.trim() || 'Untitled'
        : null,
    })
  }

  decks.sort(
    (a, b) =>
      Number(a.isDisabled) - Number(b.isDisabled) ||
      b.dueCount - a.dueCount ||
      b.totalCards - a.totalCards ||
      a.title.localeCompare(b.title),
  )

  return {
    totalDue: queue.length,
    dueNewCount,
    dueReviewCount,
    deferredByExamCount: queueStatus.deferredByExamCount,
    deferredByDailyLimitCount: queueStatus.deferredByDailyLimitCount,
    deferralReason: queueStatus.deferralReason,
    reviewedToday,
    accuracyToday,
    studyMinutesToday,
    streakDays,
    totalCards: activeCards.length,
    activeCards: activeStudyCards,
    matureCount,
    learningCount,
    newCount,
    suspendedCount,
    disabledCount,
    disabledDeckCount: decks.filter((d) => d.isDisabled).length,
    masteredPercent,
    dailyHistory,
    decks,
  }
}
