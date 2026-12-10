import { describe, expect, it } from 'vitest'
import {
  buildActiveChildrenMap,
  buildBreadcrumbs,
  buildSortedActiveChildrenMap,
  collectSubtreeIds,
  computeKeyAfterLast,
  getActiveChildren,
  getDeckDisabledState,
  getDisabledDeckRemIds,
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

  it('computes disabled deck ancestry, cascades folders, ignores deleted ancestors, and handles cycles safely', () => {
    const folderDisabled = makeRem({
      id: 'f-off',
      parentId: null,
      type: 'folder',
      content: 'Archived',
      deckDisabled: true,
    })
    const subFolder = makeRem({
      id: 'f-sub',
      parentId: 'f-off',
      type: 'folder',
      content: 'Sub',
    })
    const docInDisabledFolder = makeRem({
      id: 'd-in-off',
      parentId: 'f-sub',
      type: 'document',
      content: 'Inherited Doc',
    })
    const bulletInDisabledFolder = makeRem({
      id: 'b-in-off',
      parentId: 'd-in-off',
      type: 'bullet',
      content: 'Q :: A',
    })
    const docSelfDisabled = makeRem({
      id: 'd-self',
      parentId: null,
      type: 'document',
      content: 'Self Off',
      deckDisabled: true,
    })
    const bulletSelfDisabled = makeRem({
      id: 'b-self',
      parentId: 'd-self',
      type: 'bullet',
      content: 'Q2 :: A2',
    })
    const docEnabled = makeRem({
      id: 'd-on',
      parentId: null,
      type: 'document',
      content: 'Active Doc',
    })
    const bulletEnabled = makeRem({
      id: 'b-on',
      parentId: 'd-on',
      type: 'bullet',
      content: 'Q3 :: A3',
    })
    const deletedParent = makeRem({
      id: 'f-del',
      parentId: null,
      type: 'folder',
      deckDisabled: true,
      deletedAt: 500,
    })
    const docUnderDeletedParent = makeRem({
      id: 'd-under-del',
      parentId: 'f-del',
      type: 'document',
      content: 'Orphan Active',
    })
    const cycleA = makeRem({
      id: 'cyc-a',
      parentId: 'cyc-b',
      type: 'folder',
    })
    const cycleB = makeRem({
      id: 'cyc-b',
      parentId: 'cyc-a',
      type: 'folder',
    })

    const all = [
      folderDisabled,
      subFolder,
      docInDisabledFolder,
      bulletInDisabledFolder,
      docSelfDisabled,
      bulletSelfDisabled,
      docEnabled,
      bulletEnabled,
      deletedParent,
      docUnderDeletedParent,
      cycleA,
      cycleB,
    ]

    const disabledIds = getDisabledDeckRemIds(all)
    expect([...disabledIds].sort()).toEqual([
      'b-in-off',
      'b-self',
      'd-in-off',
      'd-self',
      'f-off',
      'f-sub',
    ])

    expect(getDeckDisabledState(all, 'd-in-off')).toEqual({
      selfDisabled: false,
      inheritedFrom: folderDisabled,
      isDisabled: true,
    })
    expect(getDeckDisabledState(all, 'd-self')).toEqual({
      selfDisabled: true,
      inheritedFrom: null,
      isDisabled: true,
    })
    expect(getDeckDisabledState(all, 'd-on')).toEqual({
      selfDisabled: false,
      inheritedFrom: null,
      isDisabled: false,
    })
    expect(getDeckDisabledState(all, 'd-under-del')).toEqual({
      selfDisabled: false,
      inheritedFrom: null,
      isDisabled: false,
    })
    expect(getDeckDisabledState(all, 'cyc-a')).toEqual({
      selfDisabled: false,
      inheritedFrom: null,
      isDisabled: false,
    })
  })

  it('builds active children maps and collects subtrees safely with cycles', () => {
    const root = makeRem({ id: 'root', parentId: null, orderKey: 'a0' })
    const b = makeRem({ id: 'b', parentId: 'root', orderKey: 'a1' })
    const a = makeRem({ id: 'a', parentId: 'root', orderKey: 'a0' })
    const deleted = makeRem({
      id: 'del',
      parentId: 'root',
      orderKey: 'a2',
      deletedAt: 100,
    })
    const cyc1 = makeRem({ id: 'cyc1', parentId: 'cyc2', orderKey: 'a0' })
    const cyc2 = makeRem({ id: 'cyc2', parentId: 'cyc1', orderKey: 'a1' })
    const childOfA = makeRem({ id: 'a-child', parentId: 'a', orderKey: 'a0' })

    const all = [root, b, a, deleted, cyc1, cyc2, childOfA]
    const activeMap = buildActiveChildrenMap(all)
    expect(activeMap.get('root')?.map((r) => r.id)).toEqual(['b', 'a'])

    const sortedMap = buildSortedActiveChildrenMap(all)
    expect(sortedMap.get('root')?.map((r) => r.id)).toEqual(['a', 'b'])

    expect(collectSubtreeIds(all, 'root', sortedMap)).toEqual([
      'root',
      'a',
      'b',
      'a-child',
    ])
    expect(collectSubtreeIds(all, 'cyc1', activeMap)).toEqual(['cyc1', 'cyc2'])
  })
})
