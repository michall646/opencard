import { generateKeyBetween } from 'fractional-indexing'
import type { Rem } from '@/types/domain'

export function newId(): string {
  return crypto.randomUUID()
}

export function nextHlc(): string {
  const ts = Date.now().toString(36).padStart(9, '0')
  const rand = Math.random().toString(36).slice(2, 6).padEnd(4, '0')
  return `${ts}-${rand}`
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

export function collectSubtreeIds(allRems: Rem[], rootId: string): string[] {
  const result: string[] = [rootId]
  const queue: string[] = [rootId]

  while (queue.length > 0) {
    const currentId = queue.shift()!
    for (const rem of allRems) {
      if (rem.parentId === currentId && rem.deletedAt === null) {
        result.push(rem.id)
        queue.push(rem.id)
      }
    }
  }
  return result
}
