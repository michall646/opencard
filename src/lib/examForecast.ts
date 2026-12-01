import {
  computeExamPhases,
  DAY_MS,
  selectDailyExamCards,
} from '@/lib/examScheduler'
import { scheduleCardReview } from '@/lib/fsrsEngine'
import type { Card, ExamIntensity } from '@/types/domain'

export interface ExamForecastDay {
  dayIndex: number
  dateMs: number
  label: string
  isToday: boolean
  isFinalReview: boolean
  isExamDay: boolean
  newCount: number
  reviewCount: number
  count: number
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
  const initialPhases = computeExamPhases(now, params.examDate)
  const totalDays = Math.min(maxDays, initialPhases.prepDays + 1)

  const constraint = {
    examDate: params.examDate,
    intensity: params.intensity,
  }

  let simCards: Card[] = params.cards
    .filter((c) => c.deletedAt === null && !c.suspended)
    .map((c) => ({ ...c }))

  const days: ExamForecastDay[] = []

  for (let d = 0; d < totalDays; d++) {
    const dayStart = initialPhases.todayStart + d * DAY_MS
    const dayEnd = dayStart + DAY_MS - 1
    const isExamDay = dayStart >= initialPhases.examDayStart
    const isFinalReview = !isExamDay && d >= initialPhases.finalReviewStartIdx

    if (isExamDay) {
      days.push({
        dayIndex: d,
        dateMs: dayStart,
        label: formatDayLabel(dayStart, d === 0),
        isToday: d === 0,
        isFinalReview: false,
        isExamDay: true,
        newCount: 0,
        reviewCount: 0,
        count: 0,
      })
      continue
    }

    const simNow = d === 0 ? now : dayStart + 12 * 3_600_000
    const alloc = selectDailyExamCards({
      cards: simCards,
      examDate: params.examDate,
      intensity: params.intensity,
      now: simNow,
    })

    const newCount = alloc.newQuotaIds.size
    const reviewCount = alloc.dueReviewIds.size + alloc.finalReviewIds.size

    simCards = simCards.map((card) => {
      const shouldStudy =
        alloc.newQuotaIds.has(card.id) ||
        alloc.dueReviewIds.has(card.id) ||
        alloc.finalReviewIds.has(card.id)

      if (!shouldStudy) return card

      let current = card
      let simTime = simNow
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
      return current
    })

    days.push({
      dayIndex: d,
      dateMs: dayStart,
      label: formatDayLabel(dayStart, d === 0),
      isToday: d === 0,
      isFinalReview,
      isExamDay: false,
      newCount,
      reviewCount,
      count: newCount + reviewCount,
    })
  }

  return days
}
