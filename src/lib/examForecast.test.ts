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
  it('produces learning, practice, final review phases and exam marker for 268 cards', () => {
    const now = new Date(2026, 6, 26, 10, 0, 0).getTime()
    const examDate = new Date(2026, 7, 12, 23, 59, 59, 999).getTime() // 17 prep days
    const cards = Array.from({ length: 268 }, (_, i) =>
      makeCard(String(i), now, { dueAt: now }),
    )

    const days = simulateExamForecast({
      cards,
      examDate,
      intensity: 'intensive',
      now,
    })

    // 17 prep days + 1 exam day marker
    expect(days).toHaveLength(18)
    expect(days[0].isToday).toBe(true)
    expect(days[days.length - 1].isExamDay).toBe(true)

    // Has distinct Final Review days marked before Exam Day
    const finalReviewDays = days.filter((d) => d.isFinalReview)
    expect(finalReviewDays.length).toBeGreaterThanOrEqual(2)
    expect(finalReviewDays.every((d) => d.count > 0)).toBe(true)

    // New cards introduced only during learning period, not dumped all on Day 0
    expect(days[0].newCount).toBeLessThan(40)
    expect(days[0].newCount).toBeGreaterThan(15)
  })
})
