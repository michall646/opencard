import type { ParsedCardSpec } from '@/lib/cardParser'
import { extractTags } from '@/lib/referenceParser'
import { newId } from '@/lib/tree'
import type {
  CardTableMeta,
  HighlightColor,
  Rem,
  RemTableData,
  TableCardPattern,
  TableColumn,
  TableColumnAlign,
  TableColumnType,
  TableDensity,
  TableRow,
} from '@/types/domain'

export const TABLE_MIN_COL_WIDTH = 80
export const TABLE_MAX_COL_WIDTH = 600
export const TABLE_DEFAULT_COL_WIDTH = 180

export interface TableViewFilter {
  search: string
  columnId: string | null
  value: string
  sortColumnId: string | null
  sortDir: 'asc' | 'desc' | 'none'
}

export function createEmptyTableViewFilter(): TableViewFilter {
  return {
    search: '',
    columnId: null,
    value: '',
    sortColumnId: null,
    sortDir: 'none',
  }
}

export function createTableColumn(
  overrides: Partial<TableColumn> & { title: string },
): TableColumn {
  return {
    id: overrides.id || `col_${newId()}`,
    title: overrides.title,
    type: overrides.type ?? 'text',
    align: overrides.align ?? 'left',
    width: clampColumnWidth(overrides.width ?? TABLE_DEFAULT_COL_WIDTH),
    color: overrides.color ?? null,
    hidden: Boolean(overrides.hidden),
    srEnabled: overrides.srEnabled ?? false,
    srDirection: overrides.srDirection ?? 'forward',
    srPattern: overrides.srPattern ?? 'key_to_cell',
    ...(overrides.options ? { options: [...overrides.options] } : {}),
  }
}

export function createTableRow(
  columns: TableColumn[],
  valuesByColId: Record<string, string> = {},
  id?: string,
): TableRow {
  const cells: Record<string, { value: string }> = {}
  for (const col of columns) {
    cells[col.id] = { value: valuesByColId[col.id] ?? '' }
  }
  return {
    id: id || `row_${newId()}`,
    cells,
  }
}

export function createDefaultTable(title = 'Study Table'): RemTableData {
  const colTerm = createTableColumn({
    title: 'Term',
    type: 'text',
    width: 190,
    srEnabled: false,
  })
  const colDef = createTableColumn({
    title: 'Definition',
    type: 'text',
    width: 240,
    srEnabled: true,
    srDirection: 'forward',
    srPattern: 'key_to_cell',
  })
  const colNotes = createTableColumn({
    title: 'Notes',
    type: 'text',
    width: 200,
    srEnabled: false,
  })
  const columns = [colTerm, colDef, colNotes]
  return {
    title,
    columns,
    rows: [
      createTableRow(columns),
      createTableRow(columns),
      createTableRow(columns),
    ],
    keyColumnId: colTerm.id,
    showHeaderRow: true,
    highlightKeyColumn: true,
    density: 'comfortable',
  }
}

export function clampColumnWidth(width: number): number {
  if (!Number.isFinite(width)) return TABLE_DEFAULT_COL_WIDTH
  return Math.max(TABLE_MIN_COL_WIDTH, Math.min(TABLE_MAX_COL_WIDTH, Math.round(width)))
}

export function normalizeTableData(
  raw: Partial<RemTableData> | null | undefined,
): RemTableData | null {
  if (!raw || !Array.isArray(raw.columns) || raw.columns.length === 0) {
    return null
  }

  const columns: TableColumn[] = raw.columns.map((col, idx) => ({
    id: typeof col.id === 'string' && col.id ? col.id : `col_${idx}_${newId()}`,
    title: typeof col.title === 'string' ? col.title : `Column ${idx + 1}`,
    type: col.type ?? 'text',
    align: col.align ?? 'left',
    width: clampColumnWidth(col.width ?? TABLE_DEFAULT_COL_WIDTH),
    color: (col.color as HighlightColor | null | undefined) ?? null,
    hidden: Boolean(col.hidden),
    srEnabled: Boolean(col.srEnabled),
    srDirection: col.srDirection ?? 'forward',
    srPattern: col.srPattern ?? 'key_to_cell',
    ...(Array.isArray(col.options) ? { options: col.options.map(String) } : {}),
  }))

  const colIds = new Set(columns.map((c) => c.id))
  const keyColumnId =
    typeof raw.keyColumnId === 'string' && colIds.has(raw.keyColumnId)
      ? raw.keyColumnId
      : columns[0].id

  const rows: TableRow[] = Array.isArray(raw.rows)
    ? raw.rows.map((row, rIdx) => {
        const nextCells: TableRow['cells'] = {}
        const srcCells = row.cells ?? {}
        for (const col of columns) {
          const existing = srcCells[col.id]
          nextCells[col.id] = {
            value: typeof existing?.value === 'string' ? existing.value : '',
            ...(existing?.color ? { color: existing.color } : {}),
            ...(existing?.excludeCard ? { excludeCard: true } : {}),
          }
        }
        return {
          id: typeof row.id === 'string' && row.id ? row.id : `row_${rIdx}_${newId()}`,
          cells: nextCells,
          ...(row.excludeCards ? { excludeCards: true } : {}),
        }
      })
    : []

  return {
    title: typeof raw.title === 'string' ? raw.title : 'Study Table',
    columns,
    rows,
    keyColumnId,
    showHeaderRow: raw.showHeaderRow ?? true,
    highlightKeyColumn: raw.highlightKeyColumn ?? true,
    density: (raw.density as TableDensity) ?? 'comfortable',
  }
}

export function formatTableCellValue(
  rawValue: string,
  type: TableColumnType,
): string {
  const trimmed = rawValue.trim()
  if (type === 'checkbox') {
    const lower = trimmed.toLowerCase()
    if (lower === 'true' || lower === 'yes' || lower === '1' || lower === 'x') {
      return 'Yes'
    }
    if (lower === 'false' || lower === 'no' || lower === '0' || lower === '') {
      return trimmed === '' ? '' : 'No'
    }
    return trimmed
  }
  if (type === 'multi_select') {
    return trimmed
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ')
  }
  return trimmed
}

export function getTableContentSummary(table: RemTableData): string {
  const title = table.title.trim() || 'Untitled Table'
  return `[Table: ${title}]`
}

export function collectTableTags(table: RemTableData | null | undefined): string[] {
  if (!table) return []
  const tags: string[] = []
  for (const row of table.rows) {
    for (const col of table.columns) {
      const val = row.cells[col.id]?.value ?? ''
      if (!val) continue
      for (const t of extractTags(val)) {
        tags.push(t)
      }
    }
  }
  return [...new Set(tags)]
}

export function buildTableCardSpecs(rem: Rem): ParsedCardSpec[] {
  if (rem.deletedAt !== null || !rem.table) return []
  const table = normalizeTableData(rem.table)
  if (!table || table.columns.length === 0 || table.rows.length === 0) return []

  const keyCol =
    table.columns.find((c) => c.id === table.keyColumnId) ?? table.columns[0]
  if (!keyCol) return []

  const tableTitle = table.title.trim() || 'Study Table'
  const specs: ParsedCardSpec[] = []

  // Precompute formatted values per column for fast sibling distractor collection
  const valuesByCol = new Map<string, Map<string, string>>()
  for (const col of table.columns) {
    const rowMap = new Map<string, string>()
    for (const row of table.rows) {
      const formatted = formatTableCellValue(
        row.cells[col.id]?.value ?? '',
        col.type,
      )
      if (formatted) rowMap.set(row.id, formatted)
    }
    valuesByCol.set(col.id, rowMap)
  }

  for (const row of table.rows) {
    if (row.excludeCards) continue

    const keyCell = row.cells[keyCol.id]
    if (keyCell?.excludeCard) continue
    const keyVal = valuesByCol.get(keyCol.id)?.get(row.id) ?? ''
    if (!keyVal) continue

    for (const col of table.columns) {
      if (col.id === keyCol.id || !col.srEnabled) continue
      const targetCell = row.cells[col.id]
      if (targetCell?.excludeCard) continue

      const targetVal = valuesByCol.get(col.id)?.get(row.id) ?? ''
      if (!targetVal) continue

      const pattern: TableCardPattern = col.srPattern ?? 'key_to_cell'
      const rowPreview = table.columns
        .filter((c) => !c.hidden)
        .map((c) => ({
          columnId: c.id,
          columnHeader: c.title,
          value: valuesByCol.get(c.id)?.get(row.id) ?? '',
          isTarget: c.id === col.id,
          isKey: c.id === keyCol.id,
        }))

      const collectDistractors = (colId: string, answerText: string): string[] => {
        const answerLower = answerText.toLowerCase()
        const out: string[] = []
        const seen = new Set<string>([answerLower])
        const colValues = valuesByCol.get(colId)
        if (!colValues) return out
        for (const [otherRowId, val] of colValues.entries()) {
          if (otherRowId === row.id) continue
          const norm = val.toLowerCase()
          if (!norm || seen.has(norm)) continue
          seen.add(norm)
          out.push(val)
        }
        return out
      }

      const buildMeta = (distractorColId: string, answerText: string): CardTableMeta => ({
        tableTitle,
        rowId: row.id,
        columnId: col.id,
        keyColumnId: keyCol.id,
        rowHeader: keyVal,
        columnHeader: col.title,
        keyColumnHeader: keyCol.title,
        pattern,
        rowPreview,
        columnDistractors: collectDistractors(distractorColId, answerText),
      })

      if (pattern === 'cell_cloze') {
        specs.push({
          cardType: 'table',
          direction: 'forward',
          clozeIndex: null,
          stableKey: `table:${row.id}:${col.id}:forward`,
          prompt: `${tableTitle} · ${keyVal} (${col.title}): [...]`,
          answer: targetVal,
          tableMeta: buildMeta(col.id, targetVal),
        })
        continue
      }

      if (col.srDirection === 'forward' || col.srDirection === 'bidirectional') {
        specs.push({
          cardType: 'table',
          direction: 'forward',
          clozeIndex: null,
          stableKey: `table:${row.id}:${col.id}:forward`,
          prompt: `${keyVal} — ${col.title}`,
          answer: targetVal,
          tableMeta: buildMeta(col.id, targetVal),
        })
      }

      if (col.srDirection === 'reverse' || col.srDirection === 'bidirectional') {
        specs.push({
          cardType: 'table',
          direction: 'reverse',
          clozeIndex: null,
          stableKey: `table:${row.id}:${col.id}:reverse`,
          prompt: `${col.title}: ${targetVal}`,
          answer: keyVal,
          tableMeta: buildMeta(keyCol.id, keyVal),
        })
      }
    }
  }

  return specs
}

export function filterAndSortTableRows(
  table: RemTableData,
  view: TableViewFilter,
): TableRow[] {
  const searchLower = view.search.trim().toLowerCase()
  const filterValLower = view.value.trim().toLowerCase()
  const filterColId = view.columnId

  let result = table.rows.filter((row) => {
    if (filterColId && filterValLower) {
      const cellVal = (row.cells[filterColId]?.value ?? '').toLowerCase()
      if (!cellVal.includes(filterValLower)) return false
    }
    if (searchLower) {
      const matchesAny = table.columns.some((col) =>
        (row.cells[col.id]?.value ?? '').toLowerCase().includes(searchLower),
      )
      if (!matchesAny) return false
    }
    return true
  })

  if (view.sortColumnId && view.sortDir !== 'none') {
    const sortCol = table.columns.find((c) => c.id === view.sortColumnId)
    if (sortCol) {
      const factor = view.sortDir === 'asc' ? 1 : -1
      result = [...result].sort((a, b) => {
        const rawA = (a.cells[sortCol.id]?.value ?? '').trim()
        const rawB = (b.cells[sortCol.id]?.value ?? '').trim()

        if (sortCol.type === 'number') {
          const numA = Number.parseFloat(rawA)
          const numB = Number.parseFloat(rawB)
          if (!Number.isNaN(numA) && !Number.isNaN(numB)) {
            return (numA - numB) * factor
          }
        }
        if (sortCol.type === 'checkbox') {
          const boolA = rawA.toLowerCase() === 'true' ? 1 : 0
          const boolB = rawB.toLowerCase() === 'true' ? 1 : 0
          return (boolA - boolB) * factor
        }
        return rawA.localeCompare(rawB, undefined, { numeric: true, sensitivity: 'base' }) * factor
      })
    }
  }

  return result
}

function escapeMarkdownPipe(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim()
}

function alignmentMarker(align: TableColumnAlign): string {
  if (align === 'center') return ':---:'
  if (align === 'right') return '---:'
  return '---'
}

export function tableToMarkdown(table: RemTableData): string {
  if (table.columns.length === 0) return ''
  const header = `| ${table.columns.map((c) => escapeMarkdownPipe(c.title || 'Column')).join(' | ')} |`
  const sep = `| ${table.columns.map((c) => alignmentMarker(c.align)).join(' | ')} |`
  const body = table.rows.map((row) => {
    const cells = table.columns.map((col) => {
      const val = formatTableCellValue(row.cells[col.id]?.value ?? '', col.type)
      return escapeMarkdownPipe(val)
    })
    return `| ${cells.join(' | ')} |`
  })
  return [header, sep, ...body].join('\n')
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

export function tableToCsv(table: RemTableData): string {
  if (table.columns.length === 0) return ''
  const header = table.columns.map((c) => escapeCsvCell(c.title)).join(',')
  const body = table.rows.map((row) =>
    table.columns
      .map((col) =>
        escapeCsvCell(
          formatTableCellValue(row.cells[col.id]?.value ?? '', col.type),
        ),
      )
      .join(','),
  )
  return [header, ...body].join('\n')
}

function splitMarkdownRow(line: string): string[] {
  let trimmed = line.trim()
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1)
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
    trimmed = trimmed.slice(0, -1)
  }
  const cells: string[] = []
  let current = ''
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      current += '|'
      i += 1
      continue
    }
    if (trimmed[i] === '|') {
      cells.push(current.trim())
      current = ''
      continue
    }
    current += trimmed[i]
  }
  cells.push(current.trim())
  return cells
}

function parseMarkdownAlignCell(cell: string): TableColumnAlign | null {
  const t = cell.trim()
  if (!/^:?-{3,}:?$/.test(t)) return null
  if (t.startsWith(':') && t.endsWith(':')) return 'center'
  if (t.endsWith(':')) return 'right'
  return 'left'
}

export function parseMarkdownTable(
  raw: string,
  title = 'Imported Table',
): RemTableData | null {
  const lines = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

  if (lines.length < 2) return null
  if (!lines[0].includes('|') || !lines[1].includes('|')) return null

  const headers = splitMarkdownRow(lines[0])
  const alignRaw = splitMarkdownRow(lines[1])
  if (headers.length < 2 || alignRaw.length !== headers.length) return null

  const alignments: TableColumnAlign[] = []
  for (const cell of alignRaw) {
    const parsed = parseMarkdownAlignCell(cell)
    if (!parsed) return null
    alignments.push(parsed)
  }

  for (let i = 2; i < lines.length; i++) {
    if (!lines[i].includes('|')) return null
  }

  const columns: TableColumn[] = headers.map((h, idx) =>
    createTableColumn({
      title: h || `Column ${idx + 1}`,
      align: alignments[idx] ?? 'left',
      srEnabled: idx === 1,
    }),
  )

  const rows: TableRow[] = lines.slice(2).map((line) => {
    const vals = splitMarkdownRow(line)
    const map: Record<string, string> = {}
    columns.forEach((col, idx) => {
      map[col.id] = vals[idx] ?? ''
    })
    return createTableRow(columns, map)
  })

  return {
    title,
    columns,
    rows,
    keyColumnId: columns[0].id,
    showHeaderRow: true,
    highlightKeyColumn: true,
    density: 'comfortable',
  }
}

export function parseDelimitedTable(
  raw: string,
  title = 'Imported Table',
): RemTableData | null {
  const normalized = raw.replace(/\r\n?/g, '\n').trim()
  const lines = normalized.split('\n').filter((l) => l.trim().length > 0)
  if (lines.length < 2) return null

  const delim = lines[0].includes('\t')
    ? '\t'
    : lines[0].includes(',')
      ? ','
      : null
  if (!delim) return null

  const parsedRows = lines.map((line) => {
    if (delim === '\t') return line.split('\t').map((c) => c.trim())
    // Simple RFC-4180 row split for clipboard paste
    const cells: string[] = []
    let cur = ''
    let inQuotes = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"'
          i += 1
        } else if (ch === '"') {
          inQuotes = false
        } else {
          cur += ch
        }
      } else if (ch === '"' && cur.length === 0) {
        inQuotes = true
      } else if (ch === ',') {
        cells.push(cur.trim())
        cur = ''
      } else {
        cur += ch
      }
    }
    cells.push(cur.trim())
    return cells
  })

  const colCount = parsedRows[0].length
  if (colCount < 2) return null
  if (!parsedRows.every((r) => r.length === colCount)) return null

  const columns: TableColumn[] = parsedRows[0].map((header, idx) =>
    createTableColumn({
      title: header || `Column ${idx + 1}`,
      srEnabled: idx === 1,
    }),
  )

  const rows: TableRow[] = parsedRows.slice(1).map((vals) => {
    const map: Record<string, string> = {}
    columns.forEach((col, idx) => {
      map[col.id] = vals[idx] ?? ''
    })
    return createTableRow(columns, map)
  })

  return {
    title,
    columns,
    rows,
    keyColumnId: columns[0].id,
    showHeaderRow: true,
    highlightKeyColumn: true,
    density: 'comfortable',
  }
}
