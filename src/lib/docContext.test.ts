import { describe, expect, it } from 'vitest'
import {
  formatCardDueStatus,
  formatRelativeTime,
  getUpcomingExamsForRem,
} from '@/lib/docContext'
import type { Card, ExamPlan, Rem } from '@/types/domain'

function makeRem(id: string, parentId: string | null, type: Rem['type']): Rem {
  return {
    id,
    parentId,
    orderKey: 'a0',
    type,
    content: id,
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '000000001-test',
    deletedAt: null,
  }
}

function makePlan(overrides: Partial<ExamPlan> = {}): ExamPlan {
  return {
    id: 'plan-1',
    title: 'Exam',
    examDate: 10_000_000_000,
    scopeRemIds: [],
    intensity: 'standard',
    isActive: true,
    createdAt: 0,
    ...overrides,
  }
}

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: 'card-1',
    remId: 'rem-1',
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
    dueAt: 1_000_000,
    lastReviewedAt: null,
    suspended: false,
    updatedHlc: '000000001-test',
    deletedAt: null,
    ...overrides,
  }
}

describe('getUpcomingExamsForRem', () => {
  const now = 1_000_000_000
  const DAY = 86_400_000
  const rems = [
    makeRem('folder-bio', null, 'folder'),
    makeRem('doc-neuro', 'folder-bio', 'document'),
    makeRem('doc-other', null, 'document'),
  ]

  it('matches scoped folder, direct document, and workspace-wide plans, ignoring inactive or past plans', () => {
    const plans: ExamPlan[] = [
      makePlan({
        id: 'past',
        title: 'Past Exam',
        examDate: now - 1000,
        scopeRemIds: ['doc-neuro'],
      }),
      makePlan({
        id: 'paused',
        title: 'Paused Exam',
        examDate: now + 2 * DAY,
        scopeRemIds: ['doc-neuro'],
        isActive: false,
      }),
      makePlan({
        id: 'other',
        title: 'Other Exam',
        examDate: now + 2 * DAY,
        scopeRemIds: ['doc-other'],
      }),
      makePlan({
        id: 'global-same-day',
        title: 'Global Exam',
        examDate: now + 5 * DAY,
        scopeRemIds: [],
      }),
      makePlan({
        id: 'folder-same-day',
        title: 'Bio Midterm',
        examDate: now + 5 * DAY,
        scopeRemIds: ['folder-bio'],
      }),
      makePlan({
        id: 'doc-sooner',
        title: 'Neuro Quiz',
        examDate: now + Math.round(1.5 * DAY),
        scopeRemIds: ['doc-neuro'],
      }),
    ]

    const matches = getUpcomingExamsForRem('doc-neuro', rems, plans, now)
    expect(matches.map((m) => m.plan.id)).toEqual([
      'doc-sooner',
      'folder-same-day',
      'global-same-day',
    ])
    expect(matches[0]).toMatchObject({ daysLeft: 2, isWorkspaceWide: false })
    expect(matches[1]).toMatchObject({ daysLeft: 5, isWorkspaceWide: false })
    expect(matches[2]).toMatchObject({ daysLeft: 5, isWorkspaceWide: true })
  })
})

describe('formatRelativeTime', () => {
  const now = 1_700_000_000_000

  it('formats null, seconds, minutes, hours, and days', () => {
    expect(formatRelativeTime(null, now)).toBe('Never')
    expect(formatRelativeTime(now - 10_000, now)).toBe('Just now')
    expect(formatRelativeTime(now - 5 * 60_000, now)).toBe('5m ago')
    expect(formatRelativeTime(now - 3 * 3_600_000, now)).toBe('3h ago')
    expect(formatRelativeTime(now - 2 * 86_400_000, now)).toBe('2d ago')
  })
})

describe('formatCardDueStatus', () => {
  const now = 1_700_000_000_000

  it('formats suspended, new, due now, overdue, and upcoming intervals', () => {
    expect(formatCardDueStatus(makeCard({ suspended: true }), now)).toEqual({
      label: 'Suspended',
      isDue: false,
      isOverdue: false,
    })
    expect(
      formatCardDueStatus(makeCard({ fsrsState: 'new', reps: 0 }), now),
    ).toEqual({
      label: 'New · Ready',
      isDue: true,
      isOverdue: false,
    })
    expect(
      formatCardDueStatus(
        makeCard({ fsrsState: 'review', reps: 3, dueAt: now - 30 * 60_000 }),
        now,
      ),
    ).toEqual({
      label: 'Due now',
      isDue: true,
      isOverdue: false,
    })
    expect(
      formatCardDueStatus(
        makeCard({ fsrsState: 'review', reps: 3, dueAt: now - 2.5 * 86_400_000 }),
        now,
      ),
    ).toEqual({
      label: 'Overdue 2d',
      isDue: true,
      isOverdue: true,
    })
    expect(
      formatCardDueStatus(
        makeCard({ fsrsState: 'learning', reps: 1, dueAt: now + 10 * 60_000 }),
        now,
      ),
    ).toEqual({
      label: 'In 10m',
      isDue: false,
      isOverdue: false,
    })
    expect(
      formatCardDueStatus(
        makeCard({ fsrsState: 'review', reps: 4, dueAt: now + 5 * 3_600_000 }),
        now,
      ),
    ).toEqual({
      label: 'In 5h',
      isDue: false,
      isOverdue: false,
    })
    expect(
      formatCardDueStatus(
        makeCard({ fsrsState: 'review', reps: 6, dueAt: now + 4 * 86_400_000 }),
        now,
      ),
    ).toEqual({
      label: 'In 4d',
      isDue: false,
      isOverdue: false,
    })
  })
})
