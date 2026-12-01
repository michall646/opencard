import { db } from '@/db/database'
import { parseRemToCards } from '@/lib/cardParser'
import {
  createInitialCardSchedule,
  scheduleCardReview,
  type RatingValue,
} from '@/lib/fsrsEngine'
import { collectSubtreeIds, newId, nextHlc, sortRems } from '@/lib/tree'
import type { Card, Rem, ReviewLog } from '@/types/domain'

function cardSpecKey(spec: {
  cardType: string
  direction: string
  clozeIndex: number | null
}): string {
  return `${spec.cardType}:${spec.direction}:${spec.clozeIndex ?? 'none'}`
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
  cramMode?: boolean
  buriedCardIds?: Set<string>
  now?: number
}): Card[] {
  const now = params.now ?? Date.now()
  const cramMode = params.cramMode ?? false
  const buried = params.buriedCardIds ?? new Set<string>()

  const allowedRemIds = params.scopeRemId
    ? new Set(collectSubtreeIds(params.allRems, params.scopeRemId))
    : null

  const candidates = params.allCards
    .filter((card) => {
      if (card.deletedAt !== null || card.suspended) return false
      if (buried.has(card.id)) return false
      if (allowedRemIds && !allowedRemIds.has(card.remId)) return false
      if (!cramMode && card.dueAt > now) return false
      return true
    })
    .sort((a, b) => a.dueAt - b.dueAt)

  if (cramMode) return candidates

  // Sibling burying: show at most 1 due card per Rem in a normal session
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
): Promise<{ updatedCard: Card; reviewLogId: string }> {
  const now = Date.now()
  const { updatedFields, stateBefore, stateAfter } = scheduleCardReview(
    card,
    rating,
    now,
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
