import {
  convertAnkiClozeHints,
  convertAnkiHtmlToMarkdown,
  extractAnkiMediaFilenames,
  parseAnkiTags,
} from '@/lib/anki/htmlToMarkdown'
import type { AnkiCardKind, AnkiSkippedItem, ParsedAnkiImport, ParsedAnkiNote } from '@/lib/anki/types'

/**
 * RFC-4180 state-machine CSV/TSV parser supporting quoted fields, `""` escapes,
 * and embedded newlines inside quoted values.
 */
export function parseDelimitedRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let currentRow: string[] = []
  let currentField = ''
  let inQuotes = false
  let i = 0

  while (i < text.length) {
    const ch = text[i]

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"'
          i += 2
          continue
        }
        inQuotes = false
        i += 1
        continue
      }
      currentField += ch
      i += 1
      continue
    }

    if (ch === '"' && currentField.length === 0) {
      inQuotes = true
      i += 1
      continue
    }

    if (ch === delimiter) {
      currentRow.push(currentField)
      currentField = ''
      i += 1
      continue
    }

    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') {
        i += 1
      }
      currentRow.push(currentField)
      rows.push(currentRow)
      currentRow = []
      currentField = ''
      i += 1
      continue
    }

    currentField += ch
    i += 1
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField)
    rows.push(currentRow)
  }

  return rows.filter((row) => !(row.length === 1 && row[0].trim() === ''))
}

function parseSeparatorDirective(rawValue: string): string | null {
  const lower = rawValue.trim().toLowerCase()
  if (lower === 'tab' || lower === '\\t') return '\t'
  if (lower === 'comma' || lower === ',') return ','
  if (lower === 'semicolon' || lower === ';') return ';'
  if (lower === 'pipe' || lower === '|') return '|'
  if (lower === 'colon' || lower === ':') return ':'
  if (lower === 'space' || lower === ' ') return ' '
  if (rawValue.trim().length === 1) return rawValue.trim()
  return null
}

function detectDelimiter(filename: string, dataText: string): string {
  const lowerName = filename.toLowerCase()
  const firstNonEmpty =
    dataText
      .split('\n')
      .find((line) => line.trim().length > 0 && !line.trim().startsWith('#')) ?? ''

  const countOutsideQuotes = (delim: string): number => {
    let count = 0
    let quoted = false
    for (let i = 0; i < firstNonEmpty.length; i++) {
      const ch = firstNonEmpty[i]
      if (ch === '"') quoted = !quoted
      else if (!quoted && ch === delim) count += 1
    }
    return count
  }

  const tabs = countOutsideQuotes('\t')
  const commas = countOutsideQuotes(',')
  const semis = countOutsideQuotes(';')

  if (lowerName.endsWith('.tsv') && tabs > 0) return '\t'
  if (lowerName.endsWith('.csv') && commas > 0) return ','
  if (tabs >= commas && tabs >= semis && tabs > 0) return '\t'
  if (commas >= semis && commas > 0) return ','
  if (semis > 0) return ';'
  return lowerName.endsWith('.csv') ? ',' : '\t'
}

function parseDeckSegments(rawDeck: string | undefined, fallbackDeck: string): string[] {
  const segments = (rawDeck ?? '')
    .split('::')
    .map((s) => s.trim())
    .filter(Boolean)
  return segments.length > 0 ? segments : [fallbackDeck]
}

function inferKindFromNoteType(
  rawNoteType: string | undefined,
  front: string,
  back: string,
): AnkiCardKind {
  const lower = (rawNoteType ?? '').toLowerCase()
  if (lower.includes('cloze')) return 'cloze'
  if (
    lower.includes('reverse') ||
    lower.includes('bidirectional') ||
    lower.includes('both')
  ) {
    return 'reversed'
  }
  if (/\{\{c\d+::/.test(front) && !back.trim()) {
    return 'cloze'
  }
  return 'basic'
}

export function parseAnkiDelimitedText(
  filename: string,
  rawText: string,
): ParsedAnkiImport {
  const fallbackDeck =
    filename.replace(/\.(?:csv|tsv|txt)$/i, '').trim() || 'Anki Import'
  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')

  let explicitSeparator: string | null = null
  let htmlEnabled: boolean | null = null
  let noteTypeCol = -1
  let deckCol = -1
  let tagsCol = -1
  let frontCol = -1
  let backCol = -1

  let dataStartLine = 0
  while (dataStartLine < lines.length) {
    const trimmed = lines[dataStartLine].trim()
    if (!trimmed) {
      dataStartLine += 1
      continue
    }
    if (!trimmed.startsWith('#')) break

    const match = trimmed.match(/^#([a-zA-Z\s_-]+):(.*)$/)
    if (match) {
      const key = match[1].trim().toLowerCase()
      const val = match[2].trim()
      if (key === 'separator') {
        explicitSeparator = parseSeparatorDirective(val)
      } else if (key === 'html') {
        htmlEnabled = val.toLowerCase() === 'true'
      } else if (key === 'notetype column') {
        const col = Number.parseInt(val, 10)
        if (!Number.isNaN(col) && col >= 1) noteTypeCol = col - 1
      } else if (key === 'deck column') {
        const col = Number.parseInt(val, 10)
        if (!Number.isNaN(col) && col >= 1) deckCol = col - 1
      } else if (key === 'tags column') {
        const col = Number.parseInt(val, 10)
        if (!Number.isNaN(col) && col >= 1) tagsCol = col - 1
      }
    }
    dataStartLine += 1
  }

  const bodyText = lines.slice(dataStartLine).join('\n')
  const delimiter = explicitSeparator ?? detectDelimiter(filename, bodyText)
  const sourceKind =
    delimiter === '\t' || filename.toLowerCase().endsWith('.tsv') ? 'tsv' : 'csv'

  const rows = parseDelimitedRows(bodyText, delimiter)
  const notes: ParsedAnkiNote[] = []
  const skipped: AnkiSkippedItem[] = []
  const deckSet = new Set<string>()

  if (rows.length === 0) {
    return {
      sourceKind,
      sourceFilename: filename,
      notes,
      decks: [],
      skipped,
      mediaFiles: new Map(),
      hasSchedulingData: false,
    }
  }

  // Optional header row detection
  let rowStart = 0
  const firstRowLower = rows[0].map((c) => c.trim().toLowerCase())
  const headerFrontIdx = firstRowLower.findIndex((h) =>
    ['front', 'question', 'prompt', 'text'].includes(h),
  )
  const headerBackIdx = firstRowLower.findIndex((h) =>
    ['back', 'answer', 'extra'].includes(h),
  )
  const headerDeckIdx = firstRowLower.findIndex((h) => h === 'deck')
  const headerTagsIdx = firstRowLower.findIndex((h) =>
    ['tags', 'tag'].includes(h),
  )
  const headerTypeIdx = firstRowLower.findIndex((h) =>
    ['notetype', 'note type', 'type', 'model'].includes(h),
  )

  if (headerFrontIdx !== -1 || headerBackIdx !== -1) {
    if (headerFrontIdx !== -1) frontCol = headerFrontIdx
    if (headerBackIdx !== -1) backCol = headerBackIdx
    if (deckCol === -1 && headerDeckIdx !== -1) deckCol = headerDeckIdx
    if (tagsCol === -1 && headerTagsIdx !== -1) tagsCol = headerTagsIdx
    if (noteTypeCol === -1 && headerTypeIdx !== -1) noteTypeCol = headerTypeIdx
    rowStart = 1
  }

  // Resolve front/back indices from columns not occupied by directives
  if (frontCol === -1 || backCol === -1) {
    const used = new Set(
      [noteTypeCol, deckCol, tagsCol].filter((idx) => idx >= 0),
    )
    const maxCols = Math.max(rows[rowStart]?.length ?? rows[0].length, 2)
    const freeCols: number[] = []
    for (let c = 0; c < maxCols; c++) {
      if (!used.has(c)) freeCols.push(c)
    }
    if (frontCol === -1) frontCol = freeCols[0] ?? 0
    if (backCol === -1) backCol = freeCols[1] ?? freeCols[0] + 1
  }

  const shouldConvertHtml = (rawField: string): boolean =>
    htmlEnabled === true ||
    /<[a-zA-Z/][^>]*>|\\\(|\\\[|\[\$\$?\]|\[latex\]/.test(rawField)

  const formatField = (rawField: string, singleLine: boolean): string => {
    if (!rawField) return ''
    if (htmlEnabled === false && !shouldConvertHtml(rawField)) {
      return convertAnkiClozeHints(
        singleLine ? rawField.replace(/\s+/g, ' ').trim() : rawField.trim(),
      )
    }
    return convertAnkiHtmlToMarkdown(rawField, { singleLine })
  }

  for (let r = rowStart; r < rows.length; r++) {
    const row = rows[r]
    const rawFront = row[frontCol] ?? ''
    const rawBack = row[backCol] ?? ''
    const rawNoteType = noteTypeCol >= 0 ? row[noteTypeCol] : undefined
    const rawDeck = deckCol >= 0 ? row[deckCol] : undefined
    const rawTags =
      tagsCol >= 0
        ? row[tagsCol] ?? ''
        : noteTypeCol === -1 && deckCol === -1 && headerFrontIdx === -1 && row.length >= 3
          ? row[2] ?? ''
          : ''

    const kind = inferKindFromNoteType(rawNoteType, rawFront, rawBack)
    const front = formatField(rawFront, kind !== 'cloze')
    const back = formatField(rawBack, kind !== 'cloze')

    if (!front) {
      skipped.push({
        reason: 'Empty front field',
        detail: `Row ${r + 1}`,
      })
      continue
    }

    if (kind === 'cloze' && !/\{\{c\d+::/.test(front)) {
      skipped.push({
        reason: 'Cloze row has no {{c1::...}} marker',
        detail: `Row ${r + 1}: ${front.slice(0, 48)}`,
      })
      continue
    }

    if (kind !== 'cloze' && !back) {
      skipped.push({
        reason: 'Basic row missing back field',
        detail: `Row ${r + 1}: ${front.slice(0, 48)}`,
      })
      continue
    }

    const deckPath = parseDeckSegments(rawDeck, fallbackDeck)
    deckSet.add(deckPath.join('::'))
    const mediaFilenames = [
      ...new Set([
        ...extractAnkiMediaFilenames(rawFront),
        ...extractAnkiMediaFilenames(rawBack),
      ]),
    ]

    notes.push({
      deckPath,
      kind,
      front,
      back: kind === 'cloze' ? '' : back,
      extra: kind === 'cloze' && back ? back : undefined,
      tags: parseAnkiTags(rawTags),
      sourceModelName: rawNoteType?.trim() || undefined,
      mediaFilenames,
      schedules: [],
    })
  }

  return {
    sourceKind,
    sourceFilename: filename,
    notes,
    decks: [...deckSet].sort((a, b) => a.localeCompare(b)),
    skipped,
    mediaFiles: new Map(),
    hasSchedulingData: false,
  }
}
