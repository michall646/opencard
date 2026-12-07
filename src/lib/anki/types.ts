import type { FsrsCardState } from '@/types/domain'

export type AnkiCardKind = 'basic' | 'reversed' | 'cloze'

export interface AnkiSchedulingInfo {
  cardOrd: number
  fsrsState: FsrsCardState
  dueAt: number
  stability: number
  difficulty: number
  elapsedDays: number
  scheduledDays: number
  reps: number
  lapses: number
  suspended: boolean
}

export interface ParsedAnkiNote {
  deckPath: string[]
  kind: AnkiCardKind
  front: string
  back: string
  extra?: string
  tags: string[]
  sourceModelName?: string
  mediaFilenames: string[]
  schedules: AnkiSchedulingInfo[]
}

export interface AnkiSkippedItem {
  reason: string
  detail?: string
}

export interface ParsedAnkiImport {
  sourceKind: 'apkg' | 'csv' | 'tsv'
  sourceFilename: string
  notes: ParsedAnkiNote[]
  decks: string[]
  skipped: AnkiSkippedItem[]
  mediaFiles: Map<string, Uint8Array>
  hasSchedulingData: boolean
}

export interface AnkiImportOptions {
  preserveScheduling?: boolean
}

export interface AnkiImportSummary {
  foldersCreated: number
  documentsCreated: number
  notesImported: number
  cardsCreated: number
  mediaImported: number
  skippedCount: number
  firstDocId: string | null
}

export type AnkiExportFormat = 'tsv' | 'csv'

export interface AnkiExportResult {
  content: string
  cardCount: number
  skippedCount: number
}
