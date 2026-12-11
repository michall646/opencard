import { setCardsSuspendedByIds, syncCardsForRem } from '@/db/cardRepository'
import { db } from '@/db/database'
import { garbageCollectOrphanedMedia } from '@/db/mediaRepository'
import type { AiCardDoctorApplyMode } from '@/lib/ai/cardGen'
import {
  extractCardDelimiter,
  rewriteCardDirection,
  swapCardSides,
} from '@/lib/cardParser'
import { setBlockPrefix, toggleTodoLine } from '@/lib/markdownParser'
import { getOnboardingCopy } from '@/lib/onboarding/onboardingI18n'
import { isValidRemColor } from '@/lib/remAppearance'
import { normalizeOcclusionData } from '@/lib/imageOcclusion'
import type { SupportedLocale } from '@/lib/settingsStore'
import {
  TABLE_ROW_LABEL_COL_ID,
  collectTableTags,
  getTableContentSummary,
  normalizeTableData,
} from '@/lib/tableData'
import type { ParsedOutlineLine } from '@/lib/pasteParser'
import type { FlattenedTipTapRem } from '@/lib/tiptapCodec'
import {
  extractTags,
  extractWikiLinkTitles,
  resolveRemByTitle,
} from '@/lib/referenceParser'
import {
  canMoveSidebarRem,
  computeSidebarDropOrderKey,
} from '@/lib/sidebarTree'
import {
  collectSubtreeIds,
  computeKeyAfterLast,
  computeKeyBetween,
  getActiveChildren,
  newId,
  nextHlc,
  sortRems,
  todayIsoDate,
} from '@/lib/tree'
import {
  buildPurgedCardTombstone,
  buildPurgedRemTombstone,
} from '@/lib/sync/syncMerge'
import type {
  Card,
  CardDirection,
  HighlightColor,
  ImageOcclusionData,
  Rem,
  RemColor,
  RemReference,
  RemTableData,
  RemType,
} from '@/types/domain'

const DAILY_NOTES_FOLDER_TITLE = 'Daily Notes'

export interface WorkspaceSeedOptions {
  locale?: SupportedLocale
  mode?: 'starter' | 'blank'
  forceNewDoc?: boolean
}

export interface WorkspaceSeedResult {
  docId: string
  remIds: string[]
  cardIds: string[]
}

let seedPromise: Promise<string> | null = null

export function ensureWorkspaceSeed(
  options?: WorkspaceSeedOptions,
): Promise<string> {
  if (!seedPromise) {
    seedPromise = seedOnboardingWorkspace(options)
      .then((res) => res.docId)
      .finally(() => {
        seedPromise = null
      })
  }
  return seedPromise
}

export async function seedOnboardingWorkspace(
  options?: WorkspaceSeedOptions,
): Promise<WorkspaceSeedResult> {
  const locale = options?.locale ?? 'en'
  const mode = options?.mode ?? 'starter'
  const forceNewDoc = Boolean(options?.forceNewDoc)

  if (!forceNewDoc) {
    const activeCount = await db.rems
      .filter((r) => r.deletedAt === null)
      .count()

    if (activeCount > 0) {
      const firstDoc = await db.rems
        .filter((r) => r.deletedAt === null && r.type === 'document')
        .first()
      if (firstDoc) {
        return { docId: firstDoc.id, remIds: [], cardIds: [] }
      }
    }
  }

  const copy = getOnboardingCopy(locale).starterDoc
  const now = Date.now()
  const hlc = nextHlc()

  const rootSiblings = forceNewDoc
    ? await db.rems
        .filter((r) => r.deletedAt === null && r.parentId === null)
        .toArray()
    : []

  if (mode === 'blank') {
    const docId = newId()
    const bulletId = newId()
    const docOrderKey = forceNewDoc
      ? computeKeyAfterLast(rootSiblings)
      : computeKeyBetween(null, null)
    const bulletOrderKey = computeKeyBetween(null, null)

    await db.rems.bulkAdd([
      {
        id: docId,
        parentId: null,
        orderKey: docOrderKey,
        type: 'document',
        content: copy.blankDocTitle,
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        createdAt: now,
        updatedHlc: hlc,
        deletedAt: null,
      },
      {
        id: bulletId,
        parentId: docId,
        orderKey: bulletOrderKey,
        type: 'bullet',
        content: '',
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        createdAt: now,
        updatedHlc: hlc,
        deletedAt: null,
      },
    ])

    return { docId, remIds: [docId, bulletId], cardIds: [] }
  }

  const welcomeDocId = newId()
  const docOrderKey = forceNewDoc
    ? computeKeyAfterLast(rootSiblings)
    : computeKeyBetween(null, null)
  const k1 = computeKeyBetween(null, null)
  const k2 = computeKeyBetween(k1, null)
  const k3 = computeKeyBetween(k2, null)
  const k4 = computeKeyBetween(k3, null)
  const k5 = computeKeyBetween(k4, null)
  const childKey = computeKeyBetween(null, null)

  const b1Id = newId()
  const b1ChildId = newId()
  const forwardCardId = newId()
  const clozeCardId = newId()
  const bidiCardId = newId()
  const tryYourOwnId = newId()

  const seededRems: Rem[] = [
    {
      id: welcomeDocId,
      parentId: null,
      orderKey: docOrderKey,
      type: 'document',
      content: copy.title,
      portalTargetId: null,
      isPinned: true,
      collapsed: false,
      tags: [],
      createdAt: now,
      updatedHlc: hlc,
      deletedAt: null,
    },
    {
      id: b1Id,
      parentId: welcomeDocId,
      orderKey: k1,
      type: 'bullet',
      content: copy.bullets.outlineParent,
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt: now,
      updatedHlc: hlc,
      deletedAt: null,
    },
    {
      id: b1ChildId,
      parentId: b1Id,
      orderKey: childKey,
      type: 'bullet',
      content: copy.bullets.outlineChild,
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt: now,
      updatedHlc: hlc,
      deletedAt: null,
    },
    {
      id: forwardCardId,
      parentId: welcomeDocId,
      orderKey: k2,
      type: 'bullet',
      content: copy.bullets.forwardCard,
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt: now,
      updatedHlc: hlc,
      deletedAt: null,
    },
    {
      id: clozeCardId,
      parentId: welcomeDocId,
      orderKey: k3,
      type: 'bullet',
      content: copy.bullets.clozeCard,
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt: now,
      updatedHlc: hlc,
      deletedAt: null,
    },
    {
      id: bidiCardId,
      parentId: welcomeDocId,
      orderKey: k4,
      type: 'bullet',
      content: copy.bullets.bidiCard,
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt: now,
      updatedHlc: hlc,
      deletedAt: null,
    },
    {
      id: tryYourOwnId,
      parentId: welcomeDocId,
      orderKey: k5,
      type: 'bullet',
      content: copy.bullets.tryYourOwn,
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt: now,
      updatedHlc: hlc,
      deletedAt: null,
    },
  ]

  await db.rems.bulkAdd(seededRems)

  await Promise.all([
    syncCardsForRem(forwardCardId),
    syncCardsForRem(clozeCardId),
    syncCardsForRem(bidiCardId),
  ])

  const cardRemIds = [forwardCardId, clozeCardId, bidiCardId]
  const createdCards = await db.cards
    .where('remId')
    .anyOf(cardRemIds)
    .filter((c) => c.deletedAt === null)
    .toArray()

  return {
    docId: welcomeDocId,
    remIds: seededRems.map((r) => r.id),
    cardIds: createdCards.map((c) => c.id),
  }
}

export async function syncRefsForRem(remId: string): Promise<void> {
  const rem = await db.rems.get(remId)
  await db.remRefs.where('sourceRemId').equals(remId).delete()
  if (!rem || rem.deletedAt !== null || rem.type === 'portal') return

  const titleList = [...extractWikiLinkTitles(rem.content)]
  if (rem.table) {
    for (const row of rem.table.rows) {
      if (row.label) {
        for (const t of extractWikiLinkTitles(row.label)) {
          titleList.push(t)
        }
      }
      for (const col of rem.table.columns) {
        const val = row.cells[col.id]?.value ?? ''
        if (!val) continue
        for (const t of extractWikiLinkTitles(val)) {
          titleList.push(t)
        }
      }
    }
  }
  const titles = [...new Set(titleList)]
  if (titles.length === 0) return

  const allRems = await db.rems.filter((r) => r.deletedAt === null).toArray()
  const now = Date.now()
  const refs: RemReference[] = []

  for (const title of titles) {
    const target = resolveRemByTitle(allRems, title)
    if (target && target.id !== remId) {
      refs.push({
        id: newId(),
        sourceRemId: remId,
        targetRemId: target.id,
        createdAt: now,
      })
    }
  }

  if (refs.length > 0) {
    await db.remRefs.bulkAdd(refs)
  }
}

async function syncAncestorChildCards(
  startParentId: string | null,
  skipId?: string,
): Promise<void> {
  const visited = new Set<string>()
  if (skipId) visited.add(skipId)
  let curId = startParentId
  while (curId && !visited.has(curId)) {
    visited.add(curId)
    const ancestor = await db.rems.get(curId)
    if (!ancestor || ancestor.deletedAt !== null) break
    if (
      ancestor.type === 'bullet' &&
      extractCardDelimiter(ancestor.content)?.isMultiline
    ) {
      await syncCardsForRem(ancestor.id)
    }
    curId = ancestor.parentId
  }
}

export async function createRem(params: {
  parentId: string | null
  type: RemType
  content: string
  portalTargetId?: string | null
  afterOrderKey?: string | null
  beforeOrderKey?: string | null
}): Promise<Rem> {
  let orderKey: string
  if (params.afterOrderKey !== undefined || params.beforeOrderKey !== undefined) {
    orderKey = computeKeyBetween(
      params.afterOrderKey ?? null,
      params.beforeOrderKey ?? null,
    )
  } else {
    const siblings = await db.rems
      .filter((r) => r.deletedAt === null && r.parentId === params.parentId)
      .toArray()
    orderKey = computeKeyAfterLast(siblings)
  }

  const rem: Rem = {
    id: newId(),
    parentId: params.parentId,
    orderKey,
    type: params.type,
    content: params.content,
    portalTargetId: params.portalTargetId ?? null,
    isPinned: false,
    collapsed: false,
    tags: extractTags(params.content),
    createdAt: Date.now(),
    updatedHlc: nextHlc(),
    deletedAt: null,
  }

  await db.rems.add(rem)
  if (rem.type === 'bullet') {
    await syncCardsForRem(rem.id)
    if (rem.parentId) {
      await syncCardsForRem(rem.parentId)
      await syncAncestorChildCards(rem.parentId, rem.parentId)
    }
    await syncRefsForRem(rem.id)
  }
  if (params.parentId) {
    const parent = await db.rems.get(params.parentId)
    if (parent?.collapsed) {
      await db.rems.update(parent.id, {
        collapsed: false,
        updatedHlc: nextHlc(),
      })
    }
  }
  return rem
}

export async function openOrCreateDocumentByTitle(title: string): Promise<string> {
  const allActive = await db.rems.filter((r) => r.deletedAt === null).toArray()
  const existing = resolveRemByTitle(allActive, title)
  if (existing) return existing.id

  const doc = await createRem({
    parentId: null,
    type: 'document',
    content: title.trim() || 'Untitled',
  })
  await createRem({
    parentId: doc.id,
    type: 'bullet',
    content: '',
  })
  return doc.id
}

export async function insertOutlinePaste(
  targetRemId: string,
  lines: ParsedOutlineLine[],
): Promise<string | null> {
  if (lines.length === 0) return null
  const targetRem = await db.rems.get(targetRemId)
  if (!targetRem || targetRem.deletedAt !== null) return null

  const siblings = sortRems(
    await db.rems
      .filter((r) => r.deletedAt === null && r.parentId === targetRem.parentId)
      .toArray(),
  )
  const targetIdx = siblings.findIndex((s) => s.id === targetRem.id)
  const nextSibling =
    targetIdx >= 0 && targetIdx + 1 < siblings.length
      ? siblings[targetIdx + 1]
      : null

  const now = Date.now()
  const hlc = nextHlc()
  const toAdd: Rem[] = []
  const syncIds = new Set<string>()
  if (targetRem.parentId) syncIds.add(targetRem.parentId)

  // Track the last orderKey created under each parentId so keys stay strictly ordered
  const lastKeyByParent = new Map<string, string>()
  const parentStack: string[] = []

  let startIdx = 0
  if (targetRem.content.trim() === '') {
    await db.rems.update(targetRem.id, {
      content: lines[0].content,
      updatedHlc: hlc,
    })
    syncIds.add(targetRem.id)
    lastKeyByParent.set(targetRem.parentId ?? '__root__', targetRem.orderKey)
    parentStack[0] = targetRem.id
    startIdx = 1
  } else {
    lastKeyByParent.set(targetRem.parentId ?? '__root__', targetRem.orderKey)
    parentStack[0] = targetRem.id
  }

  let lastCreatedId = targetRem.id

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i]
    const depth = Math.max(0, Math.min(line.depth, parentStack.length))
    const parentId =
      depth === 0 ? targetRem.parentId : parentStack[depth - 1] ?? targetRem.parentId

    const parentKey = parentId ?? '__root__'
    const prevKey = lastKeyByParent.get(parentKey) ?? null
    const upperBound =
      depth === 0 ? nextSibling?.orderKey ?? null : null
    const orderKey = computeKeyBetween(prevKey, upperBound)
    lastKeyByParent.set(parentKey, orderKey)

    const id = newId()
    const newRem: Rem = {
      id,
      parentId,
      orderKey,
      type: 'bullet',
      content: line.content,
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: extractTags(line.content),
      createdAt: now,
      updatedHlc: hlc,
      deletedAt: null,
    }

    toAdd.push(newRem)
    syncIds.add(id)
    if (parentId) syncIds.add(parentId)

    parentStack[depth] = id
    parentStack.length = depth + 1
    lastCreatedId = id
  }

  if (toAdd.length > 0) {
    await db.rems.bulkAdd(toAdd)
  }

  for (const id of syncIds) {
    await syncCardsForRem(id)
    await syncRefsForRem(id)
  }

  return lastCreatedId
}

export async function updateRemContent(id: string, content: string): Promise<void> {
  const existing = await db.rems.get(id)
  if (!existing) return

  await db.rems.update(id, {
    content,
    tags: extractTags(content),
    updatedHlc: nextHlc(),
  })

  if (existing.type === 'bullet') {
    await syncCardsForRem(id)
    if (existing.parentId) {
      await syncCardsForRem(existing.parentId)
      await syncAncestorChildCards(existing.parentId, existing.parentId)
    }
    await syncRefsForRem(id)
  }
}

export async function updateRemOcclusion(
  remId: string,
  occlusion: ImageOcclusionData | null,
): Promise<void> {
  const existing = await db.rems.get(remId)
  if (!existing) return

  const normalized = occlusion ? normalizeOcclusionData(occlusion) : null
  const nextOcclusion =
    normalized && normalized.masks.length > 0 ? normalized : null

  await db.rems.update(remId, {
    occlusion: nextOcclusion,
    updatedHlc: nextHlc(),
  })

  if (existing.type === 'bullet') {
    await syncCardsForRem(remId)
  }
}

export async function updateRemTable(
  remId: string,
  table: RemTableData | null,
): Promise<void> {
  const existing = await db.rems.get(remId)
  if (!existing || existing.deletedAt !== null) return

  const normalized = normalizeTableData(table)
  const content = normalized
    ? getTableContentSummary(normalized)
    : existing.content
  const tags = normalized
    ? [...new Set([...extractTags(content), ...collectTableTags(normalized)])]
    : extractTags(existing.content)

  await db.rems.update(remId, {
    table: normalized,
    content,
    tags,
    updatedHlc: nextHlc(),
  })

  await syncCardsForRem(remId)
  await syncRefsForRem(remId)
}

export async function updateTableCellValue(
  remId: string,
  rowId: string,
  columnId: string,
  value: string,
): Promise<void> {
  const existing = await db.rems.get(remId)
  if (!existing || existing.deletedAt !== null || !existing.table) return

  const nextRows = existing.table.rows.map((row) => {
    if (row.id !== rowId) return row
    if (columnId === TABLE_ROW_LABEL_COL_ID) {
      return {
        ...row,
        label: value,
      }
    }
    return {
      ...row,
      cells: {
        ...row.cells,
        [columnId]: {
          ...(row.cells[columnId] ?? {}),
          value,
        },
      },
    }
  })

  await updateRemTable(remId, {
    ...existing.table,
    rows: nextRows,
  })
}

export async function setRemCollapsed(
  id: string,
  collapsed: boolean,
): Promise<void> {
  const rem = await db.rems.get(id)
  if (!rem || rem.collapsed === collapsed) return
  await db.rems.update(id, {
    collapsed,
    updatedHlc: nextHlc(),
  })
}

export async function toggleRemCollapsed(id: string): Promise<void> {
  const rem = await db.rems.get(id)
  if (!rem) return
  await db.rems.update(id, {
    collapsed: !rem.collapsed,
    updatedHlc: nextHlc(),
  })
}

export async function toggleRemPinned(id: string): Promise<void> {
  const rem = await db.rems.get(id)
  if (!rem) return
  await db.rems.update(id, {
    isPinned: !rem.isPinned,
    updatedHlc: nextHlc(),
  })
}

export async function setRemDeckDisabled(
  id: string,
  disabled: boolean,
): Promise<void> {
  const rem = await db.rems.get(id)
  if (
    !rem ||
    rem.deletedAt !== null ||
    (rem.type !== 'document' && rem.type !== 'folder')
  ) {
    return
  }
  if (Boolean(rem.deckDisabled) === disabled) return
  await db.rems.update(id, {
    deckDisabled: disabled,
    updatedHlc: nextHlc(),
  })
}

export async function toggleRemDeckDisabled(id: string): Promise<void> {
  const rem = await db.rems.get(id)
  if (
    !rem ||
    rem.deletedAt !== null ||
    (rem.type !== 'document' && rem.type !== 'folder')
  ) {
    return
  }
  await db.rems.update(id, {
    deckDisabled: !rem.deckDisabled,
    updatedHlc: nextHlc(),
  })
}

export async function updateRemAppearance(
  id: string,
  patch: { icon?: string | null; iconColor?: RemColor | null },
): Promise<void> {
  const rem = await db.rems.get(id)
  if (!rem || rem.deletedAt !== null) return

  const nextIcon =
    rem.type === 'document'
      ? patch.icon === undefined
        ? (rem.icon ?? null)
        : typeof patch.icon === 'string' && patch.icon.trim()
          ? patch.icon.trim()
          : null
      : null

  const nextColor =
    patch.iconColor === undefined
      ? (rem.iconColor ?? null)
      : patch.iconColor && isValidRemColor(patch.iconColor)
        ? patch.iconColor
        : null

  await db.rems.update(id, {
    icon: nextIcon,
    iconColor: nextColor,
    updatedHlc: nextHlc(),
  })
}

export async function indentRem(id: string): Promise<boolean> {
  const rem = await db.rems.get(id)
  if (!rem || rem.deletedAt !== null) return false

  const oldParentId = rem.parentId
  const siblings = sortRems(
    await db.rems
      .filter((r) => r.deletedAt === null && r.parentId === rem.parentId)
      .toArray(),
  )
  const idx = siblings.findIndex((s) => s.id === id)
  if (idx <= 0) return false

  const newParent = siblings[idx - 1]
  const newSiblings = await db.rems
    .filter((r) => r.deletedAt === null && r.parentId === newParent.id)
    .toArray()
  const orderKey = computeKeyAfterLast(newSiblings)

  await db.rems.update(id, {
    parentId: newParent.id,
    orderKey,
    updatedHlc: nextHlc(),
  })

  if (newParent.collapsed) {
    await db.rems.update(newParent.id, {
      collapsed: false,
      updatedHlc: nextHlc(),
    })
  }

  if (oldParentId) {
    await syncCardsForRem(oldParentId)
    await syncAncestorChildCards(oldParentId, oldParentId)
  }
  await syncCardsForRem(newParent.id)
  await syncAncestorChildCards(newParent.parentId)
  return true
}

export async function outdentRem(
  id: string,
  stopAtParentId: string | null,
): Promise<boolean> {
  const rem = await db.rems.get(id)
  if (!rem || rem.deletedAt !== null || !rem.parentId) return false
  if (rem.parentId === stopAtParentId) return false

  const oldParentId = rem.parentId
  const parent = await db.rems.get(rem.parentId)
  if (!parent) return false

  const parentSiblings = sortRems(
    await db.rems
      .filter((r) => r.deletedAt === null && r.parentId === parent.parentId)
      .toArray(),
  )
  const parentIdx = parentSiblings.findIndex((s) => s.id === parent.id)
  const nextSibling =
    parentIdx >= 0 && parentIdx + 1 < parentSiblings.length
      ? parentSiblings[parentIdx + 1]
      : null

  const orderKey = computeKeyBetween(
    parent.orderKey,
    nextSibling?.orderKey ?? null,
  )

  await db.rems.update(id, {
    parentId: parent.parentId,
    orderKey,
    updatedHlc: nextHlc(),
  })

  await syncCardsForRem(oldParentId)
  await syncAncestorChildCards(oldParentId, oldParentId)
  if (parent.parentId) {
    await syncCardsForRem(parent.parentId)
    await syncAncestorChildCards(parent.parentId, parent.parentId)
  }
  return true
}

export async function moveRemByOffset(
  id: string,
  direction: -1 | 1,
): Promise<boolean> {
  const rem = await db.rems.get(id)
  if (!rem || rem.deletedAt !== null) return false

  const siblings = sortRems(
    await db.rems
      .filter((r) => r.deletedAt === null && r.parentId === rem.parentId)
      .toArray(),
  )
  const idx = siblings.findIndex((s) => s.id === id)
  const targetIdx = idx + direction
  if (idx === -1 || targetIdx < 0 || targetIdx >= siblings.length) return false

  let newOrderKey: string
  if (direction === -1) {
    const prev = targetIdx > 0 ? siblings[targetIdx - 1] : null
    const next = siblings[targetIdx]
    newOrderKey = computeKeyBetween(prev?.orderKey ?? null, next.orderKey)
  } else {
    const prev = siblings[targetIdx]
    const next = targetIdx + 1 < siblings.length ? siblings[targetIdx + 1] : null
    newOrderKey = computeKeyBetween(prev.orderKey, next?.orderKey ?? null)
  }

  await db.rems.update(id, {
    orderKey: newOrderKey,
    updatedHlc: nextHlc(),
  })
  if (rem.parentId) {
    await syncCardsForRem(rem.parentId)
    await syncAncestorChildCards(rem.parentId, rem.parentId)
  }
  return true
}

export async function softDeleteRem(id: string): Promise<void> {
  const target = await db.rems.get(id)
  const all = await db.rems.filter((r) => r.deletedAt === null).toArray()
  const ids = collectSubtreeIds(all, id)
  const now = Date.now()
  const hlc = nextHlc()

  await db.transaction('rw', db.rems, db.cards, async () => {
    for (const targetId of ids) {
      await db.rems.update(targetId, {
        deletedAt: now,
        updatedHlc: hlc,
      })
      await db.cards
        .where('remId')
        .equals(targetId)
        .modify({ deletedAt: now, updatedHlc: hlc })
    }
  })

  if (target?.parentId) {
    await syncCardsForRem(target.parentId)
    await syncAncestorChildCards(target.parentId, target.parentId)
  }
}

export async function updateRemsHighlightColor(
  ids: string[],
  highlightColor: HighlightColor | null,
): Promise<void> {
  if (ids.length === 0) return
  const hlc = nextHlc()
  const targetSet = new Set(ids)
  await db.rems
    .filter((r) => r.deletedAt === null && targetSet.has(r.id))
    .modify((rem) => {
      rem.highlightColor = highlightColor
      rem.updatedHlc = hlc
    })
}

export async function setRemsCollapsedBatch(
  ids: string[],
  collapsed: boolean,
): Promise<void> {
  if (ids.length === 0) return
  const hlc = nextHlc()
  const targetSet = new Set(ids)
  await db.rems
    .filter((r) => r.deletedAt === null && targetSet.has(r.id))
    .modify((rem) => {
      rem.collapsed = collapsed
      rem.updatedHlc = hlc
    })
}

export async function indentRemsBatch(orderedTopIds: string[]): Promise<void> {
  const selectedSet = new Set(orderedTopIds)
  for (const id of orderedTopIds) {
    const rem = await db.rems.get(id)
    if (!rem || rem.deletedAt !== null) continue
    const siblings = sortRems(
      await db.rems
        .filter((r) => r.deletedAt === null && r.parentId === rem.parentId)
        .toArray(),
    )
    const idx = siblings.findIndex((s) => s.id === id)
    if (idx <= 0) continue
    if (selectedSet.has(siblings[idx - 1].id)) continue
    await indentRem(id)
  }
}

export async function outdentRemsBatch(
  orderedTopIds: string[],
  stopAtParentId: string | null,
): Promise<void> {
  for (let i = orderedTopIds.length - 1; i >= 0; i--) {
    await outdentRem(orderedTopIds[i], stopAtParentId)
  }
}

export async function moveRemsBatch(
  orderedTopIds: string[],
  direction: -1 | 1,
): Promise<void> {
  const selectedSet = new Set(orderedTopIds)
  const list =
    direction === -1 ? orderedTopIds : [...orderedTopIds].reverse()

  for (const id of list) {
    const rem = await db.rems.get(id)
    if (!rem || rem.deletedAt !== null) continue
    const siblings = sortRems(
      await db.rems
        .filter((r) => r.deletedAt === null && r.parentId === rem.parentId)
        .toArray(),
    )
    const idx = siblings.findIndex((s) => s.id === id)
    const neighborIdx = idx + direction
    if (idx === -1 || neighborIdx < 0 || neighborIdx >= siblings.length) continue
    if (selectedSet.has(siblings[neighborIdx].id)) continue
    await moveRemByOffset(id, direction)
  }
}

export async function softDeleteRemsBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  const all = await db.rems.filter((r) => r.deletedAt === null).toArray()
  const deleteIds = new Set<string>()
  const parentIdsToSync = new Set<string>()
  const byId = new Map(all.map((r) => [r.id, r]))

  for (const id of ids) {
    const target = byId.get(id)
    if (target?.parentId) parentIdsToSync.add(target.parentId)
    for (const subId of collectSubtreeIds(all, id)) {
      deleteIds.add(subId)
    }
  }

  const now = Date.now()
  const hlc = nextHlc()
  await db.transaction('rw', db.rems, db.cards, async () => {
    for (const targetId of deleteIds) {
      await db.rems.update(targetId, {
        deletedAt: now,
        updatedHlc: hlc,
      })
      await db.cards
        .where('remId')
        .equals(targetId)
        .modify({ deletedAt: now, updatedHlc: hlc })
    }
  })

  for (const parentId of parentIdsToSync) {
    if (!deleteIds.has(parentId)) {
      await syncCardsForRem(parentId)
    }
  }
}

export async function duplicateRemsBatch(
  orderedTopIds: string[],
): Promise<string[]> {
  if (orderedTopIds.length === 0) return []
  const all = await db.rems.filter((r) => r.deletedAt === null).toArray()
  const byId = new Map(all.map((r) => [r.id, r]))
  const createdTopIds: string[] = []
  const createdAllIds: string[] = []
  const parentIdsToSync = new Set<string>()
  const now = Date.now()
  const hlc = nextHlc()

  const toAdd: Rem[] = []

  for (let i = orderedTopIds.length - 1; i >= 0; i--) {
    const source = byId.get(orderedTopIds[i])
    if (!source || source.type === 'document' || source.type === 'folder') {
      continue
    }
    const siblings = sortRems(
      all.filter((r) => r.parentId === source.parentId),
    )
    const idx = siblings.findIndex((s) => s.id === source.id)
    const nextSibling =
      idx >= 0 && idx + 1 < siblings.length ? siblings[idx + 1] : null
    const topOrderKey = computeKeyBetween(
      source.orderKey,
      nextSibling?.orderKey ?? null,
    )

    function cloneSubtree(
      orig: Rem,
      newParentId: string | null,
      orderKey: string,
    ): string {
      const cloneId = newId()
      const clone: Rem = {
        ...orig,
        id: cloneId,
        parentId: newParentId,
        orderKey,
        createdAt: now,
        updatedHlc: hlc,
        deletedAt: null,
      }
      toAdd.push(clone)
      all.push(clone)
      createdAllIds.push(cloneId)

      const children = getActiveChildren(all, orig.id)
      let prevKey: string | null = null
      for (const child of children) {
        const childKey = computeKeyBetween(prevKey, null)
        prevKey = childKey
        cloneSubtree(child, cloneId, childKey)
      }
      return cloneId
    }

    const newTopId = cloneSubtree(source, source.parentId, topOrderKey)
    createdTopIds.unshift(newTopId)
    if (source.parentId) parentIdsToSync.add(source.parentId)
  }

  if (toAdd.length > 0) {
    await db.rems.bulkAdd(toAdd)
  }
  for (const id of createdAllIds) {
    await syncCardsForRem(id)
    await syncRefsForRem(id)
  }
  for (const parentId of parentIdsToSync) {
    await syncCardsForRem(parentId)
  }

  return createdTopIds
}

export type BatchTransformMode =
  | 'todo'
  | 'toggle_done'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'quote'
  | 'plain'
  | 'clear_formatting'

function stripInlineMarkdown(content: string): string {
  return content
    .replace(/==(?:(?:yellow|red|green|blue|purple|orange):)?(\S|\S[^=\n]*?\S)==/g, '$1')
    .replace(/\*\*\*(\S|\S[^*\n]*?\S)\*\*\*/g, '$1')
    .replace(/(\*\*|__)(\S|\S[^\n]*?\S)\1/g, '$2')
    .replace(/~~(\S|\S[^~\n]*?\S)~~/g, '$1')
    .replace(/(?<![a-zA-Z0-9])(\*|_)(\S|\S[^\n]*?\S)\1(?![a-zA-Z0-9])/g, '$2')
}

export async function transformRemsBatch(
  ids: string[],
  mode: BatchTransformMode,
): Promise<void> {
  if (ids.length === 0) return
  const hlc = nextHlc()
  const parentIds = new Set<string>()
  const updatedIds: string[] = []

  for (const id of ids) {
    const rem = await db.rems.get(id)
    if (!rem || rem.deletedAt !== null || rem.type !== 'bullet') continue
    let nextContent = rem.content
    if (mode === 'todo') {
      nextContent = setBlockPrefix(rem.content, '- [ ] ')
    } else if (mode === 'toggle_done') {
      nextContent = toggleTodoLine(rem.content)
    } else if (mode === 'h1') {
      nextContent = setBlockPrefix(rem.content, '# ')
    } else if (mode === 'h2') {
      nextContent = setBlockPrefix(rem.content, '## ')
    } else if (mode === 'h3') {
      nextContent = setBlockPrefix(rem.content, '### ')
    } else if (mode === 'quote') {
      nextContent = setBlockPrefix(rem.content, '> ')
    } else if (mode === 'plain') {
      nextContent = setBlockPrefix(rem.content, '')
    } else if (mode === 'clear_formatting') {
      nextContent = stripInlineMarkdown(setBlockPrefix(rem.content, ''))
    }

    if (nextContent !== rem.content) {
      await db.rems.update(id, {
        content: nextContent,
        tags: extractTags(nextContent),
        updatedHlc: hlc,
      })
      updatedIds.push(id)
      if (rem.parentId) parentIds.add(rem.parentId)
    }
  }

  for (const id of updatedIds) {
    await syncCardsForRem(id)
    await syncRefsForRem(id)
  }
  for (const parentId of parentIds) {
    await syncCardsForRem(parentId)
  }
}

export async function rewriteRemsCardDirectionBatch(
  ids: string[],
  direction: CardDirection,
): Promise<void> {
  if (ids.length === 0) return
  const hlc = nextHlc()
  const updatedIds: string[] = []

  for (const id of ids) {
    const rem = await db.rems.get(id)
    if (!rem || rem.deletedAt !== null || rem.type !== 'bullet') continue
    const delim = extractCardDelimiter(rem.content)
    if (!delim || delim.isMultiline) continue
    const nextContent = rewriteCardDirection(rem.content, direction)
    if (nextContent !== rem.content) {
      await db.rems.update(id, {
        content: nextContent,
        updatedHlc: hlc,
      })
      updatedIds.push(id)
    }
  }

  for (const id of updatedIds) {
    await syncCardsForRem(id)
  }
}

export async function swapRemsCardSidesBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  const hlc = nextHlc()
  const updatedIds: string[] = []

  for (const id of ids) {
    const rem = await db.rems.get(id)
    if (!rem || rem.deletedAt !== null || rem.type !== 'bullet') continue
    const nextContent = swapCardSides(rem.content)
    if (nextContent !== rem.content) {
      await db.rems.update(id, {
        content: nextContent,
        updatedHlc: hlc,
      })
      updatedIds.push(id)
    }
  }

  for (const id of updatedIds) {
    await syncCardsForRem(id)
  }
}

export async function sortRemsBatch(
  orderedTopIds: string[],
  direction: 'asc' | 'desc' = 'asc',
): Promise<void> {
  if (orderedTopIds.length < 2) return
  const rems = await db.rems.bulkGet(orderedTopIds)
  const valid = rems.filter(
    (r): r is Rem => Boolean(r && r.deletedAt === null && r.type === 'bullet'),
  )
  const byParent = new Map<string, Rem[]>()
  for (const r of valid) {
    const key = r.parentId ?? '__root__'
    const list = byParent.get(key) ?? []
    list.push(r)
    byParent.set(key, list)
  }

  const hlc = nextHlc()
  await db.transaction('rw', db.rems, async () => {
    for (const group of byParent.values()) {
      if (group.length < 2) continue
      const keySlots = sortRems(group).map((r) => r.orderKey)
      const sortedByText = [...group].sort((a, b) => {
        const cmp = a.content.localeCompare(b.content, undefined, {
          sensitivity: 'base',
        })
        return direction === 'asc' ? cmp : -cmp
      })
      for (let i = 0; i < sortedByText.length; i++) {
        await db.rems.update(sortedByText[i].id, {
          orderKey: keySlots[i],
          updatedHlc: hlc,
        })
      }
    }
  })
}

export async function mergeRemsBatch(
  orderedTopIds: string[],
): Promise<string | null> {
  if (orderedTopIds.length < 2) return null
  const all = await db.rems.filter((r) => r.deletedAt === null).toArray()
  const byId = new Map(all.map((r) => [r.id, r]))
  const first = byId.get(orderedTopIds[0])
  if (!first || first.type !== 'bullet') return null

  const parts: string[] = [first.content]
  const deleteIds: string[] = []
  const parentIdsToSync = new Set<string>()

  for (let i = 1; i < orderedTopIds.length; i++) {
    const item = byId.get(orderedTopIds[i])
    if (!item || item.type !== 'bullet') continue
    const hasKids = all.some((r) => r.parentId === item.id)
    if (hasKids) continue
    if (item.content.trim()) {
      parts.push(item.content.trim())
    }
    deleteIds.push(item.id)
    if (item.parentId) parentIdsToSync.add(item.parentId)
  }

  if (deleteIds.length === 0) return first.id

  const merged = parts.join(' ')
  const now = Date.now()
  const hlc = nextHlc()

  await db.transaction('rw', db.rems, db.cards, async () => {
    await db.rems.update(first.id, {
      content: merged,
      tags: extractTags(merged),
      updatedHlc: hlc,
    })
    for (const delId of deleteIds) {
      await db.rems.update(delId, {
        deletedAt: now,
        updatedHlc: hlc,
      })
      await db.cards
        .where('remId')
        .equals(delId)
        .modify({ deletedAt: now, updatedHlc: hlc })
    }
  })

  await syncCardsForRem(first.id)
  await syncRefsForRem(first.id)
  for (const pId of parentIdsToSync) {
    await syncCardsForRem(pId)
  }
  return first.id
}

export async function mergeRemWithPrevious(
  remId: string,
  prevRemId: string,
): Promise<number | null> {
  const [rem, prevRem] = await Promise.all([
    db.rems.get(remId),
    db.rems.get(prevRemId),
  ])
  if (
    !rem ||
    !prevRem ||
    rem.deletedAt !== null ||
    prevRem.deletedAt !== null ||
    rem.type !== 'bullet' ||
    prevRem.type !== 'bullet'
  ) {
    return null
  }

  const children = await db.rems
    .filter((r) => r.deletedAt === null && r.parentId === remId)
    .count()
  if (children > 0) return null

  const joinOffset = prevRem.content.length
  const merged = `${prevRem.content}${rem.content}`
  const now = Date.now()
  const hlc = nextHlc()

  await db.transaction('rw', db.rems, db.cards, async () => {
    await db.rems.update(prevRemId, {
      content: merged,
      tags: extractTags(merged),
      updatedHlc: hlc,
    })
    await db.rems.update(remId, {
      deletedAt: now,
      updatedHlc: hlc,
    })
    await db.cards
      .where('remId')
      .equals(remId)
      .modify({ deletedAt: now, updatedHlc: hlc })
  })

  await syncCardsForRem(prevRemId)
  await syncRefsForRem(prevRemId)
  if (rem.parentId) await syncCardsForRem(rem.parentId)
  if (prevRem.parentId && prevRem.parentId !== rem.parentId) {
    await syncCardsForRem(prevRem.parentId)
  }

  return joinOffset
}

export async function syncDocumentTreeFromEditor(
  rootRemId: string,
  flattened: FlattenedTipTapRem[],
): Promise<void> {
  const allActive = await db.rems.filter((r) => r.deletedAt === null).toArray()
  const byId = new Map(allActive.map((r) => [r.id, r]))

  // Collect only bullet & portal descendants of rootRemId (never touch sub-documents/folders)
  const existingDescendantIds = new Set<string>()
  const queue: string[] = [rootRemId]
  while (queue.length > 0) {
    const curId = queue.shift()!
    for (const r of allActive) {
      if (
        r.parentId === curId &&
        (r.type === 'bullet' || r.type === 'portal') &&
        !existingDescendantIds.has(r.id)
      ) {
        existingDescendantIds.add(r.id)
        queue.push(r.id)
      }
    }
  }

  // Group flattened items by parentId to compute stable fractional orderKeys
  const groups = new Map<string, FlattenedTipTapRem[]>()
  for (const item of flattened) {
    const list = groups.get(item.parentId) ?? []
    list.push(item)
    groups.set(item.parentId, list)
  }

  const now = Date.now()
  const hlc = nextHlc()
  const toAdd: Rem[] = []
  const toUpdate: Array<{ id: string; changes: Partial<Rem> }> = []
  const seenIds = new Set<string>()
  const syncCardIds = new Set<string>()
  const syncRefIds = new Set<string>()

  for (const [parentId, items] of groups.entries()) {
    let prevKey: string | null = null

    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      seenIds.add(item.id)
      const existing = byId.get(item.id)

      const laterKeys = items
        .slice(i + 1)
        .map((later) => byId.get(later.id))
        .filter(
          (r): r is Rem => Boolean(r && r.parentId === parentId),
        )
        .map((r) => r.orderKey)

      const canKeep =
        existing !== undefined &&
        existing.parentId === parentId &&
        (prevKey === null || existing.orderKey > prevKey) &&
        !laterKeys.some((k) => k <= existing.orderKey)

      let orderKey: string
      if (canKeep) {
        orderKey = existing.orderKey
      } else {
        const validUpperBounds = laterKeys.filter(
          (k) => prevKey === null || k > prevKey,
        )
        const minUpper =
          validUpperBounds.length > 0
            ? validUpperBounds.reduce((min, k) => (k < min ? k : min))
            : null
        orderKey = computeKeyBetween(prevKey, minUpper)
      }
      prevKey = orderKey

      if (!existing) {
        const normalizedTable = item.table ? normalizeTableData(item.table) : null
        toAdd.push({
          id: item.id,
          parentId,
          orderKey,
          type: item.type,
          content: item.content,
          portalTargetId: item.portalTargetId,
          isPinned: false,
          collapsed: item.collapsed,
          tags: [
            ...new Set([
              ...extractTags(item.content),
              ...collectTableTags(normalizedTable),
            ]),
          ],
          highlightColor: item.highlightColor,
          ...(normalizedTable ? { table: normalizedTable } : {}),
          createdAt: now,
          updatedHlc: hlc,
          deletedAt: null,
        })
        if (item.type === 'bullet') {
          syncCardIds.add(item.id)
          syncRefIds.add(item.id)
        }
        syncCardIds.add(parentId)
      } else {
        const changes: Partial<Rem> = {}
        let changed = false
        const normalizedIncomingTable = item.table
          ? normalizeTableData(item.table)
          : null
        const tableChanged =
          JSON.stringify(existing.table ?? null) !==
          JSON.stringify(normalizedIncomingTable)

        if (existing.parentId !== parentId) {
          changes.parentId = parentId
          changed = true
          if (existing.parentId) syncCardIds.add(existing.parentId)
          syncCardIds.add(parentId)
        }
        if (existing.orderKey !== orderKey) {
          changes.orderKey = orderKey
          changed = true
          syncCardIds.add(parentId)
        }
        if (existing.content !== item.content || tableChanged) {
          changes.content = item.content
          changes.tags = [
            ...new Set([
              ...extractTags(item.content),
              ...collectTableTags(normalizedIncomingTable),
            ]),
          ]
          if (tableChanged) {
            changes.table = normalizedIncomingTable
          }
          changed = true
          if (item.type === 'bullet') {
            syncCardIds.add(item.id)
            syncRefIds.add(item.id)
          }
          syncCardIds.add(parentId)
        }
        if (existing.collapsed !== item.collapsed) {
          changes.collapsed = item.collapsed
          changed = true
        }
        if ((existing.highlightColor ?? null) !== item.highlightColor) {
          changes.highlightColor = item.highlightColor
          changed = true
        }
        if (existing.portalTargetId !== item.portalTargetId) {
          changes.portalTargetId = item.portalTargetId
          changed = true
        }

        if (changed) {
          changes.updatedHlc = hlc
          toUpdate.push({ id: item.id, changes })
        }
      }
    }
  }

  const toDeleteIds: string[] = []
  for (const oldId of existingDescendantIds) {
    if (!seenIds.has(oldId)) {
      toDeleteIds.push(oldId)
      const oldRem = byId.get(oldId)
      if (oldRem?.parentId && !toDeleteIds.includes(oldRem.parentId)) {
        syncCardIds.add(oldRem.parentId)
      }
    }
  }

  if (toAdd.length === 0 && toUpdate.length === 0 && toDeleteIds.length === 0) {
    return
  }

  await db.transaction('rw', db.rems, db.cards, async () => {
    if (toAdd.length > 0) {
      await db.rems.bulkAdd(toAdd)
    }
    for (const upd of toUpdate) {
      await db.rems.update(upd.id, upd.changes)
    }
    for (const delId of toDeleteIds) {
      await db.rems.update(delId, {
        deletedAt: now,
        updatedHlc: hlc,
      })
      await db.cards
        .where('remId')
        .equals(delId)
        .modify({ deletedAt: now, updatedHlc: hlc })
    }
  })

  const deletedSet = new Set(toDeleteIds)
  const ancestorExpandedIds = new Set<string>(syncCardIds)
  const latestById = new Map(byId)
  for (const r of toAdd) latestById.set(r.id, r)
  for (const upd of toUpdate) {
    const cur = latestById.get(upd.id)
    if (cur) latestById.set(upd.id, { ...cur, ...upd.changes })
  }
  for (const seedId of syncCardIds) {
    const walked = new Set<string>([seedId])
    let cur = latestById.get(seedId)
    while (cur?.parentId && !walked.has(cur.parentId)) {
      walked.add(cur.parentId)
      const anc = latestById.get(cur.parentId)
      if (!anc || anc.deletedAt !== null) break
      if (
        anc.type === 'bullet' &&
        extractCardDelimiter(anc.content)?.isMultiline
      ) {
        ancestorExpandedIds.add(anc.id)
      }
      cur = anc
    }
  }

  for (const id of ancestorExpandedIds) {
    if (!deletedSet.has(id) && id !== rootRemId) {
      await syncCardsForRem(id)
    } else if (id === rootRemId) {
      const rootRem = byId.get(rootRemId)
      if (rootRem?.type === 'bullet') {
        await syncCardsForRem(rootRemId)
      }
    }
  }
  for (const id of syncRefIds) {
    if (!deletedSet.has(id)) {
      await syncRefsForRem(id)
    }
  }
}

export async function getOrCreateDailyNote(
  dateStr = todayIsoDate(),
): Promise<string> {
  const allActive = await db.rems.filter((r) => r.deletedAt === null).toArray()

  let folder = allActive.find(
    (r) =>
      r.type === 'folder' &&
      r.parentId === null &&
      r.content === DAILY_NOTES_FOLDER_TITLE,
  )

  if (!folder) {
    folder = await createRem({
      parentId: null,
      type: 'folder',
      content: DAILY_NOTES_FOLDER_TITLE,
    })
  }

  const existing = allActive.find(
    (r) =>
      r.type === 'document' &&
      r.parentId === folder.id &&
      r.content === dateStr,
  )
  if (existing) return existing.id

  const doc = await createRem({
    parentId: folder.id,
    type: 'document',
    content: dateStr,
  })
  await createRem({
    parentId: doc.id,
    type: 'bullet',
    content: '',
  })
  return doc.id
}

export async function moveSidebarRem(
  remId: string,
  targetParentId: string | null,
  position: { beforeId?: string | null; afterId?: string | null } = {},
): Promise<boolean> {
  const rem = await db.rems.get(remId)
  if (
    !rem ||
    rem.deletedAt !== null ||
    (rem.type !== 'folder' && rem.type !== 'document')
  ) {
    return false
  }

  const allActive = await db.rems.filter((r) => r.deletedAt === null).toArray()
  if (!canMoveSidebarRem(allActive, remId, targetParentId)) {
    return false
  }

  const siblingsInTarget = allActive.filter(
    (r) => r.parentId === targetParentId,
  )
  const orderKey = computeSidebarDropOrderKey(siblingsInTarget, remId, position)
  const hlc = nextHlc()

  await db.transaction('rw', db.rems, async () => {
    await db.rems.update(remId, {
      parentId: targetParentId,
      orderKey,
      updatedHlc: hlc,
    })

    if (targetParentId) {
      const targetParent = allActive.find((r) => r.id === targetParentId)
      if (targetParent?.collapsed) {
        await db.rems.update(targetParentId, {
          collapsed: false,
          updatedHlc: hlc,
        })
      }
    }
  })

  return true
}

export async function restoreRemSubtree(rootId: string): Promise<boolean> {
  const root = await db.rems.get(rootId)
  if (!root || root.deletedAt === null || root.purgedAt != null) return false

  const allRems = await db.rems.toArray()
  const deletedByParent = new Map<string, Rem[]>()
  for (const r of allRems) {
    if (r.deletedAt === null || r.purgedAt != null || !r.parentId) continue
    const list = deletedByParent.get(r.parentId) ?? []
    list.push(r)
    deletedByParent.set(r.parentId, list)
  }

  const subtreeIds: string[] = [rootId]
  const seen = new Set<string>([rootId])
  const queue: string[] = [rootId]
  while (queue.length > 0) {
    const cur = queue.shift()!
    for (const child of deletedByParent.get(cur) ?? []) {
      if (seen.has(child.id)) continue
      seen.add(child.id)
      subtreeIds.push(child.id)
      queue.push(child.id)
    }
  }

  const byId = new Map(allRems.map((r) => [r.id, r]))
  const parent = root.parentId ? byId.get(root.parentId) : undefined
  const parentIsActive = Boolean(parent && parent.deletedAt === null)

  let restoredParentId = root.parentId
  let restoredOrderKey = root.orderKey
  if (root.parentId !== null && !parentIsActive) {
    restoredParentId = null
    const rootSiblings = allRems.filter(
      (r) => r.deletedAt === null && r.parentId === null,
    )
    restoredOrderKey = computeKeyAfterLast(rootSiblings)
  }

  const hlc = nextHlc()
  await db.transaction('rw', db.rems, db.cards, async () => {
    for (const id of subtreeIds) {
      if (id === rootId) {
        await db.rems.update(id, {
          parentId: restoredParentId,
          orderKey: restoredOrderKey,
          deletedAt: null,
          updatedHlc: hlc,
        })
      } else {
        await db.rems.update(id, {
          deletedAt: null,
          updatedHlc: hlc,
        })
      }
      await db.cards
        .filter((c) => c.remId === id && c.purgedAt == null)
        .modify({ deletedAt: null, updatedHlc: hlc })
    }
  })

  for (const id of subtreeIds) {
    const item = byId.get(id)
    if (item?.type === 'bullet') {
      await syncCardsForRem(id)
      await syncRefsForRem(id)
    }
  }
  if (restoredParentId) {
    const restoredParent = byId.get(restoredParentId)
    if (restoredParent?.type === 'bullet') {
      await syncCardsForRem(restoredParentId)
    }
  }

  return true
}

export async function permanentlyDeleteRemSubtree(rootId: string): Promise<void> {
  const allRems = await db.rems.toArray()
  const byId = new Map(allRems.map((r) => [r.id, r]))
  const root = byId.get(rootId)
  if (!root) return

  const childrenByParent = new Map<string, Rem[]>()
  for (const r of allRems) {
    if (!r.parentId || r.purgedAt != null) continue
    const list = childrenByParent.get(r.parentId) ?? []
    list.push(r)
    childrenByParent.set(r.parentId, list)
  }

  const ids: string[] = [rootId]
  const seen = new Set<string>([rootId])
  const queue: string[] = [rootId]
  while (queue.length > 0) {
    const cur = queue.shift()!
    for (const child of childrenByParent.get(cur) ?? []) {
      if (seen.has(child.id)) continue
      seen.add(child.id)
      ids.push(child.id)
      queue.push(child.id)
    }
  }

  const idSet = new Set(ids)
  const now = Date.now()
  const hlc = nextHlc()
  const remsToPurge = ids
    .map((id) => byId.get(id))
    .filter((r): r is Rem => Boolean(r && r.purgedAt == null))
    .map((r) => buildPurgedRemTombstone(r, now, hlc))

  const cardsToPurge = (
    await db.cards
      .filter((c) => idSet.has(c.remId) && c.purgedAt == null)
      .toArray()
  ).map((c) => buildPurgedCardTombstone(c, now, hlc))

  await db.transaction('rw', db.rems, db.cards, db.remRefs, async () => {
    if (remsToPurge.length > 0) {
      await db.rems.bulkPut(remsToPurge)
    }
    if (cardsToPurge.length > 0) {
      await db.cards.bulkPut(cardsToPurge)
    }
    await db.remRefs
      .filter((ref) => idSet.has(ref.sourceRemId) || idSet.has(ref.targetRemId))
      .delete()
  })

  await garbageCollectOrphanedMedia()
}

export async function emptyTrash(): Promise<void> {
  const [trashedRems, trashedCards] = await Promise.all([
    db.rems.filter((r) => r.deletedAt !== null && r.purgedAt == null).toArray(),
    db.cards.filter((c) => c.deletedAt !== null && c.purgedAt == null).toArray(),
  ])
  if (trashedRems.length === 0 && trashedCards.length === 0) return

  const remIds = trashedRems.map((r) => r.id)
  const remIdSet = new Set(remIds)
  const remLinkedCards =
    remIds.length > 0
      ? await db.cards
          .filter((c) => remIdSet.has(c.remId) && c.purgedAt == null)
          .toArray()
      : []

  const cardById = new Map<string, Card>()
  for (const card of trashedCards) cardById.set(card.id, card)
  for (const card of remLinkedCards) cardById.set(card.id, card)

  const now = Date.now()
  const hlc = nextHlc()
  const remsToPurge = trashedRems.map((r) =>
    buildPurgedRemTombstone(r, now, hlc),
  )
  const cardsToPurge = [...cardById.values()].map((c) =>
    buildPurgedCardTombstone(c, now, hlc),
  )

  await db.transaction('rw', db.rems, db.cards, db.remRefs, async () => {
    if (remsToPurge.length > 0) {
      await db.rems.bulkPut(remsToPurge)
    }
    if (cardsToPurge.length > 0) {
      await db.cards.bulkPut(cardsToPurge)
    }
    if (remIds.length > 0) {
      await db.remRefs
        .filter(
          (ref) =>
            remIdSet.has(ref.sourceRemId) || remIdSet.has(ref.targetRemId),
        )
        .delete()
    }
  })

  await garbageCollectOrphanedMedia()
}

export interface GeneratedCardInsertSpec {
  content: string
  children?: string[]
}

export async function insertGeneratedCardRems(params: {
  parentId: string
  afterRemId?: string | null
  replaceEmptyTarget?: boolean
  cards: GeneratedCardInsertSpec[]
}): Promise<Rem[]> {
  const cleanedCards = params.cards
    .map((c) => ({
      content: c.content.trim(),
      children: (c.children ?? []).map((ch) => ch.trim()).filter(Boolean),
    }))
    .filter((c) => c.content.length > 0)

  if (cleanedCards.length === 0) return []

  const siblings = sortRems(
    await db.rems
      .filter((r) => r.deletedAt === null && r.parentId === params.parentId)
      .toArray(),
  )

  const now = Date.now()
  const hlc = nextHlc()
  const toAdd: Rem[] = []
  const createdTopRems: Rem[] = []
  const syncChildIds: string[] = []
  const syncParentIds: string[] = []

  let startIdx = 0
  let prevKey: string | null = null
  let upperBound: string | null = null

  if (params.afterRemId) {
    const idx = siblings.findIndex((s) => s.id === params.afterRemId)
    if (idx !== -1) {
      const target = siblings[idx]
      const nextSibling = idx + 1 < siblings.length ? siblings[idx + 1] : null
      prevKey = target.orderKey
      upperBound = nextSibling?.orderKey ?? null

      if (params.replaceEmptyTarget && target.type === 'bullet' && target.content.trim() === '') {
        const targetChildren = await db.rems
          .filter((r) => r.deletedAt === null && r.parentId === target.id)
          .toArray()
        if (targetChildren.length === 0) {
          const first = cleanedCards[0]
          await db.rems.update(target.id, {
            content: first.content,
            tags: extractTags(first.content),
            updatedHlc: hlc,
          })
          const updatedTarget: Rem = {
            ...target,
            content: first.content,
            tags: extractTags(first.content),
            updatedHlc: hlc,
          }
          createdTopRems.push(updatedTarget)
          syncParentIds.push(target.id)

          let childPrevKey: string | null = null
          for (const childText of first.children) {
            const childKey = computeKeyBetween(childPrevKey, null)
            childPrevKey = childKey
            const childRem: Rem = {
              id: newId(),
              parentId: target.id,
              orderKey: childKey,
              type: 'bullet',
              content: childText,
              portalTargetId: null,
              isPinned: false,
              collapsed: false,
              tags: extractTags(childText),
              createdAt: now,
              updatedHlc: hlc,
              deletedAt: null,
            }
            toAdd.push(childRem)
            syncChildIds.push(childRem.id)
          }

          startIdx = 1
        }
      }
    } else {
      prevKey = siblings.length > 0 ? siblings[siblings.length - 1].orderKey : null
    }
  } else {
    prevKey = siblings.length > 0 ? siblings[siblings.length - 1].orderKey : null
  }

  for (let i = startIdx; i < cleanedCards.length; i++) {
    const spec = cleanedCards[i]
    const orderKey = computeKeyBetween(prevKey, upperBound)
    prevKey = orderKey

    const remId = newId()
    const newRem: Rem = {
      id: remId,
      parentId: params.parentId,
      orderKey,
      type: 'bullet',
      content: spec.content,
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: extractTags(spec.content),
      createdAt: now,
      updatedHlc: hlc,
      deletedAt: null,
    }
    toAdd.push(newRem)
    createdTopRems.push(newRem)
    syncParentIds.push(remId)

    let childPrevKey: string | null = null
    for (const childText of spec.children) {
      const childKey = computeKeyBetween(childPrevKey, null)
      childPrevKey = childKey
      const childRem: Rem = {
        id: newId(),
        parentId: remId,
        orderKey: childKey,
        type: 'bullet',
        content: childText,
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: extractTags(childText),
        createdAt: now,
        updatedHlc: hlc,
        deletedAt: null,
      }
      toAdd.push(childRem)
      syncChildIds.push(childRem.id)
    }
  }

  if (toAdd.length > 0) {
    await db.rems.bulkAdd(toAdd)
  }

  const parent = await db.rems.get(params.parentId)
  if (parent?.collapsed) {
    await db.rems.update(parent.id, {
      collapsed: false,
      updatedHlc: hlc,
    })
  }

  for (const childId of syncChildIds) {
    await syncCardsForRem(childId)
    await syncRefsForRem(childId)
  }
  for (const parentRemId of syncParentIds) {
    await syncCardsForRem(parentRemId)
    await syncRefsForRem(parentRemId)
  }
  if (parent && parent.type === 'bullet') {
    await syncCardsForRem(parent.id)
    await syncAncestorChildCards(parent.parentId, parent.id)
  }

  return createdTopRems
}

export async function applyCardDoctorProposal(params: {
  targetRemId: string
  targetCardId: string
  mode: AiCardDoctorApplyMode
  cards: GeneratedCardInsertSpec[]
}): Promise<{ createdRems: Rem[]; updatedRemId: string | null }> {
  const cleanedCards = params.cards
    .map((c) => ({
      content: c.content.trim(),
      children: (c.children ?? []).map((ch) => ch.trim()).filter(Boolean),
    }))
    .filter((c) => c.content.length > 0)

  if (cleanedCards.length === 0) {
    return { createdRems: [], updatedRemId: null }
  }

  const targetRem = await db.rems.get(params.targetRemId)
  if (!targetRem || targetRem.deletedAt !== null) {
    return { createdRems: [], updatedRemId: null }
  }

  const effectiveMode: AiCardDoctorApplyMode =
    params.mode === 'replace' && (targetRem.table || targetRem.occlusion)
      ? 'insert_and_suspend'
      : params.mode

  const insertParentId = targetRem.parentId ?? targetRem.id
  const insertAfterId = targetRem.parentId ? targetRem.id : null

  if (effectiveMode === 'insert_and_suspend') {
    const createdRems = await insertGeneratedCardRems({
      parentId: insertParentId,
      afterRemId: insertAfterId,
      cards: cleanedCards,
    })
    await setCardsSuspendedByIds([params.targetCardId], true)
    return { createdRems, updatedRemId: null }
  }

  if (effectiveMode === 'insert_keep') {
    const createdRems = await insertGeneratedCardRems({
      parentId: insertParentId,
      afterRemId: insertAfterId,
      cards: cleanedCards,
    })
    return { createdRems, updatedRemId: null }
  }

  // Replace mode on standard/cloze/multiline bullet
  const first = cleanedCards[0]
  await updateRemContent(targetRem.id, first.content)
  if (first.children.length > 0) {
    await insertGeneratedCardRems({
      parentId: targetRem.id,
      cards: first.children.map((c) => ({ content: c })),
    })
    await syncCardsForRem(targetRem.id)
  }

  let createdRems: Rem[] = []
  if (cleanedCards.length > 1 && targetRem.parentId) {
    createdRems = await insertGeneratedCardRems({
      parentId: targetRem.parentId,
      afterRemId: targetRem.id,
      cards: cleanedCards.slice(1),
    })
  }

  return { createdRems, updatedRemId: targetRem.id }
}
