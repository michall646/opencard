import { describe, expect, it } from 'vitest'
import { extractAncestorContext } from '@/lib/ancestorContext'
import type { Rem } from '@/types/domain'

function makeRem(overrides: Partial<Rem>): Rem {
  return {
    id: 'r1',
    parentId: null,
    orderKey: 'a0',
    type: 'bullet',
    content: '',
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

describe('extractAncestorContext (#42)', () => {
  it('returns parent bullet headings without card answers and excludes folders/documents', () => {
    const rems: Rem[] = [
      makeRem({ id: 'f1', type: 'folder', content: 'Biochemistry' }),
      makeRem({ id: 'd1', parentId: 'f1', type: 'document', content: 'Vitamins' }),
      makeRem({
        id: 'b1',
        parentId: 'd1',
        content: 'Fat-soluble vitamins :: Vitamins A, D, E, K',
      }),
      makeRem({
        id: 'b2',
        parentId: 'b1',
        content: 'The {{c1::liver::organ}} stores excess amounts',
      }),
      makeRem({
        id: 'b3',
        parentId: 'b2',
        content: 'Vitamin K :: Essential cofactor for clotting factors',
      }),
    ]

    expect(extractAncestorContext(rems, 'b3')).toEqual([
      'Fat-soluble vitamins',
      'The liver stores excess amounts',
    ])
    expect(extractAncestorContext(rems, 'b1')).toEqual([])
  })

  it('caps context levels to maxLevels (default 2)', () => {
    const rems: Rem[] = [
      makeRem({ id: 'd1', type: 'document', content: 'Doc' }),
      makeRem({ id: 'b1', parentId: 'd1', content: 'Level 1' }),
      makeRem({ id: 'b2', parentId: 'b1', content: 'Level 2' }),
      makeRem({ id: 'b3', parentId: 'b2', content: 'Level 3' }),
      makeRem({ id: 'b4', parentId: 'b3', content: 'Target :: Answer' }),
    ]

    expect(extractAncestorContext(rems, 'b4')).toEqual(['Level 2', 'Level 3'])
    expect(extractAncestorContext(rems, 'b4', 1)).toEqual(['Level 3'])
  })
})
