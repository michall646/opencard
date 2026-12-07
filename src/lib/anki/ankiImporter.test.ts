// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { commitAnkiImport } from '@/lib/anki/ankiImporter'
import type { ParsedAnkiImport } from '@/lib/anki/types'
import type { Card, MediaAsset, Rem } from '@/types/domain'

const { remStore, cardStore, mediaStore } = vi.hoisted(() => ({
  remStore: new Map<string, Rem>(),
  cardStore: new Map<string, Card>(),
  mediaStore: new Map<string, MediaAsset>(),
}))

vi.mock('@/db/database', () => ({
  db: {
    rems: {
      toArray: async () => [...remStore.values()],
      get: async (id: string) => remStore.get(id),
      bulkAdd: async (items: Rem[]) => {
        for (const r of items) remStore.set(r.id, r)
      },
      filter: (fn: (r: Rem) => boolean) => ({
        toArray: async () => [...remStore.values()].filter(fn),
      }),
    },
    cards: {
      where: () => ({
        equals: (remId: string) => ({
          filter: (fn: (c: Card) => boolean) => ({
            toArray: async () =>
              [...cardStore.values()].filter((c) => c.remId === remId && fn(c)),
          }),
        }),
      }),
      update: async (id: string, changes: Partial<Card>) => {
        const cur = cardStore.get(id)
        if (cur) cardStore.set(id, { ...cur, ...changes })
        return 1
      },
    },
    mediaAssets: {
      get: async (id: string) => mediaStore.get(id),
      put: async (asset: MediaAsset) => {
        mediaStore.set(asset.id, asset)
      },
    },
  },
}))

vi.mock('@/db/cardRepository', () => ({
  syncCardsForRem: vi.fn(async (remId: string) => {
    const rem = remStore.get(remId)
    if (!rem || rem.type !== 'bullet') return
    if (rem.content.includes('<>')) {
      const [front, back] = rem.content.split('<>').map((s) => s.trim())
      cardStore.set(`${remId}-fwd`, {
        id: `${remId}-fwd`,
        remId,
        cardType: 'basic',
        direction: 'forward',
        clozeIndex: null,
        prompt: front,
        answer: back,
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
      })
      cardStore.set(`${remId}-rev`, {
        id: `${remId}-rev`,
        remId,
        cardType: 'basic',
        direction: 'reverse',
        clozeIndex: null,
        prompt: back,
        answer: front,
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
      })
    } else if (/\{\{c\d+::/.test(rem.content)) {
      cardStore.set(`${remId}-cloze1`, {
        id: `${remId}-cloze1`,
        remId,
        cardType: 'cloze',
        direction: 'forward',
        clozeIndex: 1,
        prompt: rem.content,
        answer: 'clozed',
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
      })
    } else if (rem.content.includes('::')) {
      const [front, back] = rem.content.split('::').map((s) => s.trim())
      cardStore.set(`${remId}-basic`, {
        id: `${remId}-basic`,
        remId,
        cardType: 'basic',
        direction: 'forward',
        clozeIndex: null,
        prompt: front,
        answer: back,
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
      })
    }
  }),
}))

vi.mock('@/db/remRepository', () => ({
  syncRefsForRem: vi.fn(async () => {}),
}))

describe('ankiImporter', () => {
  beforeEach(() => {
    remStore.clear()
    cardStore.clear()
    mediaStore.clear()
  })

  it('maps nested decks into folders and documents, imports media & Extra bullets, and optionally preserves scheduling', async () => {
    const parsed: ParsedAnkiImport = {
      sourceKind: 'apkg',
      sourceFilename: 'science.apkg',
      decks: ['Science', 'Science::Biology'],
      skipped: [],
      hasSchedulingData: true,
      mediaFiles: new Map([['cell.png', new Uint8Array([1, 2, 3, 4])]]),
      notes: [
        {
          deckPath: ['Science'],
          kind: 'basic',
          front: 'Speed of light',
          back: '3e8 m/s',
          tags: ['physics'],
          mediaFilenames: [],
          schedules: [
            {
              cardOrd: 0,
              fsrsState: 'review',
              dueAt: 1_800_000_000_000,
              stability: 21,
              difficulty: 3.5,
              elapsedDays: 0,
              scheduledDays: 21,
              reps: 6,
              lapses: 0,
              suspended: false,
            },
          ],
        },
        {
          deckPath: ['Science', 'Biology'],
          kind: 'cloze',
          front: '{{c1::ATP}} diagram ![cell](anki-media://cell.png)',
          back: '',
          extra: 'Powerhouse note',
          tags: ['bio'],
          mediaFilenames: ['cell.png'],
          schedules: [],
        },
        {
          deckPath: ['Science', 'Biology'],
          kind: 'reversed',
          front: 'Mitochondria',
          back: 'Organelle making ATP',
          tags: [],
          mediaFilenames: [],
          schedules: [],
        },
      ],
    }

    const summary = await commitAnkiImport(parsed, { preserveScheduling: true })
    expect(summary).toMatchObject({
      foldersCreated: 1,
      documentsCreated: 2,
      notesImported: 3,
      cardsCreated: 4,
      mediaImported: 1,
    })

    const allRems = [...remStore.values()]
    const scienceFolder = allRems.find(
      (r) => r.type === 'folder' && r.content === 'Science',
    )
    expect(scienceFolder).toBeDefined()

    const generalDoc = allRems.find(
      (r) =>
        r.type === 'document' &&
        r.parentId === scienceFolder?.id &&
        r.content === 'General',
    )
    const bioDoc = allRems.find(
      (r) =>
        r.type === 'document' &&
        r.parentId === scienceFolder?.id &&
        r.content === 'Biology',
    )
    expect(generalDoc).toBeDefined()
    expect(bioDoc).toBeDefined()

    const clozeRem = allRems.find((r) => r.content.includes('{{c1::ATP}}'))
    expect(clozeRem?.content).toMatch(/!\[cell\]\(media:[a-f0-9]+\)/)
    const extraChild = allRems.find((r) => r.parentId === clozeRem?.id)
    expect(extraChild?.content).toBe('Powerhouse note')

    const physicsRem = allRems.find((r) =>
      r.content.includes('Speed of light :: 3e8 m/s'),
    )
    const physicsCard = [...cardStore.values()].find(
      (c) => c.remId === physicsRem?.id,
    )
    expect(physicsCard).toMatchObject({
      fsrsState: 'review',
      scheduledDays: 21,
      stability: 21,
      reps: 6,
    })
  })
})
