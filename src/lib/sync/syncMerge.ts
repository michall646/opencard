import { collectReferencedMediaIds } from '@/lib/media'
import type { WorkspaceDelta, WorkspaceSnapshot } from '@/lib/sync/types'
import type { Card, Rem } from '@/types/domain'

export interface HlcRecord {
  id: string
  updatedHlc: string
  deletedAt: number | null
  purgedAt?: number | null
}

export function isRecordPurged(record: { purgedAt?: number | null }): boolean {
  return record.purgedAt != null
}

export function buildPurgedRemTombstone(
  rem: Rem,
  now: number,
  hlc: string,
): Rem {
  return {
    id: rem.id,
    parentId: null,
    orderKey: '',
    type: rem.type,
    content: '',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: rem.createdAt,
    updatedHlc: hlc,
    deletedAt: rem.deletedAt ?? now,
    purgedAt: now,
  }
}

export function buildPurgedCardTombstone(
  card: Card,
  now: number,
  hlc: string,
): Card {
  return {
    id: card.id,
    remId: card.remId,
    cardType: card.cardType,
    direction: card.direction,
    clozeIndex: null,
    prompt: '',
    answer: '',
    fsrsState: 'new',
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    dueAt: 0,
    lastReviewedAt: null,
    suspended: false,
    updatedHlc: hlc,
    deletedAt: card.deletedAt ?? now,
    purgedAt: now,
  }
}

function getTombstoneRank(record: HlcRecord): number {
  if (record.purgedAt != null) return 2
  if (record.deletedAt !== null) return 1
  return 0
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
 * On exact ties, purged tombstones win over soft-deleted tombstones, which win over active records.
 */
export function shouldAcceptRemoteRecord<T extends HlcRecord>(
  local: T | undefined,
  remote: T,
): boolean {
  if (!local) return true
  const cmp = compareHlc(remote.updatedHlc, local.updatedHlc)
  if (cmp > 0) return true
  if (cmp < 0) return false
  return getTombstoneRank(remote) > getTombstoneRank(local)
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
  const mergedRems = mergeHlcLists(local.rems, remote.rems)
  const mergedCards = mergeHlcLists(local.cards, remote.cards)
  const referencedMediaIds = collectReferencedMediaIds(mergedRems, mergedCards)
  const mergedMedia =
    local.mediaAssets?.length || remote.mediaAssets?.length
      ? unionById(local.mediaAssets ?? [], remote.mediaAssets ?? []).filter(
          (asset) => referencedMediaIds.has(asset.id),
        )
      : undefined
  const mergedThemes =
    local.customThemes?.length || remote.customThemes?.length
      ? mergeHlcLists(local.customThemes ?? [], remote.customThemes ?? [])
      : undefined
  const mergedSnippets =
    local.cssSnippets?.length || remote.cssSnippets?.length
      ? mergeHlcLists(local.cssSnippets ?? [], remote.cssSnippets ?? [])
      : undefined
  return {
    app: 'openCard',
    version: 1,
    updatedAt: Math.max(local.updatedAt, remote.updatedAt, Date.now()),
    deviceId: local.deviceId,
    rems: mergedRems,
    cards: mergedCards,
    reviewLogs: unionById(local.reviewLogs, remote.reviewLogs),
    examPlans: unionById(local.examPlans, remote.examPlans),
    pomoLogs: unionById(local.pomoLogs, remote.pomoLogs),
    ...(mergedMedia && mergedMedia.length > 0
      ? { mediaAssets: mergedMedia }
      : {}),
    ...(mergedThemes && mergedThemes.length > 0
      ? { customThemes: mergedThemes }
      : {}),
    ...(mergedSnippets && mergedSnippets.length > 0
      ? { cssSnippets: mergedSnippets }
      : {}),
  }
}

export function isDeltaEmpty(delta: WorkspaceDelta): boolean {
  return (
    delta.rems.length === 0 &&
    delta.cards.length === 0 &&
    delta.reviewLogs.length === 0 &&
    delta.examPlans.length === 0 &&
    delta.pomoLogs.length === 0 &&
    (delta.deletedExamPlanIds?.length ?? 0) === 0 &&
    (delta.deletedReviewLogIds?.length ?? 0) === 0 &&
    (delta.deletedPomoLogIds?.length ?? 0) === 0 &&
    (delta.customThemes?.length ?? 0) === 0 &&
    (delta.cssSnippets?.length ?? 0) === 0
  )
}

export function applyDeltaToSnapshot(
  base: WorkspaceSnapshot,
  delta: WorkspaceDelta,
): WorkspaceSnapshot {
  const deletedExamPlanSet = new Set(delta.deletedExamPlanIds ?? [])
  const deletedReviewLogSet = new Set(delta.deletedReviewLogIds ?? [])
  const deletedPomoLogSet = new Set(delta.deletedPomoLogIds ?? [])

  const examPlansMap = new Map(
    base.examPlans
      .filter((p) => !deletedExamPlanSet.has(p.id))
      .map((p) => [p.id, p]),
  )
  for (const plan of delta.examPlans) {
    examPlansMap.set(plan.id, plan)
  }

  const reviewLogsMap = new Map(
    base.reviewLogs
      .filter((l) => !deletedReviewLogSet.has(l.id))
      .map((l) => [l.id, l]),
  )
  for (const log of delta.reviewLogs) {
    reviewLogsMap.set(log.id, log)
  }

  const pomoLogsMap = new Map(
    base.pomoLogs
      .filter((l) => !deletedPomoLogSet.has(l.id))
      .map((l) => [l.id, l]),
  )
  for (const log of delta.pomoLogs) {
    pomoLogsMap.set(log.id, log)
  }

  const mergedThemes =
    base.customThemes?.length || delta.customThemes?.length
      ? mergeHlcLists(base.customThemes ?? [], delta.customThemes ?? [])
      : undefined
  const mergedSnippets =
    base.cssSnippets?.length || delta.cssSnippets?.length
      ? mergeHlcLists(base.cssSnippets ?? [], delta.cssSnippets ?? [])
      : undefined

  return {
    app: 'openCard',
    version: 1,
    updatedAt: Math.max(base.updatedAt, delta.createdAt, Date.now()),
    deviceId: base.deviceId,
    rems: mergeHlcLists(base.rems, delta.rems),
    cards: mergeHlcLists(base.cards, delta.cards),
    reviewLogs: [...reviewLogsMap.values()],
    examPlans: [...examPlansMap.values()],
    pomoLogs: [...pomoLogsMap.values()],
    ...(mergedThemes && mergedThemes.length > 0
      ? { customThemes: mergedThemes }
      : {}),
    ...(mergedSnippets && mergedSnippets.length > 0
      ? { cssSnippets: mergedSnippets }
      : {}),
  }
}

/**
 * Computes a minimal delta containing records from `local` that are absent
 * or strictly newer than `remote`. Used on first bootstrap against an existing repo.
 */
export function buildDeltaFromSnapshots(
  local: WorkspaceSnapshot,
  remote: WorkspaceSnapshot,
  deviceId: string,
  deltaId: string,
): WorkspaceDelta {
  const remoteRemById = new Map(remote.rems.map((r) => [r.id, r]))
  const remoteCardById = new Map(remote.cards.map((c) => [c.id, c]))
  const remoteReviewIds = new Set(remote.reviewLogs.map((l) => l.id))
  const remoteExamPlanIds = new Set(remote.examPlans.map((p) => lId(p)))
  const remotePomoIds = new Set(remote.pomoLogs.map((l) => l.id))
  const remoteThemeById = new Map(
    (remote.customThemes ?? []).map((t) => [t.id, t]),
  )
  const remoteSnippetById = new Map(
    (remote.cssSnippets ?? []).map((s) => [s.id, s]),
  )

  const rems = local.rems.filter((r) =>
    shouldAcceptRemoteRecord(remoteRemById.get(r.id), r),
  )
  const cards = local.cards.filter((c) =>
    shouldAcceptRemoteRecord(remoteCardById.get(c.id), c),
  )
  const reviewLogs = local.reviewLogs.filter((l) => !remoteReviewIds.has(l.id))
  const examPlans = local.examPlans.filter((p) => !remoteExamPlanIds.has(p.id))
  const pomoLogs = local.pomoLogs.filter((l) => !remotePomoIds.has(l.id))
  const customThemes = (local.customThemes ?? []).filter((t) =>
    shouldAcceptRemoteRecord(remoteThemeById.get(t.id), t),
  )
  const cssSnippets = (local.cssSnippets ?? []).filter((s) =>
    shouldAcceptRemoteRecord(remoteSnippetById.get(s.id), s),
  )

  return {
    app: 'openCard',
    kind: 'delta',
    version: 1,
    id: deltaId,
    createdAt: Date.now(),
    deviceId,
    rems,
    cards,
    reviewLogs,
    examPlans,
    pomoLogs,
    ...(customThemes.length > 0 ? { customThemes } : {}),
    ...(cssSnippets.length > 0 ? { cssSnippets } : {}),
  }
}

function lId(item: { id: string }): string {
  return item.id
}

export type SnapshotData = Pick<
  WorkspaceSnapshot,
  | 'rems'
  | 'cards'
  | 'reviewLogs'
  | 'examPlans'
  | 'pomoLogs'
  | 'customThemes'
  | 'cssSnippets'
>

export function serializeSortedById<T extends { id: string }>(items: T[]): string {
  return JSON.stringify([...items].sort((a, b) => a.id.localeCompare(b.id)))
}

export function snapshotSignature(snapshot: SnapshotData): string {
  const customThemes = snapshot.customThemes ?? []
  const cssSnippets = snapshot.cssSnippets ?? []
  return JSON.stringify({
    rems: [...snapshot.rems].sort((a, b) => a.id.localeCompare(b.id)),
    cards: [...snapshot.cards].sort((a, b) => a.id.localeCompare(b.id)),
    reviewLogs: [...snapshot.reviewLogs].sort((a, b) => a.id.localeCompare(b.id)),
    examPlans: [...snapshot.examPlans].sort((a, b) => a.id.localeCompare(b.id)),
    pomoLogs: [...snapshot.pomoLogs].sort((a, b) => a.id.localeCompare(b.id)),
    ...(customThemes.length > 0
      ? {
          customThemes: [...customThemes].sort((a, b) =>
            a.id.localeCompare(b.id),
          ),
        }
      : {}),
    ...(cssSnippets.length > 0
      ? {
          cssSnippets: [...cssSnippets].sort((a, b) =>
            a.id.localeCompare(b.id),
          ),
        }
      : {}),
  })
}

export function hashSnapshotParts(parts: {
  remsJson: string
  cardsJson: string
  reviewLogsJson: string
  examPlansJson: string
  pomoLogsJson: string
  customThemesJson?: string | null
  cssSnippetsJson?: string | null
}): string {
  const chunks: string[] = [
    '{"rems":',
    parts.remsJson,
    ',"cards":',
    parts.cardsJson,
    ',"reviewLogs":',
    parts.reviewLogsJson,
    ',"examPlans":',
    parts.examPlansJson,
    ',"pomoLogs":',
    parts.pomoLogsJson,
  ]
  if (parts.customThemesJson) {
    chunks.push(',"customThemes":', parts.customThemesJson)
  }
  if (parts.cssSnippetsJson) {
    chunks.push(',"cssSnippets":', parts.cssSnippetsJson)
  }
  chunks.push('}')

  let h1 = 0x811c9dc5
  let h2 = 0x811c9dc5 ^ 0x9e3779b9
  let pos = 0
  for (let c = 0; c < chunks.length; c++) {
    const chunk = chunks[c]!
    for (let i = 0; i < chunk.length; i++) {
      const code = chunk.charCodeAt(i)
      h1 ^= code
      h1 = Math.imul(h1, 0x01000193)
      h2 ^= code ^ (pos & 0xff)
      h2 = Math.imul(h2, 0x01000193)
      pos += 1
    }
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

/**
 * Compact deterministic 64-bit hex fingerprint (two 32-bit FNV-1a lanes)
 * suitable for comparing workspace state and storing in localStorage.
 */
export function hashSnapshot(snapshot: SnapshotData): string {
  const sig = snapshotSignature(snapshot)
  let h1 = 0x811c9dc5
  let h2 = 0x811c9dc5 ^ 0x9e3779b9
  for (let i = 0; i < sig.length; i++) {
    const code = sig.charCodeAt(i)
    h1 ^= code
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= code ^ (i & 0xff)
    h2 = Math.imul(h2, 0x01000193)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

function assertOptionalArray(
  obj: Record<string, unknown>,
  field: string,
): unknown[] | undefined {
  const val = obj[field]
  if (val === undefined) return undefined
  if (!Array.isArray(val)) {
    throw new Error(`Invalid openCard sync file: "${field}" must be an array.`)
  }
  return val
}

function assertRecordIds(items: unknown[], field: string): void {
  for (const item of items) {
    if (
      typeof item !== 'object' ||
      item === null ||
      Array.isArray(item) ||
      typeof (item as { id?: unknown }).id !== 'string'
    ) {
      throw new Error(
        `Invalid openCard sync file: every entry in "${field}" must be an object with a string id.`,
      )
    }
  }
}

export function parseWorkspaceSnapshotJson(rawJson: string): WorkspaceSnapshot {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    throw new Error('Invalid openCard sync file: malformed JSON.')
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Invalid openCard sync file: expected a JSON object.')
  }

  const obj = parsed as Record<string, unknown>
  if (obj.app !== 'openCard' || !Array.isArray(obj.rems)) {
    throw new Error(
      'Invalid openCard sync file: missing app identifier or rems array.',
    )
  }

  assertRecordIds(obj.rems, 'rems')
  const cards = assertOptionalArray(obj, 'cards') ?? []
  assertRecordIds(cards, 'cards')
  const reviewLogs = assertOptionalArray(obj, 'reviewLogs') ?? []
  const examPlans = assertOptionalArray(obj, 'examPlans') ?? []
  const pomoLogs = assertOptionalArray(obj, 'pomoLogs') ?? []
  const mediaAssets = assertOptionalArray(obj, 'mediaAssets')
  const customThemes = assertOptionalArray(obj, 'customThemes')
  const cssSnippets = assertOptionalArray(obj, 'cssSnippets')

  return {
    app: 'openCard',
    version: 1,
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
        ? obj.updatedAt
        : Date.now(),
    deviceId:
      typeof obj.deviceId === 'string' && obj.deviceId.trim()
        ? obj.deviceId
        : 'external',
    rems: obj.rems as WorkspaceSnapshot['rems'],
    cards: cards as WorkspaceSnapshot['cards'],
    reviewLogs: reviewLogs as WorkspaceSnapshot['reviewLogs'],
    examPlans: examPlans as WorkspaceSnapshot['examPlans'],
    pomoLogs: pomoLogs as WorkspaceSnapshot['pomoLogs'],
    ...(mediaAssets
      ? { mediaAssets: mediaAssets as WorkspaceSnapshot['mediaAssets'] }
      : {}),
    ...(customThemes
      ? { customThemes: customThemes as WorkspaceSnapshot['customThemes'] }
      : {}),
    ...(cssSnippets
      ? { cssSnippets: cssSnippets as WorkspaceSnapshot['cssSnippets'] }
      : {}),
  }
}
