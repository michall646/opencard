// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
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
    },
    cards: {
      toArray: async () => [...cardStore.values()],
    },
    mediaAssets: {
      get: async (id: string) => mediaStore.get(id),
      put: async (asset: MediaAsset) => {
        mediaStore.set(asset.id, asset)
      },
      bulkGet: async (ids: string[]) => ids.map((id) => mediaStore.get(id)),
      bulkPut: async (assets: MediaAsset[]) => {
        for (const a of assets) mediaStore.set(a.id, a)
      },
      bulkDelete: async (ids: string[]) => {
        for (const id of ids) mediaStore.delete(id)
      },
      toArray: async () => [...mediaStore.values()],
    },
  },
}))

import {
  collectReferencedMediaIds,
  garbageCollectOrphanedMedia,
  saveImageFile,
} from '@/db/mediaRepository'

function makeRem(id: string, content: string, deletedAt: number | null = null): Rem {
  return {
    id,
    parentId: 'doc1',
    orderKey: 'a0',
    type: 'bullet',
    content,
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '0',
    deletedAt,
  }
}

describe('mediaRepository', () => {
  beforeEach(() => {
    remStore.clear()
    cardStore.clear()
    mediaStore.clear()
  })

  it('saves and deduplicates content-addressed image assets', async () => {
    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' })
    const a1 = await saveImageFile(blob, { compress: false })
    const a2 = await saveImageFile(blob, { compress: false })
    expect(a1.id).toBe(a2.id)
    expect(mediaStore.size).toBe(1)
  })

  it('collects referenced IDs and garbage-collects only unreferenced blobs', async () => {
    const b1 = new Blob([new Uint8Array([1, 1, 1])], { type: 'image/png' })
    const b2 = new Blob([new Uint8Array([2, 2, 2])], { type: 'image/png' })
    const b3 = new Blob([new Uint8Array([3, 3, 3])], { type: 'image/png' })

    const a1 = await saveImageFile(b1, { compress: false })
    const a2 = await saveImageFile(b2, { compress: false })
    const a3 = await saveImageFile(b3, { compress: false })

    // a1 is in an active rem; a2 is in a trashed rem (must survive GC until permanently deleted); a3 is orphaned
    remStore.set('r1', makeRem('r1', `![Active](media:${a1.id})`, null))
    remStore.set('r2', makeRem('r2', `![Trashed](media:${a2.id})`, 12345))

    const refs = collectReferencedMediaIds([...remStore.values()], [])
    expect(refs.has(a1.id)).toBe(true)
    expect(refs.has(a2.id)).toBe(true)
    expect(refs.has(a3.id)).toBe(false)

    const removed1 = await garbageCollectOrphanedMedia()
    expect(removed1).toBe(1)
    expect(mediaStore.has(a1.id)).toBe(true)
    expect(mediaStore.has(a2.id)).toBe(true)
    expect(mediaStore.has(a3.id)).toBe(false)

    // Permanently removing trashed r2 allows GC to reclaim a2
    remStore.delete('r2')
    const removed2 = await garbageCollectOrphanedMedia()
    expect(removed2).toBe(1)
    expect(mediaStore.has(a2.id)).toBe(false)
    expect(mediaStore.has(a1.id)).toBe(true)
  })

  it('treats purged rem and card tombstones as unreferenced so GC reclaims their media', async () => {
    const b1 = new Blob([new Uint8Array([4, 4, 4])], { type: 'image/png' })
    const b2 = new Blob([new Uint8Array([5, 5, 5])], { type: 'image/png' })
    const a1 = await saveImageFile(b1, { compress: false })
    const a2 = await saveImageFile(b2, { compress: false })

    remStore.set('r1', {
      ...makeRem('r1', `![Purged](media:${a1.id})`, 1000),
      purgedAt: 2000,
    })
    cardStore.set('c1', {
      id: 'c1',
      remId: 'r1',
      cardType: 'basic',
      direction: 'forward',
      clozeIndex: null,
      prompt: `Q ![CardImg](media:${a2.id})`,
      answer: 'A',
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
      updatedHlc: '1',
      deletedAt: 1000,
      purgedAt: 2000,
    })

    const refs = collectReferencedMediaIds(
      [...remStore.values()],
      [...cardStore.values()],
    )
    expect(refs.size).toBe(0)

    const removed = await garbageCollectOrphanedMedia()
    expect(removed).toBe(2)
    expect(mediaStore.size).toBe(0)
  })

  it('wraps QuotaExceededError from db.mediaAssets.put into a user-friendly image quota error', async () => {
    const { db } = await import('@/db/database')
    const putSpy = vi
      .spyOn(db.mediaAssets, 'put')
      .mockRejectedValueOnce(
        new DOMException('Quota exceeded', 'QuotaExceededError'),
      )
    try {
      const blob = new Blob(['quota-failure-bytes'], { type: 'image/png' })
      await expect(
        saveImageFile(blob, { compress: false }),
      ).rejects.toMatchObject({
        name: 'QuotaExceededError',
        message: expect.stringContaining(
          'Could not save image because browser storage is full',
        ),
      })
    } finally {
      putSpy.mockRestore()
    }
  })
})
