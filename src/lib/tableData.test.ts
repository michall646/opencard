import { describe, expect, it } from 'vitest'
import {
  TABLE_DEFAULT_ROW_HEADER_WIDTH,
  TABLE_ROW_LABEL_COL_ID,
  buildTableCardSpecs,
  createDefaultTable,
  createEmptyTableViewFilter,
  createTableColumn,
  createTableRow,
  filterAndSortTableRows,
  normalizeTableData,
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

function buildPharmacologyMatrix(): RemTableData {
  const moaCol = createTableColumn({
    id: 'col_moa',
    title: 'Mechanism',
    type: 'text',
    srDirection: 'bidirectional',
    srPattern: 'key_to_cell',
  })
  const halfLifeCol = createTableColumn({
    id: 'col_hl',
    title: 'Half-life (h)',
    type: 'number',
    srDirection: 'forward',
    srPattern: 'cell_cloze',
  })
  const oralCol = createTableColumn({
    id: 'col_oral',
    title: 'Oral',
    type: 'checkbox',
    srEnabled: false,
  })

  const columns = [moaCol, halfLifeCol, oralCol]
  const r1 = createTableRow(
    columns,
    {
      col_moa: 'Irreversible COX inhibitor',
      col_hl: '0.25',
      col_oral: 'true',
    },
    'row_1',
    'Aspirin',
  )
  const r2 = createTableRow(
    columns,
    {
      col_moa: 'Reversible COX inhibitor',
      col_hl: '2',
      col_oral: 'true',
    },
    'row_2',
    'Ibuprofen',
  )
  const r3 = createTableRow(
    columns,
    {
      col_moa: 'Potent non-selective COX inhibitor',
      col_hl: '5',
      col_oral: 'false',
    },
    'row_3',
    'Ketorolac',
  )
  r3.cells.col_hl = { value: '5', excludeCard: true }

  const r4 = createTableRow(
    columns,
    {
      col_moa: 'Selective COX-2 inhibitor',
      col_hl: '11',
      col_oral: 'true',
    },
    'row_4',
    'Celecoxib',
  )
  r4.excludeCards = true

  // Row without a label should be skipped cleanly even if squares are filled
  const r5 = createTableRow(
    columns,
    {
      col_moa: 'Unlabeled drug',
      col_hl: '4',
      col_oral: 'true',
    },
    'row_5',
    '',
  )

  return {
    title: 'NSAIDs',
    rowHeaderLabel: 'Drug',
    rowHeaderWidth: TABLE_DEFAULT_ROW_HEADER_WIDTH,
    showHeaderRow: true,
    highlightRowHeaders: true,
    density: 'comfortable',
    columns,
    rows: [r1, r2, r3, r4, r5],
  }
}

describe('tableData', () => {
  it('defaults to a 2x2 blank-labeled matrix with every square active and preserves row styling/hiding', () => {
    const def = createDefaultTable()
    expect(def.title).toBe('')
    expect(def.columns).toHaveLength(2)
    expect(def.rows).toHaveLength(2)
    expect(def.columns.every((c) => c.srEnabled && c.title === '')).toBe(true)

    const colYo = { ...def.columns[0], title: 'Yo' }
    const colTu = { ...def.columns[1], title: 'Tú' }
    const rowPresent = createTableRow(
      [colYo, colTu],
      { [colYo.id]: 'hablo', [colTu.id]: 'hablas' },
      'r_pres',
      'Present',
    )
    rowPresent.color = 'blue'
    rowPresent.hidden = true
    const rowPreterite = createTableRow(
      [colYo, colTu],
      { [colYo.id]: 'hablé', [colTu.id]: 'hablaste' },
      'r_pret',
      'Preterite',
    )
    const normalized = normalizeTableData({
      ...def,
      title: 'Spanish Conjugations',
      columns: [colYo, colTu],
      rows: [rowPresent, rowPreterite],
    })!
    expect(normalized.rows[0].color).toBe('blue')
    expect(normalized.rows[0].hidden).toBe(true)

    // Visually hidden rows still keep their FSRS cards intact
    const specs = buildTableCardSpecs(makeTableRem(normalized))

    expect(specs).toHaveLength(4)
    expect(specs.map((s) => `${s.prompt} -> ${s.answer}`)).toEqual([
      'Present × Yo -> hablo',
      'Present × Tú -> hablas',
      'Preterite × Yo -> hablé',
      'Preterite × Tú -> hablaste',
    ])
  })

  it('builds stable key_to_cell and cell_cloze card specs while respecting exclusions, missing row labels, and sibling distractors', () => {
    const table = buildPharmacologyMatrix()
    const specs = buildTableCardSpecs(makeTableRem(table))

    // r1: moa forward + reverse (2) + hl cell_cloze (1) = 3
    // r2: moa forward + reverse (2) + hl cell_cloze (1) = 3
    // r3: moa forward + reverse (2) + hl excluded (0) = 2
    // r4: excludeCards = true -> 0
    // r5: empty row label -> 0
    expect(specs).toHaveLength(8)

    const r1Forward = specs.find(
      (s) => s.stableKey === 'table:row_1:col_moa:forward',
    )
    const r1Reverse = specs.find(
      (s) => s.stableKey === 'table:row_1:col_moa:reverse',
    )
    const r2Cloze = specs.find(
      (s) => s.stableKey === 'table:row_2:col_hl:forward',
    )

    expect(r1Forward).toBeDefined()
    expect(r1Forward?.prompt).toBe('Aspirin × Mechanism')
    expect(r1Forward?.answer).toBe('Irreversible COX inhibitor')
    expect(r1Forward?.tableMeta?.pattern).toBe('key_to_cell')
    expect(r1Forward?.tableMeta?.rowPreview[0]).toEqual({
      columnId: TABLE_ROW_LABEL_COL_ID,
      columnHeader: 'Drug',
      value: 'Aspirin',
      isTarget: false,
      isKey: true,
    })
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
    expect(
      specs.some((s) => s.stableKey === 'table:row_3:col_hl:forward'),
    ).toBe(false)
    expect(specs.some((s) => s.stableKey?.startsWith('table:row_4:'))).toBe(
      false,
    )
    expect(specs.some((s) => s.stableKey?.startsWith('table:row_5:'))).toBe(
      false,
    )
  })

  it('migrates legacy keyColumnId tables cleanly into rowHeaderLabel and row.label', () => {
    const legacy = {
      title: 'Legacy',
      keyColumnId: 'c_term',
      highlightKeyColumn: true,
      showHeaderRow: true,
      density: 'comfortable' as const,
      columns: [
        {
          id: 'c_term',
          title: 'Drug',
          type: 'text' as const,
          align: 'left' as const,
          width: 175,
          srEnabled: false,
          srDirection: 'forward' as const,
          srPattern: 'key_to_cell' as const,
        },
        {
          id: 'c_cls',
          title: 'Class',
          type: 'text' as const,
          align: 'left' as const,
          width: 210,
          srEnabled: true,
          srDirection: 'forward' as const,
          srPattern: 'key_to_cell' as const,
        },
      ],
      rows: [
        {
          id: 'r1',
          cells: {
            c_term: { value: 'Atenolol' },
            c_cls: { value: 'Beta-1 blocker' },
          },
        },
      ],
    }

    const migrated = normalizeTableData(legacy as unknown as RemTableData)
    expect(migrated).not.toBeNull()
    expect(migrated?.rowHeaderLabel).toBe('Drug')
    expect(migrated?.rowHeaderWidth).toBe(175)
    expect(migrated?.columns.map((c) => c.id)).toEqual(['c_cls'])
    expect(migrated?.rows[0].label).toBe('Atenolol')
    expect(migrated?.rows[0].cells.c_cls.value).toBe('Beta-1 blocker')

    const untouchedLegacy = {
      title: 'Study Table',
      keyColumnId: 'c_term',
      highlightKeyColumn: true,
      showHeaderRow: true,
      density: 'comfortable' as const,
      columns: [
        {
          id: 'c_term',
          title: 'Term',
          type: 'text' as const,
          align: 'left' as const,
          width: 190,
          srEnabled: false,
          srDirection: 'forward' as const,
          srPattern: 'key_to_cell' as const,
        },
        {
          id: 'c_def',
          title: 'Definition',
          type: 'text' as const,
          align: 'left' as const,
          width: 240,
          srEnabled: true,
          srDirection: 'forward' as const,
          srPattern: 'key_to_cell' as const,
        },
        {
          id: 'c_notes',
          title: 'Notes',
          type: 'text' as const,
          align: 'left' as const,
          width: 200,
          srEnabled: false,
          srDirection: 'forward' as const,
          srPattern: 'key_to_cell' as const,
        },
      ],
      rows: [
        {
          id: 'r1',
          cells: {
            c_term: { value: '' },
            c_def: { value: '' },
            c_notes: { value: '' },
          },
        },
      ],
    }

    const cleanMigrated = normalizeTableData(
      untouchedLegacy as unknown as RemTableData,
    )
    expect(cleanMigrated?.rowHeaderLabel).toBe('')
    expect(cleanMigrated?.columns).toHaveLength(2)
    expect(
      cleanMigrated?.columns.every((c) => c.title === '' && c.srEnabled),
    ).toBe(true)
  })

  it('filters by row label or cell value and sorts numerically and by row label', () => {
    const table = buildPharmacologyMatrix()

    const searchedByRowLabel = filterAndSortTableRows(table, {
      ...createEmptyTableViewFilter(),
      search: 'ibupro',
    })
    expect(searchedByRowLabel.map((r) => r.id)).toEqual(['row_2'])

    const filteredOral = filterAndSortTableRows(table, {
      ...createEmptyTableViewFilter(),
      columnId: 'col_oral',
      value: 'false',
    })
    expect(filteredOral.map((r) => r.id)).toEqual(['row_3'])

    const sortedByRowAsc = filterAndSortTableRows(table, {
      ...createEmptyTableViewFilter(),
      sortColumnId: TABLE_ROW_LABEL_COL_ID,
      sortDir: 'asc',
    })
    expect(sortedByRowAsc.map((r) => r.id)).toEqual([
      'row_5',
      'row_1',
      'row_4',
      'row_2',
      'row_3',
    ])

    const sortedDescNum = filterAndSortTableRows(table, {
      ...createEmptyTableViewFilter(),
      sortColumnId: 'col_hl',
      sortDir: 'desc',
    })
    expect(sortedDescNum.map((r) => r.id)).toEqual([
      'row_4',
      'row_3',
      'row_5',
      'row_2',
      'row_1',
    ])
  })

  it('round-trips Markdown tables, exports CSV, and parses TSV/CSV into labeled rows + FSRS columns', () => {
    const table = buildPharmacologyMatrix()
    const md = tableToMarkdown(table)
    const parsedMd = parseMarkdownTable(md, 'NSAIDs')
    expect(parsedMd).not.toBeNull()
    expect(parsedMd?.rowHeaderLabel).toBe('Drug')
    expect(parsedMd?.columns.map((c) => c.title)).toEqual([
      'Mechanism',
      'Half-life (h)',
      'Oral',
    ])
    expect(parsedMd?.columns.every((c) => c.srEnabled)).toBe(true)
    expect(parsedMd?.rows).toHaveLength(5)
    expect(parsedMd?.rows[0].label).toBe('Aspirin')
    expect(parsedMd?.rows[0].cells[parsedMd.columns[0].id].value).toBe(
      'Irreversible COX inhibitor',
    )

    const csv = tableToCsv(table)
    expect(csv).toContain('Drug,Mechanism,Half-life (h),Oral')
    expect(csv).toContain('Aspirin,Irreversible COX inhibitor,0.25,Yes')

    const tsv = 'Term\tDefinition\tExample\nATP\tEnergy currency\tGlycolysis\nNADH\tElectron carrier\tTCA cycle'
    const parsedTsv = parseDelimitedTable(tsv, 'Bioenergetics')
    expect(parsedTsv).not.toBeNull()
    expect(parsedTsv?.rowHeaderLabel).toBe('Term')
    expect(parsedTsv?.columns.map((c) => c.title)).toEqual([
      'Definition',
      'Example',
    ])
    expect(parsedTsv?.columns.every((c) => c.srEnabled)).toBe(true)
    expect(parsedTsv?.rows.map((r) => r.label)).toEqual(['ATP', 'NADH'])
  })
})
