import { describe, expect, it } from 'vitest'
import { computeExamPhases, selectDailyExamCards } from '@/lib/examScheduler'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import type { Card } from '@/types/domain'

function makeCard(id: string, now: number, overrides: Partial<Card> = {}): Card {
  return {
    id,
    remId: `rem-${id}`,
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: 'Q',
    answer: 'A',
    ...createInitialCardSchedule(now),
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
    ...overrides,
  }
}

describe('examScheduler', () => {
  it('splits a 14-day runway into ~60% learning, ~25% practice, ~15% final review', () => {
    const now = new Date(2026, 6, 26, 10, 0, 0).getTime()
    const examDate = new Date(2026, 7, 9, 23, 59, 59, 999).getTime()
    const phases = computeExamPhases(now, examDate)

    expect(phases.prepDays).toBe(14)
    expect(phases.learningDays).toBe(8)
    expect(phases.finalReviewDays).toBe(2)
    expect(phases.finalReviewStartIdx).toBe(12)
  })

  it('allocates daily new card quota evenly over the learning period', () => {
    const now = new Date(2026, 6, 26, 10, 0, 0).getTime()
    const examDate = new Date(2026, 7, 9, 23, 59, 59, 999).getTime() // 14 prep days -> 8 learning days
    const cards = Array.from({ length: 268 }, (_, i) =>
      makeCard(String(i), now, { dueAt: now }),
    )

    const allocation = selectDailyExamCards({
      cards,
      examDate,
      intensity: 'intensive',
      now,
    })

    // 268 / 8 learning days = 34 new cards today
    expect(allocation.newQuotaIds.size).toBe(Math.ceil(268 / 8))
    expect(allocation.dueReviewIds.size).toBe(0)
  })

  it('deducts newStudiedToday from today quota and allows extraNewLimit to unlock more', () => {
    const now = new Date(2026, 6, 26, 10, 0, 0).getTime()
    const examDate = new Date(2026, 7, 9, 23, 59, 59, 999).getTime() // 14 prep days -> 8 learning days
    // 16 total unseen: 2 already studied today -> 14 remaining unseen, daily quota = ceil(16 / 8) = 2 -> 0 remaining today
    const remainingUnseen = Array.from({ length: 14 }, (_, i) =>
      makeCard(String(i), now, { dueAt: now }),
    )

    const metQuota = selectDailyExamCards({
      cards: remainingUnseen,
      examDate,
      intensity: 'intensive',
      now,
      newStudiedToday: 2,
    })
    expect(metQuota.newQuotaIds.size).toBe(0)

    const withExtra = selectDailyExamCards({
      cards: remainingUnseen,
      examDate,
      intensity: 'intensive',
      now,
      newStudiedToday: 2,
      extraNewLimit: 5,
    })
    expect(withExtra.newQuotaIds.size).toBe(5)
  })
})
