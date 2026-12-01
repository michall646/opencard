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
  const introDays = Math.max(1, totalDays - 1)

  const constraint = {
    examDate: params.examDate,
    intensity: params.intensity,
  }

  const activeCards = params.cards.filter(
    (c) => c.deletedAt === null && !c.suspended,
  )

  // Pace brand-new cards evenly across pre-exam days; keep already-studied cards on their exam-adjusted due dates
  let newCardCursor = 0
  const newCardsTotal = activeCards.filter((c) => c.reps === 0).length

  const simCards: Card[] = activeCards.map((c) => {
    if (c.reps === 0 && newCardsTotal > 0 && introDays > 1) {
      const assignedDay = Math.floor((newCardCursor * introDays) / newCardsTotal)
      newCardCursor += 1
      const assignedDue =
        assignedDay === 0 ? now : todayStart + assignedDay * DAY_MS + 9 * 3_600_000
      return { ...c, dueAt: assignedDue }
    }
    return {
      ...c,
      dueAt: getExamAdjustedDueAt(c, now, constraint),
    }
  })

  const days: ExamForecastDay[] = []

  for (let d = 0; d < totalDays; d++) {
    const dayStart = todayStart + d * DAY_MS
    const dayEnd = dayStart + DAY_MS - 1
    const isExamDay = dayStart >= examDayStart

    let count = 0
    for (let i = 0; i < simCards.length; i++) {
      let current = simCards[i]
      if (current.dueAt <= dayEnd) {
        count += 1
        if (!isExamDay) {
          let simTime = d === 0 ? now : dayStart + 12 * 3_600_000
          // Finish short-term same-day learning steps so the card graduates to its multi-day interval
          for (let step = 0; step < 4; step++) {
            const { updatedFields } = scheduleCardReview(
              current,
              3,
              simTime,
              constraint,
            )
            current = { ...current, ...updatedFields }
            if (current.dueAt > dayEnd || current.fsrsState === 'review') {
              break
            }
            simTime = Math.min(dayEnd, Math.max(simTime + 60_000, current.dueAt))
          }
          simCards[i] = current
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
