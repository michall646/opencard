import { db } from '@/db/database'
import { mergeSnapshots, snapshotSignature } from '@/lib/sync/syncMerge'
import type { SyncAdapter, SyncResult, WorkspaceSnapshot } from '@/lib/sync/types'
import { newId } from '@/lib/tree'

const DEVICE_ID_KEY = 'opencard-device-id'

export function getDeviceId(): string {
  let id = localStorage.getItem(DEVICE_ID_KEY)
  if (!id) {
    id = newId()
    localStorage.setItem(DEVICE_ID_KEY, id)
  }
  return id
}

export async function exportLocalSnapshot(): Promise<WorkspaceSnapshot> {
  const [rems, cards, reviewLogs, examPlans, pomoLogs] = await Promise.all([
    db.rems.toArray(),
    db.cards.toArray(),
    db.reviewLogs.toArray(),
    db.examPlans.toArray(),
    db.pomoLogs.toArray(),
  ])

  return {
    app: 'openCard',
    version: 1,
    updatedAt: Date.now(),
    deviceId: getDeviceId(),
    rems,
    cards,
    reviewLogs,
    examPlans,
    pomoLogs,
  }
}

export async function writeMergedSnapshotToDb(
  snapshot: WorkspaceSnapshot,
): Promise<void> {
  await db.transaction(
    'rw',
    [db.rems, db.cards, db.reviewLogs, db.examPlans, db.pomoLogs],
    async () => {
      if (snapshot.rems.length > 0) await db.rems.bulkPut(snapshot.rems)
      if (snapshot.cards.length > 0) await db.cards.bulkPut(snapshot.cards)
      if (snapshot.reviewLogs.length > 0) {
        await db.reviewLogs.bulkPut(snapshot.reviewLogs)
      }
      if (snapshot.examPlans.length > 0) {
        await db.examPlans.bulkPut(snapshot.examPlans)
      }
      if (snapshot.pomoLogs.length > 0) {
        await db.pomoLogs.bulkPut(snapshot.pomoLogs)
      }
    },
  )
}

export async function runSyncWithAdapter(
  adapter: SyncAdapter,
): Promise<SyncResult> {
  if (!adapter.isConfigured()) {
    throw new Error(`${adapter.name} is not configured yet.`)
  }

  const attemptSync = async (): Promise<SyncResult> => {
    const local = await exportLocalSnapshot()
    const { snapshot: remote, revision } = await adapter.pull()

    const merged = remote ? mergeSnapshots(local, remote) : local
    const localSig = snapshotSignature(local)
    const mergedSig = snapshotSignature(merged)
    const remoteSig = remote ? snapshotSignature(remote) : ''

    const pulled = Boolean(remote && localSig !== mergedSig)
    if (pulled) {
      await writeMergedSnapshotToDb(merged)
    }

    const needsPush = !remote || remoteSig !== mergedSig
    if (needsPush) {
      await adapter.push(merged, revision)
    }

    return {
      pulled,
      pushed: needsPush,
      mergedCounts: {
        rems: merged.rems.filter((r) => r.deletedAt === null).length,
        cards: merged.cards.filter((c) => c.deletedAt === null).length,
        reviewLogs: merged.reviewLogs.length,
        examPlans: merged.examPlans.length,
        pomoLogs: merged.pomoLogs.length,
      },
      syncedAt: Date.now(),
    }
  }

  try {
    return await attemptSync()
  } catch (err) {
    // Retry once on optimistic concurrency conflict (e.g. GitHub 409 SHA mismatch)
    if (err instanceof Error && err.message.includes('CONFLICT')) {
      return attemptSync()
    }
    throw err
  }
}

export async function mergeIncomingSnapshotJson(
  rawJson: string,
): Promise<SyncResult> {
  const parsed = JSON.parse(rawJson) as Partial<WorkspaceSnapshot>
  if (parsed.app !== 'openCard' || !Array.isArray(parsed.rems)) {
    throw new Error('Invalid openCard sync file.')
  }

  const remote: WorkspaceSnapshot = {
    app: 'openCard',
    version: 1,
    updatedAt: parsed.updatedAt ?? Date.now(),
    deviceId: parsed.deviceId ?? 'external',
    rems: parsed.rems ?? [],
    cards: Array.isArray(parsed.cards) ? parsed.cards : [],
    reviewLogs: Array.isArray(parsed.reviewLogs) ? parsed.reviewLogs : [],
    examPlans: Array.isArray(parsed.examPlans) ? parsed.examPlans : [],
    pomoLogs: Array.isArray(parsed.pomoLogs) ? parsed.pomoLogs : [],
  }

  const local = await exportLocalSnapshot()
  const merged = mergeSnapshots(local, remote)
  await writeMergedSnapshotToDb(merged)

  return {
    pulled: true,
    pushed: false,
    mergedCounts: {
      rems: merged.rems.filter((r) => r.deletedAt === null).length,
      cards: merged.cards.filter((c) => c.deletedAt === null).length,
      reviewLogs: merged.reviewLogs.length,
      examPlans: merged.examPlans.length,
      pomoLogs: merged.pomoLogs.length,
    },
    syncedAt: Date.now(),
  }
}
