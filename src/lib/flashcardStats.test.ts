import { describe, expect, it } from 'vitest'
import { computeFlashcardStats } from './flashcardStats'
import { DEFAULT_SETTINGS } from './settingsStore'
import type { Card, Rem, ReviewLog } from '@/types/domain'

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
})
