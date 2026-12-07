import { describe, expect, it } from 'vitest'
import {
  buildTipTapDocFromRems,
  flattenRemsDirectForSignature,
  flattenTipTapDocToRems,
  remContentToTipTapDoc,
  tipTapDocToRemContent,
} from '@/lib/tiptapCodec'
import type { Rem } from '@/types/domain'

function makeRem(overrides: Partial<Rem> & { id: string }): Rem {
  return {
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

describe('tiptapCodec', () => {
  it('round-trips paragraphs, headings, todos, quotes, dividers, and code blocks', () => {
    const samples = [
      'Plain bullet text',
      '# Heading 1',
      '## Heading 2',
      '### Heading 3',
      '- [ ] Incomplete task',
      '- [x] Completed task',
      '> Quoted line',
      '---',
      '```ts\nconst a = 1\n```',
    ]

    for (const sample of samples) {
      const doc = remContentToTipTapDoc(sample)
      expect(tipTapDocToRemContent(doc)).toBe(sample)
    }
  })

  it('round-trips inline formatting, colored highlights, clozes, wikilinks, and card delimiters', () => {
    const samples = [
      '**Bold** and *italic* and ~~strike~~ and `code`',
      '==yellow== and ==blue:colored highlight==',
      '{{c1::Mitochondria}} is the {{c2::powerhouse}}',
      'See [[Cell Biology]] for details',
      'Mitochondria :: Powerhouse of the cell',
      'H2O <> Water',
      'ATP << Energy currency',
      'Three domains :::',
      '**Term** :: ==green:Definition==',
    ]

    for (const sample of samples) {
      const doc = remContentToTipTapDoc(sample)
      expect(tipTapDocToRemContent(doc)).toBe(sample)
    }
  })

  it('parses card delimiter into an atomic cardDelimiter node without corrupting marks', () => {
    const doc = remContentToTipTapDoc('**Term** :: ==blue:Def==')
    const para = doc.content?.[0]
    expect(para?.content?.map((n) => n.type)).toEqual([
      'text',
      'cardDelimiter',
      'text',
    ])
    expect(para?.content?.[1]?.attrs?.operator).toBe('::')
  })

  it('builds and flattens a nested Rem tree preserving hierarchy, colors, collapsed state, and portals', () => {
    const rems: Rem[] = [
      makeRem({ id: 'doc1', type: 'document', content: 'Doc' }),
      makeRem({
        id: 'b1',
        parentId: 'doc1',
        orderKey: 'a0',
        content: '# Intro',
        collapsed: true,
        highlightColor: 'blue',
      }),
      makeRem({
        id: 'b1a',
        parentId: 'b1',
        orderKey: 'a0',
        content: 'Nested **card** :: *answer*',
      }),
      makeRem({
        id: 'p1',
        parentId: 'doc1',
        orderKey: 'a1',
        type: 'portal',
        portalTargetId: 'target-doc',
      }),
    ]

    const tipTapDoc = buildTipTapDocFromRems(rems, 'doc1')
    expect(tipTapDoc.content).toHaveLength(2)

    const flat = flattenTipTapDocToRems(tipTapDoc, 'doc1')
    expect(flat).toEqual([
      {
        id: 'b1',
        parentId: 'doc1',
        content: '# Intro',
        collapsed: true,
        highlightColor: 'blue',
        portalTargetId: null,
        type: 'bullet',
      },
      {
        id: 'b1a',
        parentId: 'b1',
        content: 'Nested **card** :: *answer*',
        collapsed: false,
        highlightColor: null,
        portalTargetId: null,
        type: 'bullet',
      },
      {
        id: 'p1',
        parentId: 'doc1',
        content: '',
        collapsed: false,
        highlightColor: null,
        portalTargetId: 'target-doc',
        type: 'portal',
      },
    ])
  })

  it('round-trips inline math, inline display math, math blocks, and math inside cards/clozes', () => {
    const samples = [
      'Inline $E = mc^2$ equation',
      'Compare $$a^2$$ :: $$b^2$$',
      '$$\\int_0^1 x^2 \\, dx = \\frac{1}{3}$$',
      '$$\na = 1 \\\\\nb = 2\n$$',
      'Energy is {{c1::$E=mc^2$}} in relativity',
      'Fraction {{c1::$\\frac{a}{b^{2}}$}} here',
    ]

    for (const sample of samples) {
      const doc = remContentToTipTapDoc(sample)
      expect(tipTapDocToRemContent(doc)).toBe(sample)
    }

    const blockDoc = remContentToTipTapDoc('$$\nx^2 + 1\n$$')
    expect(blockDoc.content?.[0]?.type).toBe('mathBlock')
    expect(tipTapDocToRemContent(blockDoc)).toBe('$$x^2 + 1$$')
  })

  it('round-trips image blocks, inline images, and resized widths', () => {
    const samples = [
      '![Anatomy|480](media:img1)',
      'Identify ![Cell|280](media:c1) :: Nucleus',
      '![Plain](media:p1)',
    ]

    for (const sample of samples) {
      const doc = remContentToTipTapDoc(sample)
      expect(tipTapDocToRemContent(doc)).toBe(sample)
    }

    const blockDoc = remContentToTipTapDoc('![Anatomy|480](media:img1)')
    expect(blockDoc.content?.[0]?.type).toBe('imageBlock')
  })

  it('round-trips directional multiline, unordered list, and ordered list delimiters', () => {
    const samples = [
      'Concept :::',
      'Concept >>>',
      'Concept <<<',
      'Concept <>>',
      'Set ::*',
      'Set <<*',
      'Set <>*',
      'Sequence ::1',
      'Sequence <<1',
      'Sequence <>1',
    ]

    for (const sample of samples) {
      const doc = remContentToTipTapDoc(sample)
      expect(tipTapDocToRemContent(doc)).toBe(sample)
    }
  })

  it('keeps trailing unfinished basic delimiters as plain text and matches direct signatures', () => {
    const bareDoc = remContentToTipTapDoc('Hello ::')
    expect(bareDoc.content?.[0]?.content?.some((n) => n.type === 'cardDelimiter')).toBe(
      false,
    )
    expect(tipTapDocToRemContent(bareDoc)).toBe('Hello ::')

    const spacedDoc = remContentToTipTapDoc('Hello :: ')
    expect(spacedDoc.content?.[0]?.content?.some((n) => n.type === 'cardDelimiter')).toBe(
      true,
    )

    const rems: Rem[] = [
      makeRem({ id: 'doc1', type: 'document', content: 'Doc' }),
      makeRem({ id: 'b1', parentId: 'doc1', orderKey: 'a0', content: 'Hello ::' }),
      makeRem({ id: 'b2', parentId: 'b1', orderKey: 'a0', content: 'Child item' }),
    ]
    const direct = flattenRemsDirectForSignature(rems, 'doc1')
    const builtFlat = flattenTipTapDocToRems(
      buildTipTapDocFromRems(rems, 'doc1'),
      'doc1',
    )
    expect(JSON.stringify(direct)).toBe(JSON.stringify(builtFlat))
  })

  it('round-trips tableBlock rems and matches flattenRemsDirectForSignature', () => {
    const tableRem = makeRem({
      id: 'tbl1',
      parentId: 'doc1',
      orderKey: 'a0',
      content: 'Pharmacology',
      table: {
        title: 'Pharmacology',
        keyColumnId: 'c1',
        showHeaderRow: true,
        highlightKeyColumn: true,
        density: 'compact',
        columns: [
          {
            id: 'c1',
            title: 'Drug',
            type: 'text',
            align: 'left',
            width: 180,
            color: null,
            hidden: false,
            srEnabled: false,
            srDirection: 'forward',
            srPattern: 'key_to_cell',
          },
          {
            id: 'c2',
            title: 'Class',
            type: 'select',
            align: 'left',
            width: 180,
            color: 'blue',
            hidden: false,
            srEnabled: true,
            srDirection: 'forward',
            srPattern: 'key_to_cell',
            options: ['Beta blocker', 'ACE inhibitor'],
          },
        ],
        rows: [
          {
            id: 'r1',
            cells: {
              c1: { value: 'Propranolol' },
              c2: { value: 'Beta blocker' },
            },
          },
        ],
      },
    })
    const rems: Rem[] = [
      makeRem({ id: 'doc1', type: 'document', content: 'Doc' }),
      tableRem,
    ]
    const direct = flattenRemsDirectForSignature(rems, 'doc1')
    const builtFlat = flattenTipTapDocToRems(
      buildTipTapDocFromRems(rems, 'doc1'),
      'doc1',
    )
    expect(builtFlat).toHaveLength(1)
    expect(builtFlat[0].table?.title).toBe('Pharmacology')
    expect(JSON.stringify(direct)).toBe(JSON.stringify(builtFlat))
  })
})
