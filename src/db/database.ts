import Dexie, { type EntityTable } from 'dexie'
import type {
  Card,
  Exam,
  ExamItem,
  ExamPlan,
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
  }
}

export const db = new OpenCardDatabase()
