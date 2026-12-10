import { describe, expect, it } from 'vitest'
import {
  computeCardRetrievability,
  computeDetailedStats,
} from './detailedStats'
import type {
  Card,
  Exam,
  PomodoroLog,
  Rem,
  ReviewLog,
} from '@/types/domain'

const DAY_MS = 86_400_000
const MIN_MS = 60_000

function makeRem(
  id: string,
  parentId: string | null,
  type: Rem['type'],
  content: string,
): Rem {
  return {
    id,
    parentId,
    orderKey: 'a0',
    type,
    content,
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '0',
    deletedAt: null,
  }
}

function makeCard(
  overrides: Partial<Card> & { id: string; remId: string },
): Card {
  return {
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: `Prompt ${overrides.id}`,
    answer: `Answer ${overrides.id}`,
    fsrsState: 'new',
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    dueAt: 0,
    lastReviewedAt: null,
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
    ...overrides,
  }
}

describe('computeCardRetrievability', () => {
  it('computes FSRS power-law forgetting curve and handles new/learning fallbacks', () => {
    const now = new Date(2026, 5, 15, 12, 0, 0).getTime()

    const newCard = makeCard({ id: 'new', remId: 'r1', fsrsState: 'new' })
    expect(computeCardRetrievability(newCard, now)).toBe(0)

    const learningNoStability = makeCard({
      id: 'learn',
      remId: 'r1',
      fsrsState: 'learning',
      reps: 1,
    })
    expect(computeCardRetrievability(learningNoStability, now)).toBe(0.6)

    // At t === S, FSRS R(S, S) = (1 + 19/81)^(-0.5) = 0.9
    const reviewed = makeCard({
      id: 'rev',
      remId: 'r1',
      fsrsState: 'review',
      reps: 3,
      stability: 10,
      lastReviewedAt: now - 10 * DAY_MS,
    })
    expect(computeCardRetrievability(reviewed, now)).toBeCloseTo(0.9, 5)
  })
})

describe('computeDetailedStats', () => {
  it('handles empty inputs gracefully', () => {
    const now = new Date(2026, 5, 15, 12, 0, 0).getTime()
    const stats = computeDetailedStats({
      allRems: [],
      allCards: [],
      reviewLogs: [],
      pomoLogs: [],
      exams: [],
      options: { now, range: '30d' },
    })

    expect(stats.summary.totalReviews).toBe(0)
    expect(stats.summary.uniqueCardsStudied).toBe(0)
    expect(stats.summary.totalStudyMs).toBe(0)
    expect(stats.summary.avgReviewSeconds).toBe(0)
    expect(stats.summary.medianReviewSeconds).toBe(0)
    expect(stats.summary.totalSessions).toBe(0)
    expect(stats.summary.avgExamScore).toBeNull()
    expect(stats.summary.currentStreakDays).toBe(0)
    expect(stats.summary.longestStreakDays).toBe(0)
    expect(stats.summary.personalBests.bestDayReviews.count).toBe(0)
    expect(stats.decks).toEqual([])
    expect(stats.globalHardestCards).toEqual([])
    expect(stats.retention.overallRetentionPercent).toBeNull()
    expect(stats.retention.longitudinalTrends).toHaveLength(30)
    expect(stats.heatmapDays).toHaveLength(365)
    expect(stats.heatmapDays.every((d) => d.level === 0 && !d.goalMet)).toBe(true)
    expect(stats.distributions.futureDueForecast).toHaveLength(30)
    expect(stats.distributions.futureDueForecast.every((d) => d.totalDue === 0)).toBe(true)
  })

  it('computes deck knowledge, folder breadcrumbs, scope filtering, and hardest cards', () => {
    const now = new Date(2026, 5, 15, 14, 0, 0).getTime()
    const rems: Rem[] = [
      makeRem('f-med', null, 'folder', 'Medicine'),
      makeRem('f-anat', 'f-med', 'folder', 'Anatomy'),
      makeRem('doc-heart', 'f-anat', 'document', 'Heart'),
      makeRem('b-h1', 'doc-heart', 'bullet', 'Valves'),
      makeRem('b-h2', 'doc-heart', 'bullet', 'Chambers'),
      makeRem('b-h3', 'doc-heart', 'bullet', 'Aorta'),
      makeRem('b-h4', 'doc-heart', 'bullet', 'Ventricles'),
      makeRem('doc-history', null, 'document', 'World History'),
      makeRem('b-his1', 'doc-history', 'bullet', 'Rome'),
    ]

    const cards: Card[] = [
      // Heart: 1 mature, 1 young, 1 learning, 1 new, 1 suspended
      makeCard({
        id: 'h-mature',
        remId: 'b-h1',
        fsrsState: 'review',
        scheduledDays: 30,
        stability: 30,
        difficulty: 4.5,
        reps: 5,
        lapses: 0,
        lastReviewedAt: now - 30 * DAY_MS, // R = 0.9
        dueAt: now + 5 * DAY_MS,
      }),
      makeCard({
        id: 'h-young',
        remId: 'b-h2',
        fsrsState: 'review',
        scheduledDays: 10,
        stability: 10,
        difficulty: 7.5,
        reps: 4,
        lapses: 3,
        lastReviewedAt: now - 10 * DAY_MS, // R = 0.9
        dueAt: now - 1000, // due
      }),
      makeCard({
        id: 'h-learn',
        remId: 'b-h3',
        fsrsState: 'learning',
        scheduledDays: 0,
        stability: 2,
        difficulty: 8.5,
        reps: 2,
        lapses: 3,
        lastReviewedAt: now - 2 * DAY_MS,
        dueAt: now - 500, // due
      }),
      makeCard({
        id: 'h-new',
        remId: 'b-h4',
        fsrsState: 'new',
        dueAt: now - 100, // due
      }),
      makeCard({
        id: 'h-susp',
        remId: 'b-h1',
        fsrsState: 'review',
        scheduledDays: 50,
        suspended: true,
        dueAt: now - 100,
      }),
      // History: 1 mature
      makeCard({
        id: 'his-1',
        remId: 'b-his1',
        cardType: 'cloze',
        direction: 'reverse',
        fsrsState: 'review',
        scheduledDays: 40,
        stability: 40,
        difficulty: 3,
        reps: 4,
        lapses: 5,
        lastReviewedAt: now - 40 * DAY_MS,
        dueAt: now + 10 * DAY_MS,
      }),
    ]

    const logs: ReviewLog[] = [
      { id: 'l1', cardId: 'h-mature', rating: 3, elapsedMs: 5000, reviewedAt: now - 200_000, stateBefore: 'review', stateAfter: 'review' },
      { id: 'l2', cardId: 'h-young', rating: 1, elapsedMs: 10_000, reviewedAt: now - 100_000, stateBefore: 'review', stateAfter: 'relearning' },
      { id: 'l3', cardId: 'his-1', rating: 4, elapsedMs: 3000, reviewedAt: now - 50_000, stateBefore: 'review', stateAfter: 'review' },
    ]

    const pomos: PomodoroLog[] = [
      { id: 'p1', targetRemId: 'doc-heart', durationSec: 1500, cardsReviewed: 10, completedAt: now - 60_000 },
      { id: 'p2', targetRemId: 'doc-history', durationSec: 900, cardsReviewed: 5, completedAt: now - 30_000 },
    ]

    const exams: Exam[] = [
      { id: 'e1', title: 'Heart Exam', scopeRemIds: ['doc-heart'], questionLimit: 10, timeLimitSec: null, score: 85, startedAt: now - 120_000, completedAt: now - 10_000 },
      { id: 'e2', title: 'Incomplete', scopeRemIds: ['doc-heart'], questionLimit: 10, timeLimitSec: null, score: null, startedAt: now - 5_000, completedAt: null },
      { id: 'e3', title: 'History Exam', scopeRemIds: ['doc-history'], questionLimit: 10, timeLimitSec: null, score: 50, startedAt: now - 120_000, completedAt: now - 10_000 },
    ]

    const scoped = computeDetailedStats({
      allRems: rems,
      allCards: cards,
      reviewLogs: logs,
      pomoLogs: pomos,
      exams,
      options: { scopeRemId: 'f-med', range: '30d', now },
    })

    expect(scoped.decks).toHaveLength(1)
    const heart = scoped.decks[0]
    expect(heart.title).toBe('Heart')
    expect(heart.folderPath).toEqual(['Medicine', 'Anatomy'])
    expect(heart.totalCards).toBe(5)
    expect(heart.activeCards).toBe(4)
    expect(heart.matureCount).toBe(1)
    expect(heart.youngCount).toBe(1)
    expect(heart.learningCount).toBe(1)
    expect(heart.newCount).toBe(1)
    expect(heart.suspendedCount).toBe(1)
    expect(heart.dueCount).toBe(3)
    expect(heart.masteryPercent).toBe(25)
    expect(heart.retentionPercent).toBe(50) // 1 pass (l1), 1 fail (l2)
    expect(heart.avgStabilityDays).toBe(14) // (30 + 10 + 2) / 3
    expect(heart.avgDifficulty).toBe(6.8) // (4.5 + 7.5 + 8.5) / 3 = 6.833 -> 6.8
    expect(heart.knowledgeScorePercent).toBeGreaterThan(0)
    expect(heart.knowledgeScorePercent).toBeLessThan(100)

    // Hardest card tie-breaker: h-learn and h-young both have 3 lapses, h-learn has higher difficulty (8.5 > 7.5)
    expect(heart.hardestCards[0].cardId).toBe('h-learn')
    expect(heart.hardestCards[1].cardId).toBe('h-young')
    expect(heart.hardestCards[1].retentionPercent).toBe(0)

    // Scoped pomos & completed exams only
    expect(scoped.summary.totalPomodoroSessions).toBe(1)
    expect(scoped.summary.totalPomodoroMinutes).toBe(25)
    expect(scoped.summary.totalExamsCompleted).toBe(1)
    expect(scoped.summary.avgExamScore).toBe(85)
    expect(scoped.summary.totalReviews).toBe(2)

    // Unscoped includes History too
    const unscoped = computeDetailedStats({
      allRems: rems,
      allCards: cards,
      reviewLogs: logs,
      pomoLogs: pomos,
      exams,
      options: { scopeRemId: null, range: '30d', now },
    })
    expect(unscoped.decks).toHaveLength(2)
    expect(unscoped.globalHardestCards[0].cardId).toBe('his-1') // 5 lapses
    expect(unscoped.summary.totalExamsCompleted).toBe(2)
    expect(unscoped.summary.avgExamScore).toBe(67.5)
  })

  it('caps idle outliers, skips 0ms logs in speed averages, and bins speed vs accuracy', () => {
    const now = new Date(2026, 5, 15, 14, 0, 0).getTime()
    const logs: ReviewLog[] = [
      { id: '1', cardId: 'c1', rating: 4, elapsedMs: 2_000, reviewedAt: now - 40_000, stateBefore: 'review', stateAfter: 'review' },
      { id: '2', cardId: 'c1', rating: 3, elapsedMs: 4_000, reviewedAt: now - 30_000, stateBefore: 'review', stateAfter: 'review' },
      { id: '3', cardId: 'c1', rating: 1, elapsedMs: 300_000, reviewedAt: now - 20_000, stateBefore: 'review', stateAfter: 'relearning' }, // capped at 90s
      { id: '4', cardId: 'c1', rating: 1, elapsedMs: 0, reviewedAt: now - 10_000, stateBefore: 'learning', stateAfter: 'relearning' }, // untimed
    ]

    const stats = computeDetailedStats({
      allRems: [],
      allCards: [],
      reviewLogs: logs,
      options: { idleCapSeconds: 90, now },
    })

    expect(stats.summary.totalStudyMs).toBe(2_000 + 4_000 + 90_000)
    expect(stats.summary.rawTotalStudyMs).toBe(2_000 + 4_000 + 300_000)
    expect(stats.summary.avgReviewSeconds).toBe(32) // (2 + 4 + 90) / 3
    expect(stats.summary.medianReviewSeconds).toBe(4)

    const lt3 = stats.tendencies.speedVsAccuracy.find((b) => b.label === '<3s')!
    const s3to6 = stats.tendencies.speedVsAccuracy.find((b) => b.label === '3-6s')!
    const s25plus = stats.tendencies.speedVsAccuracy.find((b) => b.label === '25s+')!
    expect(lt3.count).toBe(1)
    expect(lt3.easyPercent).toBe(100)
    expect(s3to6.count).toBe(1)
    expect(s3to6.retentionPercent).toBe(100)
    expect(s25plus.count).toBe(1)
    expect(s25plus.forgotPercent).toBe(100)
  })

  it('groups sessions, computes fatigue by minutes and position, and session length distribution', () => {
    const base = new Date(2026, 5, 15, 10, 0, 0).getTime()
    // Session 1: 12 cards from t=0 to t=12m (gap <= 15m), total capped duration = 12 * 30s = 6m
    const session1Logs: ReviewLog[] = Array.from({ length: 12 }, (_, i) => ({
      id: `s1-${i}`,
      cardId: `c-${i}`,
      rating: i < 10 ? 3 : 1, // first 10 pass, cards 11-12 fail
      elapsedMs: 30_000,
      reviewedAt: base + i * MIN_MS,
      stateBefore: 'review' as const,
      stateAfter: i < 10 ? ('review' as const) : ('relearning' as const),
    }))

    // Session 2: 20 minutes later (new session), 2 cards, 1m each = 2m
    const s2Base = base + 32 * MIN_MS
    const session2Logs: ReviewLog[] = [
      { id: 's2-0', cardId: 'c-20', rating: 3, elapsedMs: 60_000, reviewedAt: s2Base, stateBefore: 'review', stateAfter: 'review' },
      { id: 's2-1', cardId: 'c-21', rating: 3, elapsedMs: 60_000, reviewedAt: s2Base + MIN_MS, stateBefore: 'review', stateAfter: 'review' },
    ]

    const stats = computeDetailedStats({
      allRems: [],
      allCards: [],
      reviewLogs: [...session1Logs, ...session2Logs],
      options: { sessionGapMinutes: 15, now: s2Base + 5 * MIN_MS },
    })

    expect(stats.summary.totalSessions).toBe(2)
    expect(stats.summary.longestSessionCards).toBe(12)
    expect(stats.summary.longestSessionMinutes).toBe(6)
    expect(stats.summary.avgSessionMinutes).toBe(4) // (6 + 2) / 2
    expect(stats.summary.avgCardsPerSession).toBe(7) // 14 / 2

    const pos1to10 = stats.tendencies.sessionFatigueByPosition.find((b) => b.label === '1-10')!
    const pos11to20 = stats.tendencies.sessionFatigueByPosition.find((b) => b.label === '11-20')!
    expect(pos1to10.count).toBe(12) // 10 from s1 + 2 from s2
    expect(pos1to10.retentionPercent).toBe(100)
    expect(pos11to20.count).toBe(2)
    expect(pos11to20.retentionPercent).toBe(0)

    const min0to5 = stats.tendencies.sessionFatigueByMinutes.find((b) => b.label === '0-5m')!
    const min5to10 = stats.tendencies.sessionFatigueByMinutes.find((b) => b.label === '5-10m')!
    const min10to15 = stats.tendencies.sessionFatigueByMinutes.find((b) => b.label === '10-15m')!
    expect(min0to5.count).toBe(7) // s1 indices 0..4 + s2 0..1
    expect(min5to10.count).toBe(5) // s1 indices 5..9
    expect(min10to15.count).toBe(2) // s1 indices 10..11

    const lenLt5 = stats.tendencies.sessionLengthDistribution.find((b) => b.label === '<5m')!
    const len5to15 = stats.tendencies.sessionLengthDistribution.find((b) => b.label === '5-15m')!
    expect(lenLt5.sessionCount).toBe(1)
    expect(len5to15.sessionCount).toBe(1)
  })

  it('computes logical-day streaks, personal bests, weekly goal, and 365-day heatmap', () => {
    // Wednesday June 10, 2026 09:00 AM
    const now = new Date(2026, 5, 10, 9, 0, 0).getTime()
    // 1:30 AM June 10 belongs to June 9 logical day when dayStartHour = 4!
    const jun9Late = new Date(2026, 5, 10, 1, 30, 0).getTime()
    const jun8 = new Date(2026, 5, 8, 12, 0, 0).getTime() // Mon of this week!
    // Older 4-day streak: May 1..4
    const mayLogs: ReviewLog[] = [1, 2, 3, 4].map((d) => ({
      id: `may-${d}`,
      cardId: 'c1',
      rating: 3,
      elapsedMs: 10_000,
      reviewedAt: new Date(2026, 4, d, 12, 0, 0).getTime(),
      stateBefore: 'new',
      stateAfter: 'learning',
    }))

    // 5 reviews on Jun 8 (best day)
    const jun8Logs: ReviewLog[] = Array.from({ length: 5 }, (_, i) => ({
      id: `j8-${i}`,
      cardId: `c-${i}`,
      rating: 3,
      elapsedMs: 60_000,
      reviewedAt: jun8 + i * 1000,
      stateBefore: 'review',
      stateAfter: 'review',
    }))

    const stats = computeDetailedStats({
      allRems: [],
      allCards: [],
      reviewLogs: [
        ...mayLogs,
        ...jun8Logs,
        { id: 'j9', cardId: 'c1', rating: 3, elapsedMs: 20_000, reviewedAt: jun9Late, stateBefore: 'review', stateAfter: 'review' },
      ],
      options: {
        dayStartHour: 4,
        dailyCardGoal: 5,
        weeklyDaysGoal: 5,
        now,
      },
    })

    // No reviews yet on June 10, but June 9 + June 8 = 2-day current streak!
    expect(stats.summary.todayCards).toBe(0)
    expect(stats.summary.currentStreakDays).toBe(2)
    expect(stats.summary.longestStreakDays).toBe(4)
    expect(stats.summary.weeklyGoalProgress).toEqual({
      daysStudiedThisWeek: 2, // Mon Jun 8 & Tue Jun 9
      weeklyDaysGoal: 5,
      percent: 40,
    })
    expect(stats.summary.personalBests.bestDayReviews.count).toBe(5)
    expect(stats.summary.personalBests.bestDayMinutes.minutes).toBe(5)

    expect(stats.heatmapDays).toHaveLength(365)
    const todayHm = stats.heatmapDays[364]
    const jun9Hm = stats.heatmapDays[363]
    const jun8Hm = stats.heatmapDays[362]
    expect(todayHm.reviews).toBe(0)
    expect(jun9Hm.reviews).toBe(1)
    expect(jun9Hm.goalMet).toBe(false)
    expect(jun8Hm.reviews).toBe(5)
    expect(jun8Hm.goalMet).toBe(true)
    expect(jun8Hm.level).toBeGreaterThanOrEqual(3)
  })

  it('computes retention splits, rating breakdowns, longitudinal trends, tendencies, and distributions', () => {
    // Monday June 15, 2026 14:00
    const now = new Date(2026, 5, 15, 14, 0, 0).getTime()
    const cards: Card[] = [
      makeCard({ id: 'c-mat', remId: 'r1', fsrsState: 'review', scheduledDays: 45, stability: 50, difficulty: 2.5, reps: 6, dueAt: now + 5 * DAY_MS }),
      makeCard({ id: 'c-yng', remId: 'r1', fsrsState: 'review', scheduledDays: 5, stability: 5, difficulty: 6.5, reps: 3, dueAt: now - 2 * DAY_MS }), // overdue -> dayIndex 0
      makeCard({ id: 'c-lrn', remId: 'r1', cardType: 'multiline', direction: 'bidirectional', fsrsState: 'learning', scheduledDays: 0, stability: 0.5, difficulty: 9.2, reps: 1, dueAt: now + 2 * DAY_MS }),
      makeCard({ id: 'c-new', remId: 'r1', cardType: 'cloze', direction: 'forward', fsrsState: 'new', dueAt: now }),
    ]

    const logs: ReviewLog[] = [
      // 60 days ago (tests weekly aggregation in 'all' range)
      { id: 'old', cardId: 'c-mat', rating: 3, elapsedMs: 5000, reviewedAt: now - 60 * DAY_MS, stateBefore: 'review', stateAfter: 'review' },
      // Morning (08:00)
      { id: 'm1', cardId: 'c-mat', rating: 4, elapsedMs: 4000, reviewedAt: new Date(2026, 5, 15, 8, 30).getTime(), stateBefore: 'review', stateAfter: 'review' },
      // Afternoon (14:00)
      { id: 'a1', cardId: 'c-yng', rating: 1, elapsedMs: 8000, reviewedAt: new Date(2026, 5, 15, 13, 30).getTime(), stateBefore: 'review', stateAfter: 'relearning' },
      // Evening (19:00)
      { id: 'e1', cardId: 'c-lrn', rating: 2, elapsedMs: 6000, reviewedAt: new Date(2026, 5, 14, 19, 0).getTime(), stateBefore: 'learning', stateAfter: 'learning' },
      // Night (23:00)
      { id: 'n1', cardId: 'c-new', rating: 3, elapsedMs: 5000, reviewedAt: new Date(2026, 5, 13, 23, 0).getTime(), stateBefore: 'new', stateAfter: 'learning' },
    ]

    const statsAll = computeDetailedStats({
      allRems: [],
      allCards: cards,
      reviewLogs: logs,
      options: { range: 'all', now },
    })

    // Retention: 4 passes / 5 total = 80%
    expect(statsAll.retention.overallRetentionPercent).toBe(80)
    expect(statsAll.retention.matureRetentionPercent).toBe(100) // old, m1
    expect(statsAll.retention.youngRetentionPercent).toBe(0) // a1
    expect(statsAll.retention.learningRetentionPercent).toBe(100) // e1, n1
    expect(statsAll.retention.trueRetentionPercent).toBe(66.7) // 2 / 3 review-state logs

    expect(statsAll.retention.ratingBreakdownOverall.total).toBe(5)
    expect(statsAll.retention.ratingBreakdownOverall.forgot.count).toBe(1)
    expect(statsAll.retention.ratingBreakdownOverall.hard.count).toBe(1)
    expect(statsAll.retention.ratingBreakdownOverall.good.count).toBe(2)
    expect(statsAll.retention.ratingBreakdownOverall.easy.count).toBe(1)

    // >45 days -> weekly granularity, cumulativeUniqueCards ends at 4
    expect(statsAll.retention.trendGranularity).toBe('weekly')
    expect(statsAll.retention.longitudinalTrends.at(-1)?.cumulativeUniqueCards).toBe(4)

    // Time of day blocks (old at 14:00 + a1 at 13:30 = 2 afternoon)
    expect(statsAll.tendencies.timeOfDayBlocks.find((b) => b.key === 'morning')?.count).toBe(1)
    expect(statsAll.tendencies.timeOfDayBlocks.find((b) => b.key === 'afternoon')?.count).toBe(2)
    expect(statsAll.tendencies.timeOfDayBlocks.find((b) => b.key === 'evening')?.count).toBe(1)
    expect(statsAll.tendencies.timeOfDayBlocks.find((b) => b.key === 'night')?.count).toBe(1)
    expect(statsAll.tendencies.hourlyTendencies).toHaveLength(24)
    expect(statsAll.tendencies.weekdayTendencies).toHaveLength(7)
    expect(statsAll.tendencies.weekdayTendencies[0].shortLabel).toBe('Mon')

    // Distributions & 30-day forecast
    expect(statsAll.distributions.cardTypeDistribution.find((d) => d.type === 'cloze')?.count).toBe(1)
    expect(statsAll.distributions.directionDistribution.find((d) => d.direction === 'bidirectional')?.count).toBe(1)
    expect(statsAll.distributions.difficultyDistribution.find((d) => d.label === '9-10')?.count).toBe(1)
    expect(statsAll.distributions.stabilityDistribution.find((d) => d.label === '<1d')?.count).toBe(1)
    expect(statsAll.distributions.intervalDistribution.find((d) => d.label === '22-60d')?.count).toBe(1)

    // Forecast: c-yng overdue -> day 0; c-lrn -> day 2; c-mat -> day 5; c-new excluded
    expect(statsAll.distributions.futureDueForecast[0].youngDue).toBe(1)
    expect(statsAll.distributions.futureDueForecast[2].youngDue).toBe(1)
    expect(statsAll.distributions.futureDueForecast[5].matureDue).toBe(1)
    expect(
      statsAll.distributions.futureDueForecast.reduce((s, d) => s + d.totalDue, 0),
    ).toBe(3)
  })

  it('switches trend granularity between 7d daily and 90d weekly and computes rolling retention', () => {
    const now = new Date(2026, 5, 15, 14, 0, 0).getTime()
    const logs: ReviewLog[] = [
      { id: 'd6', cardId: 'c1', rating: 1, elapsedMs: 5000, reviewedAt: now - 6 * DAY_MS, stateBefore: 'review', stateAfter: 'relearning' },
      { id: 'd5', cardId: 'c1', rating: 3, elapsedMs: 5000, reviewedAt: now - 5 * DAY_MS, stateBefore: 'relearning', stateAfter: 'review' },
      { id: 'd0', cardId: 'c2', rating: 3, elapsedMs: 5000, reviewedAt: now - 1000, stateBefore: 'new', stateAfter: 'learning' },
      { id: 'old40', cardId: 'c3', rating: 3, elapsedMs: 5000, reviewedAt: now - 40 * DAY_MS, stateBefore: 'review', stateAfter: 'review' },
    ]

    const stats7d = computeDetailedStats({
      allRems: [],
      allCards: [],
      reviewLogs: logs,
      options: { range: '7d', now },
    })
    expect(stats7d.retention.trendGranularity).toBe('daily')
    expect(stats7d.retention.longitudinalTrends).toHaveLength(7)
    expect(stats7d.summary.totalReviews).toBe(3)
    expect(stats7d.retention.longitudinalTrends[0].rollingRetentionPercent).toBe(0)
    expect(stats7d.retention.longitudinalTrends[1].rollingRetentionPercent).toBe(50)
    expect(stats7d.retention.longitudinalTrends[6].rollingRetentionPercent).toBe(66.7)
    expect(stats7d.retention.ratingBreakdownByState.find((s) => s.state === 'relearning')?.good).toBe(1)

    const stats90d = computeDetailedStats({
      allRems: [],
      allCards: [],
      reviewLogs: logs,
      options: { range: '90d', now },
    })
    expect(stats90d.retention.trendGranularity).toBe('weekly')
    expect(stats90d.summary.totalReviews).toBe(4)
    expect(stats90d.retention.longitudinalTrends.length).toBeGreaterThanOrEqual(13)
  })

  it('keeps disabled decks with preserved knowledge scores while excluding them from futureDueForecast', () => {
    const now = new Date(2026, 5, 15, 14, 0, 0).getTime()
    const rems: Rem[] = [
      { ...makeRem('f-off', null, 'folder', 'Semester 1'), deckDisabled: true },
      makeRem('doc-off', 'f-off', 'document', 'Anatomy'),
      makeRem('b-off', 'doc-off', 'bullet', 'Q1 :: A1'),
      makeRem('doc-on', null, 'document', 'Physics'),
      makeRem('b-on', 'doc-on', 'bullet', 'Q2 :: A2'),
    ]
    const cards: Card[] = [
      makeCard({
        id: 'c-off',
        remId: 'b-off',
        fsrsState: 'review',
        scheduledDays: 30,
        stability: 30,
        reps: 4,
        lastReviewedAt: now - 2 * DAY_MS,
        dueAt: now + 3 * DAY_MS,
      }),
      makeCard({
        id: 'c-on',
        remId: 'b-on',
        fsrsState: 'review',
        scheduledDays: 10,
        stability: 10,
        reps: 2,
        lastReviewedAt: now - 1 * DAY_MS,
        dueAt: now + 2 * DAY_MS,
      }),
    ]

    const stats = computeDetailedStats({
      allRems: rems,
      allCards: cards,
      reviewLogs: [],
      options: { range: '30d', now },
    })

    expect(stats.decks.map((d) => d.remId)).toEqual(['doc-on', 'doc-off'])
    const offDeck = stats.decks.find((d) => d.remId === 'doc-off')!
    expect(offDeck.isDisabled).toBe(true)
    expect(offDeck.selfDisabled).toBe(false)
    expect(offDeck.disabledByFolderId).toBe('f-off')
    expect(offDeck.disabledByFolderTitle).toBe('Semester 1')
    expect(offDeck.folderRemId).toBe('f-off')
    expect(offDeck.folderSelfDisabled).toBe(true)
    expect(offDeck.dueCount).toBe(0)
    expect(offDeck.activeCards).toBe(0)
    expect(offDeck.knowledgeScorePercent).toBeGreaterThan(0)

    const forecastTotal = stats.distributions.futureDueForecast.reduce(
      (sum, pt) => sum + pt.totalDue,
      0,
    )
    expect(forecastTotal).toBe(1)
  })
})
