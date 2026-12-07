import { todayIsoDate } from '@/lib/tree'
import type { ExamPlan } from '@/types/domain'

export interface CalendarCell {
  dateKey: string
  day: number
  inMonth: boolean
  isToday: boolean
}

export function toLocalDateKey(timestampMs: number): string {
  return todayIsoDate(new Date(timestampMs))
}

export function parseEndOfDayLocal(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1, 23, 59, 59, 999).getTime()
}

export function buildMonthCalendarGrid(
  year: number,
  monthIndex: number,
  now = Date.now(),
): CalendarCell[] {
  const todayKey = todayIsoDate(new Date(now))
  const firstOfMonth = new Date(year, monthIndex, 1)
  // Monday = 0 ... Sunday = 6
  const startOffset = (firstOfMonth.getDay() + 6) % 7
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7

  const cells: CalendarCell[] = []
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(year, monthIndex, 1 - startOffset + i)
    const dateKey = todayIsoDate(d)
    cells.push({
      dateKey,
      day: d.getDate(),
      inMonth: d.getMonth() === monthIndex && d.getFullYear() === year,
      isToday: dateKey === todayKey,
    })
  }
  return cells
}

export function groupExamPlansByDateKey(
  examPlans: ExamPlan[],
): Map<string, ExamPlan[]> {
  const map = new Map<string, ExamPlan[]>()
  for (const plan of examPlans) {
    const key = toLocalDateKey(plan.examDate)
    const list = map.get(key) ?? []
    list.push(plan)
    map.set(key, list)
  }
  for (const [key, list] of map.entries()) {
    list.sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1
      return a.title.localeCompare(b.title)
    })
    map.set(key, list)
  }
  return map
}
