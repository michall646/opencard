import { describe, expect, it } from 'vitest'
import { buildStudyQueue } from '@/db/cardRepository'
import {
  clampDueDateForExam,
  createInitialCardSchedule,
  previewCardRatings,
  scheduleCardReview,
  simulatePresetSchedule,
} from '@/lib/fsrsEngine'
import { SCHEDULER_PRESETS } from '@/lib/settingsStore'
import type { Card, ExamPlan, Rem } from '@/types/domain'

function makeCard(overrides: Partial<Card> = {}): Card {
  const now = 1_700_000_000_000
  return {
    id: 'card-1',
    remId: 'rem-1',
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: 'Front',
    answer: 'Back',
    ...createInitialCardSchedule(now),
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
    ...overrides,
  }
}

describe('fsrsEngine & studyQueue', () => {
  it('previews Forgot, Hard, Good, and Easy options', () => {
    const now = 1_700_000_000_000
    const card = makeCard({ dueAt: now })
    const options = previewCardRatings(card, now)

    expect(options.map((o) => o.label)).toEqual(['Forgot', 'Hard', 'Good', 'Easy'])
    expect(options[3].nextDueAt).toBeGreaterThanOrEqual(options[2].nextDueAt)
  })

  it('schedules a review and graduates learning cards across days', () => {
    const now = 1_700_000_000_000
    let card = makeCard({ dueAt: now })
    const first = scheduleCardReview(card, 3, now)

    expect(first.stateBefore).toBe('new')
    expect(first.updatedFields.reps).toBe(1)
    expect(first.updatedFields.dueAt).toBeGreaterThan(now)

    card = { ...card, ...first.updatedFields }
    const second = scheduleCardReview(card, 3, first.updatedFields.dueAt)
    expect(second.updatedFields.reps).toBe(2)
    expect(second.updatedFields.dueAt - first.updatedFields.dueAt).toBeGreaterThanOrEqual(
      86_400_000,
    )
  })

  it('clamps FSRS intervals that overshoot into the Final Review window', () => {
    const now = new Date(2026, 6, 26, 10, 0, 0).getTime()
    const examDate = new Date(2026, 7, 9, 23, 59, 59, 999).getTime() // 14 days away

    const matureCard = makeCard({
      id: 'mature-1',
      fsrsState: 'review',
      stability: 45,
      difficulty: 3,
      reps: 6,
      scheduledDays: 30,
      lastReviewedAt: now - 30 * 86_400_000,
      dueAt: now,
    })

    const normalOptions = previewCardRatings(matureCard, now)
    const examOptions = previewCardRatings(matureCard, now, {
      examDate,
      intensity: 'intensive',
    })

    const normalGood = normalOptions.find((o) => o.rating === 3)!
    const examGood = examOptions.find((o) => o.rating === 3)!

    expect(normalGood.nextDueAt).toBeGreaterThan(examDate)
    expect(examGood.nextDueAt).toBeLessThan(examDate)
    expect(examGood.examClamped).toBe(true)

    const { dueAt } = clampDueDateForExam(
      'mature-1',
      now + 30 * 86_400_000,
      4,
      now,
      { examDate, intensity: 'cram' },
    )
    expect(dueAt).toBeLessThan(examDate)
  })

  it('paces new cards in exam mode so queue matches daily exam quota', () => {
    const now = new Date(2026, 6, 26, 10, 0, 0).getTime()
    const examDate = new Date(2026, 7, 9, 23, 59, 59, 999).getTime() // 14 prep days -> 8 learning days

    const rems: Rem[] = [
      {
        id: 'doc-bio',
        parentId: null,
        orderKey: 'a0',
        type: 'document',
        content: 'Biology',
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        createdAt: 0,
        updatedHlc: '0',
        deletedAt: null,
      },
    ]

    const cards: Card[] = []
    for (let i = 0; i < 40; i++) {
      const remId = `rem-${i}`
      rems.push({
        id: remId,
        parentId: 'doc-bio',
        orderKey: `a${String(i).padStart(3, '0')}`,
        type: 'bullet',
        content: `Q${i} :: A${i}`,
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        createdAt: 0,
        updatedHlc: '0',
        deletedAt: null,
      })
      cards.push(makeCard({ id: `card-${i}`, remId, dueAt: now }))
    }

    const examPlan: ExamPlan = {
      id: 'exam-1',
      title: 'Bio Midterm',
      examDate,
      scopeRemIds: ['doc-bio'],
      intensity: 'intensive',
      isActive: true,
      createdAt: now,
    }

    const examQueue = buildStudyQueue({
      allRems: rems,
      allCards: cards,
      focusedExamPlan: examPlan,
      now,
    })

    // 40 new cards / 8 learning days = 5 cards today
    expect(examQueue).toHaveLength(5)
  })

  it('buries sibling cards from the same rem in normal due queue', () => {
    const now = 1_700_000_000_000
    const rems: Rem[] = [
      {
        id: 'doc-1',
        parentId: null,
        orderKey: 'a0',
        type: 'document',
        content: 'Doc',
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        createdAt: 0,
        updatedHlc: '0',
        deletedAt: null,
      },
      {
        id: 'rem-1',
        parentId: 'doc-1',
        orderKey: 'a0',
        type: 'bullet',
        content: 'A <> B',
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        createdAt: 0,
        updatedHlc: '0',
        deletedAt: null,
      },
    ]
    const c1 = makeCard({ id: 'c1', remId: 'rem-1', direction: 'forward', dueAt: now - 10 })
    const c2 = makeCard({ id: 'c2', remId: 'rem-1', direction: 'reverse', dueAt: now - 5 })

    const normalQueue = buildStudyQueue({
      allRems: rems,
      allCards: [c1, c2],
      reviewOrder: 'due_oldest',
      now,
    })
    expect(normalQueue.map((c) => c.id)).toEqual(['c1'])

    const cramQueue = buildStudyQueue({
      allRems: rems,
      allCards: [c1, c2],
      cramMode: true,
      reviewOrder: 'due_oldest',
      now,
    })
    expect(cramQueue.map((c) => c.id)).toEqual(['c1', 'c2'])
  })

  it('simulates meaningful FSRS intervals and 30-day review density for scheduler presets', () => {
    const byId = Object.fromEntries(
      SCHEDULER_PRESETS.map((p) => [p.id, simulatePresetSchedule(p.patch, 30, 4)]),
    )

    expect(byId.balanced.intervals).toHaveLength(4)
    expect(byId.light.intervals).toHaveLength(4)
    expect(byId.high_recall.intervals).toHaveLength(4)
    expect(byId.pure_fsrs.intervals).toHaveLength(4)

    expect(byId.high_recall.reviewsInWindow).toBeGreaterThan(
      byId.light.reviewsInWindow,
    )
    expect(byId.pure_fsrs.timelinePoints[0]?.isShortTerm).toBe(false)
    expect(byId.balanced.timelinePoints[0]?.isShortTerm).toBe(true)
  })
})
