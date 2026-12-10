import { describe, expect, it } from 'vitest'
import { computeFlashcardStats } from './flashcardStats'
import { DEFAULT_SETTINGS } from './settingsStore'
import type { Card, ExamPlan, Rem, ReviewLog } from '@/types/domain'

function makeRem(id: string, parentId: string | null, type: 'document' | 'bullet', content: string): Rem {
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

function makeCard(overrides: Partial<Card> & { id: string; remId: string }): Card {
  return {
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: 'Q',
    answer: 'A',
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

describe('computeFlashcardStats', () => {
  it('computes due breakdown, today accuracy, maturity counts, streak, and decks cleanly', () => {
    const now = new Date(2026, 5, 10, 14, 0, 0).getTime()
    const yesterday = new Date(2026, 5, 9, 15, 0, 0).getTime()

    const rems: Rem[] = [
      makeRem('doc-1', null, 'document', 'Biology'),
      makeRem('b-1', 'doc-1', 'bullet', 'Cell'),
      makeRem('b-2', 'doc-1', 'bullet', 'DNA'),
      makeRem('doc-2', null, 'document', 'Empty Note'),
    ]

    const cards: Card[] = [
      makeCard({ id: 'c1', remId: 'b-1', fsrsState: 'new', reps: 0, dueAt: now - 1000 }),
      makeCard({ id: 'c2', remId: 'b-2', fsrsState: 'review', reps: 4, scheduledDays: 30, dueAt: now - 1000 }),
      makeCard({ id: 'c3', remId: 'b-2', fsrsState: 'learning', reps: 1, scheduledDays: 1, dueAt: now + 86_400_000 }),
      makeCard({ id: 'c4', remId: 'b-2', suspended: true }),
    ]

    const logs: ReviewLog[] = [
      { id: 'l1', cardId: 'c2', rating: 3, elapsedMs: 60_000, reviewedAt: now - 600_000, stateBefore: 'review', stateAfter: 'review' },
      { id: 'l2', cardId: 'c3', rating: 1, elapsedMs: 60_000, reviewedAt: now - 300_000, stateBefore: 'learning', stateAfter: 'relearning' },
      { id: 'l3', cardId: 'c2', rating: 3, elapsedMs: 30_000, reviewedAt: yesterday, stateBefore: 'review', stateAfter: 'review' },
    ]

    const stats = computeFlashcardStats({
      allRems: rems,
      allCards: cards,
      reviewLogs: logs,
      activeExamPlans: [],
      scheduler: { ...DEFAULT_SETTINGS.scheduler, dailyNewLimit: 20, dailyReviewLimit: 200 },
      now,
    })

    expect(stats.totalDue).toBe(2)
    expect(stats.dueNewCount).toBe(1)
    expect(stats.dueReviewCount).toBe(1)
    expect(stats.reviewedToday).toBe(2)
    expect(stats.accuracyToday).toBe(50)
    expect(stats.studyMinutesToday).toBe(2)
    expect(stats.streakDays).toBe(2)
    expect(stats.totalCards).toBe(4)
    expect(stats.matureCount).toBe(1)
    expect(stats.learningCount).toBe(1)
    expect(stats.newCount).toBe(1)
    expect(stats.suspendedCount).toBe(1)
    expect(stats.masteredPercent).toBe(33)
    expect(stats.dailyHistory).toHaveLength(14)
    expect(stats.dailyHistory[13].count).toBe(2)
    expect(stats.dailyHistory[12].count).toBe(1)
    expect(stats.decks).toHaveLength(1)
    expect(stats.decks[0]).toMatchObject({
      remId: 'doc-1',
      title: 'Biology',
      totalCards: 4,
      dueCount: 2,
    })
  })

  it('keeps yesterday streak alive before first review today', () => {
    const now = new Date(2026, 5, 10, 9, 0, 0).getTime()
    const yesterday = new Date(2026, 5, 9, 18, 0, 0).getTime()
    const twoDaysAgo = new Date(2026, 5, 8, 12, 0, 0).getTime()

    const stats = computeFlashcardStats({
      allRems: [],
      allCards: [],
      reviewLogs: [
        { id: 'a', cardId: 'c1', rating: 3, elapsedMs: 1000, reviewedAt: yesterday, stateBefore: 'new', stateAfter: 'learning' },
        { id: 'b', cardId: 'c1', rating: 3, elapsedMs: 1000, reviewedAt: twoDaysAgo, stateBefore: 'new', stateAfter: 'learning' },
      ],
      activeExamPlans: [],
      scheduler: DEFAULT_SETTINGS.scheduler,
      now,
    })

    expect(stats.reviewedToday).toBe(0)
    expect(stats.accuracyToday).toBeNull()
    expect(stats.streakDays).toBe(2)
  })

  it('distinguishes exam-deferred and daily-limit-deferred decks from caught up', () => {
    const now = new Date(2026, 6, 26, 12, 0, 0).getTime()
    const examDate = new Date(2026, 7, 9, 23, 59, 59, 999).getTime()

    const rems: Rem[] = [
      makeRem('doc-exam', null, 'document', 'Anatomy'),
      makeRem('b-e1', 'doc-exam', 'bullet', 'Q1'),
      makeRem('b-e2', 'doc-exam', 'bullet', 'Q2'),
      makeRem('doc-limit', null, 'document', 'History'),
      makeRem('b-l1', 'doc-limit', 'bullet', 'Q3'),
      makeRem('b-l2', 'doc-limit', 'bullet', 'Q4'),
    ]

    const cards: Card[] = [
      makeCard({
        id: 'ce1',
        remId: 'b-e1',
        fsrsState: 'learning',
        reps: 1,
        dueAt: now + 86_400_000,
        lastReviewedAt: now - 1000,
      }),
      makeCard({ id: 'ce2', remId: 'b-e2', fsrsState: 'new', reps: 0, dueAt: now }),
      makeCard({
        id: 'cl1',
        remId: 'b-l1',
        fsrsState: 'learning',
        reps: 1,
        dueAt: now + 86_400_000,
        lastReviewedAt: now - 1000,
      }),
      makeCard({ id: 'cl2', remId: 'b-l2', fsrsState: 'new', reps: 0, dueAt: now }),
    ]

    const logs: ReviewLog[] = [
      { id: 'le1', cardId: 'ce1', rating: 3, elapsedMs: 1000, reviewedAt: now - 1000, stateBefore: 'new', stateAfter: 'learning' },
      { id: 'll1', cardId: 'cl1', rating: 3, elapsedMs: 1000, reviewedAt: now - 1000, stateBefore: 'new', stateAfter: 'learning' },
    ]

    const examPlans: ExamPlan[] = [
      {
        id: 'ex-1',
        title: 'Anatomy Midterm',
        examDate,
        scopeRemIds: ['doc-exam'],
        intensity: 'intensive',
        isActive: true,
        createdAt: now - 10_000,
      },
    ]

    const stats = computeFlashcardStats({
      allRems: rems,
      allCards: cards,
      reviewLogs: logs,
      activeExamPlans: examPlans,
      scheduler: { ...DEFAULT_SETTINGS.scheduler, dailyNewLimit: 2, dailyReviewLimit: 200 },
      now,
    })

    const anatomyDeck = stats.decks.find((d) => d.remId === 'doc-exam')
    const historyDeck = stats.decks.find((d) => d.remId === 'doc-limit')

    expect(anatomyDeck).toMatchObject({
      dueCount: 0,
      deferredByExamCount: 1,
      deferralReason: 'exam_scheduled',
    })
    expect(historyDeck).toMatchObject({
      dueCount: 0,
      deferredByDailyLimitCount: 1,
      deferralReason: 'daily_limit',
    })
    expect(stats.totalDue).toBe(0)
    expect(stats.deferralReason).toBe('daily_limit')
  })

  it('excludes disabled decks from due counts, active card totals, and sorts them after enabled decks', () => {
    const now = new Date(2026, 6, 26, 12, 0, 0).getTime()
    const rems: Rem[] = [
      { ...makeRem('f-off', null, 'document', 'Archived'), type: 'folder', deckDisabled: true },
      makeRem('doc-off', 'f-off', 'document', 'Old Bio'),
      makeRem('b-off', 'doc-off', 'bullet', 'Q1'),
      makeRem('doc-on', null, 'document', 'Active Chem'),
      makeRem('b-on', 'doc-on', 'bullet', 'Q2'),
    ]
    const cards: Card[] = [
      makeCard({ id: 'c-off', remId: 'b-off', fsrsState: 'new', dueAt: now - 1000 }),
      makeCard({ id: 'c-on', remId: 'b-on', fsrsState: 'review', reps: 3, scheduledDays: 30, dueAt: now - 1000 }),
    ]

    const mixed = computeFlashcardStats({
      allRems: rems,
      allCards: cards,
      reviewLogs: [],
      activeExamPlans: [],
      scheduler: DEFAULT_SETTINGS.scheduler,
      now,
    })

    expect(mixed.totalDue).toBe(1)
    expect(mixed.activeCards).toBe(1)
    expect(mixed.disabledCount).toBe(1)
    expect(mixed.disabledDeckCount).toBe(1)
    expect(mixed.masteredPercent).toBe(100)
    expect(mixed.decks.map((d) => d.remId)).toEqual(['doc-on', 'doc-off'])
    expect(mixed.decks[1]).toMatchObject({
      remId: 'doc-off',
      isDisabled: true,
      selfDisabled: false,
      disabledByFolderId: 'f-off',
      disabledByFolderTitle: 'Archived',
      dueCount: 0,
      activeCards: 0,
      deferralReason: 'deck_disabled',
    })

    const allDisabledRems = rems.map((r) =>
      r.id === 'doc-on' ? { ...r, deckDisabled: true } : r,
    )
    const allOff = computeFlashcardStats({
      allRems: allDisabledRems,
      allCards: cards,
      reviewLogs: [],
      activeExamPlans: [],
      scheduler: DEFAULT_SETTINGS.scheduler,
      now,
    })
    expect(allOff.totalDue).toBe(0)
    expect(allOff.activeCards).toBe(0)
    expect(allOff.disabledCount).toBe(2)
    expect(allOff.disabledDeckCount).toBe(2)
    expect(allOff.deferralReason).toBe('deck_disabled')
  })
})
