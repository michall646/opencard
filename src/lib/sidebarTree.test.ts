import { describe, expect, it } from 'vitest'
import {
  canMoveSidebarRem,
  computeSidebarDropOrderKey,
  getTopLevelTrashedRems,
} from '@/lib/sidebarTree'
import { compareOrderKeys } from '@/lib/tree'
import type { Rem } from '@/types/domain'

function makeRem(overrides: Partial<Rem> = {}): Rem {
  return {
    id: 'r1',
    parentId: null,
    orderKey: 'a0',
    type: 'document',
    content: 'Item',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '000000001-test',
    deletedAt: null,
    ...overrides,
  }
}

describe('canMoveSidebarRem', () => {
  const rems = [
    makeRem({ id: 'f1', type: 'folder', parentId: null }),
    makeRem({ id: 'f2', type: 'folder', parentId: 'f1' }),
    makeRem({ id: 'd1', type: 'document', parentId: 'f2' }),
    makeRem({ id: 'f3', type: 'folder', parentId: null }),
  ]

  it('rejects moving an item into itself or any descendant folder', () => {
    expect(canMoveSidebarRem(rems, 'f1', 'f1')).toBe(false)
    expect(canMoveSidebarRem(rems, 'f1', 'f2')).toBe(false)
    expect(canMoveSidebarRem(rems, 'f1', 'd1')).toBe(false)
  })

  it('allows moving to root, sibling folder, or unrelated subtree', () => {
    expect(canMoveSidebarRem(rems, 'f2', null)).toBe(true)
    expect(canMoveSidebarRem(rems, 'f2', 'f3')).toBe(true)
    expect(canMoveSidebarRem(rems, 'd1', 'f1')).toBe(true)
  })
})

describe('computeSidebarDropOrderKey', () => {
  const siblings = [
    makeRem({ id: 'a', orderKey: 'a0' }),
    makeRem({ id: 'b', orderKey: 'a1' }),
    makeRem({ id: 'c', orderKey: 'a2' }),
  ]

  it('computes fractional orderKey for before, after, and append drops', () => {
    const beforeB = computeSidebarDropOrderKey(siblings, 'c', { beforeId: 'b' })
    expect(compareOrderKeys('a0', beforeB)).toBeLessThan(0)
    expect(compareOrderKeys(beforeB, 'a1')).toBeLessThan(0)

    const afterB = computeSidebarDropOrderKey(siblings, 'a', { afterId: 'b' })
    expect(compareOrderKeys('a1', afterB)).toBeLessThan(0)
    expect(compareOrderKeys(afterB, 'a2')).toBeLessThan(0)

    const appended = computeSidebarDropOrderKey(siblings, 'a', {})
    expect(compareOrderKeys('a2', appended)).toBeLessThan(0)
  })
})

describe('getTopLevelTrashedRems', () => {
  it('groups deleted folders with their deleted descendants and sorts newest first', () => {
    const rems = [
      makeRem({ id: 'active-folder', type: 'folder', deletedAt: null }),
      makeRem({
        id: 'old-doc',
        type: 'document',
        parentId: 'active-folder',
        deletedAt: 1000,
      }),
      makeRem({
        id: 'deleted-folder',
        type: 'folder',
        parentId: null,
        deletedAt: 5000,
      }),
      makeRem({
        id: 'nested-doc',
        type: 'document',
        parentId: 'deleted-folder',
        deletedAt: 5000,
      }),
      makeRem({
        id: 'nested-subfolder',
        type: 'folder',
        parentId: 'deleted-folder',
        deletedAt: 5000,
      }),
      makeRem({
        id: 'deep-doc',
        type: 'document',
        parentId: 'nested-subfolder',
        deletedAt: 5000,
      }),
      makeRem({
        id: 'deleted-bullet',
        type: 'bullet',
        parentId: 'old-doc',
        deletedAt: 1000,
      }),
    ]

    const trashed = getTopLevelTrashedRems(rems)
    expect(trashed.map((t) => t.rem.id)).toEqual(['deleted-folder', 'old-doc'])
    expect(trashed[0].childItemCount).toBe(3)
    expect(trashed[1].childItemCount).toBe(0)
  })

  it('excludes purged rems and promotes soft-deleted children whose parent was purged', () => {
    const rems = [
      makeRem({
        id: 'purged-folder',
        type: 'folder',
        parentId: null,
        deletedAt: 2000,
        purgedAt: 3000,
      }),
      makeRem({
        id: 'child-doc',
        type: 'document',
        parentId: 'purged-folder',
        deletedAt: 2500,
      }),
      makeRem({
        id: 'purged-doc',
        type: 'document',
        parentId: null,
        deletedAt: 1000,
        purgedAt: 3000,
      }),
    ]

    const trashed = getTopLevelTrashedRems(rems)
    expect(trashed.map((t) => t.rem.id)).toEqual(['child-doc'])
    expect(trashed[0].childItemCount).toBe(0)
  })
})
