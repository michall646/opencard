import type { WorkspaceSnapshot } from '@/lib/sync/types'

export interface HlcRecord {
  id: string
  updatedHlc: string
  deletedAt: number | null
}

/**
 * Lexicographical comparison for zero-padded base36 HLC strings.
 */
export function compareHlc(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

/**
 * Last-Write-Wins merge by HLC timestamp.
 * On exact ties, tombstones (deletedAt !== null) win safely.
 */
export function shouldAcceptRemoteRecord<T extends HlcRecord>(
  local: T | undefined,
  remote: T,
): boolean {
  if (!local) return true
  const cmp = compareHlc(remote.updatedHlc, local.updatedHlc)
  if (cmp > 0) return true
  if (cmp < 0) return false
  return remote.deletedAt !== null && local.deletedAt === null
}

export function mergeHlcLists<T extends HlcRecord>(
  localList: T[],
  remoteList: T[],
): T[] {
  const map = new Map<string, T>()
  for (const item of localList) {
    map.set(item.id, item)
  }
  for (const remote of remoteList) {
    const local = map.get(remote.id)
    if (shouldAcceptRemoteRecord(local, remote)) {
      map.set(remote.id, remote)
    }
  }
  return [...map.values()]
}

export function unionById<T extends { id: string }>(
  localList: T[],
  remoteList: T[],
): T[] {
  const map = new Map<string, T>()
  for (const item of localList) {
    map.set(item.id, item)
  }
  for (const item of remoteList) {
    if (!map.has(item.id)) {
      map.set(item.id, item)
    }
  }
  return [...map.values()]
}

export function mergeSnapshots(
  local: WorkspaceSnapshot,
  remote: WorkspaceSnapshot,
): WorkspaceSnapshot {
  return {
    app: 'openCard',
    version: 1,
    updatedAt: Math.max(local.updatedAt, remote.updatedAt, Date.now()),
    deviceId: local.deviceId,
    rems: mergeHlcLists(local.rems, remote.rems),
    cards: mergeHlcLists(local.cards, remote.cards),
    reviewLogs: unionById(local.reviewLogs, remote.reviewLogs),
    examPlans: unionById(local.examPlans, remote.examPlans),
    pomoLogs: unionById(local.pomoLogs, remote.pomoLogs),
  }
}

export function snapshotSignature(snapshot: WorkspaceSnapshot): string {
  return JSON.stringify({
    rems: [...snapshot.rems].sort((a, b) => a.id.localeCompare(b.id)),
    cards: [...snapshot.cards].sort((a, b) => a.id.localeCompare(b.id)),
    reviewLogs: snapshot.reviewLogs.length,
    examPlans: [...snapshot.examPlans].sort((a, b) => a.id.localeCompare(b.id)),
    pomoLogs: snapshot.pomoLogs.length,
  })
}
