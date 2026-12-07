import { describe, expect, it } from 'vitest'
import {
  convertOpenCardMathToAnki,
  exportCardsToAnkiDelimited,
} from '@/lib/anki/ankiExporter'
import { parseAnkiDelimitedText } from '@/lib/anki/csvParser'
import type { Card, Rem } from '@/types/domain'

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

function makeCard(overrides: Partial<Card>): Card {
  return {
    id: 'c1',
    remId: 'r1',
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: 'Front',
    answer: 'Back',
    fsrsState: 'new',
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    dueAt: 0,
    lastReviewedAt: null,
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
    ...overrides,
  }
}

describe('ankiExporter', () => {
  it('converts OpenCard inline and display math to Anki MathJax without touching currency', () => {
    expect(
      convertOpenCardMathToAnki('Cost is $5 and $x^2$ plus $$\\frac{1}{2}$$'),
    ).toBe('Cost is $5 and \\(x^2\\) plus \\[\\frac{1}{2}\\]')
  })

  it('exports Basic, Reversed, Cloze, and Multiline cards with folder::doc hierarchy and skips image_occlusion', () => {
    const folder = makeRem({ id: 'f1', type: 'folder', content: 'Science' })
    const doc = makeRem({
      id: 'd1',
      parentId: 'f1',
      type: 'document',
      content: 'Physics',
    })
    const basicRem = makeRem({
      id: 'b1',
      parentId: 'd1',
      content: 'Force :: $F = ma$',
      tags: ['mechanics'],
    })
    const revRem = makeRem({
      id: 'b2',
      parentId: 'd1',
      content: 'Water <> H2O',
      tags: ['chem'],
    })
    const clozeRem = makeRem({
      id: 'b3',
      parentId: 'd1',
      content: '{{c1::E = mc^2}} is relativity',
      tags: ['einstein'],
    })
    const occRem = makeRem({
      id: 'b4',
      parentId: 'd1',
      content: '![img](media:abc)',
    })

    const allRems = [folder, doc, basicRem, revRem, clozeRem, occRem]
    const allCards: Card[] = [
      makeCard({
        id: 'c1',
        remId: 'b1',
        cardType: 'basic',
        direction: 'forward',
        prompt: 'Force',
        answer: '$F = ma$',
      }),
      makeCard({
        id: 'c2',
        remId: 'b2',
        cardType: 'basic',
        direction: 'forward',
        prompt: 'Water',
        answer: 'H2O',
      }),
      makeCard({
        id: 'c3',
        remId: 'b2',
        cardType: 'basic',
        direction: 'reverse',
        prompt: 'H2O',
        answer: 'Water',
      }),
      makeCard({
        id: 'c4',
        remId: 'b3',
        cardType: 'cloze',
        clozeIndex: 1,
        prompt: '[...] is relativity',
        answer: 'E = mc^2',
      }),
      makeCard({
        id: 'c5',
        remId: 'b4',
        cardType: 'image_occlusion',
        prompt: '',
        answer: 'Nucleus',
      }),
    ]

    const exported = exportCardsToAnkiDelimited({
      allRems,
      allCards,
      scopeRemIds: ['d1'],
      format: 'tsv',
    })

    expect(exported.cardCount).toBe(4)
    expect(exported.skippedCount).toBe(1)

    // Round-trip back through CSV/TSV parser
    const reimported = parseAnkiDelimitedText('opencard-anki.tsv', exported.content)
    expect(reimported.decks).toEqual(['Science::Physics'])
    expect(reimported.notes).toHaveLength(3)
    expect(reimported.notes[0]).toMatchObject({
      kind: 'basic',
      front: 'Force',
      back: '$F = ma$',
      tags: ['mechanics'],
    })
    expect(reimported.notes[1]).toMatchObject({
      kind: 'reversed',
      front: 'Water',
      back: 'H2O',
      tags: ['chem'],
    })
    expect(reimported.notes[2]).toMatchObject({
      kind: 'cloze',
      front: '{{c1::E = mc^2}} is relativity',
      tags: ['einstein'],
    })
  })

  it('exports list and ordered_list bidirectional/forward cards cleanly', () => {
    const doc = makeRem({ id: 'd1', type: 'document', content: 'Bio' })
    const bOrdered = makeRem({ id: 'b1', parentId: 'd1', content: 'Mitosis <>1' })
    const cFwd = makeCard({
      id: 'cf',
      remId: 'b1',
      cardType: 'ordered_list',
      direction: 'forward',
      prompt: 'Mitosis',
      answer: 'Prophase\nMetaphase',
    })
    const cRev = makeCard({
      id: 'cr',
      remId: 'b1',
      cardType: 'ordered_list',
      direction: 'reverse',
      prompt: 'Prophase\nMetaphase',
      answer: 'Mitosis',
    })

    const res = exportCardsToAnkiDelimited({
      allRems: [doc, bOrdered],
      allCards: [cFwd, cRev],
      format: 'tsv',
    })
    expect(res.cardCount).toBe(2)
    expect(res.content).toContain('Basic (and reversed card)\tBio\tMitosis\t1. Prophase<br>2. Metaphase')
  })
})
