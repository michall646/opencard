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
  it('graduates cards across days instead of repeating all cards every day', () => {
    const now = new Date(2026, 11, 1, 10, 0, 0).getTime()
    const examDate = new Date(2026, 11, 8, 23, 59, 59, 999).getTime()
    const cards = Array.from({ length: 20 }, (_, i) =>
      makeCard(String(i), now, { dueAt: now }),
    )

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
    // Early days pace new introductions + graduated intervals instead of repeating all 20 every day
    expect(standardDays[0].count).toBeLessThan(10)
    expect(standardDays[1].count).toBeLessThan(10)
    expect(standardDays[2].count).toBeLessThan(10)

    const standardTotal = standardDays.reduce((s, d) => s + d.count, 0)
    const cramTotal = cramDays.reduce((s, d) => s + d.count, 0)
    expect(cramTotal).toBeGreaterThan(standardTotal)
  })
})
