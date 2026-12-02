import { syncCardsForRem } from '@/db/cardRepository'
import { db } from '@/db/database'
import type { ParsedOutlineLine } from '@/lib/pasteParser'
import {
  extractTags,
  extractWikiLinkTitles,
  resolveRemByTitle,
} from '@/lib/referenceParser'
import {
  collectSubtreeIds,
  computeKeyAfterLast,
  computeKeyBetween,
  newId,
  nextHlc,
  sortRems,
  todayIsoDate,
} from '@/lib/tree'
import type { Rem, RemReference, RemType } from '@/types/domain'

const DAILY_NOTES_FOLDER_TITLE = 'Daily Notes'

let seedPromise: Promise<string> | null = null

export function ensureWorkspaceSeed(): Promise<string> {
  if (!seedPromise) {
    seedPromise = runWorkspaceSeed().finally(() => {
      seedPromise = null
    })
  }
  return seedPromise
}

async function runWorkspaceSeed(): Promise<string> {
  const activeCount = await db.rems
    .filter((r) => r.deletedAt === null)
    .count()

  if (activeCount > 0) {
    const firstDoc = await db.rems
      .filter((r) => r.deletedAt === null && r.type === 'document')
      .first()
    if (firstDoc) return firstDoc.id
  }

  const now = Date.now()
  const hlc = nextHlc()

  const welcomeDocId = newId()
  const k1 = computeKeyBetween(null, null)
  const k2 = computeKeyBetween(k1, null)
  const k3 = computeKeyBetween(k2, null)
  const k4 = computeKeyBetween(k3, null)
  const childKey = computeKeyBetween(null, null)

  const b1Id = newId()
  const cardBulletId = newId()

  await db.rems.bulkAdd([
    {
      id: welcomeDocId,
      parentId: null,
      orderKey: k1,
      type: 'document',
      content: 'Welcome to openCard',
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
      content: 'Press Enter to add a bullet, Tab / Shift+Tab to indent or outdent',
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt: now,
      updatedHlc: hlc,
      deletedAt: null,
    },
    {
      id: newId(),
      parentId: b1Id,
      orderKey: childKey,
      type: 'bullet',
      content: 'Click any bullet dot to zoom in (hoist) and focus on a subtree',
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt: now,
      updatedHlc: hlc,
      deletedAt: null,
    },
    {
      id: newId(),
      parentId: welcomeDocId,
      orderKey: k2,
      type: 'bullet',
      content: 'Press Ctrl+K (or Cmd+K) to jump to any folder, document, or bullet',
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt: now,
      updatedHlc: hlc,
      deletedAt: null,
    },
    {
      id: cardBulletId,
      parentId: welcomeDocId,
      orderKey: k3,
      type: 'bullet',
      content: 'Spaced repetition algorithm used in openCard :: FSRS v5',
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt: now,
      updatedHlc: hlc,
      deletedAt: null,
    },
    {
      id: newId(),
      parentId: welcomeDocId,
      orderKey: k4,
      type: 'bullet',
      content: 'Use ::, >>, ==, <<, <>, :::, or {{c1::cloze}} to create flashcards',
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt: now,
      updatedHlc: hlc,
      deletedAt: null,
    },
  ])

  await syncCardsForRem(cardBulletId)
  return welcomeDocId
}

export async function syncRefsForRem(remId: string): Promise<void> {
  const rem = await db.rems.get(remId)
  await db.remRefs.where('sourceRemId').equals(remId).delete()
  if (!rem || rem.deletedAt !== null || rem.type === 'portal') return

  const titles = extractWikiLinkTitles(rem.content)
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
    }
    await syncRefsForRem(id)
  }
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

  if (oldParentId) await syncCardsForRem(oldParentId)
  await syncCardsForRem(newParent.id)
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
  if (parent.parentId) await syncCardsForRem(parent.parentId)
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
  if (rem.parentId) await syncCardsForRem(rem.parentId)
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
