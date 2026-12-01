import { getExamAdjustedDueAt, scheduleCardReview } from '@/lib/fsrsEngine'
import type { Card, ExamIntensity } from '@/types/domain'

export interface ExamForecastDay {
  dayIndex: number
  dateMs: number
  label: string
  isToday: boolean
  isExamDay: boolean
  count: number
}

const DAY_MS = 86_400_000

function startOfDayMs(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

function formatDayLabel(ts: number, isToday: boolean): string {
  if (isToday) return 'Today'
  return new Date(ts).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })
}

export function simulateExamForecast(params: {
  cards: Card[]
  examDate: number
  intensity: ExamIntensity
  now?: number
  maxDays?: number
}): ExamForecastDay[] {
  const now = params.now ?? Date.now()
  const maxDays = params.maxDays ?? 45
  const todayStart = startOfDayMs(now)
  const examDayStart = startOfDayMs(params.examDate)

  const rawDays = Math.floor((examDayStart - todayStart) / DAY_MS) + 1
  const totalDays = Math.max(1, Math.min(maxDays, rawDays))

  const constraint = {
    examDate: params.examDate,
    intensity: params.intensity,
  }

  // Initialize simulated cards with exam-adjusted initial due dates
  const simCards: Card[] = params.cards
    .filter((c) => c.deletedAt === null && !c.suspended)
    .map((c) => ({
      ...c,
      dueAt: getExamAdjustedDueAt(c, now, constraint),
    }))

  const days: ExamForecastDay[] = []

  for (let d = 0; d < totalDays; d++) {
    const dayStart = todayStart + d * DAY_MS
    const dayEnd = dayStart + DAY_MS - 1
    const simReviewTime = d === 0 ? now : dayStart + 12 * 3_600_000
    const isExamDay = dayStart >= examDayStart

    let count = 0
    for (let i = 0; i < simCards.length; i++) {
      const card = simCards[i]
      if (card.dueAt <= dayEnd) {
        count += 1
        // Simulate a Good (3) rating unless it's already the exam day
        if (!isExamDay) {
          const { updatedFields } = scheduleCardReview(
            card,
            3,
            simReviewTime,
            constraint,
          )
          simCards[i] = { ...card, ...updatedFields }
        }
      }
    }

    days.push({
      dayIndex: d,
      dateMs: dayStart,
      label: formatDayLabel(dayStart, d === 0),
      isToday: d === 0,
      isExamDay,
      count,
    })
  }

  return days
}
