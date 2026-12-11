import { generateKeyBetween } from 'fractional-indexing'
import type { Rem } from '@/types/domain'

export function newId(): string {
  return crypto.randomUUID()
}

let lastHlcMs = 0
let lastHlcCounter = 0
const HLC_COUNTER_RADIX = 36
const HLC_COUNTER_MAX = HLC_COUNTER_RADIX * HLC_COUNTER_RADIX

export function nextHlc(): string {
  const now = Date.now()
  if (now > lastHlcMs) {
    lastHlcMs = now
    lastHlcCounter = 0
  } else {
    lastHlcCounter += 1
    if (lastHlcCounter >= HLC_COUNTER_MAX) {
      lastHlcMs += 1
      lastHlcCounter = 0
    }
  }
  const ts = lastHlcMs.toString(36).padStart(9, '0')
  const seq = lastHlcCounter.toString(36).padStart(2, '0')
  const rand = Math.random().toString(36).slice(2, 4).padEnd(2, '0')
  return `${ts}-${seq}${rand}`
}

export function todayIsoDate(date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Lexicographical ASCII comparison required by fractional-indexing keys.
 */
export function compareOrderKeys(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

export function sortRems(rems: Rem[]): Rem[] {
  return [...rems].sort((a, b) => compareOrderKeys(a.orderKey, b.orderKey))
}

export function getActiveChildren(rems: Rem[], parentId: string | null): Rem[] {
  return sortRems(
    rems.filter((r) => r.deletedAt === null && r.parentId === parentId),
  )
}

export function computeKeyAfterLast(siblings: Rem[]): string {
  const sorted = sortRems(siblings)
  const last = sorted.at(-1)
  return generateKeyBetween(last?.orderKey ?? null, null)
}

export function computeKeyBetween(
  prevKey: string | null,
  nextKey: string | null,
): string {
  return generateKeyBetween(prevKey, nextKey)
}

export function buildBreadcrumbs(allRems: Rem[], targetId: string | null): Rem[] {
  if (!targetId) return []
  const byId = new Map(allRems.map((r) => [r.id, r]))
  const trail: Rem[] = []
  let current = byId.get(targetId)
  const seen = new Set<string>()

  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    trail.unshift(current)
    current = current.parentId ? byId.get(current.parentId) : undefined
  }
  return trail
}

export function buildActiveChildrenMap(allRems: Rem[]): Map<string | null, Rem[]> {
  const map = new Map<string | null, Rem[]>()
  for (const rem of allRems) {
    if (rem.deletedAt !== null) continue
    const list = map.get(rem.parentId)
    if (list) {
      list.push(rem)
    } else {
      map.set(rem.parentId, [rem])
    }
  }
  return map
}

export function buildSortedActiveChildrenMap(
  allRems: Rem[],
): Map<string | null, Rem[]> {
  const map = buildActiveChildrenMap(allRems)
  for (const list of map.values()) {
    list.sort((a, b) => compareOrderKeys(a.orderKey, b.orderKey))
  }
  return map
}

export function collectSubtreeIds(
  allRems: Rem[],
  rootId: string,
  childrenByParent?: Map<string | null, Rem[]>,
): string[] {
  const map = childrenByParent ?? buildActiveChildrenMap(allRems)
  const result: string[] = [rootId]
  const queue: string[] = [rootId]
  const seen = new Set<string>([rootId])
  let head = 0

  while (head < queue.length) {
    const currentId = queue[head++]!
    const children = map.get(currentId)
    if (!children) continue
    for (const rem of children) {
      if (seen.has(rem.id)) continue
      seen.add(rem.id)
      result.push(rem.id)
      queue.push(rem.id)
    }
  }
  return result
}

export interface DeckDisabledState {
  selfDisabled: boolean
  inheritedFrom: Rem | null
  isDisabled: boolean
}

function isDeckContainerRem(rem: Rem): boolean {
  return rem.type === 'document' || rem.type === 'folder'
}

export function getDisabledDeckRemIds(allRems: Rem[]): Set<string> {
  const byId = new Map<string, Rem>()
  for (const rem of allRems) {
    if (rem.deletedAt === null) {
      byId.set(rem.id, rem)
    }
  }

  const memo = new Map<string, boolean>()
  const visiting = new Set<string>()

  function isDisabled(remId: string): boolean {
    const cached = memo.get(remId)
    if (cached !== undefined) return cached

    const rem = byId.get(remId)
    if (!rem) {
      memo.set(remId, false)
      return false
    }

    if (isDeckContainerRem(rem) && rem.deckDisabled === true) {
      memo.set(remId, true)
      return true
    }

    if (visiting.has(remId)) {
      return false
    }

    visiting.add(remId)
    const parentDisabled = rem.parentId ? isDisabled(rem.parentId) : false
    visiting.delete(remId)
    memo.set(remId, parentDisabled)
    return parentDisabled
  }

  const disabledIds = new Set<string>()
  for (const rem of byId.values()) {
    if (isDisabled(rem.id)) {
      disabledIds.add(rem.id)
    }
  }
  return disabledIds
}

export function getDeckDisabledState(
  allRems: Rem[],
  remId: string,
): DeckDisabledState {
  const byId = new Map<string, Rem>()
  for (const rem of allRems) {
    if (rem.deletedAt === null) {
      byId.set(rem.id, rem)
    }
  }

  const rem = byId.get(remId)
  if (!rem) {
    return { selfDisabled: false, inheritedFrom: null, isDisabled: false }
  }

  const selfDisabled = isDeckContainerRem(rem) && Boolean(rem.deckDisabled)
  let inheritedFrom: Rem | null = null
  const seen = new Set<string>([rem.id])
  let curId = rem.parentId

  while (curId && !seen.has(curId)) {
    seen.add(curId)
    const ancestor = byId.get(curId)
    if (!ancestor) break
    if (isDeckContainerRem(ancestor) && Boolean(ancestor.deckDisabled)) {
      inheritedFrom = ancestor
      break
    }
    curId = ancestor.parentId
  }

  return {
    selfDisabled,
    inheritedFrom,
    isDisabled: selfDisabled || inheritedFrom !== null,
  }
}
