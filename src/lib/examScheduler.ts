import type { Card, ExamIntensity } from '@/types/domain'

export const DAY_MS = 86_400_000

export interface ExamPhases {
  todayStart: number
  examDayStart: number
  prepDays: number
  learningDays: number
  finalReviewDays: number
  finalReviewStartIdx: number
  finalReviewStartMs: number
  finalReviewEndMs: number
}

export function startOfDayMs(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function computeExamPhases(now: number, examDate: number): ExamPhases {
  const todayStart = startOfDayMs(now)
  const examDayStart = startOfDayMs(examDate)

  // Prep days are the days strictly before Exam Day (minimum 1 if exam is today/tomorrow)
  const rawDiff = Math.round((examDayStart - todayStart) / DAY_MS)
  const prepDays = Math.max(1, rawDiff)

  let finalReviewDays = 1
  let finalReviewStartIdx = prepDays - 1
  let learningDays = 1

  if (prepDays <= 2) {
    learningDays = 1
    finalReviewDays = 1
    finalReviewStartIdx = prepDays - 1
  } else {
    finalReviewDays = Math.max(1, Math.round(prepDays * 0.15))
    finalReviewStartIdx = prepDays - finalReviewDays
    learningDays = Math.max(
      1,
      Math.min(finalReviewStartIdx, Math.round(prepDays * 0.6)),
    )
  }

  const finalReviewStartMs = todayStart + finalReviewStartIdx * DAY_MS
  const finalReviewEndMs = todayStart + prepDays * DAY_MS - 1

  return {
    todayStart,
    examDayStart,
    prepDays,
    learningDays,
    finalReviewDays,
    finalReviewStartIdx,
    finalReviewStartMs,
    finalReviewEndMs,
  }
}

export function getCardFinalReviewSlotMs(
  cardId: string,
  phases: ExamPhases,
): number {
  let hash = 0
  for (let i = 0; i < cardId.length; i++) {
    hash = (hash * 31 + cardId.charCodeAt(i)) >>> 0
  }
  const slotOffset = hash % Math.max(1, phases.finalReviewDays)
  return (
    phases.finalReviewStartMs + slotOffset * DAY_MS + 12 * 3_600_000
  )
}

export function getExamTargetRetention(intensity: ExamIntensity): number {
  if (intensity === 'cram') return 0.97
  if (intensity === 'intensive') return 0.95
  return 0.93
}

/**
 * Selects today's new card quota and due/final-review cards for an exam plan,
 * shared identically by both the study queue and the forecast chart.
 */
export function selectDailyExamCards(params: {
  cards: Card[]
  examDate: number
  intensity: ExamIntensity
  now?: number
  extraNewLimit?: number
  newStudiedToday?: number
}): {
  newQuotaIds: Set<string>
  dueReviewIds: Set<string>
  finalReviewIds: Set<string>
  phases: ExamPhases
} {
  const now = params.now ?? Date.now()
  const phases = computeExamPhases(now, params.examDate)
  const todayEnd = phases.todayStart + DAY_MS - 1
  const inFinalReview = phases.todayStart >= phases.finalReviewStartMs

  const newCards: Card[] = []
  const dueReviewIds = new Set<string>()
  const finalReviewIds = new Set<string>()

  for (const card of params.cards) {
    if (card.deletedAt !== null || card.suspended) continue

    if (card.reps === 0) {
      newCards.push(card)
      continue
    }

    if (card.dueAt <= todayEnd) {
      dueReviewIds.add(card.id)
      continue
    }

    if (inFinalReview) {
      // Spread remaining unreviewed-in-final-window cards across remaining final review days
      const alreadyReviewedInFinal =
        card.lastReviewedAt !== null &&
        card.lastReviewedAt >= phases.finalReviewStartMs
      if (!alreadyReviewedInFinal) {
        const slotMs = getCardFinalReviewSlotMs(card.id, phases)
        if (slotMs <= todayEnd) {
          finalReviewIds.add(card.id)
        }
      }
    }
  }

  newCards.sort((a, b) => a.dueAt - b.dueAt || a.id.localeCompare(b.id))
  const studiedNewToday = Math.max(0, params.newStudiedToday ?? 0)
  const baseNewQuota = Math.ceil(
    (newCards.length + studiedNewToday) / Math.max(1, phases.learningDays),
  )
  const remainingBaseQuota = Math.max(0, baseNewQuota - studiedNewToday)
  const totalNewAllowed = Math.min(
    newCards.length,
    remainingBaseQuota + (params.extraNewLimit ?? 0),
  )

  const newQuotaIds = new Set(
    newCards.slice(0, totalNewAllowed).map((c) => c.id),
  )

  return {
    newQuotaIds,
    dueReviewIds,
    finalReviewIds,
    phases,
  }
}
