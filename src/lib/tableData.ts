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
export const TABLE_DEFAULT_ROW_HEADER_WIDTH = 140
export const TABLE_ROW_LABEL_COL_ID = '__row_label__'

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
    srEnabled: overrides.srEnabled ?? true,
    srDirection: overrides.srDirection ?? 'forward',
    srPattern: overrides.srPattern ?? 'key_to_cell',
    ...(overrides.options ? { options: [...overrides.options] } : {}),
  }
}

export function createTableRow(
  columns: TableColumn[],
  valuesByColId: Record<string, string> = {},
  id?: string,
  label = '',
): TableRow {
  const cells: Record<string, { value: string }> = {}
  for (const col of columns) {
    cells[col.id] = { value: valuesByColId[col.id] ?? '' }
  }
  return {
    id: id || `row_${newId()}`,
    label,
    cells,
  }
}

export function createDefaultTable(title = ''): RemTableData {
  const columns = [
    createTableColumn({
      title: '',
      type: 'text',
      width: 180,
      srEnabled: true,
      srDirection: 'forward',
      srPattern: 'key_to_cell',
    }),
    createTableColumn({
      title: '',
      type: 'text',
      width: 180,
      srEnabled: true,
      srDirection: 'forward',
      srPattern: 'key_to_cell',
    }),
  ]
  return {
    title,
    rowHeaderLabel: '',
    rowHeaderWidth: TABLE_DEFAULT_ROW_HEADER_WIDTH,
    columns,
    rows: [createTableRow(columns), createTableRow(columns)],
    showHeaderRow: true,
    highlightRowHeaders: true,
    density: 'comfortable',
  }
}

export function clampColumnWidth(width: number): number {
  if (!Number.isFinite(width)) return TABLE_DEFAULT_COL_WIDTH
  return Math.max(
    TABLE_MIN_COL_WIDTH,
    Math.min(TABLE_MAX_COL_WIDTH, Math.round(width)),
  )
}

export function normalizeTableData(
  raw: Partial<RemTableData> | null | undefined,
): RemTableData | null {
  if (!raw || !Array.isArray(raw.columns) || raw.columns.length === 0) {
    return null
  }

  let rawColumns = raw.columns
  let rawRows: Array<Partial<TableRow>> = Array.isArray(raw.rows) ? raw.rows : []
  let migratedRowHeaderLabel =
    typeof raw.rowHeaderLabel === 'string' ? raw.rowHeaderLabel : ''
  let migratedRowHeaderWidth = raw.rowHeaderWidth ?? TABLE_DEFAULT_ROW_HEADER_WIDTH

  // Legacy migration: promote old keyColumnId column into the Row Label axis when rows lack `label`
  const hasExplicitRowLabels = rawRows.some(
    (r) => typeof r.label === 'string',
  )
  if (!hasExplicitRowLabels && raw.keyColumnId && rawColumns.length > 1) {
    const keyColIdx = rawColumns.findIndex((c) => c.id === raw.keyColumnId)
    if (keyColIdx !== -1) {
      const keyCol = rawColumns[keyColIdx]
      const remaining = rawColumns.filter((c) => c.id !== keyCol.id)
      const allRowsEmpty = rawRows.every((r) =>
        rawColumns.every((c) => !(r.cells?.[c.id]?.value ?? '').trim()),
      )
      const isUntouchedLegacyTemplate =
        allRowsEmpty &&
        (keyCol.title ?? '') === 'Term' &&
        remaining.every(
          (c) => c.title === 'Definition' || c.title === 'Notes',
        )

      if (isUntouchedLegacyTemplate) {
        migratedRowHeaderLabel = ''
        rawColumns = remaining.map((c) => ({
          ...c,
          title: '',
          srEnabled: true,
        }))
      } else {
        if (!migratedRowHeaderLabel) {
          migratedRowHeaderLabel = keyCol.title ?? ''
        }
        if (raw.rowHeaderWidth === undefined && typeof keyCol.width === 'number') {
          migratedRowHeaderWidth = keyCol.width
        }
        rawColumns = remaining
      }

      rawRows = rawRows.map((row) => ({
        ...row,
        label: row.cells?.[keyCol.id]?.value ?? '',
      }))
    }
  }

  const columns: TableColumn[] = rawColumns.map((col, idx) => ({
    id: typeof col.id === 'string' && col.id ? col.id : `col_${idx}_${newId()}`,
    title: typeof col.title === 'string' ? col.title : `Column ${idx + 1}`,
    type: col.type ?? 'text',
    align: col.align ?? 'left',
    width: clampColumnWidth(col.width ?? TABLE_DEFAULT_COL_WIDTH),
    color: (col.color as HighlightColor | null | undefined) ?? null,
    hidden: Boolean(col.hidden),
    srEnabled: col.srEnabled ?? true,
    srDirection: col.srDirection ?? 'forward',
    srPattern: col.srPattern ?? 'key_to_cell',
    ...(Array.isArray(col.options) ? { options: col.options.map(String) } : {}),
  }))

  const rows: TableRow[] = rawRows.map((row, rIdx) => {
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
      label: typeof row.label === 'string' ? row.label : '',
      cells: nextCells,
      color: (row.color as HighlightColor | null | undefined) ?? null,
      ...(row.hidden ? { hidden: true } : {}),
      ...(row.excludeCards ? { excludeCards: true } : {}),
    }
  })

  return {
    title: typeof raw.title === 'string' ? raw.title : '',
    rowHeaderLabel: migratedRowHeaderLabel,
    rowHeaderWidth: clampColumnWidth(migratedRowHeaderWidth),
    columns,
    rows,
    showHeaderRow: raw.showHeaderRow ?? true,
    highlightRowHeaders:
      raw.highlightRowHeaders ?? raw.highlightKeyColumn ?? true,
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

export function collectTableTags(
  table: RemTableData | null | undefined,
): string[] {
  if (!table) return []
  const tags: string[] = []
  for (const row of table.rows) {
    if (row.label) {
      for (const t of extractTags(row.label)) {
        tags.push(t)
      }
    }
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

  const tableTitle = table.title.trim() || 'Study Table'
  const rowAxisTitle = table.rowHeaderLabel.trim() || 'Row'
  const specs: ParsedCardSpec[] = []

  // Precompute formatted cell values per column for fast sibling distractor collection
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

  const collectColDistractors = (
    colId: string,
    excludeRowId: string,
    answerText: string,
  ): string[] => {
    const answerLower = answerText.toLowerCase()
    const out: string[] = []
    const seen = new Set<string>([answerLower])
    const colValues = valuesByCol.get(colId)
    if (!colValues) return out
    for (const [otherRowId, val] of colValues.entries()) {
      if (otherRowId === excludeRowId) continue
      const norm = val.toLowerCase()
      if (!norm || seen.has(norm)) continue
      seen.add(norm)
      out.push(val)
    }
    return out
  }

  const collectRowLabelDistractors = (
    excludeRowId: string,
    answerText: string,
  ): string[] => {
    const answerLower = answerText.toLowerCase()
    const out: string[] = []
    const seen = new Set<string>([answerLower])
    for (const otherRow of table.rows) {
      if (otherRow.id === excludeRowId) continue
      const val = otherRow.label.trim()
      const norm = val.toLowerCase()
      if (!norm || seen.has(norm)) continue
      seen.add(norm)
      out.push(val)
    }
    return out
  }

  for (const row of table.rows) {
    if (row.excludeCards) continue

    const rowLabel = row.label.trim()
    if (!rowLabel) continue

    for (const col of table.columns) {
      if (!col.srEnabled) continue
      const colLabel = col.title.trim()
      if (!colLabel) continue

      const targetCell = row.cells[col.id]
      if (targetCell?.excludeCard) continue

      const targetVal = valuesByCol.get(col.id)?.get(row.id) ?? ''
      if (!targetVal) continue

      const pattern: TableCardPattern = col.srPattern ?? 'key_to_cell'
      const rowPreview = [
        {
          columnId: TABLE_ROW_LABEL_COL_ID,
          columnHeader: rowAxisTitle,
          value: rowLabel,
          isTarget: false,
          isKey: true,
        },
        ...table.columns
          .filter((c) => !c.hidden)
          .map((c) => ({
            columnId: c.id,
            columnHeader: c.title.trim() || 'Column',
            value: valuesByCol.get(c.id)?.get(row.id) ?? '',
            isTarget: c.id === col.id,
            isKey: false,
          })),
      ]

      const buildMeta = (distractors: string[]): CardTableMeta => ({
        tableTitle,
        rowId: row.id,
        columnId: col.id,
        keyColumnId: TABLE_ROW_LABEL_COL_ID,
        rowHeader: rowLabel,
        columnHeader: colLabel,
        keyColumnHeader: rowAxisTitle,
        pattern,
        rowPreview,
        columnDistractors: distractors,
      })

      if (pattern === 'cell_cloze') {
        specs.push({
          cardType: 'table',
          direction: 'forward',
          clozeIndex: null,
          stableKey: `table:${row.id}:${col.id}:forward`,
          prompt: `${tableTitle} · ${rowLabel} × ${colLabel}: [...]`,
          answer: targetVal,
          tableMeta: buildMeta(
            collectColDistractors(col.id, row.id, targetVal),
          ),
        })
        continue
      }

      if (col.srDirection === 'forward' || col.srDirection === 'bidirectional') {
        specs.push({
          cardType: 'table',
          direction: 'forward',
          clozeIndex: null,
          stableKey: `table:${row.id}:${col.id}:forward`,
          prompt: `${rowLabel} × ${colLabel}`,
          answer: targetVal,
          tableMeta: buildMeta(
            collectColDistractors(col.id, row.id, targetVal),
          ),
        })
      }

      if (col.srDirection === 'reverse' || col.srDirection === 'bidirectional') {
        specs.push({
          cardType: 'table',
          direction: 'reverse',
          clozeIndex: null,
          stableKey: `table:${row.id}:${col.id}:reverse`,
          prompt: `${colLabel}: ${targetVal}`,
          answer: rowLabel,
          tableMeta: buildMeta(collectRowLabelDistractors(row.id, rowLabel)),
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
      const cellVal =
        filterColId === TABLE_ROW_LABEL_COL_ID
          ? row.label.toLowerCase()
          : (row.cells[filterColId]?.value ?? '').toLowerCase()
      if (!cellVal.includes(filterValLower)) return false
    }
    if (searchLower) {
      const matchesLabel = row.label.toLowerCase().includes(searchLower)
      const matchesAny =
        matchesLabel ||
        table.columns.some((col) =>
          (row.cells[col.id]?.value ?? '').toLowerCase().includes(searchLower),
        )
      if (!matchesAny) return false
    }
    return true
  })

  if (view.sortColumnId && view.sortDir !== 'none') {
    const factor = view.sortDir === 'asc' ? 1 : -1
    if (view.sortColumnId === TABLE_ROW_LABEL_COL_ID) {
      result = [...result].sort((a, b) =>
        a.label
          .trim()
          .localeCompare(b.label.trim(), undefined, {
            numeric: true,
            sensitivity: 'base',
          }) * factor,
      )
    } else {
      const sortCol = table.columns.find((c) => c.id === view.sortColumnId)
      if (sortCol) {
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
          return (
            rawA.localeCompare(rawB, undefined, {
              numeric: true,
              sensitivity: 'base',
            }) * factor
          )
        })
      }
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
  const corner = escapeMarkdownPipe(table.rowHeaderLabel.trim() || 'Item')
  const headerCells = [
    corner,
    ...table.columns.map((c) => escapeMarkdownPipe(c.title || 'Column')),
  ]
  const sepCells = ['---', ...table.columns.map((c) => alignmentMarker(c.align))]
  const header = `| ${headerCells.join(' | ')} |`
  const sep = `| ${sepCells.join(' | ')} |`
  const body = table.rows.map((row) => {
    const cells = [
      escapeMarkdownPipe(row.label),
      ...table.columns.map((col) => {
        const val = formatTableCellValue(
          row.cells[col.id]?.value ?? '',
          col.type,
        )
        return escapeMarkdownPipe(val)
      }),
    ]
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
  const corner = table.rowHeaderLabel.trim() || 'Item'
  const header = [corner, ...table.columns.map((c) => c.title || 'Column')]
    .map((h) => escapeCsvCell(h))
    .join(',')
  const body = table.rows.map((row) =>
    [
      row.label,
      ...table.columns.map((col) =>
        formatTableCellValue(row.cells[col.id]?.value ?? '', col.type),
      ),
    ]
      .map((cell) => escapeCsvCell(cell))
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

  // Column 0 holds the row labels; remaining columns are flashcard data columns
  const rowHeaderLabel = headers[0] ?? ''
  const columns: TableColumn[] = headers.slice(1).map((h, idx) =>
    createTableColumn({
      title: h || `Column ${idx + 1}`,
      align: alignments[idx + 1] ?? 'left',
      srEnabled: true,
    }),
  )

  const rows: TableRow[] = lines.slice(2).map((line) => {
    const vals = splitMarkdownRow(line)
    const label = vals[0] ?? ''
    const map: Record<string, string> = {}
    columns.forEach((col, idx) => {
      map[col.id] = vals[idx + 1] ?? ''
    })
    return createTableRow(columns, map, undefined, label)
  })

  return {
    title,
    rowHeaderLabel,
    rowHeaderWidth: TABLE_DEFAULT_ROW_HEADER_WIDTH,
    columns,
    rows,
    showHeaderRow: true,
    highlightRowHeaders: true,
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

  const rowHeaderLabel = parsedRows[0][0] ?? ''
  const columns: TableColumn[] = parsedRows[0].slice(1).map((header, idx) =>
    createTableColumn({
      title: header || `Column ${idx + 1}`,
      srEnabled: true,
    }),
  )

  const rows: TableRow[] = parsedRows.slice(1).map((vals) => {
    const label = vals[0] ?? ''
    const map: Record<string, string> = {}
    columns.forEach((col, idx) => {
      map[col.id] = vals[idx + 1] ?? ''
    })
    return createTableRow(columns, map, undefined, label)
  })

  return {
    title,
    rowHeaderLabel,
    rowHeaderWidth: TABLE_DEFAULT_ROW_HEADER_WIDTH,
    columns,
    rows,
    showHeaderRow: true,
    highlightRowHeaders: true,
    density: 'comfortable',
  }
}
