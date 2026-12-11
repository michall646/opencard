import {
  collectSubtreeIds,
  computeKeyAfterLast,
  computeKeyBetween,
  sortRems,
} from '@/lib/tree'
import type { Rem } from '@/types/domain'

export function canMoveSidebarRem(
  allRems: Rem[],
  draggedId: string,
  targetParentId: string | null,
): boolean {
  if (!draggedId) return false
  if (targetParentId === draggedId) return false
  if (targetParentId !== null) {
    const subtree = collectSubtreeIds(allRems, draggedId)
    if (subtree.includes(targetParentId)) {
      return false
    }
  }
  return true
}

export function computeSidebarDropOrderKey(
  siblings: Rem[],
  draggedId: string,
  position: { beforeId?: string | null; afterId?: string | null } = {},
): string {
  const list = sortRems(
    siblings.filter(
      (r) =>
        r.deletedAt === null &&
        r.id !== draggedId &&
        (r.type === 'folder' || r.type === 'document'),
    ),
  )

  if (position.beforeId) {
    const idx = list.findIndex((r) => r.id === position.beforeId)
    if (idx !== -1) {
      const prevKey = idx > 0 ? list[idx - 1].orderKey : null
      const nextKey = list[idx].orderKey
      if (prevKey !== null && prevKey >= nextKey) {
        return computeKeyBetween(null, nextKey)
      }
      return computeKeyBetween(prevKey, nextKey)
    }
  }

  if (position.afterId) {
    const idx = list.findIndex((r) => r.id === position.afterId)
    if (idx !== -1) {
      const prevKey = list[idx].orderKey
      const nextKey = idx + 1 < list.length ? list[idx + 1].orderKey : null
      if (nextKey !== null && prevKey >= nextKey) {
        return computeKeyBetween(prevKey, null)
      }
      return computeKeyBetween(prevKey, nextKey)
    }
  }

  return computeKeyAfterLast(list)
}

export interface TrashedRemEntry {
  rem: Rem
  childItemCount: number
}

export function getTopLevelTrashedRems(allRems: Rem[]): TrashedRemEntry[] {
  const byId = new Map(allRems.map((r) => [r.id, r]))
  const deletedSidebarItems = allRems.filter(
    (r) =>
      r.deletedAt !== null &&
      r.purgedAt == null &&
      (r.type === 'folder' || r.type === 'document'),
  )

  const childrenByParent = new Map<string, Rem[]>()
  for (const item of deletedSidebarItems) {
    if (!item.parentId) continue
    const list = childrenByParent.get(item.parentId) ?? []
    list.push(item)
    childrenByParent.set(item.parentId, list)
  }

  function countDeletedDescendants(rootId: string): number {
    let count = 0
    const queue: string[] = [rootId]
    const seen = new Set<string>([rootId])
    while (queue.length > 0) {
      const current = queue.shift()!
      const kids = childrenByParent.get(current) ?? []
      for (const kid of kids) {
        if (seen.has(kid.id)) continue
        seen.add(kid.id)
        count += 1
        queue.push(kid.id)
      }
    }
    return count
  }

  const topLevel: TrashedRemEntry[] = []
  for (const item of deletedSidebarItems) {
    const parent = item.parentId ? byId.get(item.parentId) : undefined
    const isTopLevel =
      item.parentId === null ||
      !parent ||
      parent.deletedAt === null ||
      parent.purgedAt != null
    if (!isTopLevel) continue

    topLevel.push({
      rem: item,
      childItemCount: countDeletedDescendants(item.id),
    })
  }

  return topLevel.sort(
    (a, b) => (b.rem.deletedAt ?? 0) - (a.rem.deletedAt ?? 0),
  )
}
