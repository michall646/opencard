import { syncCardsForRem } from '@/db/cardRepository'
import { db } from '@/db/database'
import { importSerializedMediaAssets } from '@/db/mediaRepository'
import { createRem, syncRefsForRem } from '@/db/remRepository'
import type { ParsedOutlineLine } from '@/lib/pasteParser'
import {
  isQuotaExceededError,
  toUserFriendlyStorageError,
} from '@/lib/storageHealth'
import {
  collectTableTags,
  getTableContentSummary,
  parseMarkdownTable,
} from '@/lib/tableData'
import { isValidRemColor } from '@/lib/remAppearance'
import { extractTags } from '@/lib/referenceParser'
import { enqueueOutboxChange } from '@/lib/sync/outbox'
import { mergeHlcLists, unionById } from '@/lib/sync/syncMerge'
import {
  validateCssSnippetRecord,
  validateCustomThemeRecord,
} from '@/lib/theme/themeEngine'
import {
  loadAllCssSnippetRecords,
  loadAllCustomThemeRecords,
  notifyThemeStoreChange,
  writeCssSnippetRecordsRaw,
  writeCustomThemeRecordsRaw,
} from '@/lib/theme/themeStore'
import type { CssSnippetRecord, CustomThemeRecord } from '@/lib/theme/types'
import { computeKeyBetween, newId, nextHlc } from '@/lib/tree'
import type {
  Card,
  ExamPlan,
  PomodoroLog,
  Rem,
  ReviewLog,
  SerializedMediaAsset,
} from '@/types/domain'

export interface ParsedBackupPayload {
  rems: Rem[]
  cards: Card[]
  examPlans: ExamPlan[]
  reviewLogs: ReviewLog[]
  pomoLogs: PomodoroLog[]
  mediaAssets: SerializedMediaAsset[]
  customThemes: CustomThemeRecord[]
  cssSnippets: CssSnippetRecord[]
}

export function parseJsonBackup(rawJson: string): ParsedBackupPayload {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    throw new Error('Invalid JSON file.')
  }

  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    (parsed as { app?: unknown }).app !== 'openCard' ||
    !Array.isArray((parsed as { rems?: unknown }).rems) ||
    !Array.isArray((parsed as { cards?: unknown }).cards)
  ) {
    throw new Error(
      'Not a valid openCard JSON backup (missing required workspace data).',
    )
  }

  const obj = parsed as {
    rems: Rem[]
    cards: Card[]
    examPlans?: ExamPlan[]
    reviewLogs?: ReviewLog[]
    pomoLogs?: PomodoroLog[]
    mediaAssets?: SerializedMediaAsset[]
    customThemes?: unknown[]
    cssSnippets?: unknown[]
  }

  const customThemes = Array.isArray(obj.customThemes)
    ? obj.customThemes
        .map((item) => validateCustomThemeRecord(item))
        .filter((t): t is CustomThemeRecord => t !== null)
    : []

  const cssSnippets = Array.isArray(obj.cssSnippets)
    ? obj.cssSnippets
        .map((item) => validateCssSnippetRecord(item))
        .filter((s): s is CssSnippetRecord => s !== null)
    : []

  return {
    rems: obj.rems,
    cards: obj.cards,
    examPlans: Array.isArray(obj.examPlans) ? obj.examPlans : [],
    reviewLogs: Array.isArray(obj.reviewLogs) ? obj.reviewLogs : [],
    pomoLogs: Array.isArray(obj.pomoLogs) ? obj.pomoLogs : [],
    mediaAssets: Array.isArray(obj.mediaAssets) ? obj.mediaAssets : [],
    customThemes,
    cssSnippets,
  }
}

export async function importJsonBackup(
  rawJson: string,
  mode: 'merge' | 'replace' = 'merge',
): Promise<{
  rems: number
  cards: number
  reviewLogs: number
  examPlans: number
  pomoLogs: number
  mediaAssets: number
  customThemes: number
  cssSnippets: number
}> {
  const payload = parseJsonBackup(rawJson)
  const fallbackHlc = nextHlc()

  const normalizedRems: Rem[] = payload.rems.map((r) => ({
    ...r,
    ...(r.icon !== undefined
      ? {
          icon:
            r.type === 'document' && typeof r.icon === 'string' && r.icon.trim()
              ? r.icon.trim()
              : null,
        }
      : {}),
    ...(r.iconColor !== undefined
      ? {
          iconColor: isValidRemColor(r.iconColor) ? r.iconColor : null,
        }
      : {}),
    ...(r.deckDisabled !== undefined
      ? { deckDisabled: Boolean(r.deckDisabled) }
      : {}),
    updatedHlc: typeof r.updatedHlc === 'string' && r.updatedHlc ? r.updatedHlc : fallbackHlc,
    deletedAt: r.deletedAt === undefined ? null : r.deletedAt,
    tags: Array.isArray(r.tags) ? r.tags : extractTags(r.content ?? ''),
  }))

  const normalizedCards: Card[] = payload.cards.map((c) => ({
    ...c,
    updatedHlc: typeof c.updatedHlc === 'string' && c.updatedHlc ? c.updatedHlc : fallbackHlc,
    deletedAt: c.deletedAt === undefined ? null : c.deletedAt,
  }))

  try {
    if (mode === 'replace') {
      await db.transaction(
        'rw',
        [
          db.rems,
          db.remRefs,
          db.cards,
          db.reviewLogs,
          db.examPlans,
          db.pomoLogs,
          db.syncOutbox,
          db.mediaAssets,
        ],
        async () => {
          await Promise.all([
            db.rems.clear(),
            db.remRefs.clear(),
            db.cards.clear(),
            db.reviewLogs.clear(),
            db.examPlans.clear(),
            db.pomoLogs.clear(),
            db.syncOutbox.clear(),
            db.mediaAssets.clear(),
          ])
          if (normalizedRems.length > 0) await db.rems.bulkPut(normalizedRems)
          if (normalizedCards.length > 0) await db.cards.bulkPut(normalizedCards)
          if (payload.reviewLogs.length > 0) {
            await db.reviewLogs.bulkPut(payload.reviewLogs)
          }
          if (payload.examPlans.length > 0) {
            await db.examPlans.bulkPut(payload.examPlans)
          }
          if (payload.pomoLogs.length > 0) {
            await db.pomoLogs.bulkPut(payload.pomoLogs)
          }
        },
      )
    } else {
      const [localRems, localCards, localReviews, localPlans, localPomos] =
        await Promise.all([
          db.rems.toArray(),
          db.cards.toArray(),
          db.reviewLogs.toArray(),
          db.examPlans.toArray(),
          db.pomoLogs.toArray(),
        ])

      const mergedRems = mergeHlcLists(localRems, normalizedRems)
      const mergedCards = mergeHlcLists(localCards, normalizedCards)
      const mergedReviews = unionById(localReviews, payload.reviewLogs)
      const mergedPlans = unionById(localPlans, payload.examPlans)
      const mergedPomos = unionById(localPomos, payload.pomoLogs)

      await db.transaction(
        'rw',
        [db.rems, db.cards, db.reviewLogs, db.examPlans, db.pomoLogs],
        async () => {
          if (mergedRems.length > 0) await db.rems.bulkPut(mergedRems)
          if (mergedCards.length > 0) await db.cards.bulkPut(mergedCards)
          if (mergedReviews.length > 0) await db.reviewLogs.bulkPut(mergedReviews)
          if (mergedPlans.length > 0) await db.examPlans.bulkPut(mergedPlans)
          if (mergedPomos.length > 0) await db.pomoLogs.bulkPut(mergedPomos)
        },
      )
    }

    const importedMedia = await importSerializedMediaAssets(payload.mediaAssets)

    if (mode === 'replace') {
      writeCustomThemeRecordsRaw(payload.customThemes)
      writeCssSnippetRecordsRaw(payload.cssSnippets)
      for (const theme of payload.customThemes) {
        enqueueOutboxChange('custom_themes', theme.id, 'upsert')
      }
      for (const snippet of payload.cssSnippets) {
        enqueueOutboxChange('css_snippets', snippet.id, 'upsert')
      }
      notifyThemeStoreChange()
    } else if (payload.customThemes.length > 0 || payload.cssSnippets.length > 0) {
      if (payload.customThemes.length > 0) {
        const mergedThemes = mergeHlcLists(
          loadAllCustomThemeRecords(),
          payload.customThemes,
        )
        writeCustomThemeRecordsRaw(mergedThemes)
        for (const theme of payload.customThemes) {
          enqueueOutboxChange('custom_themes', theme.id, 'upsert')
        }
      }
      if (payload.cssSnippets.length > 0) {
        const mergedSnippets = mergeHlcLists(
          loadAllCssSnippetRecords(),
          payload.cssSnippets,
        )
        writeCssSnippetRecordsRaw(mergedSnippets)
        for (const snippet of payload.cssSnippets) {
          enqueueOutboxChange('css_snippets', snippet.id, 'upsert')
        }
      }
      notifyThemeStoreChange()
    }

    for (const rem of normalizedRems) {
      if (rem.deletedAt === null && rem.type === 'bullet') {
        await syncRefsForRem(rem.id)
      }
    }

    return {
      rems: normalizedRems.length,
      cards: normalizedCards.length,
      reviewLogs: payload.reviewLogs.length,
      examPlans: payload.examPlans.length,
      pomoLogs: payload.pomoLogs.length,
      mediaAssets: importedMedia,
      customThemes: payload.customThemes.length,
      cssSnippets: payload.cssSnippets.length,
    }
  } catch (err) {
    if (isQuotaExceededError(err)) {
      throw toUserFriendlyStorageError(err, 'import')
    }
    throw err
  }
}

const TODO_LINE_REGEX = /^[-*+]\s+\[[ xX]\]\s+/
const PLAIN_LIST_PREFIX_REGEX = /^(?:[-*•+]|\d+[.)])\s+/

function countLeadingIndentCols(rawLine: string): {
  indentCols: number
  trimmedStart: string
} {
  let indentCols = 0
  let pos = 0
  while (pos < rawLine.length) {
    const ch = rawLine[pos]
    if (ch === '\t') {
      indentCols += 2
      pos += 1
    } else if (ch === ' ') {
      indentCols += 1
      pos += 1
    } else {
      break
    }
  }
  return { indentCols, trimmedStart: rawLine.slice(pos) }
}

export function parseMarkdownToDocument(
  filename: string,
  rawMarkdown: string,
): { title: string; lines: ParsedOutlineLine[] } {
  const fallbackTitle =
    filename.replace(/\.(?:md|markdown|txt)$/i, '').trim() || 'Imported Note'
  const normalized = rawMarkdown.replace(/\r\n?/g, '\n')
  const rawLines = normalized.split('\n')

  let title = fallbackTitle
  let startIdx = 0

  while (startIdx < rawLines.length && !rawLines[startIdx].trim()) {
    startIdx += 1
  }

  if (startIdx < rawLines.length) {
    const firstTrimmed = rawLines[startIdx].trim()
    if (firstTrimmed.startsWith('# ')) {
      const h1 = firstTrimmed.slice(2).trim()
      if (h1) title = h1
      startIdx += 1
    }
  }

  const collected: Array<{
    indentCols: number
    content: string
    table?: import('@/types/domain').RemTableData
  }> = []
  let i = startIdx

  while (i < rawLines.length) {
    const rawLine = rawLines[i]
    if (!rawLine.trim()) {
      i += 1
      continue
    }

    const { indentCols, trimmedStart } = countLeadingIndentCols(rawLine)

    // Preserve fenced code blocks as a single bullet
    if (trimmedStart.startsWith('```')) {
      const fenceLines = [trimmedStart.trimEnd()]
      i += 1
      while (i < rawLines.length) {
        const nextLine = rawLines[i]
        const nextTrimmed = nextLine.trim()
        fenceLines.push(nextLine.trimEnd())
        i += 1
        if (nextTrimmed.startsWith('```')) {
          break
        }
      }
      collected.push({ indentCols, content: fenceLines.join('\n') })
      continue
    }

    // Preserve multi-line $$ ... $$ display math blocks as a single bullet
    const strippedForMath = trimmedStart
      .replace(PLAIN_LIST_PREFIX_REGEX, '')
      .trim()
    if (
      strippedForMath.startsWith('$$') &&
      !strippedForMath.slice(2).includes('$$')
    ) {
      const mathLines = [strippedForMath]
      i += 1
      while (i < rawLines.length) {
        const nextLine = rawLines[i]
        const nextTrimmed = nextLine.trim()
        mathLines.push(nextLine.trimEnd())
        i += 1
        if (nextTrimmed.endsWith('$$') || nextTrimmed === '$$') {
          break
        }
      }
      collected.push({ indentCols, content: mathLines.join('\n') })
      continue
    }

    // Preserve consecutive Markdown table lines (|...| header + separator + rows) as a single table block
    if (trimmedStart.trim().startsWith('|') && i + 1 < rawLines.length) {
      const nextTrimmed = rawLines[i + 1].trim()
      if (nextTrimmed.startsWith('|') && nextTrimmed.includes('---')) {
        const tableLines: string[] = [trimmedStart.trim()]
        i += 1
        while (i < rawLines.length && rawLines[i].trim().startsWith('|')) {
          tableLines.push(rawLines[i].trim())
          i += 1
        }
        const parsedTable = parseMarkdownTable(tableLines.join('\n'), title)
        if (parsedTable) {
          collected.push({
            indentCols,
            content: getTableContentSummary(parsedTable),
            table: parsedTable,
          })
          continue
        }
        for (const tl of tableLines) {
          collected.push({ indentCols, content: tl })
        }
        continue
      }
    }

    // Keep Markdown block prefixes intact (##, ###, >, - [ ] / - [x]),
    // while stripping plain list markers (-, *, +, 1.)
    let content = trimmedStart.trim()
    if (!TODO_LINE_REGEX.test(content)) {
      content = content.replace(PLAIN_LIST_PREFIX_REGEX, '').trim()
    } else {
      // Normalize `* [ ]` / `+ [ ]` into `- [ ]`
      content = content.replace(/^[*+]\s+\[/, '- [')
    }

    if (content) {
      collected.push({ indentCols, content })
    }
    i += 1
  }

  if (collected.length === 0) {
    return { title, lines: [] }
  }

  const lines: ParsedOutlineLine[] = []
  const indentStack: number[] = [collected[0].indentCols]

  for (const item of collected) {
    const top = indentStack[indentStack.length - 1]
    if (item.indentCols > top) {
      indentStack.push(item.indentCols)
    } else if (item.indentCols < top) {
      while (
        indentStack.length > 1 &&
        indentStack[indentStack.length - 1] > item.indentCols
      ) {
        indentStack.pop()
      }
    }

    lines.push({
      depth: indentStack.length - 1,
      content: item.content,
      ...(item.table ? { table: item.table } : {}),
    })
  }

  return { title, lines }
}

export async function importMarkdownFile(
  filename: string,
  rawMarkdown: string,
  parentId: string | null = null,
): Promise<{ docId: string; title: string; bulletCount: number }> {
  const parsed = parseMarkdownToDocument(filename, rawMarkdown)
  try {
    const doc = await createRem({
      parentId,
      type: 'document',
      content: parsed.title,
    })

    if (parsed.lines.length === 0) {
      await createRem({
        parentId: doc.id,
        type: 'bullet',
        content: '',
      })
      return { docId: doc.id, title: parsed.title, bulletCount: 0 }
    }

    const now = Date.now()
    const hlc = nextHlc()
    const toAdd: Rem[] = []
    const lastKeyByParent = new Map<string, string>()
    const parentStack: string[] = []

    for (const line of parsed.lines) {
      const depth = Math.max(0, Math.min(line.depth, parentStack.length))
      const targetParentId = depth === 0 ? doc.id : parentStack[depth - 1] ?? doc.id
      const prevKey = lastKeyByParent.get(targetParentId) ?? null
      const orderKey = computeKeyBetween(prevKey, null)
      lastKeyByParent.set(targetParentId, orderKey)

      const id = newId()
      toAdd.push({
        id,
        parentId: targetParentId,
        orderKey,
        type: 'bullet',
        content: line.content,
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [
          ...new Set([
            ...extractTags(line.content),
            ...collectTableTags(line.table),
          ]),
        ],
        ...(line.table ? { table: line.table } : {}),
        createdAt: now,
        updatedHlc: hlc,
        deletedAt: null,
      })

      parentStack[depth] = id
      parentStack.length = depth + 1
    }

    await db.rems.bulkAdd(toAdd)

    for (const rem of toAdd) {
      await syncCardsForRem(rem.id)
      await syncRefsForRem(rem.id)
    }

    return {
      docId: doc.id,
      title: parsed.title,
      bulletCount: toAdd.length,
    }
  } catch (err) {
    if (isQuotaExceededError(err)) {
      throw toUserFriendlyStorageError(err, 'import')
    }
    throw err
  }
}

export {
  commitAnkiImport,
  parseAnkiFile,
} from '@/lib/anki/ankiImporter'
export { parseAnkiDelimitedText } from '@/lib/anki/csvParser'
export { parseApkgBytes } from '@/lib/anki/apkgParser'
export type {
  AnkiImportOptions,
  AnkiImportSummary,
  ParsedAnkiImport,
  ParsedAnkiNote,
} from '@/lib/anki/types'
