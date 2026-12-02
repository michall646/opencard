import type {
  Card,
  ExamPlan,
  PomodoroLog,
  Rem,
  ReviewLog,
} from '@/types/domain'

export interface WorkspaceSnapshot {
  app: 'openCard'
  version: 1
  updatedAt: number
  deviceId: string
  rems: Rem[]
  cards: Card[]
  reviewLogs: ReviewLog[]
  examPlans: ExamPlan[]
  pomoLogs: PomodoroLog[]
}

export interface SyncResult {
  pulled: boolean
  pushed: boolean
  mergedCounts: {
    rems: number
    cards: number
    reviewLogs: number
    examPlans: number
    pomoLogs: number
  }
  syncedAt: number
}

export interface SyncAdapter {
  readonly id: string
  readonly name: string
  readonly description: string
  isConfigured(): boolean
  pull(): Promise<{ snapshot: WorkspaceSnapshot | null; revision?: string }>
  push(snapshot: WorkspaceSnapshot, expectedRevision?: string): Promise<void>
}
