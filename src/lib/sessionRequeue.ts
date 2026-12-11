import type { Card } from '@/types/domain'

export interface RequeueEntry {
  cardId: string
  dueAt: number
}

/**
 * Returns true when a card is in an intra-day learning or relearning phase.
 */
export function isIntraDayLearningCard(
  card: Pick<Card, 'fsrsState'>,
): boolean {
  return card.fsrsState === 'learning' || card.fsrsState === 'relearning'
}

/**
 * Determines whether a just-rated card should be tracked in the active study
 * session's same-day intra-day requeue pool.
 */
export function shouldTrackInSession({
  updatedCard,
  cramMode,
  sameDayEndMs,
}: {
  updatedCard: Pick<Card, 'fsrsState' | 'suspended' | 'dueAt'>
  cramMode: boolean
  sameDayEndMs: number
}): boolean {
  if (cramMode || updatedCard.suspended || !isIntraDayLearningCard(updatedCard)) {
    return false
  }
  return updatedCard.dueAt < sameDayEndMs
}

/**
 * Replaces or removes a card's entry in the intra-day requeue list,
 * keeping entries sorted by due timestamp ascending.
 */
export function upsertSessionRequeue(
  prev: RequeueEntry[],
  cardId: string,
  dueAt: number | null,
): RequeueEntry[] {
  const filtered = prev.filter((item) => item.cardId !== cardId)
  if (dueAt === null) {
    return filtered
  }
  return [...filtered, { cardId, dueAt }].sort((a, b) => a.dueAt - b.dueAt)
}

function isValidActiveCard(
  card: Card | undefined,
  disabledRemIds: Set<string>,
): card is Card {
  return (
    card !== undefined &&
    card.deletedAt === null &&
    !card.suspended &&
    !disabledRemIds.has(card.remId)
  )
}

function getDueRequeueCards({
  entries,
  cardById,
  disabledRemIds,
  now,
}: {
  entries: RequeueEntry[]
  cardById: Map<string, Card>
  disabledRemIds: Set<string>
  now: number
}): Array<{ card: Card; effectiveDueAt: number }> {
  const due: Array<{ card: Card; effectiveDueAt: number }> = []
  for (const entry of entries) {
    const card = cardById.get(entry.cardId)
    if (!isValidActiveCard(card, disabledRemIds)) {
      continue
    }
    // Use the max of entry.dueAt and card.dueAt so a stale live-query snapshot
    // right after rating cannot make a waiting card appear immediately due.
    const effectiveDueAt = Math.max(entry.dueAt, card.dueAt)
    if (effectiveDueAt <= now) {
      due.push({ card, effectiveDueAt })
    }
  }
  due.sort((a, b) => a.effectiveDueAt - b.effectiveDueAt)
  return due
}

/**
 * Finds the next intra-day requeued card whose due time has arrived (`dueAt <= now`),
 * ordered by earliest due timestamp first.
 */
export function findNextDueRequeueCard({
  entries,
  cardById,
  disabledRemIds,
  now,
}: {
  entries: RequeueEntry[]
  cardById: Map<string, Card>
  disabledRemIds: Set<string>
  now: number
}): Card | null {
  return (
    getDueRequeueCards({ entries, cardById, disabledRemIds, now })[0]?.card ??
    null
  )
}

/**
 * Counts valid intra-day requeued cards whose due time has arrived (`dueAt <= now`).
 */
export function countDueRequeueCards({
  entries,
  cardById,
  disabledRemIds,
  now,
}: {
  entries: RequeueEntry[]
  cardById: Map<string, Card>
  disabledRemIds: Set<string>
  now: number
}): number {
  return getDueRequeueCards({ entries, cardById, disabledRemIds, now }).length
}

/**
 * Collects all same-day intra-day learning/relearning cards in the current scope
 * that are still waiting for their due timestamp (`now < dueAt < sameDayEndMs`),
 * merging sessionRequeue entries with scopeCards (e.g. when reopening a deck).
 */
export function collectWaitingLearningEntries({
  sessionRequeue,
  scopeCards,
  buriedIds,
  disabledRemIds,
  cardById,
  now,
  sameDayEndMs,
}: {
  sessionRequeue: RequeueEntry[]
  scopeCards: Card[]
  buriedIds: Set<string>
  disabledRemIds: Set<string>
  cardById: Map<string, Card>
  now: number
  sameDayEndMs: number
}): RequeueEntry[] {
  const waiting: RequeueEntry[] = []
  const seenCardIds = new Set<string>()

  for (const entry of sessionRequeue) {
    const card = cardById.get(entry.cardId)
    if (!isValidActiveCard(card, disabledRemIds) || buriedIds.has(card.id)) {
      continue
    }
    seenCardIds.add(card.id)
    const effectiveDueAt = Math.max(entry.dueAt, card.dueAt)
    if (effectiveDueAt > now && effectiveDueAt < sameDayEndMs) {
      waiting.push({ cardId: card.id, dueAt: effectiveDueAt })
    }
  }

  for (const card of scopeCards) {
    if (seenCardIds.has(card.id)) continue
    if (
      !isValidActiveCard(card, disabledRemIds) ||
      buriedIds.has(card.id) ||
      !isIntraDayLearningCard(card)
    ) {
      continue
    }
    seenCardIds.add(card.id)
    if (card.dueAt > now && card.dueAt < sameDayEndMs) {
      waiting.push({ cardId: card.id, dueAt: card.dueAt })
    }
  }

  waiting.sort((a, b) => a.dueAt - b.dueAt || a.cardId.localeCompare(b.cardId))
  return waiting
}

/**
 * Finds the earliest-due valid waiting card that the user explicitly unlocked
 * via "Study waiting".
 */
export function findNextUnlockedWaitingCard({
  entries,
  unlockedIds,
  cardById,
  disabledRemIds,
}: {
  entries: RequeueEntry[]
  unlockedIds: Set<string>
  cardById: Map<string, Card>
  disabledRemIds: Set<string>
}): Card | null {
  if (unlockedIds.size === 0) return null
  for (const entry of entries) {
    if (!unlockedIds.has(entry.cardId)) continue
    const card = cardById.get(entry.cardId)
    if (isValidActiveCard(card, disabledRemIds)) {
      return card
    }
  }
  return null
}

/**
 * Formats a remaining wait duration into a compact countdown string.
 */
export function formatWaitingCountdown(remainingMs: number): string {
  const clamped = Math.max(0, remainingMs)
  if (clamped <= 60_000) return '<1m'
  const totalMinutes = Math.ceil(clamped / 60_000)
  if (totalMinutes < 60) return `${totalMinutes}m`
  const hours = Math.floor(totalMinutes / 60)
  const mins = totalMinutes % 60
  return mins === 0 ? `${hours}h` : `${hours}h ${mins}m`
}
