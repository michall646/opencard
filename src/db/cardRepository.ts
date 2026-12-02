import { db } from '@/db/database'
import { parseRemToCards } from '@/lib/cardParser'
import { selectDailyExamCards } from '@/lib/examScheduler'
import {
  createInitialCardSchedule,
  scheduleCardReview,
  type ExamScheduleConstraint,
  type RatingValue,
  type SchedulerPrefs,
} from '@/lib/fsrsEngine'
import { collectSubtreeIds, newId, nextHlc, sortRems } from '@/lib/tree'
import type { Card, ExamPlan, Rem, ReviewLog } from '@/types/domain'

function cardSpecKey(spec: {
  cardType: string
  direction: string
  clozeIndex: number | null
}): string {
  return `${spec.cardType}:${spec.direction}:${spec.clozeIndex ?? 'none'}`
}

export function getCardsInScope(
  allRems: Rem[],
  allCards: Card[],
  scopeRemIds: string[],
): Card[] {
  let allowedRemIds: Set<string> | null = null
  if (scopeRemIds.length > 0) {
    allowedRemIds = new Set<string>()
    for (const id of scopeRemIds) {
      for (const subId of collectSubtreeIds(allRems, id)) {
        allowedRemIds.add(subId)
      }
    }
  }

  return allCards.filter(
    (c) =>
      c.deletedAt === null &&
      !c.suspended &&
      (!allowedRemIds || allowedRemIds.has(c.remId)),
  )
}

export function findSoonestExamForRem(
  remId: string,
  allRems: Rem[],
  examPlans: ExamPlan[],
  now = Date.now(),
): ExamPlan | null {
  const upcoming = examPlans
    .filter((p) => p.isActive && p.examDate > now)
    .sort((a, b) => a.examDate - b.examDate)

  for (const plan of upcoming) {
    if (plan.scopeRemIds.length === 0) return plan
    for (const scopeId of plan.scopeRemIds) {
      const subtree = collectSubtreeIds(allRems, scopeId)
      if (subtree.includes(remId)) return plan
    }
  }
  return null
}

export async function syncCardsForRem(remId: string): Promise<void> {
  const rem = await db.rems.get(remId)
  if (!rem) return

  const children = sortRems(
    await db.rems
      .filter((r) => r.deletedAt === null && r.parentId === remId)
      .toArray(),
  )

  const specs = rem.deletedAt === null ? parseRemToCards(rem, children) : []
  const existingCards = await db.cards
    .where('remId')
    .equals(remId)
    .toArray()

  const existingByKey = new Map<string, Card>()
  for (const card of existingCards) {
    existingByKey.set(cardSpecKey(card), card)
  }

  const now = Date.now()
  const hlc = nextHlc()
  const matchedIds = new Set<string>()
  const activeExisting = existingCards.filter((c) => c.deletedAt === null)
  const preserveSuspended =
    activeExisting.length > 0 && activeExisting.every((c) => c.suspended)

  await db.transaction('rw', db.cards, async () => {
    for (const spec of specs) {
      const key = cardSpecKey(spec)
      const existing = existingByKey.get(key)

      if (existing) {
        matchedIds.add(existing.id)
        if (
          existing.prompt !== spec.prompt ||
          existing.answer !== spec.answer ||
          existing.deletedAt !== null
        ) {
          await db.cards.update(existing.id, {
            prompt: spec.prompt,
            answer: spec.answer,
            deletedAt: null,
            updatedHlc: hlc,
          })
        }
      } else {
        const initial = createInitialCardSchedule(now)
        const card: Card = {
          id: newId(),
          remId,
          cardType: spec.cardType,
          direction: spec.direction,
          clozeIndex: spec.clozeIndex,
          prompt: spec.prompt,
          answer: spec.answer,
          ...initial,
          suspended: preserveSuspended,
          updatedHlc: hlc,
          deletedAt: null,
        }
        await db.cards.add(card)
      }
    }

    for (const existing of existingCards) {
      if (!matchedIds.has(existing.id) && existing.deletedAt === null) {
        await db.cards.update(existing.id, {
          deletedAt: now,
          updatedHlc: hlc,
        })
      }
    }
  })
}

export function buildStudyQueue(params: {
  allRems: Rem[]
  allCards: Card[]
  scopeRemId?: string | null
  activeExamPlans?: ExamPlan[]
  focusedExamPlan?: ExamPlan | null
  cramMode?: boolean
  burySiblings?: boolean
  extraNewLimit?: number
  buriedCardIds?: Set<string>
  excludeCardIds?: Set<string>
  now?: number
}): Card[] {
  const now = params.now ?? Date.now()
  const cramMode = params.cramMode ?? false
  const burySiblings = params.burySiblings ?? true
  const buried = params.buriedCardIds ?? new Set<string>()
  const excluded = params.excludeCardIds ?? new Set<string>()
  const examPlans = params.activeExamPlans ?? []

  if (params.focusedExamPlan) {
    const scopedCards = getCardsInScope(
      params.allRems,
      params.allCards,
      params.focusedExamPlan.scopeRemIds,
    ).filter((c) => !buried.has(c.id) && !excluded.has(c.id))

    if (cramMode) return scopedCards

    const allocation = selectDailyExamCards({
      cards: scopedCards,
      examDate: params.focusedExamPlan.examDate,
      intensity: params.focusedExamPlan.intensity,
      now,
      extraNewLimit: params.extraNewLimit,
    })

    const selected = scopedCards
      .filter(
        (c) =>
          allocation.dueReviewIds.has(c.id) ||
          allocation.finalReviewIds.has(c.id) ||
          allocation.newQuotaIds.has(c.id),
      )
      .sort((a, b) => {
        // Reviews & final-review cards first, then today's new cards
        const aNew = a.reps === 0 ? 1 : 0
        const bNew = b.reps === 0 ? 1 : 0
        if (aNew !== bNew) return aNew - bNew
        return a.dueAt - b.dueAt
      })

    if (!burySiblings) return selected

    const seenRemIds = new Set<string>()
    const queue: Card[] = []
    for (const card of selected) {
      if (seenRemIds.has(card.remId)) continue
      seenRemIds.add(card.remId)
      queue.push(card)
    }
    return queue
  }

  let allowedRemIds: Set<string> | null = null
  if (params.scopeRemId) {
    allowedRemIds = new Set(collectSubtreeIds(params.allRems, params.scopeRemId))
  }

  // Compute daily exam allocations for any active upcoming exam plans
  const activeUpcomingPlans = examPlans.filter(
    (p) => p.isActive && p.examDate > now,
  )
  const examAllowedCardIds = new Set<string>()
  for (const plan of activeUpcomingPlans) {
    const planCards = getCardsInScope(params.allRems, params.allCards, plan.scopeRemIds)
    const alloc = selectDailyExamCards({
      cards: planCards,
      examDate: plan.examDate,
      intensity: plan.intensity,
      now,
      extraNewLimit: params.extraNewLimit,
    })
    for (const id of alloc.dueReviewIds) examAllowedCardIds.add(id)
    for (const id of alloc.finalReviewIds) examAllowedCardIds.add(id)
    for (const id of alloc.newQuotaIds) examAllowedCardIds.add(id)
  }

  const candidates = params.allCards
    .filter((card) => {
      if (card.deletedAt !== null || card.suspended) return false
      if (buried.has(card.id) || excluded.has(card.id)) return false
      if (allowedRemIds && !allowedRemIds.has(card.remId)) return false
      if (cramMode) return true

      const coveringExam = findSoonestExamForRem(
        card.remId,
        params.allRems,
        activeUpcomingPlans,
        now,
      )
      if (coveringExam) {
        return examAllowedCardIds.has(card.id)
      }
      return card.dueAt <= now
    })
    .sort((a, b) => a.dueAt - b.dueAt)

  if (cramMode || !burySiblings) return candidates

  const seenRemIds = new Set<string>()
  const queue: Card[] = []
  for (const card of candidates) {
    if (seenRemIds.has(card.remId)) continue
    seenRemIds.add(card.remId)
    queue.push(card)
  }
  return queue
}

export async function recordCardReview(
  card: Card,
  rating: RatingValue,
  elapsedMs: number,
  examConstraint?: ExamScheduleConstraint | null,
  schedulerPrefs?: SchedulerPrefs | null,
): Promise<{ updatedCard: Card; reviewLogId: string }> {
  const now = Date.now()
  const { updatedFields, stateBefore, stateAfter } = scheduleCardReview(
    card,
    rating,
    now,
    examConstraint,
    schedulerPrefs,
  )
  const hlc = nextHlc()
  const reviewLogId = newId()

  const log: ReviewLog = {
    id: reviewLogId,
    cardId: card.id,
    rating,
    elapsedMs,
    reviewedAt: now,
    stateBefore,
    stateAfter,
  }

  const updatedCard: Card = {
    ...card,
    ...updatedFields,
    updatedHlc: hlc,
  }

  await db.transaction('rw', db.cards, db.reviewLogs, async () => {
    await db.cards.update(card.id, {
      ...updatedFields,
      updatedHlc: hlc,
    })
    await db.reviewLogs.add(log)
  })

  return { updatedCard, reviewLogId }
}

export async function setRemCardsSuspended(
  remId: string,
  suspended: boolean,
): Promise<void> {
  const hlc = nextHlc()
  await db.cards
    .where('remId')
    .equals(remId)
    .modify((card) => {
      if (card.deletedAt === null) {
        card.suspended = suspended
        card.updatedHlc = hlc
      }
    })
}

export async function undoCardReview(
  previousCard: Card,
  reviewLogId?: string,
): Promise<void> {
  await db.transaction('rw', db.cards, db.reviewLogs, async () => {
    await db.cards.put(previousCard)
    if (reviewLogId) {
      await db.reviewLogs.delete(reviewLogId)
    }
  })
}
