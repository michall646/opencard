import Dexie, { type EntityTable } from 'dexie'
import { safeLocalStorageRemove } from '@/lib/storageHealth'
import {
  enqueueOutboxChange,
  registerOutboxWriter,
  type TrackedOutboxEntity,
} from '@/lib/sync/outbox'
import type {
  Card,
  Exam,
  ExamItem,
  ExamPlan,
  MediaAsset,
  PomodoroLog,
  Rem,
  RemReference,
  ReviewLog,
  SyncOutboxItem,
} from '@/types/domain'

class OpenCardDatabase extends Dexie {
  rems!: EntityTable<Rem, 'id'>
  remRefs!: EntityTable<RemReference, 'id'>
  cards!: EntityTable<Card, 'id'>
  reviewLogs!: EntityTable<ReviewLog, 'id'>
  exams!: EntityTable<Exam, 'id'>
  examItems!: EntityTable<ExamItem, 'id'>
  examPlans!: EntityTable<ExamPlan, 'id'>
  pomoLogs!: EntityTable<PomodoroLog, 'id'>
  syncOutbox!: EntityTable<SyncOutboxItem, 'id'>
  mediaAssets!: EntityTable<MediaAsset, 'id'>

  constructor() {
    super('opencard-db')

    this.version(1).stores({
      rems: 'id, parentId, [parentId+orderKey], type, isPinned, deletedAt, updatedHlc',
      remRefs: 'id, sourceRemId, targetRemId, [sourceRemId+targetRemId]',
      cards: 'id, remId, dueAt, fsrsState, suspended, deletedAt',
      reviewLogs: 'id, cardId, reviewedAt',
      exams: 'id, startedAt, completedAt',
      examItems: 'id, examId, cardId',
      pomoLogs: 'id, targetRemId, completedAt',
      syncOutbox: 'id, entity, recordId, createdAt',
    })

    this.version(2).stores({
      examPlans: 'id, examDate, isActive, createdAt',
    })

    this.version(3).stores({
      mediaAssets: 'id, createdAt',
    })

    registerOutboxWriter((items) => this.syncOutbox.bulkPut(items))

    const trackedTables: Array<[EntityTable<{ id: string }, 'id'>, TrackedOutboxEntity]> = [
      [this.rems, 'rems'],
      [this.cards, 'cards'],
      [this.reviewLogs, 'review_logs'],
      [this.examPlans, 'exam_plans'],
      [this.pomoLogs, 'pomo_logs'],
    ]

    for (const [table, entity] of trackedTables) {
      table.hook('creating', (primKey, obj) => {
        const recordId = String(primKey ?? obj?.id ?? '')
        if (recordId) enqueueOutboxChange(entity, recordId, 'upsert')
      })
      table.hook('updating', (_mods, primKey) => {
        const recordId = String(primKey ?? '')
        if (recordId) enqueueOutboxChange(entity, recordId, 'upsert')
      })
      table.hook('deleting', (primKey) => {
        const recordId = String(primKey ?? '')
        if (recordId) enqueueOutboxChange(entity, recordId, 'delete')
      })
    }
  }
}

export const db = new OpenCardDatabase()

export async function ensureDatabaseOpen(): Promise<void> {
  if (typeof db.isOpen === 'function' && db.isOpen()) {
    return
  }
  if (typeof indexedDB === 'undefined') {
    const err = new Error(
      'IndexedDB is not available in this browser environment.',
    )
    err.name = 'SecurityError'
    throw err
  }
  if (typeof db.open === 'function') {
    await db.open()
  }
}

export async function resetLocalDatabase(): Promise<void> {
  if (typeof db.close === 'function') {
    db.close()
  }
  if (typeof db.delete === 'function') {
    await db.delete()
  }
  if (typeof db.open === 'function') {
    await db.open()
  }
  safeLocalStorageRemove('opencard-github-delta-state-v1')
  safeLocalStorageRemove('opencard-last-synced-hash')
}
