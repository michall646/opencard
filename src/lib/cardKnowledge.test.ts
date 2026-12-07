import { describe, expect, it } from 'vitest'
import { computeRetrievability, getCardKnowledge } from '@/lib/cardKnowledge'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import type { Card } from '@/types/domain'

const DAY_MS = 86_400_000

function makeCard(overrides: Partial<Card>): Card {
  const now = 1_700_000_000_000
  return {
    id: 'c1',
    remId: 'r1',
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: 'conciliate',
    answer: 'to reconcile',
    ...createInitialCardSchedule(now),
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
    ...overrides,
  }
}

describe('cardKnowledge', () => {
  const now = 1_700_000_000_000

  it('marks brand-new cards as Unseen with null recall & stability', () => {
    const knowledge = getCardKnowledge(makeCard({}), now)
    expect(knowledge.level).toBe(0)
    expect(knowledge.label).toBe('Unseen')
    expect(knowledge.retrievabilityPct).toBeNull()
    expect(knowledge.stabilityLabel).toBeNull()
    expect(knowledge.tooltip).toBe('Unseen · Not reviewed yet')
  })

  it('computes ~90% retrievability when elapsedDays equals stability', () => {
    const card = makeCard({
      fsrsState: 'review',
      reps: 4,
      stability: 10,
      lastReviewedAt: now - 10 * DAY_MS,
    })
    expect(computeRetrievability(card, now)).toBe(90)
  })

  it('maps Learning, Familiar, Strong, and Mastered levels cleanly', () => {
    expect(
      getCardKnowledge(
        makeCard({
          fsrsState: 'learning',
          reps: 1,
          stability: 1.5,
          lastReviewedAt: now - DAY_MS,
        }),
        now,
      ),
    ).toMatchObject({ level: 1, label: 'Learning' })

    expect(
      getCardKnowledge(
        makeCard({
          fsrsState: 'review',
          reps: 3,
          stability: 7,
          lastReviewedAt: now - 2 * DAY_MS,
        }),
        now,
      ),
    ).toMatchObject({ level: 2, label: 'Familiar' })

    expect(
      getCardKnowledge(
        makeCard({
          fsrsState: 'review',
          reps: 6,
          stability: 21,
          lastReviewedAt: now - 5 * DAY_MS,
        }),
        now,
      ),
    ).toMatchObject({ level: 3, label: 'Strong' })

    const mastered = getCardKnowledge(
      makeCard({
        fsrsState: 'review',
        reps: 10,
        stability: 60,
        lastReviewedAt: now - 10 * DAY_MS,
      }),
      now,
    )
    expect(mastered.level).toBe(4)
    expect(mastered.label).toBe('Mastered')
    expect(mastered.stabilityLabel).toBe('2mo')
    expect(mastered.tooltip).toContain('Mastered')
    expect(mastered.tooltip).toContain('10 reviews')
  })
})
