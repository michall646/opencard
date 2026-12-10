import { describe, expect, it } from 'vitest'
import {
  buildExamItems,
  countSameDocumentDistractors,
  generateMultipleChoiceOptions,
  isTypeInAnswerCorrect,
  mergeAndDeduplicateChoices,
} from '@/lib/examEngine'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import type { Card, Rem } from '@/types/domain'

function makeRem(id: string, parentId: string | null, type: Rem['type']): Rem {
  return {
    id,
    parentId,
    orderKey: 'a0',
    type,
    content: id,
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '0',
    deletedAt: null,
  }
}

function makeCard(id: string, remId: string, answer: string, overrides: Partial<Card> = {}): Card {
  return {
    id,
    remId,
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: `Question for ${id}`,
    answer,
    ...createInitialCardSchedule(1_700_000_000_000),
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
    ...overrides,
  }
}

describe('examEngine', () => {
  it('matches type-in answers case-insensitively and tolerates minor typos', () => {
    expect(isTypeInAnswerCorrect('  mitochondria! ', 'Mitochondria')).toBe(true)
    expect(isTypeInAnswerCorrect('Mitochondra', 'Mitochondria')).toBe(true)
    expect(isTypeInAnswerCorrect('Ribosome', 'Mitochondria')).toBe(false)
    expect(isTypeInAnswerCorrect('ATP', 'DNA')).toBe(false)
  })

  it('generates multiple-choice options including target answer and unique distractors', () => {
    const rems: Rem[] = [
      makeRem('doc1', null, 'document'),
      makeRem('r1', 'doc1', 'bullet'),
      makeRem('r2', 'doc1', 'bullet'),
      makeRem('r3', 'doc1', 'bullet'),
      makeRem('r4', 'doc1', 'bullet'),
    ]
    const cards: Card[] = [
      makeCard('c1', 'r1', 'Paris'),
      makeCard('c2', 'r2', 'Berlin'),
      makeCard('c3', 'r3', 'Madrid'),
      makeCard('c4', 'r4', 'Rome'),
    ]

    const options = generateMultipleChoiceOptions(cards[0], cards, rems, 4, () => 0.5)
    expect(options).not.toBeNull()
    expect(options).toHaveLength(4)
    expect(options).toContain('Paris')
    expect(new Set(options).size).toBe(4)
  })

  it('filters weak cards and falls back to recall when no distractors exist', () => {
    const rems: Rem[] = [
      makeRem('doc1', null, 'document'),
      makeRem('r1', 'doc1', 'bullet'),
      makeRem('r2', 'doc1', 'bullet'),
    ]
    const weakCard = makeCard('c1', 'r1', 'Lysosome', { lapses: 2 })
    const strongCard = makeCard('c2', 'r2', 'Lysosome', { lapses: 0 })

    const items = buildExamItems({
      examId: 'exam-1',
      allRems: rems,
      allCards: [weakCard, strongCard],
      scopeRemIds: ['doc1'],
      filter: 'weak',
      mode: 'multiple_choice',
      questionLimit: 10,
      rng: () => 0.1,
    })

    expect(items).toHaveLength(1)
    expect(items[0].cardId).toBe('c1')
    expect(items[0].mode).toBe('recall')
  })

  it('prefers same-column distractors for table cards in multiple choice', () => {
    const rems: Rem[] = [
      makeRem('doc1', null, 'document'),
      makeRem('r1', 'doc1', 'bullet'),
      makeRem('r2', 'doc1', 'bullet'),
    ]
    const tableCard = makeCard('c1', 'r1', 'Beta blocker', {
      cardType: 'table',
      tableMeta: {
        tableTitle: 'Cardio',
        rowId: 'row1',
        columnId: 'col_class',
        keyColumnId: 'col_drug',
        rowHeader: 'Metoprolol',
        columnHeader: 'Class',
        keyColumnHeader: 'Drug',
        pattern: 'key_to_cell',
        rowPreview: [],
        columnDistractors: ['ACE inhibitor', 'Calcium channel blocker', 'Loop diuretic'],
      },
    })
    const unrelatedCard = makeCard('c2', 'r2', 'Mitochondria')

    const options = generateMultipleChoiceOptions(
      tableCard,
      [tableCard, unrelatedCard],
      rems,
      4,
      () => 0.3,
    )
    expect(options).toEqual(
      expect.arrayContaining([
        'Beta blocker',
        'ACE inhibitor',
        'Calcium channel blocker',
        'Loop diuretic',
      ]),
    )
    expect(options).not.toContain('Mitochondria')
  })

  it('counts unique same-document distractors and merges AI choices without duplicating expected answers', () => {
    const rems: Rem[] = [
      makeRem('doc1', null, 'document'),
      makeRem('doc2', null, 'document'),
      makeRem('r1', 'doc1', 'bullet'),
      makeRem('r2', 'doc1', 'bullet'),
      makeRem('r3', 'doc2', 'bullet'),
    ]
    const target = makeCard('c1', 'r1', 'Mitochondria')
    const sameDocDup = makeCard('c2', 'r2', '  mitochondria! ')
    const sameDocOther = makeCard('c3', 'r2', 'Golgi apparatus')
    const diffDoc = makeCard('c4', 'r3', 'Lysosome')

    expect(
      countSameDocumentDistractors(
        target,
        [target, sameDocDup, sameDocOther, diffDoc],
        rems,
      ),
    ).toBe(1)

    const merged = mergeAndDeduplicateChoices({
      expectedAnswer: 'Mitochondria',
      existingChoices: ['Mitochondria', 'Golgi apparatus'],
      aiDistractors: [
        'mitochondria',
        'Endoplasmic reticulum',
        'Endoplasmic reticulum!',
        'Chloroplast',
        'Peroxisome',
      ],
      totalChoices: 4,
      preferAiDistractors: true,
      rng: () => 0.5,
    })

    expect(merged).toHaveLength(4)
    expect(merged).toContain('Mitochondria')
    expect(merged).toContain('Endoplasmic reticulum')
    expect(merged).toContain('Chloroplast')
    expect(merged).toContain('Peroxisome')
    expect(new Set(merged.map((c) => c.toLowerCase())).size).toBe(4)
  })

  it('excludes cards from disabled documents and folders when building exam items', () => {
    const rems: Rem[] = [
      { ...makeRem('f-off', null, 'folder'), deckDisabled: true },
      makeRem('doc-off', 'f-off', 'document'),
      makeRem('r-off', 'doc-off', 'bullet'),
      makeRem('doc-on', null, 'document'),
      makeRem('r-on', 'doc-on', 'bullet'),
    ]
    const cards: Card[] = [
      makeCard('c-off', 'r-off', 'Ribosome'),
      makeCard('c-on', 'r-on', 'Mitochondria'),
    ]

    const items = buildExamItems({
      examId: 'exam-disabled',
      allRems: rems,
      allCards: cards,
      scopeRemIds: [],
      filter: 'all',
      mode: 'recall',
      questionLimit: 10,
      rng: () => 0.5,
    })

    expect(items.map((i) => i.cardId)).toEqual(['c-on'])
  })
})
