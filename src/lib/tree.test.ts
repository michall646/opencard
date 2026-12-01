import { describe, expect, it } from 'vitest'
import {
  buildBreadcrumbs,
  collectSubtreeIds,
  computeKeyAfterLast,
  getActiveChildren,
  sortRems,
} from '@/lib/tree'
import type { Rem } from '@/types/domain'

function makeRem(overrides: Partial<Rem>): Rem {
  return {
    id: 'r1',
    parentId: null,
    orderKey: 'a0',
    type: 'bullet',
    content: 'Item',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '0',
    deletedAt: null,
    ...overrides,
  }
}

describe('tree helpers', () => {
  it('sorts rems lexicographically by orderKey', () => {
    const a = makeRem({ id: 'a', orderKey: 'a1' })
    const b = makeRem({ id: 'b', orderKey: 'a0' })
    const c = makeRem({ id: 'c', orderKey: 'a0V' })

    expect(sortRems([a, b, c]).map((r) => r.id)).toEqual(['b', 'c', 'a'])
  })

  it('filters deleted rems in getActiveChildren', () => {
    const active = makeRem({ id: '1', parentId: 'doc', orderKey: 'a0' })
    const deleted = makeRem({
      id: '2',
      parentId: 'doc',
      orderKey: 'a1',
      deletedAt: 123,
    })

    expect(getActiveChildren([active, deleted], 'doc').map((r) => r.id)).toEqual([
      '1',
    ])
  })

  it('computes a key after the last sibling', () => {
    const s1 = makeRem({ id: '1', orderKey: 'a0' })
    const s2 = makeRem({ id: '2', orderKey: 'a1' })
    const next = computeKeyAfterLast([s2, s1])

    expect(next > s2.orderKey).toBe(true)
  })

  it('builds breadcrumbs from root to target', () => {
    const folder = makeRem({ id: 'f', parentId: null, type: 'folder', content: 'Bio' })
    const doc = makeRem({ id: 'd', parentId: 'f', type: 'document', content: 'Cells' })
    const bullet = makeRem({ id: 'b', parentId: 'd', type: 'bullet', content: 'ATP' })

    expect(buildBreadcrumbs([folder, doc, bullet], 'b').map((r) => r.id)).toEqual([
      'f',
      'd',
      'b',
    ])
  })

  it('collects active subtree IDs recursively', () => {
    const root = makeRem({ id: 'root', parentId: null })
    const c1 = makeRem({ id: 'c1', parentId: 'root' })
    const c2 = makeRem({ id: 'c2', parentId: 'c1' })
    const deletedChild = makeRem({ id: 'del', parentId: 'root', deletedAt: 999 })

    expect(collectSubtreeIds([root, c1, c2, deletedChild], 'root')).toEqual([
      'root',
      'c1',
      'c2',
    ])
  })
})
