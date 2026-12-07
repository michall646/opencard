import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Card, Rem } from '@/types/domain'

const { remStore, cardStore } = vi.hoisted(() => ({
  remStore: new Map<string, Rem>(),
  cardStore: new Map<string, Card>(),
}))

vi.mock('@/db/database', () => ({
  db: {
    transaction: async (_mode: string, _table: unknown, fn: () => Promise<void>) => fn(),
    rems: {
      get: async (id: string) => remStore.get(id),
      filter: (pred: (r: Rem) => boolean) => ({
        toArray: async () => [...remStore.values()].filter(pred),
      }),
    },
    cards: {
      where: (field: string) => ({
        equals: (val: string) => ({
          toArray: async () =>
            [...cardStore.values()].filter(
              (c) => (field === 'remId' ? c.remId === val : false),
            ),
        }),
      }),
      add: async (card: Card) => {
        cardStore.set(card.id, card)
      },
      update: async (id: string, changes: Partial<Card>) => {
        const cur = cardStore.get(id)
        if (cur) cardStore.set(id, { ...cur, ...changes })
      },
    },
  },
}))

import {
  buildStudyQueue,
  getCardsForTag,
  syncCardsForRem,
} from '@/db/cardRepository'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'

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

function makeCard(id: string, remId: string, now = 1_000_000): Card {
  return {
    id,
    remId,
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: `Prompt ${id}`,
    answer: `Answer ${id}`,
    ...createInitialCardSchedule(now),
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
  }
}

describe('tag-scoped cards & study queue', () => {
  const now = 2_000_000
  const allRems: Rem[] = [
    makeRem({ id: 'doc1', type: 'document', content: 'Bio', tags: ['biology'] }),
    makeRem({ id: 'b1', parentId: 'doc1', content: 'Cell :: Unit of life' }),
    makeRem({
      id: 'b2',
      parentId: null,
      content: 'Enzyme :: Catalyst #Biology',
      tags: ['Biology'],
    }),
    makeRem({
      id: 'b3',
      parentId: null,
      content: 'Force :: m*a #physics',
      tags: ['physics'],
    }),
  ]
  const allCards: Card[] = [
    makeCard('c1', 'b1', now),
    makeCard('c2', 'b2', now),
    makeCard('c3', 'b3', now),
  ]

  it('collects cards from tagged rems and their descendants case-insensitively', () => {
    const bioCards = getCardsForTag(allRems, allCards, '#BIOLOGY')
    expect(bioCards.map((c) => c.id).sort()).toEqual(['c1', 'c2'])
    expect(getCardsForTag(allRems, allCards, 'physics').map((c) => c.id)).toEqual([
      'c3',
    ])
    expect(getCardsForTag(allRems, allCards, 'missing')).toEqual([])
  })

  it('filters buildStudyQueue by scopeTag', () => {
    const queue = buildStudyQueue({
      allRems,
      allCards,
      scopeTag: 'biology',
      now: now + 10_000,
    })
    expect(queue.map((c) => c.id).sort()).toEqual(['c1', 'c2'])
  })

  describe('image occlusion sync & sibling burying', () => {
    beforeEach(() => {
      remStore.clear()
      cardStore.clear()
    })

    it('creates occlusion cards per group, preserves FSRS history on mask updates, and buries siblings', async () => {
      const rem: Rem = makeRem({
        id: 'img-rem',
        parentId: 'doc1',
        content: '![Diagram](media:m1)',
        occlusion: {
          imageSrc: 'media:m1',
          imageAlt: 'Diagram',
          mode: 'hide_all_guess_one',
          masks: [
            { id: 'm1', groupIndex: 1, x: 0.1, y: 0.1, width: 0.2, height: 0.2, label: 'Part A' },
            { id: 'm2', groupIndex: 2, x: 0.5, y: 0.5, width: 0.2, height: 0.2, label: 'Part B' },
          ],
        },
      })
      remStore.set(rem.id, rem)

      await syncCardsForRem(rem.id)
      const created = [...cardStore.values()].sort(
        (a, b) => (a.clozeIndex ?? 0) - (b.clozeIndex ?? 0),
      )
      expect(created).toHaveLength(2)
      expect(created[0].cardType).toBe('image_occlusion')
      expect(created[0].occlusion?.targetGroupIndex).toBe(1)

      // Simulate review history on c1
      cardStore.set(created[0].id, {
        ...created[0],
        reps: 4,
        stability: 12,
        fsrsState: 'review',
      })

      // Update mask geometry & label without resetting FSRS state
      remStore.set(rem.id, {
        ...rem,
        occlusion: {
          ...rem.occlusion!,
          masks: [
            { id: 'm1', groupIndex: 1, x: 0.15, y: 0.15, width: 0.25, height: 0.2, label: 'Part A Updated' },
            { id: 'm2', groupIndex: 2, x: 0.5, y: 0.5, width: 0.2, height: 0.2, label: 'Part B' },
          ],
        },
      })

      await syncCardsForRem(rem.id)
      const updated = [...cardStore.values()].sort(
        (a, b) => (a.clozeIndex ?? 0) - (b.clozeIndex ?? 0),
      )
      expect(updated[0].id).toBe(created[0].id)
      expect(updated[0].reps).toBe(4)
      expect(updated[0].stability).toBe(12)
      expect(updated[0].answer).toBe('Part A Updated')
      expect(updated[0].occlusion?.masks[0].x).toBe(0.15)

      // Sibling burying keeps only 1 occlusion card per rem in a single queue pass
      const queueWithBury = buildStudyQueue({
        allRems: [rem],
        allCards: updated,
        burySiblings: true,
        now: Date.now() + 1_000_000,
      })
      expect(queueWithBury).toHaveLength(1)
    })

    it('syncs nested descendant bullets and preserves FSRS state across child edits and kind switches', async () => {
      const parent = makeRem({
        id: 'parent-list',
        content: 'Steps of PCR ::*',
      })
      const step1 = makeRem({
        id: 's1',
        parentId: 'parent-list',
        orderKey: 'a0',
        content: 'Denaturation',
      })
      const step1Detail = makeRem({
        id: 's1a',
        parentId: 's1',
        orderKey: 'a0',
        content: '95C melts dsDNA',
      })
      remStore.set(parent.id, parent)
      remStore.set(step1.id, step1)
      remStore.set(step1Detail.id, step1Detail)

      await syncCardsForRem(parent.id)
      const initial = [...cardStore.values()].filter((c) => c.remId === parent.id)
      expect(initial).toHaveLength(1)
      expect(initial[0].cardType).toBe('list')
      expect(initial[0].items).toHaveLength(2)

      // Give the card FSRS review history
      cardStore.set(initial[0].id, {
        ...initial[0],
        reps: 5,
        stability: 18,
        fsrsState: 'review',
      })

      // Edit nested grandchild & switch delimiter from unordered list (::*) to ordered list (::1)
      remStore.set(step1Detail.id, { ...step1Detail, content: '94C-98C melts dsDNA' })
      remStore.set(parent.id, { ...parent, content: 'Steps of PCR ::1' })

      await syncCardsForRem(parent.id)
      const updated = [...cardStore.values()].filter(
        (c) => c.remId === parent.id && c.deletedAt === null,
      )
      expect(updated).toHaveLength(1)
      expect(updated[0].id).toBe(initial[0].id)
      expect(updated[0].cardType).toBe('ordered_list')
      expect(updated[0].reps).toBe(5)
      expect(updated[0].stability).toBe(18)
      expect(updated[0].answer).toContain('94C-98C melts dsDNA')
    })

    it('preserves FSRS scheduling when table rows/columns reorder, cells are tinted, or pattern toggles', async () => {
      const rem = makeRem({
        id: 'rem-table-sync',
        content: 'Biochem Enzymes',
        table: {
          title: 'Biochem Enzymes',
          keyColumnId: 'c_enz',
          showHeaderRow: true,
          highlightKeyColumn: true,
          density: 'comfortable',
          columns: [
            {
              id: 'c_enz',
              title: 'Enzyme',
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
              id: 'c_sub',
              title: 'Substrate',
              type: 'text',
              align: 'left',
              width: 180,
              color: null,
              hidden: false,
              srEnabled: true,
              srDirection: 'forward',
              srPattern: 'key_to_cell',
            },
          ],
          rows: [
            {
              id: 'r_hex',
              cells: {
                c_enz: { value: 'Hexokinase' },
                c_sub: { value: 'Glucose' },
              },
            },
            {
              id: 'r_pfk',
              cells: {
                c_enz: { value: 'PFK-1' },
                c_sub: { value: 'Fructose-6-phosphate' },
              },
            },
          ],
        },
      })
      remStore.set(rem.id, rem)

      await syncCardsForRem(rem.id)
      const initial = [...cardStore.values()].filter((c) => c.remId === rem.id && c.deletedAt === null)
      expect(initial).toHaveLength(2)
      const hexCard = initial.find((c) => c.stableKey === 'table:r_hex:c_sub:forward')!
      expect(hexCard).toBeDefined()
      cardStore.set(hexCard.id, { ...hexCard, stability: 42, reps: 7 })

      // Reorder columns and rows, add cell tint color, and switch srPattern to cell_cloze
      const reorderedRem: Rem = {
        ...rem,
        table: {
          title: 'Biochem Enzymes',
          keyColumnId: 'c_enz',
          showHeaderRow: true,
          highlightKeyColumn: true,
          density: 'comfortable',
          columns: [
            {
              ...rem.table!.columns[1],
              srPattern: 'cell_cloze',
            },
            rem.table!.columns[0],
          ],
          rows: [
            rem.table!.rows[1],
            {
              ...rem.table!.rows[0],
              cells: {
                c_enz: { value: 'Hexokinase' },
                c_sub: { value: 'Glucose', color: 'yellow' },
              },
            },
          ],
        },
      }
      remStore.set(reorderedRem.id, reorderedRem)

      await syncCardsForRem(reorderedRem.id)
      const synced = [...cardStore.values()].filter((c) => c.remId === reorderedRem.id && c.deletedAt === null)
      const preservedHex = synced.find(
        (c) => c.stableKey === 'table:r_hex:c_sub:forward',
      )!
      expect(preservedHex.id).toBe(hexCard.id)
      expect(preservedHex.stability).toBe(42)
      expect(preservedHex.reps).toBe(7)
      expect(preservedHex.tableMeta?.pattern).toBe('cell_cloze')
    })
  })
})
