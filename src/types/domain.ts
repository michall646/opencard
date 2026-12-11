export type RemType = 'folder' | 'document' | 'bullet' | 'portal'

export type CardType =
  | 'basic'
  | 'multiline'
  | 'list'
  | 'ordered_list'
  | 'cloze'
  | 'image_occlusion'
  | 'table'

export type TableColumnType =
  | 'text'
  | 'select'
  | 'multi_select'
  | 'checkbox'
  | 'number'
  | 'link'

export type TableColumnAlign = 'left' | 'center' | 'right'

export type TableCardPattern = 'key_to_cell' | 'cell_cloze'

export type TableDensity = 'compact' | 'comfortable'

export interface TableColumn {
  id: string
  title: string
  type: TableColumnType
  align: TableColumnAlign
  width: number
  color?: HighlightColor | null
  hidden?: boolean
  srEnabled: boolean
  srDirection: CardDirection
  srPattern: TableCardPattern
  options?: string[]
}

export interface TableCell {
  value: string
  color?: HighlightColor | null
  excludeCard?: boolean
}

export interface TableRow {
  id: string
  label: string
  cells: Record<string, TableCell>
  color?: HighlightColor | null
  hidden?: boolean
  excludeCards?: boolean
}

export interface RemTableData {
  title: string
  rowHeaderLabel: string
  rowHeaderWidth: number
  columns: TableColumn[]
  rows: TableRow[]
  showHeaderRow: boolean
  highlightRowHeaders: boolean
  density: TableDensity
  /** @deprecated Migrated into TableRow.label by normalizeTableData */
  keyColumnId?: string
  /** @deprecated Migrated into highlightRowHeaders by normalizeTableData */
  highlightKeyColumn?: boolean
}

export interface CardTablePreviewCell {
  columnId: string
  columnHeader: string
  value: string
  isTarget: boolean
  isKey: boolean
}

export interface CardTableMeta {
  tableTitle: string
  rowId: string
  columnId: string
  keyColumnId: string
  rowHeader: string
  columnHeader: string
  keyColumnHeader: string
  pattern: TableCardPattern
  rowPreview: CardTablePreviewCell[]
  columnDistractors: string[]
}

export interface StructuredCardItem {
  remId: string
  text: string
  depth: number
}

export type ImageOcclusionMode = 'hide_all_guess_one' | 'hide_one_guess_one'

export interface OcclusionMask {
  id: string
  groupIndex: number
  x: number
  y: number
  width: number
  height: number
  label?: string
}

export interface ImageOcclusionData {
  imageSrc: string
  imageAlt?: string
  mode: ImageOcclusionMode
  masks: OcclusionMask[]
}

export interface CardOcclusionMeta {
  imageSrc: string
  mode: ImageOcclusionMode
  masks: OcclusionMask[]
  targetGroupIndex: number
}

export type CardDirection = 'forward' | 'reverse' | 'bidirectional'

export type FsrsCardState = 'new' | 'learning' | 'review' | 'relearning'

export type ExamQuestionMode = 'recall' | 'type_in' | 'multiple_choice'

export type ExamIntensity = 'standard' | 'intensive' | 'cram'

export type HighlightColor =
  | 'yellow'
  | 'red'
  | 'green'
  | 'blue'
  | 'purple'
  | 'orange'

export type RemColor =
  | 'slate'
  | 'red'
  | 'orange'
  | 'amber'
  | 'emerald'
  | 'teal'
  | 'sky'
  | 'blue'
  | 'indigo'
  | 'purple'
  | 'pink'
  | 'rose'

export interface ExamPlan {
  id: string
  title: string
  examDate: number
  scopeRemIds: string[]
  intensity: ExamIntensity
  isActive: boolean
  createdAt: number
}

export interface Rem {
  id: string
  parentId: string | null
  /** Fractional index string for conflict-free sibling ordering */
  orderKey: string
  type: RemType
  /** Plain text or serialized inline rich-text representation */
  content: string
  /** Optional target Rem ID when type === 'portal' */
  portalTargetId: string | null
  isPinned: boolean
  collapsed: boolean
  tags: string[]
  icon?: string | null
  iconColor?: RemColor | null
  highlightColor?: HighlightColor | null
  deckDisabled?: boolean
  occlusion?: ImageOcclusionData | null
  table?: RemTableData | null
  createdAt: number
  updatedHlc: string
  deletedAt: number | null
  purgedAt?: number | null
}

export interface RemReference {
  id: string
  sourceRemId: string
  targetRemId: string
  createdAt: number
}

export interface Card {
  id: string
  remId: string
  cardType: CardType
  direction: CardDirection
  clozeIndex: number | null
  prompt: string
  answer: string
  stableKey?: string | null
  items?: StructuredCardItem[] | null
  occlusion?: CardOcclusionMeta | null
  tableMeta?: CardTableMeta | null
  fsrsState: FsrsCardState
  stability: number
  difficulty: number
  elapsedDays: number
  scheduledDays: number
  reps: number
  lapses: number
  learningSteps?: number
  dueAt: number
  lastReviewedAt: number | null
  suspended: boolean
  updatedHlc: string
  deletedAt: number | null
  purgedAt?: number | null
}

export interface ReviewLog {
  id: string
  cardId: string
  rating: 1 | 2 | 3 | 4
  elapsedMs: number
  reviewedAt: number
  stateBefore: FsrsCardState
  stateAfter: FsrsCardState
}

export interface Exam {
  id: string
  title: string
  scopeRemIds: string[]
  questionLimit: number
  timeLimitSec: number | null
  score: number | null
  startedAt: number
  completedAt: number | null
}

export interface ExamItem {
  id: string
  examId: string
  cardId: string
  mode: ExamQuestionMode
  prompt: string
  expectedAnswer: string
  choices: string[] | null
  userAnswer: string | null
  isCorrect: boolean | null
  flagged: boolean
  timeMs: number
}

export interface PomodoroLog {
  id: string
  targetRemId: string | null
  durationSec: number
  cardsReviewed: number
  completedAt: number
}

export type SyncOutboxEntity =
  | 'rems'
  | 'rem_refs'
  | 'cards'
  | 'review_logs'
  | 'exams'
  | 'exam_plans'
  | 'pomo_logs'
  | 'custom_themes'
  | 'css_snippets'

export interface SyncOutboxItem {
  id: string
  entity: SyncOutboxEntity
  recordId: string
  operation: 'upsert' | 'delete'
  payloadJson: string
  createdAt: number
}

export interface MediaAsset {
  id: string
  mimeType: string
  blob: Blob
  size: number
  width: number | null
  height: number | null
  createdAt: number
}

export interface SerializedMediaAsset {
  id: string
  mimeType: string
  dataBase64: string
  size: number
  width: number | null
  height: number | null
  createdAt: number
}
