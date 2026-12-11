import { db } from '@/db/database'
import {
  collectReferencedMediaIds,
  exportReferencedMediaAssets,
  garbageCollectOrphanedMedia,
  importSerializedMediaAssets,
  serializeMediaAssetsByIds,
} from '@/db/mediaRepository'
import { buildRemReferences } from '@/lib/referenceParser'
import { safeLocalStorageGet, safeLocalStorageSet } from '@/lib/storageHealth'
import {
  flushPendingOutboxWrites,
  withOutboxSuppressed,
} from '@/lib/sync/outbox'
import {
  applyDeltaToSnapshot,
  hashSnapshot,
  isDeltaEmpty,
  mergeSnapshots,
  parseWorkspaceSnapshotJson,
  shouldAcceptRemoteRecord,
} from '@/lib/sync/syncMerge'
import type {
  IncrementalSyncContext,
  OutboxEntryRef,
  SyncAdapter,
  SyncResult,
  WorkspaceDelta,
  WorkspaceSnapshot,
} from '@/lib/sync/types'
import {
  loadAllCssSnippetRecords,
  loadAllCustomThemeRecords,
  notifyThemeStoreChange,
  writeCssSnippetRecordsRaw,
  writeCustomThemeRecordsRaw,
} from '@/lib/theme/themeStore'
import type { CssSnippetRecord, CustomThemeRecord } from '@/lib/theme/types'
import { newId, nextHlc } from '@/lib/tree'
import type { Card, ExamPlan, PomodoroLog, Rem, ReviewLog } from '@/types/domain'

const DEVICE_ID_KEY = 'opencard-device-id'

export function getDeviceId(): string {
  let id = safeLocalStorageGet(DEVICE_ID_KEY)
  if (!id) {
    id = newId()
    safeLocalStorageSet(DEVICE_ID_KEY, id)
  }
  return id
}

export async function exportLocalSnapshot(
  opts: { includeMedia?: boolean } = {},
): Promise<WorkspaceSnapshot> {
  const [rems, cards, reviewLogs, examPlans, pomoLogs] = await Promise.all([
    db.rems.toArray(),
    db.cards.toArray(),
    db.reviewLogs.toArray(),
    db.examPlans.toArray(),
    db.pomoLogs.toArray(),
  ])

  const mediaAssets = opts.includeMedia
    ? await exportReferencedMediaAssets(rems, cards)
    : undefined
  const customThemes = loadAllCustomThemeRecords()
  const cssSnippets = loadAllCssSnippetRecords()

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
    ...(mediaAssets && mediaAssets.length > 0 ? { mediaAssets } : {}),
    ...(customThemes.length > 0 ? { customThemes } : {}),
    ...(cssSnippets.length > 0 ? { cssSnippets } : {}),
  }
}

export async function writeMergedSnapshotToDb(
  snapshot: WorkspaceSnapshot,
): Promise<void> {
  const purgedRemIds = new Set(
    snapshot.rems.filter((r) => r.purgedAt != null).map((r) => r.id),
  )
  const hasPurgedRecords =
    purgedRemIds.size > 0 || snapshot.cards.some((c) => c.purgedAt != null)

  await withOutboxSuppressed(async () => {
    await db.transaction(
      'rw',
      [db.rems, db.remRefs, db.cards, db.reviewLogs, db.examPlans, db.pomoLogs],
      async () => {
        if (snapshot.rems.length > 0) await db.rems.bulkPut(snapshot.rems)
        const nextRefs = buildRemReferences(snapshot.rems)
        await db.remRefs.clear()
        if (nextRefs.length > 0) await db.remRefs.bulkAdd(nextRefs)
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
  })
  if (snapshot.customThemes || snapshot.cssSnippets) {
    if (snapshot.customThemes) {
      writeCustomThemeRecordsRaw(snapshot.customThemes)
    }
    if (snapshot.cssSnippets) {
      writeCssSnippetRecordsRaw(snapshot.cssSnippets)
    }
    notifyThemeStoreChange()
  }
  if (snapshot.mediaAssets && snapshot.mediaAssets.length > 0) {
    const referencedIds = collectReferencedMediaIds(
      snapshot.rems,
      snapshot.cards,
    )
    const referencedAssets = snapshot.mediaAssets.filter((a) =>
      referencedIds.has(a.id),
    )
    if (referencedAssets.length > 0) {
      await importSerializedMediaAssets(referencedAssets)
    }
  }
  if (hasPurgedRecords) {
    await garbageCollectOrphanedMedia()
  }
}

export async function readOutboxDelta(): Promise<{
  delta: WorkspaceDelta
  outboxEntries: OutboxEntryRef[]
  isEmpty: boolean
}> {
  await flushPendingOutboxWrites()
  const items = await db.syncOutbox.toArray()

  const remIds: string[] = []
  const cardIds: string[] = []
  const deletedRemOutboxItems = new Map<string, number>()
  const deletedCardOutboxItems = new Map<string, number>()
  const reviewLogIds: string[] = []
  const examPlanIds: string[] = []
  const pomoLogIds: string[] = []
  const deletedExamPlanIds: string[] = []
  const deletedReviewLogIds: string[] = []
  const deletedPomoLogIds: string[] = []
  const customThemeIds: string[] = []
  const cssSnippetIds: string[] = []

  for (const item of items) {
    switch (item.entity) {
      case 'rems':
        if (item.operation === 'delete') {
          deletedRemOutboxItems.set(item.recordId, item.createdAt)
        } else {
          remIds.push(item.recordId)
        }
        break
      case 'cards':
        if (item.operation === 'delete') {
          deletedCardOutboxItems.set(item.recordId, item.createdAt)
        } else {
          cardIds.push(item.recordId)
        }
        break
      case 'review_logs':
        if (item.operation === 'delete') {
          deletedReviewLogIds.push(item.recordId)
        } else {
          reviewLogIds.push(item.recordId)
        }
        break
      case 'exam_plans':
        if (item.operation === 'delete') {
          deletedExamPlanIds.push(item.recordId)
        } else {
          examPlanIds.push(item.recordId)
        }
        break
      case 'pomo_logs':
        if (item.operation === 'delete') {
          deletedPomoLogIds.push(item.recordId)
        } else {
          pomoLogIds.push(item.recordId)
        }
        break
      case 'custom_themes':
        if (item.operation === 'upsert') customThemeIds.push(item.recordId)
        break
      case 'css_snippets':
        if (item.operation === 'upsert') cssSnippetIds.push(item.recordId)
        break
      default:
        break
    }
  }

  const [rawRems, rawCards, rawReviews, rawPlans, rawPomos] = await Promise.all([
    remIds.length > 0
      ? db.rems.bulkGet(remIds)
      : Promise.resolve<Array<Rem | undefined>>([]),
    cardIds.length > 0
      ? db.cards.bulkGet(cardIds)
      : Promise.resolve<Array<Card | undefined>>([]),
    reviewLogIds.length > 0
      ? db.reviewLogs.bulkGet(reviewLogIds)
      : Promise.resolve<Array<ReviewLog | undefined>>([]),
    examPlanIds.length > 0
      ? db.examPlans.bulkGet(examPlanIds)
      : Promise.resolve<Array<ExamPlan | undefined>>([]),
    pomoLogIds.length > 0
      ? db.pomoLogs.bulkGet(pomoLogIds)
      : Promise.resolve<Array<PomodoroLog | undefined>>([]),
  ])

  const customThemeSet = new Set(customThemeIds)
  const cssSnippetSet = new Set(cssSnippetIds)
  const deltaCustomThemes: CustomThemeRecord[] =
    customThemeSet.size > 0
      ? loadAllCustomThemeRecords().filter((t) => customThemeSet.has(t.id))
      : []
  const deltaCssSnippets: CssSnippetRecord[] =
    cssSnippetSet.size > 0
      ? loadAllCssSnippetRecords().filter((s) => cssSnippetSet.has(s.id))
      : []

  const resolvedRems = rawRems.filter((r): r is Rem => r !== undefined)
  const resolvedRemIds = new Set(resolvedRems.map((r) => r.id))
  for (const [recordId, createdAt] of deletedRemOutboxItems.entries()) {
    if (resolvedRemIds.has(recordId)) continue
    resolvedRems.push({
      id: recordId,
      parentId: null,
      orderKey: '',
      type: 'bullet',
      content: '',
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt,
      updatedHlc: nextHlc(),
      deletedAt: createdAt,
      purgedAt: createdAt,
    })
  }

  const resolvedCards = rawCards.filter((c): c is Card => c !== undefined)
  const resolvedCardIds = new Set(resolvedCards.map((c) => c.id))
  for (const [recordId, createdAt] of deletedCardOutboxItems.entries()) {
    if (resolvedCardIds.has(recordId)) continue
    resolvedCards.push({
      id: recordId,
      remId: '',
      cardType: 'basic',
      direction: 'forward',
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
      updatedHlc: nextHlc(),
      deletedAt: createdAt,
      purgedAt: createdAt,
    })
  }

  const deviceId = getDeviceId()
  const delta: WorkspaceDelta = {
    app: 'openCard',
    kind: 'delta',
    version: 1,
    id: `${nextHlc()}-${deviceId.slice(0, 8)}`,
    createdAt: Date.now(),
    deviceId,
    rems: resolvedRems,
    cards: resolvedCards,
    reviewLogs: rawReviews.filter((l): l is ReviewLog => l !== undefined),
    examPlans: rawPlans.filter((p): p is ExamPlan => p !== undefined),
    pomoLogs: rawPomos.filter((l): l is PomodoroLog => l !== undefined),
    ...(deletedExamPlanIds.length > 0 ? { deletedExamPlanIds } : {}),
    ...(deletedReviewLogIds.length > 0 ? { deletedReviewLogIds } : {}),
    ...(deletedPomoLogIds.length > 0 ? { deletedPomoLogIds } : {}),
    ...(deltaCustomThemes.length > 0 ? { customThemes: deltaCustomThemes } : {}),
    ...(deltaCssSnippets.length > 0 ? { cssSnippets: deltaCssSnippets } : {}),
  }

  return {
    delta,
    outboxEntries: items.map((i) => ({ id: i.id, createdAt: i.createdAt })),
    isEmpty: isDeltaEmpty(delta),
  }
}

export async function clearOutboxEntries(
  entries: OutboxEntryRef[],
): Promise<void> {
  if (entries.length === 0) return
  await flushPendingOutboxWrites()
  await db.transaction('rw', db.syncOutbox, async () => {
    const current = await db.syncOutbox.bulkGet(entries.map((e) => e.id))
    const idsToDelete: string[] = []
    for (let i = 0; i < entries.length; i++) {
      const item = current[i]
      // Only remove if not overwritten by a newer edit while push was in flight
      if (item && item.createdAt <= entries[i].createdAt) {
        idsToDelete.push(item.id)
      }
    }
    if (idsToDelete.length > 0) {
      await db.syncOutbox.bulkDelete(idsToDelete)
    }
  })
}

export async function clearAllOutbox(): Promise<void> {
  await flushPendingOutboxWrites()
  await db.syncOutbox.clear()
}

export async function applyRemoteChangesToDb(params: {
  baseSnapshot: WorkspaceSnapshot | null
  deltas: WorkspaceDelta[]
}): Promise<{ pulled: boolean; localSnapshot: WorkspaceSnapshot }> {
  let pulled = false
  let shouldGcMedia = false
  let finalSnapshot!: WorkspaceSnapshot

  await withOutboxSuppressed(async () => {
    await db.transaction(
      'rw',
      [db.rems, db.remRefs, db.cards, db.reviewLogs, db.examPlans, db.pomoLogs],
      async () => {
        const local = await exportLocalSnapshot()
        const localHash = hashSnapshot(local)

        let merged = params.baseSnapshot
          ? mergeSnapshots(local, params.baseSnapshot)
          : local

        for (const delta of params.deltas) {
          merged = applyDeltaToSnapshot(merged, delta)
        }

        const mergedHash = hashSnapshot(merged)
        pulled = localHash !== mergedHash

        if (pulled) {
          const localRemById = new Map(local.rems.map((r) => [r.id, r]))
          const changedRems = merged.rems.filter((r) =>
            shouldAcceptRemoteRecord(localRemById.get(r.id), r),
          )
          if (changedRems.length > 0) {
            await db.rems.bulkPut(changedRems)
            const nextRefs = buildRemReferences(merged.rems)
            await db.remRefs.clear()
            if (nextRefs.length > 0) await db.remRefs.bulkAdd(nextRefs)
          }

          const purgedRemIds = new Set(
            changedRems.filter((r) => r.purgedAt != null).map((r) => r.id),
          )

          const localCardById = new Map(local.cards.map((c) => [c.id, c]))
          const changedCards = merged.cards.filter((c) =>
            shouldAcceptRemoteRecord(localCardById.get(c.id), c),
          )
          if (changedCards.length > 0) await db.cards.bulkPut(changedCards)

          if (
            purgedRemIds.size > 0 ||
            changedCards.some((c) => c.purgedAt != null)
          ) {
            shouldGcMedia = true
          }

          const mergedReviewIds = new Set(merged.reviewLogs.map((l) => l.id))
          const removedReviews = local.reviewLogs
            .filter((l) => !mergedReviewIds.has(l.id))
            .map((l) => l.id)
          if (removedReviews.length > 0) {
            await db.reviewLogs.bulkDelete(removedReviews)
          }
          const localReviewIds = new Set(local.reviewLogs.map((l) => l.id))
          const addedReviews = merged.reviewLogs.filter(
            (l) => !localReviewIds.has(l.id),
          )
          if (addedReviews.length > 0) await db.reviewLogs.bulkPut(addedReviews)

          const mergedPlanIds = new Set(merged.examPlans.map((p) => p.id))
          const removedPlans = local.examPlans
            .filter((p) => !mergedPlanIds.has(p.id))
            .map((p) => p.id)
          if (removedPlans.length > 0) {
            await db.examPlans.bulkDelete(removedPlans)
          }
          const localPlanJsonById = new Map(
            local.examPlans.map((p) => [p.id, JSON.stringify(p)]),
          )
          const changedPlans = merged.examPlans.filter(
            (p) => localPlanJsonById.get(p.id) !== JSON.stringify(p),
          )
          if (changedPlans.length > 0) await db.examPlans.bulkPut(changedPlans)

          const mergedPomoIds = new Set(merged.pomoLogs.map((l) => l.id))
          const removedPomos = local.pomoLogs
            .filter((l) => !mergedPomoIds.has(l.id))
            .map((l) => l.id)
          if (removedPomos.length > 0) {
            await db.pomoLogs.bulkDelete(removedPomos)
          }
          const localPomoIds = new Set(local.pomoLogs.map((l) => l.id))
          const addedPomos = merged.pomoLogs.filter(
            (l) => !localPomoIds.has(l.id),
          )
          if (addedPomos.length > 0) await db.pomoLogs.bulkPut(addedPomos)
        }

        finalSnapshot = merged
      },
    )
  })

  if (pulled && (finalSnapshot.customThemes || finalSnapshot.cssSnippets)) {
    if (finalSnapshot.customThemes) {
      writeCustomThemeRecordsRaw(finalSnapshot.customThemes)
    }
    if (finalSnapshot.cssSnippets) {
      writeCssSnippetRecordsRaw(finalSnapshot.cssSnippets)
    }
    notifyThemeStoreChange()
  }

  if (params.baseSnapshot?.mediaAssets?.length) {
    const referencedIds = collectReferencedMediaIds(
      finalSnapshot.rems,
      finalSnapshot.cards,
    )
    const referencedAssets = params.baseSnapshot.mediaAssets.filter((a) =>
      referencedIds.has(a.id),
    )
    if (referencedAssets.length > 0) {
      await importSerializedMediaAssets(referencedAssets)
    }
  }
  if (shouldGcMedia) {
    await garbageCollectOrphanedMedia()
  }

  return { pulled, localSnapshot: finalSnapshot }
}

function buildIncrementalSyncContext(): IncrementalSyncContext {
  return {
    deviceId: getDeviceId(),
    exportFullSnapshot: () => exportLocalSnapshot({ includeMedia: false }),
    readOutboxDelta,
    applyRemoteChanges: applyRemoteChangesToDb,
    clearOutboxEntries,
    clearAllOutbox,
    getReferencedMediaIds: async () => {
      const [rems, cards] = await Promise.all([
        db.rems.toArray(),
        db.cards.toArray(),
      ])
      return [...collectReferencedMediaIds(rems, cards)]
    },
    getLocalMediaIds: async () => {
      const keys = await db.mediaAssets.toCollection().primaryKeys()
      return keys.map(String)
    },
    loadMediaAssetsByIds: async (ids) => serializeMediaAssetsByIds(ids),
    saveMediaAssets: async (assets) => {
      await importSerializedMediaAssets(assets)
    },
  }
}

export async function runSyncWithAdapter(
  adapter: SyncAdapter,
): Promise<SyncResult> {
  if (!adapter.isConfigured()) {
    throw new Error(`${adapter.name} is not configured yet.`)
  }

  const attemptSync = async (): Promise<SyncResult> => {
    if (adapter.runIncrementalSync) {
      return adapter.runIncrementalSync(buildIncrementalSyncContext())
    }

    const { snapshot: remote, revision } = await adapter.pull()
    const { pulled, localSnapshot: merged } = await applyRemoteChangesToDb({
      baseSnapshot: remote,
      deltas: [],
    })
    const mergedHash = hashSnapshot(merged)
    const remoteHash = remote ? hashSnapshot(remote) : ''
    const needsPush = !remote || remoteHash !== mergedHash
    if (needsPush) {
      const mediaAssets = await exportReferencedMediaAssets(
        merged.rems,
        merged.cards,
      )
      const { mediaAssets: _ignoredMedia, ...mergedWithoutMedia } = merged
      await adapter.push(
        mediaAssets.length > 0
          ? { ...mergedWithoutMedia, mediaAssets }
          : mergedWithoutMedia,
        revision,
      )
    }
    await clearAllOutbox()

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
      syncedHash: mergedHash,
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
  const remote = parseWorkspaceSnapshotJson(rawJson)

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
    syncedHash: hashSnapshot(merged),
  }
}
