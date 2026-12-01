import { db } from '@/db/database'
import {
  collectSubtreeIds,
  computeKeyAfterLast,
  computeKeyBetween,
  newId,
  nextHlc,
  sortRems,
  todayIsoDate,
} from '@/lib/tree'
import type { Rem, RemType } from '@/types/domain'

const DAILY_NOTES_FOLDER_TITLE = 'Daily Notes'

export async function ensureWorkspaceSeed(): Promise<string> {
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
  const childKey = computeKeyBetween(null, null)

  const b1Id = newId()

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
      id: newId(),
      parentId: welcomeDocId,
      orderKey: k3,
      type: 'bullet',
      content: 'Flashcard syntax (::, :::, {{cloze}}) and FSRS arrive in Slice 2',
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt: now,
      updatedHlc: hlc,
      deletedAt: null,
    },
  ])

  return welcomeDocId
}

export async function createRem(params: {
  parentId: string | null
  type: RemType
  content: string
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
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: Date.now(),
    updatedHlc: nextHlc(),
    deletedAt: null,
  }

  await db.rems.add(rem)
  return rem
}

export async function updateRemContent(id: string, content: string): Promise<void> {
  await db.rems.update(id, {
    content,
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

export async function indentRem(id: string): Promise<boolean> {
  const rem = await db.rems.get(id)
  if (!rem || rem.deletedAt !== null) return false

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
  return true
}

export async function outdentRem(
  id: string,
  stopAtParentId: string | null,
): Promise<boolean> {
  const rem = await db.rems.get(id)
  if (!rem || rem.deletedAt !== null || !rem.parentId) return false
  if (rem.parentId === stopAtParentId) return false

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
  return true
}

export async function softDeleteRem(id: string): Promise<void> {
  const all = await db.rems.filter((r) => r.deletedAt === null).toArray()
  const ids = collectSubtreeIds(all, id)
  const now = Date.now()
  const hlc = nextHlc()

  await db.transaction('rw', db.rems, async () => {
    for (const targetId of ids) {
      await db.rems.update(targetId, {
        deletedAt: now,
        updatedHlc: hlc,
      })
    }
  })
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
