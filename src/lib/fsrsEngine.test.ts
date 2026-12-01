import { describe, expect, it } from 'vitest'
import { buildStudyQueue } from '@/db/cardRepository'
import {
  createInitialCardSchedule,
  previewCardRatings,
  scheduleCardReview,
} from '@/lib/fsrsEngine'
import type { Card, Rem } from '@/types/domain'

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
    const card = makeCard({ dueAt: now })
    const { updatedFields, stateBefore } = scheduleCardReview(card, 3, now)

    expect(stateBefore).toBe('new')
    expect(updatedFields.reps).toBe(1)
    expect(updatedFields.dueAt).toBeGreaterThan(now)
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
