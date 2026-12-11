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
  softDeleteRem,
  updateRemOcclusion,
} from '@/db/remRepository'
import { createLocalFileSyncAdapter, linkExistingSyncFile, unlinkSyncFile } from '@/lib/sync/adapters/localFileAdapter'
import {
  applyRemoteChangesToDb,
  exportLocalSnapshot,
  mergeIncomingSnapshotJson,
  runSyncWithAdapter,
  writeMergedSnapshotToDb,
} from '@/lib/sync/syncEngine'
import type { WorkspaceDelta, WorkspaceSnapshot } from '@/lib/sync/types'
import { nextHlc } from '@/lib/tree'

function activateDevice(device: DeviceDbState) {
  activeRef.current = device
  localStorage.setItem('opencard-device-id', device.deviceId)
}

describe('syncEngine (#69, #71, #72)', () => {
  beforeEach(() => {
    localStorage.clear()
    unlinkSyncFile()
    registerOutboxWriter((items) => db.syncOutbox.bulkPut(items))
  })

  it('exports referenced inline and image occlusion media when includeMedia is true and restores them on merge (#69)', async () => {
    const devA = createDeviceState('dev-a')
    const devB = createDeviceState('dev-b')

    activateDevice(devA)
    const inlineImg = await saveImageFile(
      new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
      { compress: false },
    )
    const occlusionImg = await saveImageFile(
      new Blob([new Uint8Array([4, 5, 6])], { type: 'image/png' }),
      { compress: false },
    )

    const doc = await createRem({
      parentId: null,
      type: 'document',
      content: 'Anatomy',
    })
    await createRem({
      parentId: doc.id,
      type: 'bullet',
      content: `Heart :: Pump ![Heart](media:${inlineImg.id})`,
    })
    const occBullet = await createRem({
      parentId: doc.id,
      type: 'bullet',
      content: 'Skull Diagram',
    })
    await updateRemOcclusion(occBullet.id, {
      imageSrc: `media:${occlusionImg.id}`,
      mode: 'hide_all_guess_one',
      masks: [
        { id: 'm1', groupIndex: 0, x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
      ],
    })

    const exported = await exportLocalSnapshot({ includeMedia: true })
    expect(exported.mediaAssets?.map((m) => m.id).sort()).toEqual(
      [inlineImg.id, occlusionImg.id].sort(),
    )

    // Merge onto Device B -> both inline and occlusion media assets are restored
    activateDevice(devB)
    await mergeIncomingSnapshotJson(JSON.stringify(exported))
    expect(devB.mediaAssets.has(inlineImg.id)).toBe(true)
    expect(devB.mediaAssets.has(occlusionImg.id)).toBe(true)
    expect(devB.rems.size).toBe(3)
  })

  it('rebuilds db.remRefs on applyRemoteChangesToDb and writeMergedSnapshotToDb and removes stale refs on soft-delete (#71)', async () => {
    const devA = createDeviceState('dev-a')
    const devB = createDeviceState('dev-b')

    activateDevice(devA)
    const docMito = await createRem({
      parentId: null,
      type: 'document',
      content: 'Mitochondria',
    })
    const docCell = await createRem({
      parentId: null,
      type: 'document',
      content: 'Cell Biology',
    })
    const linkBullet = await createRem({
      parentId: docCell.id,
      type: 'bullet',
      content: 'ATP comes from [[Mitochondria]]',
    })

    // 1) writeMergedSnapshotToDb populates remRefs on Device B
    const snapA = await exportLocalSnapshot()
    activateDevice(devB)
    await writeMergedSnapshotToDb(snapA)

    expect([...devB.remRefs.values()]).toEqual([
      expect.objectContaining({
        sourceRemId: linkBullet.id,
        targetRemId: docMito.id,
      }),
    ])

    // 2) applyRemoteChangesToDb with delta adding a second doc & link updates remRefs
    const devC = createDeviceState('dev-c')
    activateDevice(devC)
    const docChloro: Rem = {
      id: 'doc-chloro',
      parentId: null,
      orderKey: 'a2',
      type: 'document',
      content: 'Chloroplast',
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt: 10,
      updatedHlc: nextHlc(),
      deletedAt: null,
    }
    const bulletChloroLink: Rem = {
      id: 'b-chloro-link',
      parentId: docCell.id,
      orderKey: 'a3',
      type: 'bullet',
      content: 'Plants use [[Chloroplast]] and [[Mitochondria]]',
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt: 11,
      updatedHlc: nextHlc(),
      deletedAt: null,
    }
    const delta1: WorkspaceDelta = {
      app: 'openCard',
      kind: 'delta',
      version: 1,
      id: 'delta-1',
      createdAt: Date.now(),
      deviceId: 'dev-c',
      rems: [docChloro, bulletChloroLink],
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
    }

    activateDevice(devB)
    await applyRemoteChangesToDb({ baseSnapshot: null, deltas: [delta1] })
    const pairsAfterDelta1 = [...devB.remRefs.values()]
      .map((r) => `${r.sourceRemId}->${r.targetRemId}`)
      .sort()
    expect(pairsAfterDelta1).toEqual(
      [
        `${bulletChloroLink.id}->${docMito.id}`,
        `${bulletChloroLink.id}->${docChloro.id}`,
        `${linkBullet.id}->${docMito.id}`,
      ].sort(),
    )

    // 3) Soft-deleting Mitochondria on Device A and pulling into Device B removes all refs pointing to it
    activateDevice(devA)
    await softDeleteRem(docMito.id)
    const deletedMito = devA.rems.get(docMito.id)!
    const softDeleteDelta: WorkspaceDelta = {
      app: 'openCard',
      kind: 'delta',
      version: 1,
      id: 'delta-2',
      createdAt: Date.now(),
      deviceId: 'dev-a',
      rems: [deletedMito],
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
    }

    activateDevice(devB)
    await applyRemoteChangesToDb({ baseSnapshot: null, deltas: [softDeleteDelta] })
    const pairsAfterDelete = [...devB.remRefs.values()].map(
      (r) => `${r.sourceRemId}->${r.targetRemId}`,
    )
    expect(pairsAfterDelete).toEqual([`${bulletChloroLink.id}->${docChloro.id}`])

    // 4) applyRemoteChangesToDb via baseSnapshot also rebuilds remRefs
    const devFresh = createDeviceState('dev-fresh')
    activateDevice(devFresh)
    const baseSnap: WorkspaceSnapshot = {
      ...snapA,
      rems: [docCell, linkBullet, { ...docMito, deletedAt: null, updatedHlc: nextHlc() }],
    }
    await applyRemoteChangesToDb({ baseSnapshot: baseSnap, deltas: [] })
    expect([...devFresh.remRefs.values()]).toEqual([
      expect.objectContaining({
        sourceRemId: linkBullet.id,
        targetRemId: docMito.id,
      }),
    ])
  })

  it('rejects malformed or non-openCard local-file sync JSON without mutating IndexedDB (#72)', async () => {
    const devA = createDeviceState('dev-a')
    activateDevice(devA)
    const existingDoc = await createRem({
      parentId: null,
      type: 'document',
      content: 'Existing Note',
    })

    const win = window as unknown as {
      showOpenFilePicker?: unknown
    }
    win.showOpenFilePicker = vi.fn().mockResolvedValue([
      {
        getFile: async () => ({
          text: async () => JSON.stringify({ notOpenCard: true }),
        }),
        createWritable: async () => ({
          write: async () => undefined,
          close: async () => undefined,
        }),
      },
    ])

    await linkExistingSyncFile()
    const adapter = createLocalFileSyncAdapter()
    await expect(runSyncWithAdapter(adapter)).rejects.toThrow(
      /Invalid openCard sync file/i,
    )

    // Existing IndexedDB state remains completely intact
    expect(devA.rems.size).toBe(1)
    expect(devA.rems.get(existingDoc.id)?.content).toBe('Existing Note')
  })
})
