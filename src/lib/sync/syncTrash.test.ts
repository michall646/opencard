// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  enqueueOutboxChange,
  registerOutboxWriter,
  type TrackedOutboxEntity,
} from '@/lib/sync/outbox'
import type {
  Card,
  ExamPlan,
  MediaAsset,
  PomodoroLog,
  Rem,
  RemReference,
  ReviewLog,
  SyncOutboxItem,
} from '@/types/domain'

interface DeviceDbState {
  deviceId: string
  rems: Map<string, Rem>
  remRefs: Map<string, RemReference>
  cards: Map<string, Card>
  reviewLogs: Map<string, ReviewLog>
  examPlans: Map<string, ExamPlan>
  pomoLogs: Map<string, PomodoroLog>
  syncOutbox: Map<string, SyncOutboxItem>
  mediaAssets: Map<string, MediaAsset>
}

function createDeviceState(deviceId: string): DeviceDbState {
  return {
    deviceId,
    rems: new Map(),
    remRefs: new Map(),
    cards: new Map(),
    reviewLogs: new Map(),
    examPlans: new Map(),
    pomoLogs: new Map(),
    syncOutbox: new Map(),
    mediaAssets: new Map(),
  }
}

const { activeRef } = vi.hoisted(() => ({
  activeRef: {
    current: null as unknown as DeviceDbState,
  },
}))

function cloneRecord<T>(val: T): T {
  return structuredClone(val)
}

function createCollection<T extends { id: string }>(
  getStore: () => Map<string, T>,
  predicate: (item: T) => boolean,
  trackedEntity?: TrackedOutboxEntity,
) {
  return {
    toArray: async () =>
      [...getStore().values()].filter(predicate).map((x) => cloneRecord(x)),
    first: async () => {
      const found = [...getStore().values()].find(predicate)
      return found ? cloneRecord(found) : undefined
    },
    count: async () => [...getStore().values()].filter(predicate).length,
    primaryKeys: async () =>
      [...getStore().values()].filter(predicate).map((x) => x.id),
    delete: async () => {
      const store = getStore()
      for (const [key, val] of store.entries()) {
        if (!predicate(val)) continue
        store.delete(key)
        if (trackedEntity) enqueueOutboxChange(trackedEntity, key, 'delete')
      }
    },
    modify: async (fnOrPatch: ((item: T) => void) | Partial<T>) => {
      const store = getStore()
      for (const [key, val] of store.entries()) {
        if (!predicate(val)) continue
        if (typeof fnOrPatch === 'function') {
          const copy = cloneRecord(val)
          fnOrPatch(copy)
          store.set(key, copy)
        } else {
          store.set(key, { ...cloneRecord(val), ...fnOrPatch })
        }
        if (trackedEntity) enqueueOutboxChange(trackedEntity, key, 'upsert')
      }
    },
  }
}

function createTable<T extends { id: string }>(
  getStore: () => Map<string, T>,
  trackedEntity?: TrackedOutboxEntity,
) {
  return {
    get: async (id: string) => {
      const item = getStore().get(id)
      return item ? cloneRecord(item) : undefined
    },
    bulkGet: async (ids: string[]) =>
      ids.map((id) => {
        const item = getStore().get(id)
        return item ? cloneRecord(item) : undefined
      }),
    add: async (item: T) => {
      getStore().set(item.id, cloneRecord(item))
      if (trackedEntity) enqueueOutboxChange(trackedEntity, item.id, 'upsert')
      return item.id
    },
    bulkAdd: async (items: T[]) => {
      const store = getStore()
      for (const item of items) {
        store.set(item.id, cloneRecord(item))
        if (trackedEntity) enqueueOutboxChange(trackedEntity, item.id, 'upsert')
      }
    },
    put: async (item: T) => {
      getStore().set(item.id, cloneRecord(item))
      if (trackedEntity) enqueueOutboxChange(trackedEntity, item.id, 'upsert')
      return item.id
    },
    bulkPut: async (items: T[]) => {
      const store = getStore()
      for (const item of items) {
        store.set(item.id, cloneRecord(item))
        if (trackedEntity) enqueueOutboxChange(trackedEntity, item.id, 'upsert')
      }
    },
    update: async (id: string, patch: Partial<T>) => {
      const store = getStore()
      const cur = store.get(id)
      if (!cur) return 0
      store.set(id, { ...cloneRecord(cur), ...patch })
      if (trackedEntity) enqueueOutboxChange(trackedEntity, id, 'upsert')
      return 1
    },
    delete: async (id: string) => {
      const store = getStore()
      if (store.delete(id) && trackedEntity) {
        enqueueOutboxChange(trackedEntity, id, 'delete')
      }
    },
    bulkDelete: async (ids: string[]) => {
      const store = getStore()
      for (const id of ids) {
        if (store.delete(id) && trackedEntity) {
          enqueueOutboxChange(trackedEntity, id, 'delete')
        }
      }
    },
    clear: async () => {
      getStore().clear()
    },
    toArray: async () => [...getStore().values()].map((x) => cloneRecord(x)),
    toCollection: () => createCollection(getStore, () => true, trackedEntity),
    filter: (fn: (item: T) => boolean) =>
      createCollection(getStore, fn, trackedEntity),
    where: (field: keyof T) => ({
      equals: (value: unknown) =>
        createCollection(
          getStore,
          (item) => item[field] === value,
          trackedEntity,
        ),
    }),
  }
}

vi.mock('@/db/database', () => ({
  db: {
    rems: createTable(() => activeRef.current.rems, 'rems'),
    remRefs: createTable(() => activeRef.current.remRefs),
    cards: createTable(() => activeRef.current.cards, 'cards'),
    reviewLogs: createTable(() => activeRef.current.reviewLogs, 'review_logs'),
    examPlans: createTable(() => activeRef.current.examPlans, 'exam_plans'),
    pomoLogs: createTable(() => activeRef.current.pomoLogs, 'pomo_logs'),
    syncOutbox: createTable(() => activeRef.current.syncOutbox),
    mediaAssets: createTable(() => activeRef.current.mediaAssets),
    transaction: async (...args: unknown[]) => {
      const fn = args[args.length - 1] as () => Promise<unknown>
      return fn()
    },
  },
}))

import { db } from '@/db/database'
import { saveImageFile } from '@/db/mediaRepository'
import {
  createRem,
  emptyTrash,
  permanentlyDeleteRemSubtree,
  restoreRemSubtree,
  softDeleteRem,
} from '@/db/remRepository'
import { getTopLevelTrashedRems } from '@/lib/sidebarTree'
import {
  applyRemoteChangesToDb,
  clearOutboxEntries,
  readOutboxDelta,
  runSyncWithAdapter,
} from '@/lib/sync/syncEngine'
import type { SyncAdapter, WorkspaceSnapshot } from '@/lib/sync/types'
import { nextHlc } from '@/lib/tree'

function activateDevice(device: DeviceDbState) {
  activeRef.current = device
  localStorage.setItem('opencard-device-id', device.deviceId)
}

function createInMemoryFileAdapter(): SyncAdapter & {
  getStoredSnapshot: () => WorkspaceSnapshot | null
} {
  let stored: WorkspaceSnapshot | null = null
  return {
    id: 'local-file',
    name: 'Mock Local File',
    description: 'In-memory file sync adapter for tests',
    isConfigured: () => true,
    async pull() {
      return { snapshot: stored ? structuredClone(stored) : null }
    },
    async push(snapshot) {
      stored = structuredClone(snapshot)
    },
    getStoredSnapshot: () => stored,
  }
}

describe('Trash permanent delete & emptyTrash multi-device sync (#68)', () => {
  beforeEach(() => {
    localStorage.clear()
    registerOutboxWriter((items) => db.syncOutbox.bulkPut(items))
  })

  it('converts permanentlyDeleted subtrees and emptyTrash items into lightweight purged tombstones and GCs media', async () => {
    const devA = createDeviceState('device-a')
    activateDevice(devA)

    const asset = await saveImageFile(
      new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }),
      { compress: false },
    )
    const doc = await createRem({
      parentId: null,
      type: 'document',
      content: 'Biology',
    })
    const cardBullet = await createRem({
      parentId: doc.id,
      type: 'bullet',
      content: `Mitochondria :: Powerhouse ![Diagram](media:${asset.id})`,
    })
    const doc2 = await createRem({
      parentId: null,
      type: 'document',
      content: 'Chemistry',
    })

    await softDeleteRem(doc.id)
    await permanentlyDeleteRemSubtree(doc.id)

    const purgedDoc = devA.rems.get(doc.id)
    const purgedBullet = devA.rems.get(cardBullet.id)
    expect(purgedDoc?.purgedAt).toEqual(expect.any(Number))
    expect(purgedDoc?.deletedAt).toEqual(expect.any(Number))
    expect(purgedDoc?.content).toBe('')
    expect(purgedBullet?.purgedAt).toEqual(expect.any(Number))
    expect(purgedBullet?.content).toBe('')

    const purgedCards = [...devA.cards.values()].filter(
      (c) => c.remId === cardBullet.id,
    )
    expect(purgedCards.length).toBeGreaterThan(0)
    for (const c of purgedCards) {
      expect(c.purgedAt).toEqual(expect.any(Number))
      expect(c.prompt).toBe('')
      expect(c.answer).toBe('')
    }

    // Media was GC'd locally
    expect(devA.mediaAssets.size).toBe(0)
    // Purged items do not appear in Trash and cannot be restored
    expect(getTopLevelTrashedRems([...devA.rems.values()])).toEqual([])
    expect(await restoreRemSubtree(doc.id)).toBe(false)

    // Outbox recorded upserts (not ignored deletes) for purged rows
    const { delta, isEmpty } = await readOutboxDelta()
    expect(isEmpty).toBe(false)
    expect(delta.rems.some((r) => r.id === doc.id && r.purgedAt != null)).toBe(true)
    expect(
      delta.cards.some((c) => c.remId === cardBullet.id && c.purgedAt != null),
    ).toBe(true)

    // emptyTrash purges remaining soft-deleted items cleanly
    await softDeleteRem(doc2.id)
    expect(getTopLevelTrashedRems([...devA.rems.values()]).map((e) => e.rem.id)).toEqual([
      doc2.id,
    ])
    await emptyTrash()
    expect(devA.rems.get(doc2.id)?.purgedAt).toEqual(expect.any(Number))
    expect(getTopLevelTrashedRems([...devA.rems.values()])).toEqual([])
  })

  it('propagates permanent deletion and Empty Trash across two devices via Local File Sync without zombie resurrection', async () => {
    const devA = createDeviceState('device-a')
    const devB = createDeviceState('device-b')
    const fileAdapter = createInMemoryFileAdapter()

    // Device A creates notes, cards, and media, then syncs
    activateDevice(devA)
    const asset1 = await saveImageFile(
      new Blob([new Uint8Array([10, 20, 30])], { type: 'image/png' }),
      { compress: false },
    )
    const assetKeep = await saveImageFile(
      new Blob([new Uint8Array([40, 50, 60])], { type: 'image/png' }),
      { compress: false },
    )
    const keepDoc = await createRem({
      parentId: null,
      type: 'document',
      content: 'Keep Note',
    })
    await createRem({
      parentId: keepDoc.id,
      type: 'bullet',
      content: `Keep :: Value ![KeepImg](media:${assetKeep.id})`,
    })
    const purgeDoc = await createRem({
      parentId: null,
      type: 'document',
      content: 'Delete Forever Note',
    })
    const purgeBullet = await createRem({
      parentId: purgeDoc.id,
      type: 'bullet',
      content: `Temp :: Answer ![TrashImg](media:${asset1.id})`,
    })
    const trashDoc = await createRem({
      parentId: null,
      type: 'document',
      content: 'Empty Trash Note',
    })

    await runSyncWithAdapter(fileAdapter)

    // Device B syncs and receives everything including both media assets
    activateDevice(devB)
    await runSyncWithAdapter(fileAdapter)
    expect(devB.rems.get(purgeDoc.id)?.deletedAt).toBeNull()
    expect(devB.rems.get(trashDoc.id)?.deletedAt).toBeNull()
    expect(devB.mediaAssets.has(asset1.id)).toBe(true)
    expect(devB.mediaAssets.has(assetKeep.id)).toBe(true)

    // Device A soft-deletes and permanently deletes purgeDoc, and empties trashDoc
    activateDevice(devA)
    await softDeleteRem(purgeDoc.id)
    await permanentlyDeleteRemSubtree(purgeDoc.id)
    await softDeleteRem(trashDoc.id)
    await emptyTrash()
    await runSyncWithAdapter(fileAdapter)

    // Synced JSON file must no longer hold orphaned asset1
    const syncedFile = fileAdapter.getStoredSnapshot()
    expect(syncedFile?.mediaAssets?.map((m) => m.id)).toEqual([assetKeep.id])

    // Device B syncs -> purgeDoc, purgeBullet, cards, trashDoc are purged, Trash is empty, asset1 is GC'd
    activateDevice(devB)
    const bRes = await runSyncWithAdapter(fileAdapter)
    expect(bRes.pulled).toBe(true)
    expect(devB.rems.get(purgeDoc.id)?.purgedAt).toEqual(expect.any(Number))
    expect(devB.rems.get(purgeBullet.id)?.purgedAt).toEqual(expect.any(Number))
    expect(devB.rems.get(trashDoc.id)?.purgedAt).toEqual(expect.any(Number))
    expect(getTopLevelTrashedRems([...devB.rems.values()])).toEqual([])
    expect(
      [...devB.cards.values()].filter((c) => c.deletedAt === null).length,
    ).toBe(1)
    expect(devB.mediaAssets.has(asset1.id)).toBe(false)
    expect(devB.mediaAssets.has(assetKeep.id)).toBe(true)

    // Subsequent syncs on both devices do NOT resurrect anything
    activateDevice(devA)
    const aRes2 = await runSyncWithAdapter(fileAdapter)
    expect(aRes2.pulled).toBe(false)
    expect(getTopLevelTrashedRems([...devA.rems.values()])).toEqual([])

    activateDevice(devB)
    const bRes2 = await runSyncWithAdapter(fileAdapter)
    expect(bRes2.pulled).toBe(false)
    expect(getTopLevelTrashedRems([...devB.rems.values()])).toEqual([])
  })

  it('propagates permanent delete and Empty Trash across two devices via incremental deltas (GitHub Sync model)', async () => {
    const devA = createDeviceState('device-a')
    const devB = createDeviceState('device-b')

    // Device A creates a document with a flashcard and image, syncs initial base to Device B
    activateDevice(devA)
    const img = await saveImageFile(
      new Blob([new Uint8Array([7, 8, 9])], { type: 'image/png' }),
      { compress: false },
    )
    const doc = await createRem({
      parentId: null,
      type: 'document',
      content: 'Anatomy',
    })
    const bullet = await createRem({
      parentId: doc.id,
      type: 'bullet',
      content: `Femur :: Thigh bone ![Bone](media:${img.id})`,
    })
    const initialOutbox = await readOutboxDelta()
    await clearOutboxEntries(initialOutbox.outboxEntries)

    activateDevice(devB)
    await applyRemoteChangesToDb({
      baseSnapshot: null,
      deltas: [initialOutbox.delta],
    })
    // Simulate Device B also having the image locally
    await db.mediaAssets.put(structuredClone(devA.mediaAssets.get(img.id)!))
    expect(devB.rems.get(doc.id)?.content).toBe('Anatomy')
    expect(devB.mediaAssets.has(img.id)).toBe(true)

    // Device A soft-deletes and empties trash, emitting an incremental delta
    activateDevice(devA)
    await softDeleteRem(doc.id)
    await emptyTrash()
    const purgeOutbox = await readOutboxDelta()
    expect(purgeOutbox.isEmpty).toBe(false)
    await clearOutboxEntries(purgeOutbox.outboxEntries)

    // Device B applies the delta -> records are purged, Trash is empty, and orphaned media is GC'd
    activateDevice(devB)
    const resB = await applyRemoteChangesToDb({
      baseSnapshot: null,
      deltas: [purgeOutbox.delta],
    })
    expect(resB.pulled).toBe(true)
    expect(devB.rems.get(doc.id)?.purgedAt).toEqual(expect.any(Number))
    expect(devB.rems.get(bullet.id)?.purgedAt).toEqual(expect.any(Number))
    expect(getTopLevelTrashedRems([...devB.rems.values()])).toEqual([])
    expect(
      [...devB.cards.values()].every((c) => c.purgedAt != null),
    ).toBe(true)
    expect(devB.mediaAssets.size).toBe(0)

    // Even if an out-of-order stale snapshot containing the old active doc is later merged, it does NOT resurrect
    const staleBaseSnapshot: WorkspaceSnapshot = {
      app: 'openCard',
      version: 1,
      updatedAt: 1,
      deviceId: 'device-stale',
      rems: [doc, bullet],
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
      mediaAssets: [
        {
          id: img.id,
          mimeType: 'image/png',
          dataBase64: 'BwgJ',
          size: 3,
          width: null,
          height: null,
          createdAt: 1,
        },
      ],
    }
    const staleRes = await applyRemoteChangesToDb({
      baseSnapshot: staleBaseSnapshot,
      deltas: [],
    })
    expect(staleRes.pulled).toBe(false)
    expect(devB.rems.get(doc.id)?.purgedAt).toEqual(expect.any(Number))
    expect(devB.mediaAssets.size).toBe(0)
  })

  it('converts legacy delete outbox entries into purged tombstones and preserves soft-delete -> restore', async () => {
    const devA = createDeviceState('device-a')
    const devB = createDeviceState('device-b')

    // 1) Legacy delete outbox entry fallback
    activateDevice(devA)
    await db.syncOutbox.put({
      id: 'rems:legacy-rem',
      entity: 'rems',
      recordId: 'legacy-rem',
      operation: 'delete',
      payloadJson: '',
      createdAt: 5000,
    })
    await db.syncOutbox.put({
      id: 'cards:legacy-card',
      entity: 'cards',
      recordId: 'legacy-card',
      operation: 'delete',
      payloadJson: '',
      createdAt: 5000,
    })
    const legacyOutbox = await readOutboxDelta()
    expect(legacyOutbox.isEmpty).toBe(false)
    expect(legacyOutbox.delta.rems[0]?.id).toBe('legacy-rem')
    expect(legacyOutbox.delta.rems[0]?.purgedAt).toBe(5000)
    expect(legacyOutbox.delta.cards[0]?.id).toBe('legacy-card')
    expect(legacyOutbox.delta.cards[0]?.purgedAt).toBe(5000)

    // 2) Soft-delete -> restore flow continues to resolve cleanly across devices via HLC
    activateDevice(devA)
    const doc = await createRem({
      parentId: null,
      type: 'document',
      content: 'Restorable',
    })
    const initialDelta = (await readOutboxDelta()).delta
    await clearOutboxEntries((await readOutboxDelta()).outboxEntries)

    activateDevice(devB)
    await applyRemoteChangesToDb({ baseSnapshot: null, deltas: [initialDelta] })

    // Device A soft-deletes and syncs to B
    activateDevice(devA)
    await softDeleteRem(doc.id)
    const deleteDelta = (await readOutboxDelta()).delta
    await clearOutboxEntries((await readOutboxDelta()).outboxEntries)

    activateDevice(devB)
    await applyRemoteChangesToDb({ baseSnapshot: null, deltas: [deleteDelta] })
    expect(devB.rems.get(doc.id)?.deletedAt).not.toBeNull()
    expect(getTopLevelTrashedRems([...devB.rems.values()]).map((t) => t.rem.id)).toEqual([
      doc.id,
    ])

    // Device A restores and syncs to B
    activateDevice(devA)
    const restored = await restoreRemSubtree(doc.id)
    expect(restored).toBe(true)
    const restoreDelta = (await readOutboxDelta()).delta
    await clearOutboxEntries((await readOutboxDelta()).outboxEntries)

    activateDevice(devB)
    await applyRemoteChangesToDb({ baseSnapshot: null, deltas: [restoreDelta] })
    expect(devB.rems.get(doc.id)?.deletedAt).toBeNull()
    expect(devB.rems.get(doc.id)?.purgedAt).toBeUndefined()
    expect(getTopLevelTrashedRems([...devB.rems.values()])).toEqual([])
  })

  it('never resurrects a purged card when syncCardsForRem runs after edits', async () => {
    const devA = createDeviceState('device-a')
    activateDevice(devA)

    const doc = await createRem({
      parentId: null,
      type: 'document',
      content: 'Deck',
    })
    const bullet = await createRem({
      parentId: doc.id,
      type: 'bullet',
      content: 'Question :: Answer',
    })
    const initialCards = [...devA.cards.values()]
    expect(initialCards).toHaveLength(1)
    const origCardId = initialCards[0]!.id

    // Simulate the card being purged directly (e.g., via Empty Trash after editing delimiter out and back)
    const now = Date.now()
    const hlc = nextHlc()
    await db.cards.put({
      ...initialCards[0]!,
      prompt: '',
      answer: '',
      deletedAt: now,
      purgedAt: now,
      updatedHlc: hlc,
    })

    const { syncCardsForRem } = await import('@/db/cardRepository')
    await syncCardsForRem(bullet.id)

    // Purged card remains purged; any regenerated card gets a new ID instead of reviving the purged row
    expect(devA.cards.get(origCardId)?.purgedAt).toBe(now)
    const activeCards = [...devA.cards.values()].filter(
      (c) => c.remId === bullet.id && c.deletedAt === null,
    )
    expect(activeCards).toHaveLength(1)
    expect(activeCards[0]!.id).not.toBe(origCardId)
  })
})
