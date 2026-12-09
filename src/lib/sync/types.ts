import type { CssSnippetRecord, CustomThemeRecord } from '@/lib/theme/types'
import type {
  Card,
  ExamPlan,
  PomodoroLog,
  Rem,
  ReviewLog,
  SerializedMediaAsset,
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
  mediaAssets?: SerializedMediaAsset[]
  customThemes?: CustomThemeRecord[]
  cssSnippets?: CssSnippetRecord[]
}

export interface WorkspaceDelta {
  app: 'openCard'
  kind: 'delta'
  version: 1
  id: string
  createdAt: number
  deviceId: string
  rems: Rem[]
  cards: Card[]
  reviewLogs: ReviewLog[]
  examPlans: ExamPlan[]
  pomoLogs: PomodoroLog[]
  deletedExamPlanIds?: string[]
  deletedReviewLogIds?: string[]
  deletedPomoLogIds?: string[]
  customThemes?: CustomThemeRecord[]
  cssSnippets?: CssSnippetRecord[]
}

export interface OutboxEntryRef {
  id: string
  createdAt: number
}

export interface IncrementalSyncContext {
  deviceId: string
  exportFullSnapshot: () => Promise<WorkspaceSnapshot>
  readOutboxDelta: () => Promise<{
    delta: WorkspaceDelta
    outboxEntries: OutboxEntryRef[]
    isEmpty: boolean
  }>
  applyRemoteChanges: (params: {
    baseSnapshot: WorkspaceSnapshot | null
    deltas: WorkspaceDelta[]
  }) => Promise<{ pulled: boolean; localSnapshot: WorkspaceSnapshot }>
  clearOutboxEntries: (entries: OutboxEntryRef[]) => Promise<void>
  clearAllOutbox: () => Promise<void>
  getReferencedMediaIds?: () => Promise<string[]>
  getLocalMediaIds?: () => Promise<string[]>
  loadMediaAssetsByIds?: (ids: string[]) => Promise<SerializedMediaAsset[]>
  saveMediaAssets?: (assets: SerializedMediaAsset[]) => Promise<void>
}

export type SyncStatusKind =
  | 'local'
  | 'unlinked'
  | 'syncing'
  | 'error'
  | 'offline'
  | 'pending'
  | 'synced'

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
  syncedHash: string
}

export interface SyncAdapter {
  readonly id: string
  readonly name: string
  readonly description: string
  isConfigured(): boolean
  pull(): Promise<{ snapshot: WorkspaceSnapshot | null; revision?: string }>
  push(snapshot: WorkspaceSnapshot, expectedRevision?: string): Promise<void>
  runIncrementalSync?: (ctx: IncrementalSyncContext) => Promise<SyncResult>
}
