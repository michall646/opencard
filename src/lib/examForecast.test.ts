import { describe, expect, it } from 'vitest'
import { simulateExamForecast } from '@/lib/examForecast'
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

describe('simulateExamForecast', () => {
  it('simulates daily review counts up to exam day and increases reviews for cram intensity', () => {
    const now = new Date(2026, 11, 1, 10, 0, 0).getTime()
    const examDate = new Date(2026, 11, 8, 23, 59, 59, 999).getTime()
    const cards = [
      makeCard('1', now, { dueAt: now }),
      makeCard('2', now, { dueAt: now }),
      makeCard('3', now, { dueAt: now + 20 * 86_400_000, lastReviewedAt: now - 5 * 86_400_000 }),
    ]

    const standardDays = simulateExamForecast({
      cards,
      examDate,
      intensity: 'standard',
      now,
    })
    const cramDays = simulateExamForecast({
      cards,
      examDate,
      intensity: 'cram',
      now,
    })

    expect(standardDays).toHaveLength(8)
    expect(standardDays[0].isToday).toBe(true)
    expect(standardDays[7].isExamDay).toBe(true)
    expect(standardDays[0].count).toBe(2)
    expect(standardDays[1].count).toBeGreaterThanOrEqual(1)

    const standardTotal = standardDays.reduce((s, d) => s + d.count, 0)
    const cramTotal = cramDays.reduce((s, d) => s + d.count, 0)
    expect(cramTotal).toBeGreaterThan(standardTotal)
  })
})
