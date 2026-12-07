import {
  convertAnkiHtmlToMarkdown,
  extractAnkiMediaFilenames,
  parseAnkiTags,
} from '@/lib/anki/htmlToMarkdown'
import type {
  AnkiCardKind,
  AnkiSchedulingInfo,
  AnkiSkippedItem,
  ParsedAnkiImport,
  ParsedAnkiNote,
} from '@/lib/anki/types'
import type { FsrsCardState } from '@/types/domain'

const ZSTD_MAGIC_0 = 0x28
const ZSTD_MAGIC_1 = 0xb5
const ZSTD_MAGIC_2 = 0x2f
const ZSTD_MAGIC_3 = 0xfd

export function isZstdFrame(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === ZSTD_MAGIC_0 &&
    bytes[1] === ZSTD_MAGIC_1 &&
    bytes[2] === ZSTD_MAGIC_2 &&
    bytes[3] === ZSTD_MAGIC_3
  )
}

function readVarint(bytes: Uint8Array, offset: number): { value: number; next: number } {
  let value = 0
  let shift = 0
  let pos = offset
  while (pos < bytes.length) {
    const byte = bytes[pos]
    value += (byte & 0x7f) * 2 ** shift
    pos += 1
    if ((byte & 0x80) === 0) break
    shift += 7
  }
  return { value, next: pos }
}

/**
 * Decodes Anki 2.1b protobuf `MediaEntries` (`repeated MediaEntry entries = 1`,
 * where `MediaEntry` has `string name = 1`). Maps `"0"`, `"1"`, ... -> filename.
 */
export function parseAnki21bProtobufMedia(bytes: Uint8Array): Map<string, string> {
  const result = new Map<string, string>()
  const decoder = new TextDecoder()
  let pos = 0
  let index = 0

  while (pos < bytes.length) {
    const tagRes = readVarint(bytes, pos)
    pos = tagRes.next
    const fieldNumber = tagRes.value >>> 3
    const wireType = tagRes.value & 0x07

    if (wireType === 2) {
      const lenRes = readVarint(bytes, pos)
      pos = lenRes.next
      const end = Math.min(bytes.length, pos + lenRes.value)
      const slice = bytes.subarray(pos, end)
      pos = end

      if (fieldNumber === 1) {
        let entryPos = 0
        let name = ''
        while (entryPos < slice.length) {
          const entryTag = readVarint(slice, entryPos)
          entryPos = entryTag.next
          const entryField = entryTag.value >>> 3
          const entryWire = entryTag.value & 0x07
          if (entryWire === 2) {
            const entryLen = readVarint(slice, entryPos)
            entryPos = entryLen.next
            const entryEnd = Math.min(slice.length, entryPos + entryLen.value)
            if (entryField === 1) {
              name = decoder.decode(slice.subarray(entryPos, entryEnd))
            }
            entryPos = entryEnd
          } else if (entryWire === 0) {
            entryPos = readVarint(slice, entryPos).next
          } else {
            break
          }
        }
        if (name) {
          result.set(String(index), name)
        }
        index += 1
      }
    } else if (wireType === 0) {
      pos = readVarint(bytes, pos).next
    } else if (wireType === 5) {
      pos += 4
    } else if (wireType === 1) {
      pos += 8
    } else {
      break
    }
  }

  return result
}

async function initSqlJsEngine() {
  const sqlMod = await import('sql.js')
  const initFn = (
    'default' in sqlMod && typeof sqlMod.default === 'function'
      ? sqlMod.default
      : sqlMod
  ) as unknown as (cfg?: { locateFile?: (file: string) => string }) => Promise<{
    Database: new (data?: ArrayLike<number> | null) => {
      exec: (sql: string) => Array<{ columns: string[]; values: unknown[][] }>
      close: () => void
    }
  }>

  const nodeProcess = (
    globalThis as { process?: { versions?: { node?: string } } }
  ).process
  const isNodeEnv = Boolean(nodeProcess?.versions?.node)

  if (isNodeEnv) {
    return initFn()
  }

  const wasmMod = await import('sql.js/dist/sql-wasm-browser.wasm?url')
  return initFn({
    locateFile: () => wasmMod.default,
  })
}

interface ParsedModelMeta {
  name: string
  isCloze: boolean
  isReversed: boolean
  fieldNames: string[]
}

function queryTableExists(
  db: { exec: (sql: string) => Array<{ values: unknown[][] }> },
  tableName: string,
): boolean {
  const res = db.exec(
    `SELECT name FROM sqlite_master WHERE type='table' AND name='${tableName}'`,
  )
  return Boolean(res[0]?.values?.length)
}

function queryTableColumns(
  db: { exec: (sql: string) => Array<{ values: unknown[][] }> },
  tableName: string,
): Set<string> {
  const res = db.exec(`PRAGMA table_info(${tableName})`)
  const cols = new Set<string>()
  for (const row of res[0]?.values ?? []) {
    if (typeof row[1] === 'string') cols.add(row[1].toLowerCase())
  }
  return cols
}

function mapAnkiCardScheduling(params: {
  ord: number
  type: number
  queue: number
  due: number
  ivl: number
  factor: number
  reps: number
  lapses: number
  rawData: string
  colCrtSec: number
  nowMs: number
}): AnkiSchedulingInfo {
  const suspended = params.queue === -1
  let fsrsState: FsrsCardState = 'new'
  if (params.type === 1) fsrsState = 'learning'
  else if (params.type === 2) fsrsState = 'review'
  else if (params.type === 3) fsrsState = 'relearning'

  let dueAt = params.nowMs
  if (params.type === 2 && params.colCrtSec > 0) {
    dueAt = (params.colCrtSec + params.due * 86400) * 1000
  } else if (params.type === 1 || params.type === 3) {
    dueAt = params.due > 1_000_000_000 ? params.due * 1000 : params.nowMs
  }

  const scheduledDays = Math.max(0, params.ivl)
  let stability = scheduledDays > 0 ? scheduledDays : 0
  let difficulty =
    params.factor > 0
      ? Math.max(1, Math.min(10, 10 - ((params.factor - 1300) / 1700) * 9))
      : 5

  if (params.rawData && params.rawData.startsWith('{')) {
    try {
      const parsed = JSON.parse(params.rawData) as { s?: unknown; d?: unknown }
      if (typeof parsed.s === 'number' && Number.isFinite(parsed.s)) {
        stability = parsed.s
      }
      if (typeof parsed.d === 'number' && Number.isFinite(parsed.d)) {
        difficulty = Math.max(1, Math.min(10, parsed.d))
      }
    } catch {
      // Ignore malformed Anki card JSON data
    }
  }

  return {
    cardOrd: params.ord,
    fsrsState,
    dueAt,
    stability,
    difficulty,
    elapsedDays: 0,
    scheduledDays,
    reps: Math.max(0, params.reps),
    lapses: Math.max(0, params.lapses),
    suspended,
  }
}

export async function parseApkgBytes(
  filename: string,
  data: ArrayBuffer | Uint8Array,
): Promise<ParsedAnkiImport> {
  const [{ unzipSync }, fzstd, SQL] = await Promise.all([
    import('fflate'),
    import('fzstd'),
    initSqlJsEngine(),
  ])

  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  const archive = unzipSync(bytes)

  const maybeDecompressZstd = (entryBytes: Uint8Array): Uint8Array =>
    isZstdFrame(entryBytes) ? fzstd.decompress(entryBytes) : entryBytes

  const dbEntry =
    archive['collection.anki21b'] ??
    archive['collection.anki21'] ??
    archive['collection.anki2']

  if (!dbEntry) {
    throw new Error(
      'Invalid .apkg archive: missing collection.anki21b / collection.anki21 / collection.anki2 database.',
    )
  }

  const dbBytes = maybeDecompressZstd(dbEntry)

  // Parse media index (`{"0": "img.png"}` or zstd-compressed protobuf)
  const mediaFiles = new Map<string, Uint8Array>()
  const mediaEntry = archive.media
  if (mediaEntry) {
    const rawMediaBytes = maybeDecompressZstd(mediaEntry)
    let mediaIndexMap: Map<string, string> | null = null
    try {
      const text = new TextDecoder().decode(rawMediaBytes).trim()
      if (text.startsWith('{')) {
        const parsedJson = JSON.parse(text) as Record<string, unknown>
        mediaIndexMap = new Map()
        for (const [k, v] of Object.entries(parsedJson)) {
          if (typeof v === 'string' && v) {
            mediaIndexMap.set(k, v)
          }
        }
      }
    } catch {
      mediaIndexMap = null
    }
    if (!mediaIndexMap) {
      mediaIndexMap = parseAnki21bProtobufMedia(rawMediaBytes)
    }
    for (const [archiveKey, mediaFilename] of mediaIndexMap.entries()) {
      const blobEntry = archive[archiveKey]
      if (!blobEntry) continue
      mediaFiles.set(mediaFilename, maybeDecompressZstd(blobEntry))
    }
  }

  const fallbackDeck =
    filename.replace(/\.apkg$/i, '').trim() || 'Anki Import'
  const db = new SQL.Database(dbBytes)

  try {
    const colRes = db.exec('SELECT crt, models, decks FROM col LIMIT 1')
    const colRow = colRes[0]?.values?.[0]
    const colCrtSec = typeof colRow?.[0] === 'number' ? colRow[0] : 0

    // Load deck ID -> full deck name (`Deck::Subdeck`)
    const deckNameById = new Map<string, string>()
    if (queryTableExists(db, 'decks')) {
      const decksRes = db.exec('SELECT id, name FROM decks')
      for (const row of decksRes[0]?.values ?? []) {
        const id = String(row[0] ?? '')
        const name = String(row[1] ?? '').split('\x1f').join('::').trim()
        if (id && name) deckNameById.set(id, name)
      }
    } else if (typeof colRow?.[2] === 'string') {
      try {
        const decksJson = JSON.parse(colRow[2]) as Record<string, { name?: string }>
        for (const [id, d] of Object.entries(decksJson)) {
          if (d?.name) deckNameById.set(id, d.name.trim())
        }
      } catch {
        // Ignore malformed col.decks JSON
      }
    }

    // Load model/notetype metadata
    const modelMetaById = new Map<string, ParsedModelMeta>()
    if (queryTableExists(db, 'notetypes') && queryTableExists(db, 'templates')) {
      const ntRes = db.exec('SELECT id, name, config FROM notetypes')
      const tmplRes = db.exec('SELECT ntid, ord FROM templates ORDER BY ntid, ord')
      const tmplCountByNt = new Map<string, number>()
      for (const row of tmplRes[0]?.values ?? []) {
        const ntId = String(row[0] ?? '')
        tmplCountByNt.set(ntId, (tmplCountByNt.get(ntId) ?? 0) + 1)
      }
      for (const row of ntRes[0]?.values ?? []) {
        const id = String(row[0] ?? '')
        const name = String(row[1] ?? '')
        const lower = name.toLowerCase()
        const tmplCount = tmplCountByNt.get(id) ?? 1
        let isCloze = lower.includes('cloze')
        if (!isCloze && typeof row[2] === 'string' && row[2].includes('"kind":1')) {
          isCloze = true
        }
        const isReversed =
          !isCloze &&
          (lower.includes('reverse') || tmplCount >= 2)
        modelMetaById.set(id, {
          name,
          isCloze,
          isReversed,
          fieldNames: [],
        })
      }
    } else if (typeof colRow?.[1] === 'string') {
      try {
        const modelsJson = JSON.parse(colRow[1]) as Record<
          string,
          {
            name?: string
            type?: number
            tmpls?: Array<{ name?: string }>
            flds?: Array<{ name?: string }>
          }
        >
        for (const [id, m] of Object.entries(modelsJson)) {
          const name = m?.name ?? 'Basic'
          const lower = name.toLowerCase()
          const isCloze = m?.type === 1 || lower.includes('cloze')
          const tmplCount = Array.isArray(m?.tmpls) ? m.tmpls.length : 1
          const isReversed =
            !isCloze && (lower.includes('reverse') || tmplCount >= 2)
          modelMetaById.set(id, {
            name,
            isCloze,
            isReversed,
            fieldNames: Array.isArray(m?.flds)
              ? m.flds.map((f) => f.name ?? '')
              : [],
          })
        }
      } catch {
        // Ignore malformed col.models JSON
      }
    }

    const cardCols = queryTableColumns(db, 'cards')
    const hasCardDataCol = cardCols.has('data')
    const cardQuery = hasCardDataCol
      ? 'SELECT nid, did, ord, type, queue, due, ivl, factor, reps, lapses, data FROM cards ORDER BY nid, ord'
      : 'SELECT nid, did, ord, type, queue, due, ivl, factor, reps, lapses FROM cards ORDER BY nid, ord'

    const nowMs = Date.now()
    const cardsByNoteId = new Map<
      string,
      Array<{ did: string; schedule: AnkiSchedulingInfo }>
    >()
    const cardsRes = db.exec(cardQuery)
    for (const row of cardsRes[0]?.values ?? []) {
      const nid = String(row[0] ?? '')
      const did = String(row[1] ?? '')
      const schedule = mapAnkiCardScheduling({
        ord: Number(row[2] ?? 0),
        type: Number(row[3] ?? 0),
        queue: Number(row[4] ?? 0),
        due: Number(row[5] ?? 0),
        ivl: Number(row[6] ?? 0),
        factor: Number(row[7] ?? 0),
        reps: Number(row[8] ?? 0),
        lapses: Number(row[9] ?? 0),
        rawData: hasCardDataCol && typeof row[10] === 'string' ? row[10] : '',
        colCrtSec,
        nowMs,
      })
      const list = cardsByNoteId.get(nid) ?? []
      list.push({ did, schedule })
      cardsByNoteId.set(nid, list)
    }

    const notesRes = db.exec('SELECT id, mid, tags, flds FROM notes')
    const notes: ParsedAnkiNote[] = []
    const skipped: AnkiSkippedItem[] = []
    const deckSet = new Set<string>()
    let hasSchedulingData = false

    for (const row of notesRes[0]?.values ?? []) {
      const nid = String(row[0] ?? '')
      const mid = String(row[1] ?? '')
      const rawTags = typeof row[2] === 'string' ? row[2] : ''
      const rawFlds = typeof row[3] === 'string' ? row[3] : ''
      const fields = rawFlds.split('\x1f')
      const rawField0 = fields[0] ?? ''
      const rawField1 = fields[1] ?? ''

      // Skip Anki's built-in "Please update to the latest Anki version" stub note
      if (
        rawField0.toLowerCase().includes('please update to the latest anki') &&
        rawField0.includes('.anki21b')
      ) {
        continue
      }

      const model = modelMetaById.get(mid)
      const noteCards = cardsByNoteId.get(nid) ?? []
      const deckId = noteCards[0]?.did ?? ''
      const rawDeckName = deckNameById.get(deckId) ?? fallbackDeck
      const deckSegments = rawDeckName
        .split('::')
        .map((s) => s.trim())
        .filter(Boolean)
      const deckPath = deckSegments.length > 0 ? deckSegments : [fallbackDeck]

      const isCloze =
        Boolean(model?.isCloze) ||
        (/\{\{c\d+::/.test(rawField0) && !rawField1.trim())
      const kind: AnkiCardKind = isCloze
        ? 'cloze'
        : model?.isReversed || noteCards.length >= 2
          ? 'reversed'
          : 'basic'

      const front = convertAnkiHtmlToMarkdown(rawField0, {
        singleLine: kind !== 'cloze',
      })
      const back = convertAnkiHtmlToMarkdown(rawField1, {
        singleLine: kind !== 'cloze',
      })

      if (!front) {
        skipped.push({
          reason: 'Empty front field',
          detail: `Note ${nid}`,
        })
        continue
      }

      if (kind === 'cloze' && !/\{\{c\d+::/.test(front)) {
        skipped.push({
          reason: 'Cloze note has no {{c1::...}} marker',
          detail: `Note ${nid}: ${front.slice(0, 48)}`,
        })
        continue
      }

      if (kind !== 'cloze' && !back) {
        skipped.push({
          reason: 'Basic note missing back field',
          detail: `Note ${nid}: ${front.slice(0, 48)}`,
        })
        continue
      }

      const schedules = noteCards.map((c) => c.schedule)
      if (
        schedules.some(
          (s) => s.reps > 0 || s.suspended || s.fsrsState !== 'new' || s.lapses > 0,
        )
      ) {
        hasSchedulingData = true
      }

      deckSet.add(deckPath.join('::'))
      const mediaFilenames = [
        ...new Set([
          ...extractAnkiMediaFilenames(rawField0),
          ...extractAnkiMediaFilenames(rawField1),
        ]),
      ]

      notes.push({
        deckPath,
        kind,
        front,
        back: kind === 'cloze' ? '' : back,
        extra: kind === 'cloze' && back ? back : undefined,
        tags: parseAnkiTags(rawTags),
        sourceModelName: model?.name,
        mediaFilenames,
        schedules,
      })
    }

    return {
      sourceKind: 'apkg',
      sourceFilename: filename,
      notes,
      decks: [...deckSet].sort((a, b) => a.localeCompare(b)),
      skipped,
      mediaFiles,
      hasSchedulingData,
    }
  } finally {
    db.close()
  }
}
