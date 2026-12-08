// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Card, Rem, RemReference } from '@/types/domain'

const { remStore, cardStore, refStore } = vi.hoisted(() => ({
  remStore: new Map<string, Rem>(),
  cardStore: new Map<string, Card>(),
  refStore: new Map<string, RemReference>(),
}))

function createMockCollection<T extends { id: string }>(
  store: Map<string, T>,
  predicate: (item: T) => boolean,
) {
  return {
    toArray: async () => [...store.values()].filter(predicate).map((x) => ({ ...x })),
    first: async () => {
      const found = [...store.values()].find(predicate)
      return found ? { ...found } : undefined
    },
    count: async () => [...store.values()].filter(predicate).length,
    delete: async () => {
      for (const [key, val] of store.entries()) {
        if (predicate(val)) store.delete(key)
      }
    },
    modify: async (fnOrPatch: ((item: T) => void) | Partial<T>) => {
      for (const [key, val] of store.entries()) {
        if (!predicate(val)) continue
        if (typeof fnOrPatch === 'function') {
          const copy = { ...val }
          fnOrPatch(copy)
          store.set(key, copy)
        } else {
          store.set(key, { ...val, ...fnOrPatch })
        }
      }
    },
  }
}

function createMockTable<T extends { id: string }>(store: Map<string, T>) {
  return {
    get: async (id: string) => {
      const item = store.get(id)
      return item ? { ...item } : undefined
    },
    add: async (item: T) => {
      store.set(item.id, { ...item })
      return item.id
    },
    bulkAdd: async (items: T[]) => {
      for (const item of items) store.set(item.id, { ...item })
    },
    update: async (id: string, patch: Partial<T>) => {
      const cur = store.get(id)
      if (!cur) return 0
      store.set(id, { ...cur, ...patch })
      return 1
    },
    toArray: async () => [...store.values()].map((x) => ({ ...x })),
    filter: (fn: (item: T) => boolean) => createMockCollection(store, fn),
    where: (field: keyof T) => ({
      equals: (value: unknown) =>
        createMockCollection(store, (item) => item[field] === value),
    }),
  }
}

vi.mock('@/db/database', () => ({
  db: {
    rems: createMockTable(remStore),
    cards: createMockTable(cardStore),
    remRefs: createMockTable(refStore),
    transaction: async (...args: unknown[]) => {
      const fn = args[args.length - 1] as () => Promise<unknown>
      return fn()
    },
  },
}))

import {
  applyCardDoctorProposal,
  insertGeneratedCardRems,
} from '@/db/remRepository'

function seedDocWithBullet(bulletContent = ''): { doc: Rem; bullet: Rem } {
  const doc: Rem = {
    id: 'doc-1',
    parentId: null,
    orderKey: 'a0',
    type: 'document',
    content: 'Cell Biology',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 1000,
    updatedHlc: '000000010-t',
    deletedAt: null,
  }
  const bullet: Rem = {
    id: 'b-1',
    parentId: 'doc-1',
    orderKey: 'a0',
    type: 'bullet',
    content: bulletContent,
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 1000,
    updatedHlc: '000000010-t',
    deletedAt: null,
  }
  remStore.set(doc.id, doc)
  remStore.set(bullet.id, bullet)
  return { doc, bullet }
}

describe('remRepository AI write-back helpers', () => {
  beforeEach(() => {
    remStore.clear()
    cardStore.clear()
    refStore.clear()
  })

  it('inserts generated single-line and multiline cards and syncs FSRS cards immediately', async () => {
    const { doc, bullet } = seedDocWithBullet('Intro notes')

    const inserted = await insertGeneratedCardRems({
      parentId: doc.id,
      afterRemId: bullet.id,
      cards: [
        { content: 'ATP synthase driver :: Proton gradient' },
        { content: 'Krebs cycle <> Citric acid cycle' },
        {
          content: 'Stages of cellular respiration ::1',
          children: ['Glycolysis', 'Pyruvate oxidation', 'Citric acid cycle'],
        },
      ],
    })

    expect(inserted).toHaveLength(3)
    const allCards = [...cardStore.values()].filter((c) => c.deletedAt === null)
    // 1 (basic) + 2 (bidirectional) + 1 (ordered_list) = 4 cards
    expect(allCards).toHaveLength(4)
    expect(allCards.some((c) => c.cardType === 'ordered_list')).toBe(true)
    const ordered = allCards.find((c) => c.cardType === 'ordered_list')!
    expect(ordered.items?.map((i) => i.text)).toEqual([
      'Glycolysis',
      'Pyruvate oxidation',
      'Citric acid cycle',
    ])
  })

  it('replaces an empty /ai-cards target bullet instead of leaving an empty line', async () => {
    const { doc, bullet } = seedDocWithBullet('')

    const inserted = await insertGeneratedCardRems({
      parentId: doc.id,
      afterRemId: bullet.id,
      replaceEmptyTarget: true,
      cards: [
        { content: 'Powerhouse of the cell :: Mitochondria' },
        { content: 'The {{c1::cristae}} increase inner membrane surface area.' },
      ],
    })

    expect(inserted).toHaveLength(2)
    expect(remStore.get(bullet.id)?.content).toBe(
      'Powerhouse of the cell :: Mitochondria',
    )
    const bullets = [...remStore.values()].filter(
      (r) => r.deletedAt === null && r.type === 'bullet',
    )
    expect(bullets).toHaveLength(2)
    const cards = [...cardStore.values()].filter((c) => c.deletedAt === null)
    expect(cards).toHaveLength(2)
  })

  it('applies Card Doctor proposals in insert_and_suspend and replace modes', async () => {
    const { bullet } = seedDocWithBullet('Old broad card :: Too many facts')
    const leechCard: Card = {
      id: 'card-leech',
      remId: bullet.id,
      cardType: 'basic',
      direction: 'forward',
      clozeIndex: null,
      prompt: 'Old broad card',
      answer: 'Too many facts',
      fsrsState: 'relearning',
      stability: 0.5,
      difficulty: 9,
      elapsedDays: 0,
      scheduledDays: 1,
      reps: 8,
      lapses: 6,
      dueAt: 1000,
      lastReviewedAt: 500,
      suspended: false,
      updatedHlc: '000000010-t',
      deletedAt: null,
    }
    cardStore.set(leechCard.id, leechCard)

    const splitRes = await applyCardDoctorProposal({
      targetRemId: bullet.id,
      targetCardId: leechCard.id,
      mode: 'insert_and_suspend',
      cards: [
        { content: 'Fact 1 :: Answer 1' },
        { content: 'Fact 2 :: Answer 2' },
      ],
    })

    expect(splitRes.updatedRemId).toBeNull()
    expect(splitRes.createdRems).toHaveLength(2)
    expect(cardStore.get('card-leech')?.suspended).toBe(true)
    expect(remStore.get(bullet.id)?.content).toBe(
      'Old broad card :: Too many facts',
    )

    // Now test replace mode on the first created rem
    const firstCreated = splitRes.createdRems[0]
    const firstCard = [...cardStore.values()].find(
      (c) => c.remId === firstCreated.id,
    )!
    const replaceRes = await applyCardDoctorProposal({
      targetRemId: firstCreated.id,
      targetCardId: firstCard.id,
      mode: 'replace',
      cards: [{ content: 'Sharper Fact 1 :: Sharper Answer 1' }],
    })

    expect(replaceRes.updatedRemId).toBe(firstCreated.id)
    expect(remStore.get(firstCreated.id)?.content).toBe(
      'Sharper Fact 1 :: Sharper Answer 1',
    )
    const updatedCard = [...cardStore.values()].find(
      (c) => c.remId === firstCreated.id && c.deletedAt === null,
    )
    expect(updatedCard?.prompt).toBe('Sharper Fact 1')
    expect(updatedCard?.answer).toBe('Sharper Answer 1')
  })
})
