import Dexie from 'dexie'
import type { SyncOutboxEntity, SyncOutboxItem } from '@/types/domain'

export type TrackedOutboxEntity =
  | 'rems'
  | 'cards'
  | 'review_logs'
  | 'exam_plans'
  | 'pomo_logs'

type OutboxWriter = (items: SyncOutboxItem[]) => Promise<unknown>

let suppressDepth = 0
let outboxWriter: OutboxWriter | null = null
const pendingQueue = new Map<string, SyncOutboxItem>()
let flushPromise: Promise<void> | null = null
let flushScheduled = false

export function registerOutboxWriter(writer: OutboxWriter): void {
  outboxWriter = writer
}

export function isOutboxSuppressed(): boolean {
  return suppressDepth > 0
}

export async function withOutboxSuppressed<T>(fn: () => Promise<T>): Promise<T> {
  suppressDepth += 1
  try {
    return await fn()
  } finally {
    suppressDepth = Math.max(0, suppressDepth - 1)
  }
}

export function enqueueOutboxChange(
  entity: SyncOutboxEntity,
  recordId: string,
  operation: 'upsert' | 'delete',
): void {
  if (suppressDepth > 0 || !recordId) return
  const id = `${entity}:${recordId}`
  pendingQueue.set(id, {
    id,
    entity,
    recordId,
    operation,
    payloadJson: '',
    createdAt: Date.now(),
  })

  if (!flushScheduled) {
    flushScheduled = true
    queueMicrotask(() => {
      flushScheduled = false
      void flushPendingOutboxWrites().catch(() => undefined)
    })
  }
}

export function flushPendingOutboxWrites(): Promise<void> {
  if (!outboxWriter || pendingQueue.size === 0) {
    return flushPromise ?? Promise.resolve()
  }

  const batch = [...pendingQueue.values()]
  pendingQueue.clear()

  const runWrite = async () => {
    if (!outboxWriter || batch.length === 0) return
    await Dexie.ignoreTransaction(() => outboxWriter!(batch))
  }

  const next = (flushPromise ?? Promise.resolve()).then(runWrite, runWrite)
  flushPromise = next.finally(() => {
    if (flushPromise === next) {
      flushPromise = null
    }
  })
  return flushPromise
}
