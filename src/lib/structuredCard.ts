import type { CardType, Rem, StructuredCardItem } from '@/types/domain'
import { sortRems } from '@/lib/tree'

export type StructuredCardVariant = 'multiline' | 'list' | 'ordered_list'

export function isChildCardType(
  cardType: CardType,
): cardType is StructuredCardVariant {
  return (
    cardType === 'multiline' ||
    cardType === 'list' ||
    cardType === 'ordered_list'
  )
}

export function parseStructuredItems(
  items: StructuredCardItem[] | null | undefined,
  fallbackText: string,
): StructuredCardItem[] {
  if (items && items.length > 0) {
    return items
  }
  const lines = fallbackText.split('\n').filter((line) => line.trim().length > 0)
  return lines.map((line, idx) => {
    const match = line.match(/^(\s*)(.*)$/)
    const spaces = match?.[1]?.length ?? 0
    const text = (match?.[2] ?? line).trim()
    return {
      remId: `line-${idx}`,
      text,
      depth: Math.floor(spaces / 2),
    }
  })
}

export interface OrderedStepGroup {
  stepIndex: number
  stepNumber: number
  rows: StructuredCardItem[]
}

export function groupOrderedSteps(
  items: StructuredCardItem[],
): OrderedStepGroup[] {
  const groups: OrderedStepGroup[] = []
  const baseDepth = items.reduce(
    (min, item) => Math.min(min, item.depth),
    items[0]?.depth ?? 0,
  )

  for (const item of items) {
    if (groups.length === 0 || item.depth <= baseDepth) {
      groups.push({
        stepIndex: groups.length,
        stepNumber: groups.length + 1,
        rows: [item],
      })
    } else {
      groups[groups.length - 1].rows.push(item)
    }
  }

  return groups
}

export function countTopLevelSteps(
  items: StructuredCardItem[] | null | undefined,
  fallbackText: string,
): number {
  const resolved = parseStructuredItems(items, fallbackText)
  if (resolved.length === 0) return 0
  return groupOrderedSteps(resolved).length
}

const BLOCK_PREFIX_REGEX = /^(?:#{1,3}\s+|-\s+\[[ xX]\]\s*|>\s+)/

export function collectEditableChildBullets(
  allRems: Rem[],
  parentRemId: string,
): StructuredCardItem[] {
  const childrenByParent = new Map<string, Rem[]>()
  for (const r of allRems) {
    if (r.deletedAt !== null || !r.parentId || r.type !== 'bullet') continue
    const list = childrenByParent.get(r.parentId) ?? []
    list.push(r)
    childrenByParent.set(r.parentId, list)
  }

  const out: StructuredCardItem[] = []
  const visited = new Set<string>([parentRemId])

  function walk(parentId: string, depth: number) {
    const children = sortRems(childrenByParent.get(parentId) ?? [])
    for (const child of children) {
      if (visited.has(child.id)) continue
      visited.add(child.id)
      if (child.content.trim().length > 0) {
        out.push({
          remId: child.id,
          text: child.content.replace(BLOCK_PREFIX_REGEX, ''),
          depth,
        })
        walk(child.id, depth + 1)
      } else {
        walk(child.id, depth)
      }
    }
  }

  walk(parentRemId, 0)
  return out
}
