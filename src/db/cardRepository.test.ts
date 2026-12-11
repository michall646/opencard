import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Card, ExamPlan, Rem, ReviewLog } from '@/types/domain'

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
          modify: async (fn: (card: Card) => void) => {
            for (const [id, card] of cardStore.entries()) {
              if (field === 'remId' && card.remId === val) {
                const clone = { ...card }
                fn(clone)
                cardStore.set(id, clone)
              }
            }
          },
        }),
      }),
      filter: (pred: (c: Card) => boolean) => ({
        modify: async (fn: (card: Card) => void) => {
          for (const [id, card] of cardStore.entries()) {
            if (pred(card)) {
              const clone = { ...card }
              fn(clone)
              cardStore.set(id, clone)
            }
          }
        },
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
  findSoonestExamForRem,
  getCardsForTag,
  getCardsInScope,
  getExamPlanCards,
  getScopeQueueStatus,
  setCardsSuspendedByIds,
  setOcclusionGroupsSuspended,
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

    it('disables individual or all occlusion groups without deleting masks or losing FSRS progress and preserves state across mask edits', async () => {
      const rem: Rem = makeRem({
        id: 'img-rem-suspend',
        parentId: 'doc1',
        content: '![Anatomy](media:m2)',
        occlusion: {
          imageSrc: 'media:m2',
          imageAlt: 'Anatomy',
          mode: 'hide_all_guess_one',
          masks: [
            { id: 'm1', groupIndex: 1, x: 0.1, y: 0.1, width: 0.2, height: 0.2, label: 'A' },
            { id: 'm2', groupIndex: 2, x: 0.4, y: 0.4, width: 0.2, height: 0.2, label: 'B' },
            { id: 'm3', groupIndex: 3, x: 0.7, y: 0.7, width: 0.2, height: 0.2, label: 'C' },
          ],
        },
      })
      remStore.set(rem.id, rem)

      await syncCardsForRem(rem.id)
      const initial = [...cardStore.values()].sort(
        (a, b) => (a.clozeIndex ?? 0) - (b.clozeIndex ?? 0),
      )
      expect(initial).toHaveLength(3)

      // Give group c2 FSRS review progress
      cardStore.set(initial[1].id, {
        ...initial[1],
        reps: 5,
        stability: 14,
        fsrsState: 'review',
      })

      // Disable group c2 only via setOcclusionGroupsSuspended
      await setOcclusionGroupsSuspended(rem.id, [2])
      let cards = [...cardStore.values()].sort(
        (a, b) => (a.clozeIndex ?? 0) - (b.clozeIndex ?? 0),
      )
      expect(cards.map((c) => c.suspended)).toEqual([false, true, false])
      expect(cards[1].reps).toBe(5)
      expect(cards[1].stability).toBe(14)

      // Disabled c2 is excluded from study queue (with burySiblings: false, only c1 and c3 are queued)
      const queue = buildStudyQueue({
        allRems: [rem],
        allCards: cards,
        burySiblings: false,
        reviewOrder: 'document_order',
        now: Date.now() + 1_000_000,
      })
      expect(queue.map((c) => c.clozeIndex)).toEqual([1, 3])

      // Edit mask geometry on c1 and sync -> c2 stays disabled with FSRS intact
      remStore.set(rem.id, {
        ...rem,
        occlusion: {
          ...rem.occlusion!,
          masks: [
            { id: 'm1', groupIndex: 1, x: 0.12, y: 0.12, width: 0.22, height: 0.2, label: 'A2' },
            { id: 'm2', groupIndex: 2, x: 0.4, y: 0.4, width: 0.2, height: 0.2, label: 'B' },
            { id: 'm3', groupIndex: 3, x: 0.7, y: 0.7, width: 0.2, height: 0.2, label: 'C' },
          ],
        },
      })
      await syncCardsForRem(rem.id)
      cards = [...cardStore.values()].sort(
        (a, b) => (a.clozeIndex ?? 0) - (b.clozeIndex ?? 0),
      )
      expect(cards.map((c) => c.suspended)).toEqual([false, true, false])
      expect(cards[1].reps).toBe(5)
      expect(cards[1].stability).toBe(14)

      // Disable all via setCardsSuspendedByIds -> queue becomes empty while masks remain
      await setCardsSuspendedByIds(
        cards.map((c) => c.id),
        true,
      )
      cards = [...cardStore.values()].sort(
        (a, b) => (a.clozeIndex ?? 0) - (b.clozeIndex ?? 0),
      )
      expect(cards.every((c) => c.suspended)).toBe(true)
      expect(
        buildStudyQueue({
          allRems: [rem],
          allCards: cards,
          burySiblings: false,
          now: Date.now() + 1_000_000,
        }),
      ).toHaveLength(0)

      // Re-enable all -> all 3 return with masks and FSRS preserved
      await setCardsSuspendedByIds(
        cards.map((c) => c.id),
        false,
      )
      cards = [...cardStore.values()].sort(
        (a, b) => (a.clozeIndex ?? 0) - (b.clozeIndex ?? 0),
      )
      expect(cards.every((c) => !c.suspended)).toBe(true)
      expect(cards[1].reps).toBe(5)
      expect(cards[1].stability).toBe(14)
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
          rowHeaderLabel: 'Enzyme',
          rowHeaderWidth: 160,
          showHeaderRow: true,
          highlightRowHeaders: true,
          density: 'comfortable',
          columns: [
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
            {
              id: 'c_prod',
              title: 'Product',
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
              label: 'Hexokinase',
              cells: {
                c_sub: { value: 'Glucose' },
                c_prod: { value: 'G6P' },
              },
            },
            {
              id: 'r_pfk',
              label: 'PFK-1',
              cells: {
                c_sub: { value: 'Fructose-6-phosphate' },
                c_prod: { value: '' },
              },
            },
          ],
        },
      })
      remStore.set(rem.id, rem)

      await syncCardsForRem(rem.id)
      const initial = [...cardStore.values()].filter(
        (c) => c.remId === rem.id && c.deletedAt === null,
      )
      expect(initial).toHaveLength(3)
      const hexCard = initial.find(
        (c) => c.stableKey === 'table:r_hex:c_sub:forward',
      )!
      expect(hexCard).toBeDefined()
      cardStore.set(hexCard.id, { ...hexCard, stability: 42, reps: 7 })

      // Reorder columns and rows, add cell tint color, and switch srPattern to cell_cloze
      const reorderedRem: Rem = {
        ...rem,
        table: {
          ...rem.table!,
          columns: [
            rem.table!.columns[1],
            {
              ...rem.table!.columns[0],
              srPattern: 'cell_cloze',
            },
          ],
          rows: [
            rem.table!.rows[1],
            {
              ...rem.table!.rows[0],
              cells: {
                ...rem.table!.rows[0].cells,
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

  describe('study queue ordering (#43)', () => {
    function buildQueueCard(
      id: string,
      remId: string,
      overrides: Partial<Card> = {},
      now = 2_000_000_000,
    ): Card {
      return { ...makeCard(id, remId, now), ...overrides }
    }

    it('defaults buildStudyQueue to random across seeds, including in cramMode', () => {
      const now = 2_000_000_000
      const doc = makeRem({ id: 'doc-order', type: 'document', content: 'Deck' })
      const rems: Rem[] = [doc]
      const cards: Card[] = []

      for (let i = 0; i < 12; i++) {
        const b = makeRem({
          id: `rem-${i}`,
          parentId: doc.id,
          orderKey: `a${String(i).padStart(2, '0')}`,
          content: `Q${i} :: A${i}`,
        })
        rems.push(b)
        cards.push(
          buildQueueCard(
            `card-${i}`,
            b.id,
            {
              reps: 2,
              fsrsState: 'review',
              dueAt: now - (100 - i) * 1000,
            },
            now,
          ),
        )
      }

      const queueA = buildStudyQueue({
        allRems: rems,
        allCards: cards,
        shuffleSeed: 'seed-alpha',
        now,
      })
      const queueB = buildStudyQueue({
        allRems: rems,
        allCards: cards,
        shuffleSeed: 'seed-beta',
        now,
      })

      expect(queueA).toHaveLength(12)
      expect(queueB).toHaveLength(12)
      expect(new Set(queueA.map((c) => c.id))).toEqual(
        new Set(queueB.map((c) => c.id)),
      )
      expect(queueA.map((c) => c.id)).not.toEqual(queueB.map((c) => c.id))

      const cramA = buildStudyQueue({
        allRems: rems,
        allCards: cards,
        cramMode: true,
        shuffleSeed: 'seed-alpha',
        now,
      })
      const cramB = buildStudyQueue({
        allRems: rems,
        allCards: cards,
        cramMode: true,
        shuffleSeed: 'seed-beta',
        now,
      })
      expect(cramA.map((c) => c.id)).not.toEqual(cramB.map((c) => c.id))
    })

    it('keeps deterministic card order for a fixed shuffleSeed even when card content is edited', () => {
      const now = 2_000_000_000
      const doc = makeRem({ id: 'doc-stable', type: 'document', content: 'Doc' })
      const rems: Rem[] = [doc]
      const cards: Card[] = []

      for (let i = 0; i < 8; i++) {
        const b = makeRem({
          id: `rem-s-${i}`,
          parentId: doc.id,
          orderKey: `a${i}`,
          content: `Q${i} :: A${i}`,
        })
        rems.push(b)
        cards.push(
          buildQueueCard(
            `card-s-${i}`,
            b.id,
            {
              reps: 1,
              fsrsState: 'review',
              dueAt: now - 1000,
            },
            now,
          ),
        )
      }

      const before = buildStudyQueue({
        allRems: rems,
        allCards: cards,
        reviewOrder: 'random',
        shuffleSeed: 'session-seed-99',
        now,
      })

      const editedCards = cards.map((c, idx) =>
        idx === 3 ? { ...c, prompt: 'Edited Q3', answer: 'Edited A3' } : c,
      )
      const after = buildStudyQueue({
        allRems: rems,
        allCards: editedCards,
        reviewOrder: 'random',
        shuffleSeed: 'session-seed-99',
        now,
      })

      expect(after.map((c) => c.id)).toEqual(before.map((c) => c.id))
    })

    it('orders document_order strictly by DFS rem hierarchy and intra-rem positions without remixing new and review cards', () => {
      const now = 2_000_000_000
      const folder = makeRem({
        id: 'folder-1',
        parentId: null,
        orderKey: 'a0',
        type: 'folder',
        content: 'Folder',
      })
      const doc1 = makeRem({
        id: 'doc-1',
        parentId: folder.id,
        orderKey: 'a0',
        type: 'document',
        content: 'Doc 1',
      })
      const doc2 = makeRem({
        id: 'doc-2',
        parentId: folder.id,
        orderKey: 'a1',
        type: 'document',
        content: 'Doc 2',
      })
      const b1 = makeRem({
        id: 'b-cloze',
        parentId: doc1.id,
        orderKey: 'a0',
        content: '{{c1::A}} {{c2::B}} {{c3::C}}',
      })
      const b1Child = makeRem({
        id: 'b-child',
        parentId: b1.id,
        orderKey: 'a0',
        content: 'Child Q <> Child A',
      })
      const b2Table = makeRem({
        id: 'b-table',
        parentId: doc1.id,
        orderKey: 'a1',
        type: 'bullet',
        content: 'Enzymes',
        table: {
          title: 'Enzymes',
          rowHeaderLabel: 'Row',
          rowHeaderWidth: 160,
          showHeaderRow: true,
          highlightRowHeaders: true,
          density: 'comfortable',
          columns: [
            {
              id: 'c1',
              title: 'Col1',
              type: 'text',
              align: 'left',
              width: 160,
              color: null,
              hidden: false,
              srEnabled: true,
              srDirection: 'forward',
              srPattern: 'key_to_cell',
            },
            {
              id: 'c2',
              title: 'Col2',
              type: 'text',
              align: 'left',
              width: 160,
              color: null,
              hidden: false,
              srEnabled: true,
              srDirection: 'forward',
              srPattern: 'key_to_cell',
            },
          ],
          rows: [
            { id: 'r1', label: 'Row1', cells: { c1: { value: '11' }, c2: { value: '12' } } },
            { id: 'r2', label: 'Row2', cells: { c1: { value: '21' }, c2: { value: '22' } } },
          ],
        },
      })
      const b3Occ = makeRem({
        id: 'b-doc2-occ',
        parentId: doc2.id,
        orderKey: 'a0',
        content: 'Anatomy diagram',
      })

      const tableMetaBase = {
        tableTitle: 'Enzymes',
        keyColumnId: 'c1',
        rowHeader: 'Row',
        columnHeader: 'Col1',
        keyColumnHeader: 'Col1',
        pattern: 'key_to_cell' as const,
        rowPreview: [],
        columnDistractors: [],
      }

      const cards: Card[] = [
        buildQueueCard(
          'c-occ-2',
          b3Occ.id,
          {
            cardType: 'image_occlusion',
            occlusion: {
              imageSrc: 'img.png',
              mode: 'hide_all_guess_one',
              masks: [],
              targetGroupIndex: 2,
            },
            reps: 0,
            dueAt: now - 10,
          },
          now,
        ),
        buildQueueCard(
          'c-occ-1',
          b3Occ.id,
          {
            cardType: 'image_occlusion',
            occlusion: {
              imageSrc: 'img.png',
              mode: 'hide_all_guess_one',
              masks: [],
              targetGroupIndex: 1,
            },
            reps: 2,
            dueAt: now - 20,
          },
          now,
        ),
        buildQueueCard(
          'c-tbl-r2c1',
          b2Table.id,
          {
            cardType: 'table',
            tableMeta: { ...tableMetaBase, rowId: 'r2', columnId: 'c1' },
            reps: 2,
            dueAt: now - 50,
          },
          now,
        ),
        buildQueueCard(
          'c-tbl-r1c1-rev',
          b2Table.id,
          {
            cardType: 'table',
            direction: 'reverse',
            tableMeta: { ...tableMetaBase, rowId: 'r1', columnId: 'c1' },
            reps: 2,
            dueAt: now - 60,
          },
          now,
        ),
        buildQueueCard(
          'c-tbl-r1c1-fwd',
          b2Table.id,
          {
            cardType: 'table',
            direction: 'forward',
            tableMeta: { ...tableMetaBase, rowId: 'r1', columnId: 'c1' },
            reps: 0,
            dueAt: now - 5,
          },
          now,
        ),
        buildQueueCard(
          'c-child-rev',
          b1Child.id,
          { direction: 'reverse', reps: 3, dueAt: now - 100 },
          now,
        ),
        buildQueueCard(
          'c-child-fwd',
          b1Child.id,
          { direction: 'forward', reps: 0, dueAt: now - 1 },
          now,
        ),
        buildQueueCard(
          'c-cloze-3',
          b1.id,
          { cardType: 'cloze', clozeIndex: 3, reps: 2, dueAt: now - 90 },
          now,
        ),
        buildQueueCard(
          'c-cloze-1',
          b1.id,
          { cardType: 'cloze', clozeIndex: 1, reps: 0, dueAt: now - 2 },
          now,
        ),
        buildQueueCard(
          'c-cloze-2',
          b1.id,
          { cardType: 'cloze', clozeIndex: 2, reps: 2, dueAt: now - 80 },
          now,
        ),
      ]

      const queue = buildStudyQueue({
        allRems: [b3Occ, doc2, b1Child, folder, b2Table, b1, doc1],
        allCards: cards,
        burySiblings: false,
        reviewOrder: 'document_order',
        newReviewMix: 'new_first',
        now,
      })

      expect(queue.map((c) => c.id)).toEqual([
        'c-cloze-1',
        'c-cloze-2',
        'c-cloze-3',
        'c-child-fwd',
        'c-child-rev',
        'c-tbl-r1c1-fwd',
        'c-tbl-r1c1-rev',
        'c-tbl-r2c1',
        'c-occ-1',
        'c-occ-2',
      ])
    })
  })
})

describe('exam scope enforcement, per-scope pacing, and deferral status', () => {
  const now = new Date(2026, 6, 26, 12, 0, 0).getTime()
  const examDate = new Date(2026, 7, 9, 23, 59, 59, 999).getTime() // 14 days out -> 8 learning days

  const rems: Rem[] = [
    makeRem({ id: 'folder-bio', type: 'folder', content: 'Biology' }),
    makeRem({ id: 'doc-a', parentId: 'folder-bio', type: 'document', content: 'Old Notes' }),
    makeRem({ id: 'doc-b', parentId: 'folder-bio', type: 'document', content: 'New Pasted Notes' }),
    makeRem({ id: 'b-a1', parentId: 'doc-a', content: 'A1 :: 1' }),
    makeRem({ id: 'b-a2', parentId: 'doc-a', content: 'A2 :: 2' }),
    makeRem({ id: 'b-a3', parentId: 'doc-a', content: 'A3 :: 3' }),
    makeRem({ id: 'b-a4', parentId: 'doc-a', content: 'A4 :: 4' }),
    makeRem({ id: 'b-a5', parentId: 'doc-a', content: 'A5 :: 5' }),
    makeRem({ id: 'b-a6', parentId: 'doc-a', content: 'A6 :: 6' }),
    makeRem({ id: 'b-a7', parentId: 'doc-a', content: 'A7 :: 7' }),
    makeRem({ id: 'b-a8', parentId: 'doc-a', content: 'A8 :: 8' }),
    makeRem({ id: 'b-b1', parentId: 'doc-b', content: 'B1 :: 1' }),
    makeRem({ id: 'b-b2', parentId: 'doc-b', content: 'B2 :: 2' }),
  ]

  const legacyEmptyPlan: ExamPlan = {
    id: 'exam-legacy',
    title: 'Legacy Workspace Exam',
    examDate,
    scopeRemIds: [],
    intensity: 'intensive',
    isActive: true,
    createdAt: now - 10_000,
  }

  const folderPlan: ExamPlan = {
    id: 'exam-bio',
    title: 'Bio Exam',
    examDate,
    scopeRemIds: ['folder-bio'],
    intensity: 'intensive',
    isActive: true,
    createdAt: now - 5_000,
  }

  it('ignores legacy empty-scope exam plans in findSoonestExamForRem, getExamPlanCards, and buildStudyQueue', () => {
    const cards = [
      makeCard('c-b1', 'b-b1', now),
      makeCard('c-b2', 'b-b2', now),
    ]

    expect(getExamPlanCards(rems, cards, [])).toEqual([])
    expect(findSoonestExamForRem('b-b1', rems, [legacyEmptyPlan], now)).toBeNull()

    const queue = buildStudyQueue({
      allRems: rems,
      allCards: cards,
      scopeRemId: 'doc-b',
      activeExamPlans: [legacyEmptyPlan],
      now: now + 1000,
    })
    expect(queue.map((c) => c.id).sort()).toEqual(['c-b1', 'c-b2'])
  })

  it('paces newly pasted cards inside doc-b without starvation from older unseen cards in doc-a', () => {
    const olderTime = now - 86_400_000
    const cards: Card[] = [
      makeCard('ca1', 'b-a1', olderTime),
      makeCard('ca2', 'b-a2', olderTime + 100),
      makeCard('ca3', 'b-a3', olderTime + 200),
      makeCard('ca4', 'b-a4', olderTime + 300),
      makeCard('ca5', 'b-a5', olderTime + 400),
      makeCard('ca6', 'b-a6', olderTime + 500),
      makeCard('ca7', 'b-a7', olderTime + 600),
      makeCard('ca8', 'b-a8', olderTime + 700),
      makeCard('cb1', 'b-b1', now),
      makeCard('cb2', 'b-b2', now + 100),
    ]

    // Scoped document queue should not be zeroed out by older cards in doc-a
    const docBQueue = buildStudyQueue({
      allRems: rems,
      allCards: cards,
      scopeRemId: 'doc-b',
      activeExamPlans: [folderPlan],
      now: now + 1000,
    })
    expect(docBQueue.length).toBeGreaterThan(0)
    expect(docBQueue.every((c) => c.remId === 'b-b1' || c.remId === 'b-b2')).toBe(true)

    // Whole-exam queue still preserves overall daily pacing across all 10 cards (ceil(10/8) = 2)
    const focusedQueue = buildStudyQueue({
      allRems: rems,
      allCards: cards,
      focusedExamPlan: folderPlan,
      now: now + 1000,
    })
    expect(focusedQueue).toHaveLength(2)
  })

  it('distinguishes exam_scheduled, daily_limit, all_suspended, and caught_up in getScopeQueueStatus', () => {
    // 1. exam_scheduled: 1 card studied today meets ceil(2/8)=1 daily quota, leaving 1 unseen card queued
    const examCards: Card[] = [
      {
        ...makeCard('cb1', 'b-b1', now - 1000),
        reps: 1,
        fsrsState: 'learning',
        lastReviewedAt: now - 500,
        dueAt: now + 86_400_000,
      },
      makeCard('cb2', 'b-b2', now),
    ]
    const examLogs: ReviewLog[] = [
      {
        id: 'log-1',
        cardId: 'cb1',
        rating: 3,
        elapsedMs: 1200,
        reviewedAt: now - 500,
        stateBefore: 'new',
        stateAfter: 'learning',
      },
    ]
    const examStatus = getScopeQueueStatus({
      allRems: rems,
      allCards: examCards,
      scopeRemId: 'doc-b',
      activeExamPlans: [folderPlan],
      todayReviewLogs: examLogs,
      now,
    })
    expect(examStatus.dueCount).toBe(0)
    expect(examStatus.deferredByExamCount).toBe(1)
    expect(examStatus.deferralReason).toBe('exam_scheduled')

    // 2. daily_limit: dailyNewLimit reached while unseen card remains (no active exam)
    const limitStatus = getScopeQueueStatus({
      allRems: rems,
      allCards: examCards,
      scopeRemId: 'doc-b',
      dailyNewLimit: 1,
      todayReviewLogs: examLogs,
      now,
    })
    expect(limitStatus.dueCount).toBe(0)
    expect(limitStatus.deferredByDailyLimitCount).toBe(1)
    expect(limitStatus.deferralReason).toBe('daily_limit')

    // 3. all_suspended
    const suspendedStatus = getScopeQueueStatus({
      allRems: rems,
      allCards: [{ ...makeCard('cb1', 'b-b1', now), suspended: true }],
      scopeRemId: 'doc-b',
      now,
    })
    expect(suspendedStatus.deferralReason).toBe('all_suspended')

    // 4. caught_up: all cards reviewed and due in the future
    const caughtUpStatus = getScopeQueueStatus({
      allRems: rems,
      allCards: [
        {
          ...makeCard('cb1', 'b-b1', now),
          reps: 2,
          fsrsState: 'review',
          dueAt: now + 86_400_000,
          lastReviewedAt: now - 10_000,
        },
      ],
      scopeRemId: 'doc-b',
      now,
    })
    expect(caughtUpStatus.dueCount).toBe(0)
    expect(caughtUpStatus.deferralReason).toBe('caught_up')
  })

  it('excludes siblings on the same rem when a card is buried and burySiblings is true', () => {
    const siblingRem = makeRem({
      id: 'b-sib',
      parentId: 'doc-b',
      content: 'Term <> Definition',
    })
    const sibRems = [...rems, siblingRem]
    const sibCards: Card[] = [
      makeCard('c-fwd', siblingRem.id, now),
      { ...makeCard('c-rev', siblingRem.id, now), direction: 'reverse' },
    ]

    const regularQueue = buildStudyQueue({
      allRems: sibRems,
      allCards: sibCards,
      scopeRemId: 'doc-b',
      burySiblings: true,
      buriedCardIds: new Set(['c-fwd']),
      now: now + 1000,
    })
    expect(regularQueue).toEqual([])

    const examQueue = buildStudyQueue({
      allRems: sibRems,
      allCards: sibCards,
      focusedExamPlan: folderPlan,
      burySiblings: true,
      buriedCardIds: new Set(['c-fwd']),
      now: now + 1000,
    })
    expect(examQueue).toEqual([])

    const unburiedSibQueue = buildStudyQueue({
      allRems: sibRems,
      allCards: sibCards,
      scopeRemId: 'doc-b',
      burySiblings: false,
      buriedCardIds: new Set(['c-fwd']),
      now: now + 1000,
    })
    expect(unburiedSibQueue.map((c) => c.id)).toEqual(['c-rev'])
  })

  it('excludes cards in disabled documents and disabled folders without altering card.suspended', () => {
    const disabledFolderRems: Rem[] = [
      makeRem({ id: 'f-off', type: 'folder', content: 'Archived', deckDisabled: true }),
      makeRem({ id: 'd-in-f', parentId: 'f-off', type: 'document', content: 'SubDoc', tags: ['bio'] }),
      makeRem({ id: 'b-in-f', parentId: 'd-in-f', content: 'Q1 :: A1' }),
      makeRem({ id: 'd-off', type: 'document', content: 'DisabledDoc', deckDisabled: true, tags: ['bio'] }),
      makeRem({ id: 'b-off', parentId: 'd-off', content: 'Q2 :: A2' }),
      makeRem({ id: 'd-on', type: 'document', content: 'ActiveDoc', tags: ['bio'] }),
      makeRem({ id: 'b-on', parentId: 'd-on', content: 'Q3 :: A3' }),
    ]
    const cards: Card[] = [
      makeCard('c-inf', 'b-in-f', now),
      makeCard('c-off', 'b-off', now),
      makeCard('c-on', 'b-on', now),
    ]

    expect(getCardsInScope(disabledFolderRems, cards, []).map((c) => c.id)).toEqual(['c-on'])
    expect(getExamPlanCards(disabledFolderRems, cards, ['f-off']).map((c) => c.id)).toEqual([])
    expect(getCardsForTag(disabledFolderRems, cards, 'bio').map((c) => c.id)).toEqual(['c-on'])

    const globalStatus = getScopeQueueStatus({
      allRems: disabledFolderRems,
      allCards: cards,
      now: now + 1000,
    })
    expect(globalStatus.queue.map((c) => c.id)).toEqual(['c-on'])
    expect(globalStatus.disabledCount).toBe(2)
    expect(globalStatus.totalActiveCards).toBe(1)

    const docOffStatus = getScopeQueueStatus({
      allRems: disabledFolderRems,
      allCards: cards,
      scopeRemId: 'd-off',
      now: now + 1000,
    })
    expect(docOffStatus.dueCount).toBe(0)
    expect(docOffStatus.disabledCount).toBe(1)
    expect(docOffStatus.deferralReason).toBe('deck_disabled')

    const cramOffStatus = getScopeQueueStatus({
      allRems: disabledFolderRems,
      allCards: cards,
      scopeRemId: 'f-off',
      cramMode: true,
      now: now + 1000,
    })
    expect(cramOffStatus.dueCount).toBe(0)
    expect(cramOffStatus.disabledCount).toBe(1)
    expect(cramOffStatus.deferralReason).toBe('deck_disabled')

    const examOffStatus = getScopeQueueStatus({
      allRems: disabledFolderRems,
      allCards: cards,
      focusedExamPlan: {
        id: 'ex-off',
        title: 'Off Exam',
        examDate: now + 5 * 86_400_000,
        scopeRemIds: ['d-off'],
        intensity: 'standard',
        isActive: true,
        createdAt: now,
      },
      now: now + 1000,
    })
    expect(examOffStatus.dueCount).toBe(0)
    expect(examOffStatus.disabledCount).toBe(1)
    expect(examOffStatus.deferralReason).toBe('deck_disabled')

    // Per-card suspended flags remain untouched
    expect(cards.every((c) => c.suspended === false)).toBe(true)
  })

  it('excludes waiting intra-day learning cards (dueAt > now) from exam study queues until due', () => {
    const waitingCard: Card = {
      ...makeCard('cb-learn', 'b-b1', now),
      fsrsState: 'learning',
      reps: 1,
      lastReviewedAt: now,
      dueAt: now + 10 * 60_000,
    }
    const readyCard: Card = {
      ...makeCard('cb-ready', 'b-b2', now),
      fsrsState: 'learning',
      reps: 1,
      lastReviewedAt: now - 15 * 60_000,
      dueAt: now - 1000,
    }

    // Focused exam plan skips waiting intra-day card, includes ready card
    const focusedBefore = getScopeQueueStatus({
      allRems: rems,
      allCards: [waitingCard, readyCard],
      focusedExamPlan: folderPlan,
      now,
    })
    expect(focusedBefore.queue.map((c) => c.id)).toEqual(['cb-ready'])
    expect(focusedBefore.deferredByExamCount).toBe(0)

    // Scoped document under active exam plan also skips waiting intra-day card
    const scopedBefore = getScopeQueueStatus({
      allRems: rems,
      allCards: [waitingCard],
      scopeRemId: 'doc-b',
      activeExamPlans: [folderPlan],
      now,
    })
    expect(scopedBefore.queue).toEqual([])
    expect(scopedBefore.deferredByExamCount).toBe(0)

    // Once 10m elapses (now >= dueAt), waitingCard enters the queue
    const focusedAfter = getScopeQueueStatus({
      allRems: rems,
      allCards: [waitingCard],
      focusedExamPlan: folderPlan,
      now: now + 10 * 60_000,
    })
    expect(focusedAfter.queue.map((c) => c.id)).toEqual(['cb-learn'])
  })
})
