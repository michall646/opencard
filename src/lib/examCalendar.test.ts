import { describe, expect, it } from 'vitest'
import {
  buildMonthCalendarGrid,
  groupExamPlansByDateKey,
  parseEndOfDayLocal,
  toLocalDateKey,
} from '@/lib/examCalendar'
import type { ExamPlan } from '@/types/domain'

function makePlan(overrides: Partial<ExamPlan> = {}): ExamPlan {
  return {
    id: 'p1',
    title: 'Exam',
    examDate: new Date(2026, 11, 15, 23, 59, 59, 999).getTime(),
    scopeRemIds: [],
    intensity: 'standard',
    isActive: true,
    createdAt: 0,
    ...overrides,
  }
}

describe('examCalendar', () => {
  it('converts between local date keys and end-of-day timestamps', () => {
    const ts = parseEndOfDayLocal('2026-12-20')
    const d = new Date(ts)
    expect(d.getFullYear()).toBe(2026)
    expect(d.getMonth()).toBe(11)
    expect(d.getDate()).toBe(20)
    expect(d.getHours()).toBe(23)
    expect(d.getMinutes()).toBe(59)
    expect(toLocalDateKey(ts)).toBe('2026-12-20')
  })

  it('builds a Monday-first month grid with today marked', () => {
    // December 2026 starts on Tuesday -> Monday Nov 30 is first cell
    const now = new Date(2026, 11, 6, 12, 0, 0).getTime()
    const cells = buildMonthCalendarGrid(2026, 11, now)
    expect(cells.length % 7).toBe(0)
    expect(cells[0]).toMatchObject({
      dateKey: '2026-11-30',
      day: 30,
      inMonth: false,
      isToday: false,
    })
    const todayCell = cells.find((c) => c.dateKey === '2026-12-06')
    expect(todayCell).toEqual({
      dateKey: '2026-12-06',
      day: 6,
      inMonth: true,
      isToday: true,
    })
  })

  it('groups exam plans by local date key with active plans before paused ones', () => {
    const paused = makePlan({
      id: 'p-paused',
      title: 'Alpha Paused',
      isActive: false,
    })
    const active = makePlan({
      id: 'p-active',
      title: 'Zeta Active',
      isActive: true,
    })
    const grouped = groupExamPlansByDateKey([paused, active])
    const list = grouped.get('2026-12-15')
    expect(list?.map((p) => p.id)).toEqual(['p-active', 'p-paused'])
  })
})
