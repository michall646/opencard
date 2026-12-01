import { describe, expect, it } from 'vitest'
import { buildStudyQueue } from '@/db/cardRepository'
import {
  clampDueDateForExam,
  createInitialCardSchedule,
  getExamAdjustedDueAt,
  previewCardRatings,
  scheduleCardReview,
} from '@/lib/fsrsEngine'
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

  it('schedules a review and increments reps', () => {
    const now = 1_700_000_000_000
    let card = makeCard({ dueAt: now })
    const first = scheduleCardReview(card, 3, now)

    expect(first.stateBefore).toBe('new')
    expect(first.updatedFields.reps).toBe(1)
    expect(first.updatedFields.dueAt).toBeGreaterThan(now)

    // Subsequent Good review on learning card should graduate to multi-day review interval
    card = { ...card, ...first.updatedFields }
    const second = scheduleCardReview(card, 3, first.updatedFields.dueAt)
    expect(second.updatedFields.reps).toBe(2)
    expect(second.updatedFields.dueAt - first.updatedFields.dueAt).toBeGreaterThanOrEqual(
      86_400_000,
    )
  })

  it('clamps FSRS intervals before an upcoming exam date', () => {
    const now = 1_700_000_000_000
    const fourDaysMs = 4 * 86_400_000
    const examDate = now + fourDaysMs

    const matureCard = makeCard({
      fsrsState: 'review',
      stability: 30,
      difficulty: 3,
      reps: 5,
      scheduledDays: 20,
      lastReviewedAt: now - 20 * 86_400_000,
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

    const { dueAt } = clampDueDateForExam(now + 20 * 86_400_000, 4, now, {
      examDate,
      intensity: 'cram',
    })
    expect(dueAt).toBeLessThan(examDate)
  })

  it('pulls cards scheduled past exam date forward into the due queue', () => {
    const now = 1_700_000_000_000
    const day = 86_400_000
    const examDate = now + 3 * day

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
      {
        id: 'rem-bio',
        parentId: 'doc-bio',
        orderKey: 'a0',
        type: 'bullet',
        content: 'A :: B',
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        createdAt: 0,
        updatedHlc: '0',
        deletedAt: null,
      },
      {
        id: 'doc-other',
        parentId: null,
        orderKey: 'a1',
        type: 'document',
        content: 'History',
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        createdAt: 0,
        updatedHlc: '0',
        deletedAt: null,
      },
      {
        id: 'rem-other',
        parentId: 'doc-other',
        orderKey: 'a0',
        type: 'bullet',
        content: 'C :: D',
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        createdAt: 0,
        updatedHlc: '0',
        deletedAt: null,
      },
    ]

    const bioCard = makeCard({
      id: 'bio-card',
      remId: 'rem-bio',
      lastReviewedAt: now - 10 * day,
      dueAt: now + 14 * day,
    })
    const otherCard = makeCard({
      id: 'other-card',
      remId: 'rem-other',
      lastReviewedAt: now - 10 * day,
      dueAt: now + 14 * day,
    })

    const examPlan: ExamPlan = {
      id: 'exam-1',
      title: 'Bio Midterm',
      examDate,
      scopeRemIds: ['doc-bio'],
      intensity: 'intensive',
      isActive: true,
      createdAt: now,
    }

    expect(getExamAdjustedDueAt(bioCard, now, examPlan)).toBeLessThanOrEqual(now)

    const queueWithoutExam = buildStudyQueue({
      allRems: rems,
      allCards: [bioCard, otherCard],
      now,
    })
    expect(queueWithoutExam).toHaveLength(0)

    const queueWithExam = buildStudyQueue({
      allRems: rems,
      allCards: [bioCard, otherCard],
      activeExamPlans: [examPlan],
      now,
    })
    expect(queueWithExam.map((c) => c.id)).toEqual(['bio-card'])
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

    const normalQueue = buildStudyQueue({ allRems: rems, allCards: [c1, c2], now })
    expect(normalQueue.map((c) => c.id)).toEqual(['c1'])

    const cramQueue = buildStudyQueue({
      allRems: rems,
      allCards: [c1, c2],
      cramMode: true,
      now,
    })
    expect(cramQueue.map((c) => c.id)).toEqual(['c1', 'c2'])
  })
})
