import { db } from '@/db/database'
import { extractCardDelimiter, parseRemToCards } from '@/lib/cardParser'
import { shuffleArray } from '@/lib/examEngine'
import { selectDailyExamCards } from '@/lib/examScheduler'
import {
  createInitialCardSchedule,
  scheduleCardReview,
  type ExamScheduleConstraint,
  type RatingValue,
  type SchedulerPrefs,
} from '@/lib/fsrsEngine'
import { isIntraDayLearningCard } from '@/lib/sessionRequeue'
import type {
  LeechAction,
  NewReviewMix,
  ReviewOrder,
} from '@/lib/settingsStore'
import {
  buildActiveChildrenMap,
  collectSubtreeIds,
  compareOrderKeys,
  getDisabledDeckRemIds,
  newId,
  nextHlc,
  sortRems,
} from '@/lib/tree'
import type { Card, CardDirection, ExamPlan, Rem, ReviewLog } from '@/types/domain'

export function getLogicalDayStartMs(now: number, dayStartHour = 4): number {
  const clampedHour = Math.max(0, Math.min(23, Math.floor(dayStartHour)))
  const d = new Date(now)
  d.setHours(clampedHour, 0, 0, 0)
  if (now < d.getTime()) {
    d.setDate(d.getDate() - 1)
  }
  return d.getTime()
}

function hashCardOrderKey(seed: string | number, cardId: string): number {
  const input = `${seed}:${cardId}`
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  // Murmur3 fmix32 finalizer for strong avalanche across similar seeds/IDs
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

export function sortCardsBySeed(cards: Card[], seed: string | number): Card[] {
  const keyed = cards.map((card) => ({
    card,
    key: hashCardOrderKey(seed, card.id),
  }))
  keyed.sort((a, b) => a.key - b.key || a.card.id.localeCompare(b.card.id))
  return keyed.map((entry) => entry.card)
}

function buildRemDfsOrderMap(allRems: Rem[]): Map<string, number> {
  const activeRems = allRems.filter((r) => r.deletedAt === null)
  const activeIds = new Set(activeRems.map((r) => r.id))
  const childrenByParent = new Map<string | null, Rem[]>()

  for (const rem of activeRems) {
    const parentKey =
      rem.parentId && activeIds.has(rem.parentId) ? rem.parentId : null
    const list = childrenByParent.get(parentKey) ?? []
    list.push(rem)
    childrenByParent.set(parentKey, list)
  }

  for (const [key, list] of childrenByParent.entries()) {
    childrenByParent.set(
      key,
      [...list].sort(
        (a, b) =>
          compareOrderKeys(a.orderKey, b.orderKey) ||
          a.createdAt - b.createdAt ||
          a.id.localeCompare(b.id),
      ),
    )
  }

  const orderMap = new Map<string, number>()
  let rank = 0

  function dfs(parentId: string | null) {
    const children = childrenByParent.get(parentId)
    if (!children) return
    for (const child of children) {
      if (orderMap.has(child.id)) continue
      orderMap.set(child.id, rank++)
      dfs(child.id)
    }
  }

  dfs(null)

  // Defensive fallback for any cyclic active nodes not reachable from roots
  for (const rem of sortRems(activeRems)) {
    if (!orderMap.has(rem.id)) {
      orderMap.set(rem.id, rank++)
      dfs(rem.id)
    }
  }

  return orderMap
}

function directionRank(direction: CardDirection): number {
  if (direction === 'forward') return 0
  if (direction === 'reverse') return 1
  return 2
}

export function sortCardsInDocumentOrder(cards: Card[], allRems: Rem[]): Card[] {
  const dfsRank = buildRemDfsOrderMap(allRems)
  const remById = new Map(allRems.map((r) => [r.id, r]))

  return [...cards].sort((a, b) => {
    const remRankA = dfsRank.get(a.remId) ?? Number.MAX_SAFE_INTEGER
    const remRankB = dfsRank.get(b.remId) ?? Number.MAX_SAFE_INTEGER
    if (remRankA !== remRankB) return remRankA - remRankB

    const aIsOcc = a.cardType === 'image_occlusion' ? 1 : 0
    const bIsOcc = b.cardType === 'image_occlusion' ? 1 : 0
    if (aIsOcc !== bIsOcc) return aIsOcc - bIsOcc

    if (a.cardType === 'table' && b.cardType === 'table') {
      const table = remById.get(a.remId)?.table
      if (table && a.tableMeta && b.tableMeta) {
        const rowA = table.rows.findIndex((r) => r.id === a.tableMeta!.rowId)
        const rowB = table.rows.findIndex((r) => r.id === b.tableMeta!.rowId)
        const normRowA = rowA === -1 ? Number.MAX_SAFE_INTEGER : rowA
        const normRowB = rowB === -1 ? Number.MAX_SAFE_INTEGER : rowB
        if (normRowA !== normRowB) return normRowA - normRowB

        const colA = table.columns.findIndex((c) => c.id === a.tableMeta!.columnId)
        const colB = table.columns.findIndex((c) => c.id === b.tableMeta!.columnId)
        const normColA = colA === -1 ? Number.MAX_SAFE_INTEGER : colA
        const normColB = colB === -1 ? Number.MAX_SAFE_INTEGER : colB
        if (normColA !== normColB) return normColA - normColB
      }
      const dirDiff = directionRank(a.direction) - directionRank(b.direction)
      if (dirDiff !== 0) return dirDiff
    }

    const indexA =
      a.clozeIndex ?? a.occlusion?.targetGroupIndex ?? Number.MAX_SAFE_INTEGER
    const indexB =
      b.clozeIndex ?? b.occlusion?.targetGroupIndex ?? Number.MAX_SAFE_INTEGER
    if (indexA !== indexB) return indexA - indexB

    const dirDiff = directionRank(a.direction) - directionRank(b.direction)
    if (dirDiff !== 0) return dirDiff

    return a.id.localeCompare(b.id)
  })
}

function orderCandidates(
  cards: Card[],
  reviewOrder: ReviewOrder,
  allRems: Rem[],
  shuffleSeed?: string | number,
): Card[] {
  if (reviewOrder === 'shortest_interval') {
    return [...cards].sort(
      (a, b) => a.scheduledDays - b.scheduledDays || a.dueAt - b.dueAt,
    )
  }
  if (reviewOrder === 'document_order') {
    return sortCardsInDocumentOrder(cards, allRems)
  }
  if (reviewOrder === 'due_oldest') {
    return [...cards].sort((a, b) => a.dueAt - b.dueAt)
  }
  if (shuffleSeed !== undefined) {
    return sortCardsBySeed(cards, shuffleSeed)
  }
  return shuffleArray(cards)
}

function applyNewReviewMix(cards: Card[], mix: NewReviewMix): Card[] {
  const reviews = cards.filter((c) => c.reps > 0)
  const fresh = cards.filter((c) => c.reps === 0)
  if (reviews.length === 0 || fresh.length === 0) return cards
  if (mix === 'reviews_first') return [...reviews, ...fresh]
  if (mix === 'new_first') return [...fresh, ...reviews]

  // interleave evenly
  const result: Card[] = []
  const total = reviews.length + fresh.length
  let rIdx = 0
  let nIdx = 0
  for (let i = 0; i < total; i++) {
    const wantNew =
      nIdx < fresh.length &&
      (rIdx >= reviews.length ||
        (nIdx + 1) / (fresh.length + 1) <= (rIdx + 1) / (reviews.length + 1))
    if (wantNew) {
      result.push(fresh[nIdx++])
    } else {
      result.push(reviews[rIdx++])
    }
  }
  return result
}

function cardSpecKey(spec: {
  stableKey?: string | null
  cardType: string
  direction: string
  clozeIndex: number | null
}): string {
  if (spec.stableKey) return spec.stableKey
  return `${spec.cardType}:${spec.direction}:${spec.clozeIndex ?? 'none'}`
}

export function getCardsInScope(
  allRems: Rem[],
  allCards: Card[],
  scopeRemIds: string[],
  childrenByParent?: Map<string | null, Rem[]>,
  disabledRemIdsArg?: Set<string>,
): Card[] {
  const disabledRemIds = disabledRemIdsArg ?? getDisabledDeckRemIds(allRems)
  let allowedRemIds: Set<string> | null = null
  if (scopeRemIds.length > 0) {
    const map = childrenByParent ?? buildActiveChildrenMap(allRems)
    allowedRemIds = new Set<string>()
    for (const id of scopeRemIds) {
      for (const subId of collectSubtreeIds(allRems, id, map)) {
        allowedRemIds.add(subId)
      }
    }
  }

  return allCards.filter(
    (c) =>
      c.deletedAt === null &&
      !c.suspended &&
      !disabledRemIds.has(c.remId) &&
      (!allowedRemIds || allowedRemIds.has(c.remId)),
  )
}

export function getExamPlanCards(
  allRems: Rem[],
  allCards: Card[],
  scopeRemIds: string[],
  childrenByParent?: Map<string | null, Rem[]>,
  disabledRemIds?: Set<string>,
): Card[] {
  if (scopeRemIds.length === 0) return []
  return getCardsInScope(
    allRems,
    allCards,
    scopeRemIds,
    childrenByParent,
    disabledRemIds,
  )
}

export function getRemIdsForTag(
  allRems: Rem[],
  tag: string,
  childrenByParent?: Map<string | null, Rem[]>,
): Set<string> {
  const normalized = tag.trim().replace(/^#/, '').toLowerCase()
  const allowed = new Set<string>()
  if (!normalized) return allowed

  const map = childrenByParent ?? buildActiveChildrenMap(allRems)
  for (const rem of allRems) {
    if (rem.deletedAt !== null) continue
    if (rem.tags.some((t) => t.toLowerCase() === normalized)) {
      for (const subId of collectSubtreeIds(allRems, rem.id, map)) {
        allowed.add(subId)
      }
    }
  }
  return allowed
}

export function getCardsForTag(
  allRems: Rem[],
  allCards: Card[],
  tag: string,
): Card[] {
  const allowedIds = getRemIdsForTag(allRems, tag)
  if (allowedIds.size === 0) return []
  const disabledRemIds = getDisabledDeckRemIds(allRems)
  return allCards.filter(
    (c) =>
      c.deletedAt === null &&
      !c.suspended &&
      !disabledRemIds.has(c.remId) &&
      allowedIds.has(c.remId),
  )
}

export function findSoonestExamForRem(
  remId: string,
  allRems: Rem[],
  examPlans: ExamPlan[],
  now = Date.now(),
  childrenByParent?: Map<string | null, Rem[]>,
): ExamPlan | null {
  const upcoming = examPlans
    .filter((p) => p.isActive && p.examDate > now)
    .sort((a, b) => a.examDate - b.examDate)

  const map =
    upcoming.length > 0
      ? (childrenByParent ?? buildActiveChildrenMap(allRems))
      : undefined

  for (const plan of upcoming) {
    if (plan.scopeRemIds.length === 0) continue
    for (const scopeId of plan.scopeRemIds) {
      const subtree = collectSubtreeIds(allRems, scopeId, map)
      if (subtree.includes(remId)) return plan
    }
  }
  return null
}

const CHILD_CARD_TYPES = new Set(['multiline', 'list', 'ordered_list'])

async function collectActiveSubtreeRems(rootId: string): Promise<Rem[]> {
  const result: Rem[] = []
  const visited = new Set<string>([rootId])
  let frontier: string[] = [rootId]

  while (frontier.length > 0) {
    const frontierSet = new Set(frontier)
    const batch = sortRems(
      await db.rems
        .filter(
          (r) =>
            r.deletedAt === null &&
            r.parentId !== null &&
            frontierSet.has(r.parentId),
        )
        .toArray(),
    )
    const nextFrontier: string[] = []
    for (const child of batch) {
      if (visited.has(child.id)) continue
      visited.add(child.id)
      result.push(child)
      nextFrontier.push(child.id)
    }
    frontier = nextFrontier
  }

  return result
}

export async function syncCardsForRem(remId: string): Promise<void> {
  const rem = await db.rems.get(remId)
  if (!rem) return

  let children: Rem[] = []
  if (rem.deletedAt === null && rem.type === 'bullet') {
    const delim = extractCardDelimiter(rem.content)
    if (delim?.isMultiline) {
      children = await collectActiveSubtreeRems(remId)
    } else {
      children = sortRems(
        await db.rems
          .filter((r) => r.deletedAt === null && r.parentId === remId)
          .toArray(),
      )
    }
  }

  const specs = rem.deletedAt === null ? parseRemToCards(rem, children) : []
  const existingCards = (
    await db.cards.where('remId').equals(remId).toArray()
  ).filter((c) => c.purgedAt == null)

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
      let existing = existingByKey.get(key)
      if (!existing && CHILD_CARD_TYPES.has(spec.cardType)) {
        existing = existingCards.find(
          (c) =>
            !matchedIds.has(c.id) &&
            CHILD_CARD_TYPES.has(c.cardType) &&
            c.direction === spec.direction,
        )
      }
      const nextOcclusion = spec.occlusion ?? null
      const nextItems = spec.items ?? null
      const nextTableMeta = spec.tableMeta ?? null
      const nextStableKey = spec.stableKey ?? null

      if (existing) {
        matchedIds.add(existing.id)
        const occlusionChanged =
          JSON.stringify(existing.occlusion ?? null) !==
          JSON.stringify(nextOcclusion)
        const itemsChanged =
          JSON.stringify(existing.items ?? null) !==
          JSON.stringify(nextItems)
        const tableMetaChanged =
          JSON.stringify(existing.tableMeta ?? null) !==
          JSON.stringify(nextTableMeta)
        if (
          existing.cardType !== spec.cardType ||
          existing.prompt !== spec.prompt ||
          existing.answer !== spec.answer ||
          (existing.stableKey ?? null) !== nextStableKey ||
          occlusionChanged ||
          itemsChanged ||
          tableMetaChanged ||
          existing.deletedAt !== null
        ) {
          await db.cards.update(existing.id, {
            cardType: spec.cardType,
            prompt: spec.prompt,
            answer: spec.answer,
            stableKey: nextStableKey,
            items: nextItems,
            occlusion: nextOcclusion,
            tableMeta: nextTableMeta,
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
          ...(nextStableKey ? { stableKey: nextStableKey } : {}),
          ...(nextItems ? { items: nextItems } : {}),
          ...(nextOcclusion ? { occlusion: nextOcclusion } : {}),
          ...(nextTableMeta ? { tableMeta: nextTableMeta } : {}),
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

export type QueueDeferralReason =
  | 'caught_up'
  | 'exam_scheduled'
  | 'daily_limit'
  | 'all_suspended'
  | 'deck_disabled'
  | 'empty'

export interface ScopeQueueStatus {
  queue: Card[]
  dueCount: number
  totalActiveCards: number
  suspendedCount: number
  disabledCount: number
  unseenCount: number
  deferredByExamCount: number
  deferredByDailyLimitCount: number
  deferralReason: QueueDeferralReason
}

export interface StudyQueueParams {
  allRems: Rem[]
  allCards: Card[]
  scopeRemId?: string | null
  scopeTag?: string | null
  activeExamPlans?: ExamPlan[]
  focusedExamPlan?: ExamPlan | null
  cramMode?: boolean
  burySiblings?: boolean
  dailyNewLimit?: number
  dailyReviewLimit?: number
  reviewOrder?: ReviewOrder
  newReviewMix?: NewReviewMix
  dayStartHour?: number
  todayReviewLogs?: ReviewLog[]
  extraNewLimit?: number
  buriedCardIds?: Set<string>
  excludeCardIds?: Set<string>
  shuffleSeed?: string | number
  now?: number
  childrenByParent?: Map<string | null, Rem[]>
  disabledRemIds?: Set<string>
}

function countNewStudiedTodayInCards(
  cards: Card[],
  dayStartMs: number,
  loggedCardIdsToday: Set<string>,
  loggedNewCardIdsToday: Set<string>,
): number {
  let count = 0
  for (const card of cards) {
    if (loggedNewCardIdsToday.has(card.id)) {
      count += 1
      continue
    }
    if (
      card.deletedAt !== null ||
      card.lastReviewedAt === null ||
      card.lastReviewedAt < dayStartMs ||
      loggedCardIdsToday.has(card.id)
    ) {
      continue
    }
    if (
      card.reps === 1 ||
      (card.elapsedDays === 0 && card.fsrsState === 'learning')
    ) {
      count += 1
    }
  }
  return count
}

export function getScopeQueueStatus(params: StudyQueueParams): ScopeQueueStatus {
  const now = params.now ?? Date.now()
  const cramMode = params.cramMode ?? false
  const burySiblings = params.burySiblings ?? true
  const dailyNewLimit = params.dailyNewLimit ?? 0
  const dailyReviewLimit = params.dailyReviewLimit ?? 0
  const reviewOrder = params.reviewOrder ?? 'random'
  const newReviewMix = params.newReviewMix ?? 'reviews_first'
  const dayStartHour = params.dayStartHour ?? 4
  const buried = params.buriedCardIds ?? new Set<string>()
  const excluded = params.excludeCardIds ?? new Set<string>()
  const examPlans = params.activeExamPlans ?? []
  const activeChildrenMap =
    params.childrenByParent ?? buildActiveChildrenMap(params.allRems)
  const disabledRemIds =
    params.disabledRemIds ?? getDisabledDeckRemIds(params.allRems)
  const buriedRemIds = new Set<string>()
  if (burySiblings && !cramMode && buried.size > 0) {
    for (const card of params.allCards) {
      if (card.deletedAt === null && buried.has(card.id)) {
        buriedRemIds.add(card.remId)
      }
    }
  }

  const dayStartMs = getLogicalDayStartMs(now, dayStartHour)
  const todaysLogs = (params.todayReviewLogs ?? []).filter(
    (l) => l.reviewedAt >= dayStartMs,
  )
  const loggedCardIdsToday = new Set(todaysLogs.map((l) => l.cardId))
  const loggedNewCardIdsToday = new Set(
    todaysLogs.filter((l) => l.stateBefore === 'new').map((l) => l.cardId),
  )

  let unloggedNewToday = 0
  let unloggedReviewsToday = 0
  for (const card of params.allCards) {
    if (
      card.deletedAt !== null ||
      card.lastReviewedAt === null ||
      card.lastReviewedAt < dayStartMs ||
      loggedCardIdsToday.has(card.id)
    ) {
      continue
    }
    unloggedReviewsToday += 1
    if (
      card.reps === 1 ||
      (card.elapsedDays === 0 && card.fsrsState === 'learning')
    ) {
      unloggedNewToday += 1
    }
  }

  const newSeenToday = loggedNewCardIdsToday.size + unloggedNewToday
  const reviewsDoneToday = todaysLogs.length + unloggedReviewsToday

  if (params.focusedExamPlan) {
    const scopeAllowedIds = new Set<string>()
    for (const id of params.focusedExamPlan.scopeRemIds) {
      for (const subId of collectSubtreeIds(
        params.allRems,
        id,
        activeChildrenMap,
      )) {
        scopeAllowedIds.add(subId)
      }
    }
    const disabledCount = params.allCards.filter(
      (c) =>
        c.deletedAt === null &&
        scopeAllowedIds.has(c.remId) &&
        disabledRemIds.has(c.remId),
    ).length

    const scopedCards = getExamPlanCards(
      params.allRems,
      params.allCards,
      params.focusedExamPlan.scopeRemIds,
      activeChildrenMap,
      disabledRemIds,
    ).filter((c) => !buried.has(c.id) && !excluded.has(c.id))

    const unseenCount = scopedCards.filter((c) => c.reps === 0).length

    if (cramMode) {
      const cramQueue = orderCandidates(
        scopedCards,
        reviewOrder,
        params.allRems,
        params.shuffleSeed,
      )
      return {
        queue: cramQueue,
        dueCount: cramQueue.length,
        totalActiveCards: scopedCards.length,
        suspendedCount: 0,
        disabledCount,
        unseenCount,
        deferredByExamCount: 0,
        deferredByDailyLimitCount: 0,
        deferralReason:
          cramQueue.length === 0
            ? disabledCount > 0
              ? 'deck_disabled'
              : 'empty'
            : 'caught_up',
      }
    }

    const newStudiedToday = countNewStudiedTodayInCards(
      scopedCards,
      dayStartMs,
      loggedCardIdsToday,
      loggedNewCardIdsToday,
    )
    const allocation = selectDailyExamCards({
      cards: scopedCards,
      examDate: params.focusedExamPlan.examDate,
      intensity: params.focusedExamPlan.intensity,
      now,
      extraNewLimit: params.extraNewLimit,
      newStudiedToday,
    })

    const selectedRaw = scopedCards.filter((c) => {
      if (isIntraDayLearningCard(c) && c.dueAt > now) {
        return false
      }
      return (
        allocation.dueReviewIds.has(c.id) ||
        allocation.finalReviewIds.has(c.id) ||
        allocation.newQuotaIds.has(c.id)
      )
    })

    let selected: Card[]
    if (reviewOrder === 'document_order') {
      selected = orderCandidates(
        selectedRaw,
        reviewOrder,
        params.allRems,
        params.shuffleSeed,
      )
    } else {
      const reviewBucket = orderCandidates(
        selectedRaw.filter((c) => c.reps > 0),
        reviewOrder,
        params.allRems,
        params.shuffleSeed,
      )
      const newBucket = orderCandidates(
        selectedRaw.filter((c) => c.reps === 0),
        reviewOrder,
        params.allRems,
        params.shuffleSeed,
      )
      selected = [...reviewBucket, ...newBucket]
    }

    let queue = selected
    if (burySiblings) {
      const seenRemIds = new Set<string>(buriedRemIds)
      queue = []
      for (const card of selected) {
        if (seenRemIds.has(card.remId)) continue
        seenRemIds.add(card.remId)
        queue.push(card)
      }
    }

    const deferredByExamCount = scopedCards.filter(
      (c) =>
        !allocation.dueReviewIds.has(c.id) &&
        !allocation.finalReviewIds.has(c.id) &&
        !allocation.newQuotaIds.has(c.id) &&
        (c.reps === 0 || c.dueAt <= now),
    ).length

    let deferralReason: QueueDeferralReason = 'caught_up'
    if (scopedCards.length === 0) {
      deferralReason = disabledCount > 0 ? 'deck_disabled' : 'empty'
    } else if (queue.length === 0 && deferredByExamCount > 0) {
      deferralReason = 'exam_scheduled'
    }

    return {
      queue,
      dueCount: queue.length,
      totalActiveCards: scopedCards.length,
      suspendedCount: 0,
      disabledCount,
      unseenCount,
      deferredByExamCount,
      deferredByDailyLimitCount: 0,
      deferralReason,
    }
  }

  let allowedRemIds: Set<string> | null = null
  if (params.scopeRemId) {
    allowedRemIds = new Set(
      collectSubtreeIds(params.allRems, params.scopeRemId, activeChildrenMap),
    )
  }
  if (params.scopeTag) {
    const tagAllowedIds = getRemIdsForTag(
      params.allRems,
      params.scopeTag,
      activeChildrenMap,
    )
    if (allowedRemIds) {
      for (const id of allowedRemIds) {
        if (!tagAllowedIds.has(id)) allowedRemIds.delete(id)
      }
    } else {
      allowedRemIds = tagAllowedIds
    }
  }

  // Compute daily exam allocations for any active upcoming exam plans with non-empty scope
  const activeUpcomingPlans = examPlans.filter(
    (p) => p.isActive && p.examDate > now && p.scopeRemIds.length > 0,
  )
  const examAllowedCardIds = new Set<string>()
  for (const plan of activeUpcomingPlans) {
    const planCards = getExamPlanCards(
      params.allRems,
      params.allCards,
      plan.scopeRemIds,
      activeChildrenMap,
      disabledRemIds,
    )
    const effectivePlanCards = allowedRemIds
      ? planCards.filter((c) => allowedRemIds.has(c.remId))
      : planCards
    if (effectivePlanCards.length === 0) continue

    const newStudiedToday = countNewStudiedTodayInCards(
      effectivePlanCards,
      dayStartMs,
      loggedCardIdsToday,
      loggedNewCardIdsToday,
    )
    const alloc = selectDailyExamCards({
      cards: effectivePlanCards,
      examDate: plan.examDate,
      intensity: plan.intensity,
      now,
      extraNewLimit: params.extraNewLimit,
      newStudiedToday,
    })
    for (const id of alloc.dueReviewIds) examAllowedCardIds.add(id)
    for (const id of alloc.finalReviewIds) examAllowedCardIds.add(id)
    for (const id of alloc.newQuotaIds) examAllowedCardIds.add(id)
  }

  let totalActiveCards = 0
  let suspendedCount = 0
  let disabledCount = 0
  let unseenCount = 0
  let deferredByExamCount = 0
  let candidates: Card[] = []

  for (const card of params.allCards) {
    if (card.deletedAt !== null) continue
    if (allowedRemIds && !allowedRemIds.has(card.remId)) continue
    if (disabledRemIds.has(card.remId)) {
      disabledCount += 1
      continue
    }
    if (card.suspended) {
      suspendedCount += 1
      continue
    }

    totalActiveCards += 1
    if (card.reps === 0) {
      unseenCount += 1
    }

    if (buried.has(card.id) || excluded.has(card.id)) continue

    if (cramMode) {
      candidates.push(card)
      continue
    }

    const coveringExam = findSoonestExamForRem(
      card.remId,
      params.allRems,
      activeUpcomingPlans,
      now,
      activeChildrenMap,
    )
    if (coveringExam) {
      const isWaitingIntraDay = isIntraDayLearningCard(card) && card.dueAt > now
      if (!isWaitingIntraDay) {
        if (examAllowedCardIds.has(card.id)) {
          candidates.push(card)
        } else if (card.reps === 0 || card.dueAt <= now) {
          deferredByExamCount += 1
        }
      }
      continue
    }

    if (card.dueAt <= now) {
      candidates.push(card)
    }
  }

  if (cramMode) {
    const cramQueue = orderCandidates(
      candidates,
      reviewOrder,
      params.allRems,
      params.shuffleSeed,
    )
    return {
      queue: cramQueue,
      dueCount: cramQueue.length,
      totalActiveCards,
      suspendedCount,
      disabledCount,
      unseenCount,
      deferredByExamCount: 0,
      deferredByDailyLimitCount: 0,
      deferralReason:
        totalActiveCards === 0
          ? suspendedCount > 0
            ? 'all_suspended'
            : disabledCount > 0
              ? 'deck_disabled'
              : 'empty'
          : 'caught_up',
    }
  }

  if (reviewOrder === 'document_order') {
    candidates = orderCandidates(
      candidates,
      reviewOrder,
      params.allRems,
      params.shuffleSeed,
    )
  } else {
    const orderedReviews = orderCandidates(
      candidates.filter((c) => c.reps > 0),
      reviewOrder,
      params.allRems,
      params.shuffleSeed,
    )
    const orderedNew = orderCandidates(
      candidates.filter((c) => c.reps === 0),
      reviewOrder,
      params.allRems,
      params.shuffleSeed,
    )
    candidates = applyNewReviewMix(
      [...orderedReviews, ...orderedNew],
      newReviewMix,
    )
  }

  const seenRemIds = new Set<string>(buriedRemIds)
  const queue: Card[] = []
  let newRemaining =
    dailyNewLimit > 0 ? Math.max(0, dailyNewLimit - newSeenToday) : Infinity
  const reviewRemaining =
    dailyReviewLimit > 0
      ? Math.max(0, dailyReviewLimit - reviewsDoneToday)
      : Infinity
  let deferredByDailyLimitCount = 0

  for (const card of candidates) {
    if (burySiblings && seenRemIds.has(card.remId)) continue

    if (queue.length >= reviewRemaining) {
      deferredByDailyLimitCount += 1
      continue
    }

    const isNewNonExam =
      card.reps === 0 &&
      !findSoonestExamForRem(
        card.remId,
        params.allRems,
        activeUpcomingPlans,
        now,
        activeChildrenMap,
      )
    if (isNewNonExam) {
      if (newRemaining <= 0) {
        deferredByDailyLimitCount += 1
        continue
      }
      newRemaining -= 1
    }

    seenRemIds.add(card.remId)
    queue.push(card)
  }
  const orderedQueue =
    reviewOrder === 'document_order'
      ? queue
      : applyNewReviewMix(queue, newReviewMix)

  let deferralReason: QueueDeferralReason = 'caught_up'
  if (totalActiveCards === 0) {
    if (suspendedCount > 0) deferralReason = 'all_suspended'
    else if (disabledCount > 0) deferralReason = 'deck_disabled'
    else deferralReason = 'empty'
  } else if (orderedQueue.length === 0) {
    if (deferredByDailyLimitCount > 0) {
      deferralReason = 'daily_limit'
    } else if (deferredByExamCount > 0) {
      deferralReason = 'exam_scheduled'
    }
  }

  return {
    queue: orderedQueue,
    dueCount: orderedQueue.length,
    totalActiveCards,
    suspendedCount,
    disabledCount,
    unseenCount,
    deferredByExamCount,
    deferredByDailyLimitCount,
    deferralReason,
  }
}

export function buildStudyQueue(params: StudyQueueParams): Card[] {
  return getScopeQueueStatus(params).queue
}

export interface ReviewTrackingOptions {
  trackingEnabled?: boolean
  trackResponseTime?: boolean
}

export async function recordCardReview(
  card: Card,
  rating: RatingValue,
  elapsedMs: number,
  examConstraint?: ExamScheduleConstraint | null,
  schedulerPrefs?: SchedulerPrefs | null,
  leechThreshold = 0,
  leechAction: LeechAction = 'suspend',
  tracking?: ReviewTrackingOptions,
): Promise<{ updatedCard: Card; reviewLogId: string; becameLeech: boolean }> {
  const trackingEnabled = tracking?.trackingEnabled ?? true
  const trackResponseTime = tracking?.trackResponseTime ?? true
  const now = Date.now()
  const { updatedFields, stateBefore, stateAfter } = scheduleCardReview(
    card,
    rating,
    now,
    examConstraint,
    schedulerPrefs,
  )
  const hlc = nextHlc()
  const reviewLogId = trackingEnabled ? newId() : ''
  const becameLeech =
    leechThreshold > 0 && rating === 1 && updatedFields.lapses >= leechThreshold
  const shouldSuspend = becameLeech && leechAction === 'suspend'

  const updatedCard: Card = {
    ...card,
    ...updatedFields,
    suspended: shouldSuspend ? true : card.suspended,
    updatedHlc: hlc,
  }

  if (trackingEnabled) {
    const log: ReviewLog = {
      id: reviewLogId,
      cardId: card.id,
      rating,
      elapsedMs: trackResponseTime ? elapsedMs : 0,
      reviewedAt: now,
      stateBefore,
      stateAfter,
    }

    await db.transaction('rw', db.cards, db.reviewLogs, async () => {
      await db.cards.update(card.id, {
        ...updatedFields,
        suspended: shouldSuspend ? true : card.suspended,
        updatedHlc: hlc,
      })
      await db.reviewLogs.add(log)
    })
  } else {
    await db.cards.update(card.id, {
      ...updatedFields,
      suspended: shouldSuspend ? true : card.suspended,
      updatedHlc: hlc,
    })
  }

  return { updatedCard, reviewLogId, becameLeech }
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

export async function setRemsCardsSuspendedBatch(
  remIds: string[],
  suspended: boolean,
): Promise<void> {
  if (remIds.length === 0) return
  const targetSet = new Set(remIds)
  const hlc = nextHlc()
  await db.cards
    .filter((c) => c.deletedAt === null && targetSet.has(c.remId))
    .modify((card) => {
      card.suspended = suspended
      card.updatedHlc = hlc
    })
}

export async function setCardsSuspendedByIds(
  cardIds: string[],
  suspended: boolean,
): Promise<void> {
  if (cardIds.length === 0) return
  const targetSet = new Set(cardIds)
  const hlc = nextHlc()
  await db.cards
    .filter((c) => c.deletedAt === null && targetSet.has(c.id))
    .modify((card) => {
      card.suspended = suspended
      card.updatedHlc = hlc
    })
}

export async function setOcclusionGroupsSuspended(
  remId: string,
  disabledGroupIndices: number[],
): Promise<void> {
  const disabledSet = new Set(disabledGroupIndices)
  const hlc = nextHlc()
  await db.cards
    .where('remId')
    .equals(remId)
    .modify((card) => {
      if (card.deletedAt !== null || card.cardType !== 'image_occlusion') {
        return
      }
      const groupIdx =
        card.clozeIndex ?? card.occlusion?.targetGroupIndex ?? null
      if (groupIdx === null) return
      const nextSuspended = disabledSet.has(groupIdx)
      if (card.suspended !== nextSuspended) {
        card.suspended = nextSuspended
        card.updatedHlc = hlc
      }
    })
}

export async function resetCardsProgress(cardIds: string[]): Promise<void> {
  if (cardIds.length === 0) return
  const targetSet = new Set(cardIds)
  const initial = createInitialCardSchedule(Date.now())
  const hlc = nextHlc()
  await db.cards
    .filter((c) => c.deletedAt === null && targetSet.has(c.id))
    .modify((card) => {
      card.fsrsState = initial.fsrsState
      card.stability = initial.stability
      card.difficulty = initial.difficulty
      card.elapsedDays = initial.elapsedDays
      card.scheduledDays = initial.scheduledDays
      card.reps = initial.reps
      card.lapses = initial.lapses
      card.learningSteps = initial.learningSteps
      card.dueAt = initial.dueAt
      card.lastReviewedAt = initial.lastReviewedAt
      card.updatedHlc = hlc
    })
}

export async function undoCardReview(
  previousCard: Card,
  reviewLogId?: string,
): Promise<void> {
  if (reviewLogId) {
    await db.transaction('rw', db.cards, db.reviewLogs, async () => {
      await db.cards.put(previousCard)
      await db.reviewLogs.delete(reviewLogId)
    })
  } else {
    await db.cards.put(previousCard)
  }
}
