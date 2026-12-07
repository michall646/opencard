import { describe, expect, it } from 'vitest'
import {
  buildTableCardSpecs,
  createEmptyTableViewFilter,
  createTableColumn,
  createTableRow,
  filterAndSortTableRows,
  parseDelimitedTable,
  parseMarkdownTable,
  tableToCsv,
  tableToMarkdown,
} from '@/lib/tableData'
import type { Rem, RemTableData } from '@/types/domain'

function makeTableRem(table: RemTableData): Rem {
  return {
    id: 'table-rem-1',
    parentId: 'doc-1',
    orderKey: 'a0',
    type: 'bullet',
    content: table.title ?? 'Study Table',
    table,
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '0',
    deletedAt: null,
  }
}

function buildPharmacologyTable(): RemTableData {
  const drugCol = createTableColumn({
    id: 'col_drug',
    title: 'Drug',
    type: 'text',
    srEnabled: false,
  })
  const moaCol = createTableColumn({
    id: 'col_moa',
    title: 'Mechanism',
    type: 'text',
    srEnabled: true,
    srDirection: 'bidirectional',
    srPattern: 'key_to_cell',
  })
  const halfLifeCol = createTableColumn({
    id: 'col_hl',
    title: 'Half-life (h)',
    type: 'number',
    srEnabled: true,
    srDirection: 'forward',
    srPattern: 'cell_cloze',
  })
  const oralCol = createTableColumn({
    id: 'col_oral',
    title: 'Oral',
    type: 'checkbox',
    srEnabled: false,
  })

  const columns = [drugCol, moaCol, halfLifeCol, oralCol]
  const r1 = createTableRow(
    columns,
    {
      col_drug: 'Aspirin',
      col_moa: 'Irreversible COX inhibitor',
      col_hl: '0.25',
      col_oral: 'true',
    },
    'row_1',
  )
  const r2 = createTableRow(
    columns,
    {
      col_drug: 'Ibuprofen',
      col_moa: 'Reversible COX inhibitor',
      col_hl: '2',
      col_oral: 'true',
    },
    'row_2',
  )
  const r3 = createTableRow(
    columns,
    {
      col_drug: 'Ketorolac',
      col_moa: 'Potent non-selective COX inhibitor',
      col_hl: '5',
      col_oral: 'false',
    },
    'row_3',
  )
  // Excluded row and excluded cell test
  r3.excludeCards = false
  r3.cells.col_hl = { value: '5', excludeCard: true }

  const r4 = createTableRow(
    columns,
    {
      col_drug: 'Celecoxib',
      col_moa: 'Selective COX-2 inhibitor',
      col_hl: '11',
      col_oral: 'true',
    },
    'row_4',
  )
  r4.excludeCards = true

  return {
    title: 'NSAIDs',
    keyColumnId: 'col_drug',
    showHeaderRow: true,
    highlightKeyColumn: true,
    density: 'comfortable',
    columns,
    rows: [r1, r2, r3, r4],
  }
}

describe('tableData', () => {
  it('builds stable key_to_cell and cell_cloze card specs while respecting exclusions and sibling distractors', () => {
    const table = buildPharmacologyTable()
    const specs = buildTableCardSpecs(makeTableRem(table))

    // r1: moa forward + reverse (2) + hl cell_cloze (1) = 3
    // r2: moa forward + reverse (2) + hl cell_cloze (1) = 3
    // r3: moa forward + reverse (2) + hl excluded (0) = 2
    // r4: excludeCards = true -> 0
    expect(specs).toHaveLength(8)

    const r1Forward = specs.find((s) => s.stableKey === 'table:row_1:col_moa:forward')
    const r1Reverse = specs.find((s) => s.stableKey === 'table:row_1:col_moa:reverse')
    const r2Cloze = specs.find((s) => s.stableKey === 'table:row_2:col_hl:forward')

    expect(r1Forward).toBeDefined()
    expect(r1Forward?.prompt).toBe('Aspirin — Mechanism')
    expect(r1Forward?.answer).toBe('Irreversible COX inhibitor')
    expect(r1Forward?.tableMeta?.pattern).toBe('key_to_cell')
    expect(r1Forward?.tableMeta?.columnDistractors).toEqual(
      expect.arrayContaining([
        'Reversible COX inhibitor',
        'Potent non-selective COX inhibitor',
        'Selective COX-2 inhibitor',
      ]),
    )
    expect(r1Forward?.tableMeta?.columnDistractors).not.toContain(
      'Irreversible COX inhibitor',
    )

    expect(r1Reverse).toBeDefined()
    expect(r1Reverse?.direction).toBe('reverse')
    expect(r1Reverse?.answer).toBe('Aspirin')
    expect(r1Reverse?.tableMeta?.columnDistractors).toEqual(
      expect.arrayContaining(['Ibuprofen', 'Ketorolac', 'Celecoxib']),
    )

    expect(r2Cloze).toBeDefined()
    expect(r2Cloze?.tableMeta?.pattern).toBe('cell_cloze')
    expect(r2Cloze?.answer).toBe('2')
    expect(specs.some((s) => s.stableKey === 'table:row_3:col_hl:forward')).toBe(false)
    expect(specs.some((s) => s.stableKey?.startsWith('table:row_4:'))).toBe(false)
  })

  it('filters by search and column value and sorts numerically and by checkbox', () => {
    const table = buildPharmacologyTable()

    const searched = filterAndSortTableRows(table, {
      ...createEmptyTableViewFilter(),
      search: 'reversible',
    })
    expect(searched.map((r) => r.id)).toEqual(['row_1', 'row_2'])

    const filteredOral = filterAndSortTableRows(table, {
      ...createEmptyTableViewFilter(),
      columnId: 'col_oral',
      value: 'false',
    })
    expect(filteredOral.map((r) => r.id)).toEqual(['row_3'])

    const sortedDescNum = filterAndSortTableRows(table, {
      ...createEmptyTableViewFilter(),
      sortColumnId: 'col_hl',
      sortDir: 'desc',
    })
    expect(sortedDescNum.map((r) => r.id)).toEqual(['row_4', 'row_3', 'row_2', 'row_1'])
  })

  it('round-trips Markdown tables, exports CSV, and parses TSV/CSV clipboard tables', () => {
    const table = buildPharmacologyTable()
    const md = tableToMarkdown(table)
    const parsedMd = parseMarkdownTable(md, 'NSAIDs')
    expect(parsedMd).not.toBeNull()
    expect(parsedMd?.columns.map((c) => c.title)).toEqual([
      'Drug',
      'Mechanism',
      'Half-life (h)',
      'Oral',
    ])
    expect(parsedMd?.rows).toHaveLength(4)
    expect(parsedMd?.rows[0].cells[parsedMd.columns[0].id].value).toBe('Aspirin')

    const csv = tableToCsv(table)
    expect(csv).toContain('Drug,Mechanism,Half-life (h),Oral')
    expect(csv).toContain('Aspirin,Irreversible COX inhibitor,0.25,Yes')

    const tsv = 'Term\tDefinition\nATP\tEnergy currency\nNADH\tElectron carrier'
    const parsedTsv = parseDelimitedTable(tsv, 'Bioenergetics')
    expect(parsedTsv).not.toBeNull()
    expect(parsedTsv?.columns.map((c) => c.title)).toEqual(['Term', 'Definition'])
    expect(parsedTsv?.rows).toHaveLength(2)
    expect(parsedTsv?.columns[1].srEnabled).toBe(true)
  })
})
