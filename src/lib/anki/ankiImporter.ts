import { syncCardsForRem } from '@/db/cardRepository'
import { db } from '@/db/database'
import { saveImageFile } from '@/db/mediaRepository'
import { syncRefsForRem } from '@/db/remRepository'
import { parseApkgBytes } from '@/lib/anki/apkgParser'
import { parseAnkiDelimitedText } from '@/lib/anki/csvParser'
import {
  resolveAnkiMediaPlaceholders,
  sanitizeAnkiCardSide,
} from '@/lib/anki/htmlToMarkdown'
import type {
  AnkiImportOptions,
  AnkiImportSummary,
  ParsedAnkiImport,
  ParsedAnkiNote,
} from '@/lib/anki/types'
import { extractTags } from '@/lib/referenceParser'
import {
  isQuotaExceededError,
  toUserFriendlyStorageError,
} from '@/lib/storageHealth'
import { computeKeyBetween, newId, nextHlc, sortRems } from '@/lib/tree'
import type { Rem, RemType } from '@/types/domain'

function inferMimeTypeFromFilename(filename: string): string {
  const lower = filename.toLowerCase()
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.gif')) return 'image/gif'
  if (lower.endsWith('.svg')) return 'image/svg+xml'
  if (lower.endsWith('.bmp')) return 'image/bmp'
  return 'image/png'
}

function formatNoteContent(
  note: ParsedAnkiNote,
  mediaUriMap: Map<string, string>,
): string {
  const front = resolveAnkiMediaPlaceholders(note.front, mediaUriMap)
  const back = resolveAnkiMediaPlaceholders(note.back, mediaUriMap)

  if (note.kind === 'cloze') {
    return front
  }
  const safeFront = sanitizeAnkiCardSide(front)
  const safeBack = sanitizeAnkiCardSide(back)
  const op = note.kind === 'reversed' ? '<>' : '::'
  return `${safeFront} ${op} ${safeBack}`
}

export async function parseAnkiFile(file: File): Promise<ParsedAnkiImport> {
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.apkg')) {
    const buffer = await file.arrayBuffer()
    return parseApkgBytes(file.name, buffer)
  }
  const text = await file.text()
  return parseAnkiDelimitedText(file.name, text)
}

export async function commitAnkiImport(
  parsed: ParsedAnkiImport,
  options: AnkiImportOptions = {},
): Promise<AnkiImportSummary> {
  if (parsed.notes.length === 0) {
    return {
      foldersCreated: 0,
      documentsCreated: 0,
      notesImported: 0,
      cardsCreated: 0,
      mediaImported: 0,
      skippedCount: parsed.skipped.length,
      firstDocId: null,
    }
  }

  try {
    // 1. Save referenced embedded media files to IndexedDB media store
    const mediaUriMap = new Map<string, string>()
    const referencedFilenames = new Set<string>()
    for (const note of parsed.notes) {
      for (const filename of note.mediaFilenames) {
        referencedFilenames.add(filename)
      }
    }

    let mediaImported = 0
    for (const filename of referencedFilenames) {
      const bytes = parsed.mediaFiles.get(filename)
      if (!bytes) continue
      const blobBytes = new Uint8Array(bytes)
      const blob = new Blob([blobBytes], {
        type: inferMimeTypeFromFilename(filename),
      })
      const asset = await saveImageFile(blob, { compress: false })
      mediaUriMap.set(filename, `media:${asset.id}`)
      mediaImported += 1
    }

    // 2. Determine which deck path prefixes have subdecks (must be folders)
    const folderPrefixes = new Set<string>()
    for (const note of parsed.notes) {
      for (let i = 1; i < note.deckPath.length; i++) {
        folderPrefixes.add(note.deckPath.slice(0, i).join('::').toLowerCase())
      }
    }

    const existingRems = (await db.rems.toArray()).filter(
      (r) => r.deletedAt === null,
    )
    const lastKeyByParent = new Map<string, string>()
    for (const r of sortRems(existingRems)) {
      lastKeyByParent.set(r.parentId ?? 'root', r.orderKey)
    }

    const existingByParentAndKey = new Map<string, Rem>()
    for (const r of existingRems) {
      if (r.type !== 'folder' && r.type !== 'document') continue
      const mapKey = `${r.parentId ?? 'root'}|${r.type}|${r.content.trim().toLowerCase()}`
      if (!existingByParentAndKey.has(mapKey)) {
        existingByParentAndKey.set(mapKey, r)
      }
    }

    const now = Date.now()
    const hlc = nextHlc()
    const newRems: Rem[] = []
    let foldersCreated = 0
    let documentsCreated = 0
    let firstDocId: string | null = null

    const ensureContainerRem = (
      parentId: string | null,
      type: Extract<RemType, 'folder' | 'document'>,
      title: string,
    ): Rem => {
      const mapKey = `${parentId ?? 'root'}|${type}|${title.trim().toLowerCase()}`
      const existing = existingByParentAndKey.get(mapKey)
      if (existing) {
        if (type === 'document' && !firstDocId) firstDocId = existing.id
        return existing
      }
      const parentKey = parentId ?? 'root'
      const prevKey = lastKeyByParent.get(parentKey) ?? null
      const orderKey = computeKeyBetween(prevKey, null)
      lastKeyByParent.set(parentKey, orderKey)

      const rem: Rem = {
        id: newId(),
        parentId,
        orderKey,
        type,
        content: title,
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        createdAt: now,
        updatedHlc: hlc,
        deletedAt: null,
      }
      existingByParentAndKey.set(mapKey, rem)
      newRems.push(rem)
      if (type === 'folder') foldersCreated += 1
      else {
        documentsCreated += 1
        if (!firstDocId) firstDocId = rem.id
      }
      return rem
    }

    const resolveDeckDocument = (deckPath: string[]): Rem => {
      let parentId: string | null = null
      for (let i = 0; i < deckPath.length - 1; i++) {
        const folder = ensureContainerRem(parentId, 'folder', deckPath[i])
        parentId = folder.id
      }

      const leafTitle = deckPath[deckPath.length - 1] || 'Anki Import'
      const fullKey = deckPath.join('::').toLowerCase()
      if (folderPrefixes.has(fullKey)) {
        // Deck also acts as a parent folder for subdecks; place direct cards in a child "General" document
        const folder = ensureContainerRem(parentId, 'folder', leafTitle)
        return ensureContainerRem(folder.id, 'document', 'General')
      }
      return ensureContainerRem(parentId, 'document', leafTitle)
    }

    // 3. Create bullet Rems (+ optional Extra child bullets) for each note
    const noteRemPairs: Array<{ rem: Rem; note: ParsedAnkiNote }> = []

    for (const note of parsed.notes) {
      const doc = resolveDeckDocument(note.deckPath)
      const content = formatNoteContent(note, mediaUriMap)
      if (!content.trim()) continue

      const docKey = doc.id
      const prevKey = lastKeyByParent.get(docKey) ?? null
      const orderKey = computeKeyBetween(prevKey, null)
      lastKeyByParent.set(docKey, orderKey)

      const mergedTags = [
        ...new Set([...note.tags, ...extractTags(content)]),
      ]

      const noteRem: Rem = {
        id: newId(),
        parentId: doc.id,
        orderKey,
        type: 'bullet',
        content,
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: mergedTags,
        createdAt: now,
        updatedHlc: hlc,
        deletedAt: null,
      }
      newRems.push(noteRem)
      noteRemPairs.push({ rem: noteRem, note })

      if (note.extra?.trim()) {
        const extraContent = resolveAnkiMediaPlaceholders(note.extra.trim(), mediaUriMap)
        const extraKey = computeKeyBetween(null, null)
        lastKeyByParent.set(noteRem.id, extraKey)
        newRems.push({
          id: newId(),
          parentId: noteRem.id,
          orderKey: extraKey,
          type: 'bullet',
          content: extraContent,
          portalTargetId: null,
          isPinned: false,
          collapsed: false,
          tags: extractTags(extraContent),
          createdAt: now,
          updatedHlc: hlc,
          deletedAt: null,
        })
      }
    }

    if (newRems.length > 0) {
      await db.rems.bulkAdd(newRems)
    }

    // 4. Sync FSRS cards & references for each imported note Rem
    let cardsCreated = 0
    for (const { rem, note } of noteRemPairs) {
      await syncCardsForRem(rem.id)
      await syncRefsForRem(rem.id)

      const remCards = await db.cards
        .where('remId')
        .equals(rem.id)
        .filter((c) => c.deletedAt === null)
        .toArray()
      cardsCreated += remCards.length

      if (options.preserveScheduling && note.schedules.length > 0 && remCards.length > 0) {
        for (const card of remCards) {
          const matchedSchedule =
            note.kind === 'cloze'
              ? note.schedules.find(
                  (s) => s.cardOrd === Math.max(0, (card.clozeIndex ?? 1) - 1),
                ) ?? note.schedules[0]
              : note.kind === 'reversed'
                ? note.schedules.find(
                    (s) => s.cardOrd === (card.direction === 'reverse' ? 1 : 0),
                  ) ?? note.schedules[0]
                : note.schedules[0]

          if (!matchedSchedule) continue
          await db.cards.update(card.id, {
            fsrsState: matchedSchedule.fsrsState,
            dueAt: matchedSchedule.dueAt,
            stability: matchedSchedule.stability,
            difficulty: matchedSchedule.difficulty,
            elapsedDays: matchedSchedule.elapsedDays,
            scheduledDays: matchedSchedule.scheduledDays,
            reps: matchedSchedule.reps,
            lapses: matchedSchedule.lapses,
            suspended: matchedSchedule.suspended,
            updatedHlc: nextHlc(),
          })
        }
      }
    }

    return {
      foldersCreated,
      documentsCreated,
      notesImported: noteRemPairs.length,
      cardsCreated,
      mediaImported,
      skippedCount: parsed.skipped.length,
      firstDocId,
    }
  } catch (err) {
    if (isQuotaExceededError(err)) {
      throw toUserFriendlyStorageError(err, 'import')
    }
    throw err
  }
}
