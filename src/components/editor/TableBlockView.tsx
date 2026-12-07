import { useMemo, useRef, useState } from 'react'
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Ban,
  Check,
  Columns3,
  Copy,
  Download,
  ExternalLink,
  EyeOff,
  Filter,
  GripHorizontal,
  GripVertical,
  KeyRound,
  MoreHorizontal,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { useEditorHost } from '@/components/editor/useEditorHost'
import { FormattedText } from '@/components/FormattedText'
import { triggerFileDownload } from '@/lib/exportWorkspace'
import { HIGHLIGHT_COLORS, getHighlightConfig } from '@/lib/highlights'
import {
  clampColumnWidth,
  createDefaultTable,
  createEmptyTableViewFilter,
  createTableColumn,
  createTableRow,
  filterAndSortTableRows,
  tableToCsv,
  tableToMarkdown,
  type TableViewFilter,
} from '@/lib/tableData'
import { newId } from '@/lib/tree'
import { cn } from '@/lib/utils'
import type {
  CardDirection,
  HighlightColor,
  RemTableData,
  TableCardPattern,
  TableCell,
  TableColumn,
  TableColumnAlign,
  TableColumnType,
  TableRow,
} from '@/types/domain'

function getCellSurfaceClass(color?: HighlightColor | null): string {
  if (!color) return ''
  return getHighlightConfig(color)?.bulletClass ?? ''
}

function getAlignClass(align: TableColumnAlign): string {
  if (align === 'center') return 'text-center'
  if (align === 'right') return 'text-right'
  return 'text-left'
}

const COLUMN_TYPE_OPTIONS: Array<{ value: TableColumnType; label: string }> = [
  { value: 'text', label: 'Rich Text' },
  { value: 'select', label: 'Single Select' },
  { value: 'multi_select', label: 'Multi-Select' },
  { value: 'checkbox', label: 'Checkbox' },
  { value: 'number', label: 'Number' },
  { value: 'link', label: 'Link / Wiki' },
]

export function TableBlockView(props: NodeViewProps) {
  const host = useEditorHost()

  const remId = useMemo(() => {
    const pos = props.getPos()
    if (typeof pos !== 'number') return null
    const $pos = props.editor.state.doc.resolve(pos)
    for (let d = $pos.depth; d >= 1; d--) {
      const anc = $pos.node(d)
      if (anc.type.name === 'remBlock' && typeof anc.attrs.id === 'string') {
        return anc.attrs.id
      }
    }
    return null
  }, [props])

  const table: RemTableData = useMemo(
    () => (props.node.attrs.tableData as RemTableData | null) ?? createDefaultTable(),
    [props.node.attrs.tableData],
  )

  const cards = remId ? host.cardsByRem.get(remId) ?? [] : []
  const activeCardCount = cards.filter((c) => !c.suspended).length

  const [viewFilter, setViewFilter] = useState<TableViewFilter>(() =>
    createEmptyTableViewFilter(),
  )
  const [filterBarOpen, setFilterBarOpen] = useState(false)
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false)
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false)
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [activeColConfigId, setActiveColConfigId] = useState<string | null>(null)
  const [editingCell, setEditingCell] = useState<{
    rowId: string
    colId: string
  } | null>(null)
  const [cellMetaMenu, setCellMetaMenu] = useState<{
    rowId: string
    colId: string
  } | null>(null)
  const [dragColId, setDragColId] = useState<string | null>(null)
  const [dragRowId, setDragRowId] = useState<string | null>(null)
  const [newOptionDraft, setNewOptionDraft] = useState('')

  const cellFocusRefs = useRef<Map<string, HTMLElement>>(new Map())

  const commitTable = (next: RemTableData) => {
    props.updateAttributes({ tableData: next })
  }

  const visibleColumns = useMemo(
    () => table.columns.filter((c) => !c.hidden),
    [table.columns],
  )

  const visibleRows = useMemo(
    () => filterAndSortTableRows(table, viewFilter),
    [table, viewFilter],
  )

  const isFilteredOrSorted =
    Boolean(viewFilter.search.trim()) ||
    Boolean(viewFilter.value.trim()) ||
    viewFilter.sortDir !== 'none'

  const activeColConfig = useMemo(
    () => table.columns.find((c) => c.id === activeColConfigId) ?? null,
    [table.columns, activeColConfigId],
  )

  const registerCellRef = (rowId: string, colId: string, el: HTMLElement | null) => {
    const key = `${rowId}:${colId}`
    if (el) cellFocusRefs.current.set(key, el)
    else cellFocusRefs.current.delete(key)
  }

  const focusGridCell = (rowIdx: number, colIdx: number) => {
    const targetRow = visibleRows[rowIdx]
    const targetCol = visibleColumns[colIdx]
    if (!targetRow || !targetCol) return
    if (
      targetCol.type === 'text' ||
      targetCol.type === 'number' ||
      targetCol.type === 'link'
    ) {
      setEditingCell({ rowId: targetRow.id, colId: targetCol.id })
    } else {
      setEditingCell(null)
    }
    window.requestAnimationFrame(() => {
      const el = cellFocusRefs.current.get(`${targetRow.id}:${targetCol.id}`)
      el?.focus()
    })
  }

  const handleCellKeyDown = (
    e: React.KeyboardEvent,
    rowIdx: number,
    colIdx: number,
  ) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      setEditingCell(null)
      return
    }
    if (e.key === 'Tab') {
      e.preventDefault()
      e.stopPropagation()
      const delta = e.shiftKey ? -1 : 1
      let nextColIdx = colIdx + delta
      let nextRowIdx = rowIdx
      if (nextColIdx >= visibleColumns.length) {
        nextColIdx = 0
        nextRowIdx += 1
      } else if (nextColIdx < 0) {
        nextColIdx = Math.max(0, visibleColumns.length - 1)
        nextRowIdx -= 1
      }

      if (nextRowIdx >= visibleRows.length) {
        const addedRow = createTableRow(table.columns)
        commitTable({ ...table, rows: [...table.rows, addedRow] })
        const firstCol = visibleColumns[0]
        if (firstCol) {
          setEditingCell({ rowId: addedRow.id, colId: firstCol.id })
          window.requestAnimationFrame(() => {
            const el = cellFocusRefs.current.get(`${addedRow.id}:${firstCol.id}`)
            el?.focus()
          })
        }
        return
      }
      if (nextRowIdx >= 0) {
        focusGridCell(nextRowIdx, nextColIdx)
      }
      return
    }
    if (e.key === 'ArrowDown') {
      if (rowIdx + 1 < visibleRows.length) {
        e.preventDefault()
        e.stopPropagation()
        focusGridCell(rowIdx + 1, colIdx)
      }
      return
    }
    if (e.key === 'ArrowUp') {
      if (rowIdx - 1 >= 0) {
        e.preventDefault()
        e.stopPropagation()
        focusGridCell(rowIdx - 1, colIdx)
      }
      return
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      e.stopPropagation()
      if (rowIdx + 1 < visibleRows.length) {
        focusGridCell(rowIdx + 1, colIdx)
      } else {
        setEditingCell(null)
      }
    }
  }

  const updateCell = (
    rowId: string,
    colId: string,
    patch: Partial<TableCell>,
  ) => {
    commitTable({
      ...table,
      rows: table.rows.map((r) =>
        r.id === rowId
          ? {
              ...r,
              cells: {
                ...r.cells,
                [colId]: {
                  ...(r.cells[colId] ?? { value: '' }),
                  ...patch,
                },
              },
            }
          : r,
      ),
    })
  }

  const updateColumn = (colId: string, patch: Partial<TableColumn>) => {
    commitTable({
      ...table,
      columns: table.columns.map((c) => (c.id === colId ? { ...c, ...patch } : c)),
    })
  }

  const addColumn = () => {
    const newCol = createTableColumn({
      title: `Column ${table.columns.length + 1}`,
    })
    commitTable({
      ...table,
      columns: [...table.columns, newCol],
      rows: table.rows.map((row) => ({
        ...row,
        cells: {
          ...row.cells,
          [newCol.id]: { value: '' },
        },
      })),
    })
    setActiveColConfigId(newCol.id)
  }

  const duplicateColumn = (colId: string) => {
    const idx = table.columns.findIndex((c) => c.id === colId)
    if (idx === -1) return
    const src = table.columns[idx]
    const copy = createTableColumn({
      ...src,
      id: `col_${newId()}`,
      title: `${src.title} Copy`,
    })
    const nextCols = [...table.columns]
    nextCols.splice(idx + 1, 0, copy)
    commitTable({
      ...table,
      columns: nextCols,
      rows: table.rows.map((row) => ({
        ...row,
        cells: {
          ...row.cells,
          [copy.id]: {
            value: row.cells[src.id]?.value ?? '',
            ...(row.cells[src.id]?.color ? { color: row.cells[src.id]?.color } : {}),
          },
        },
      })),
    })
    setActiveColConfigId(null)
  }

  const deleteColumn = (colId: string) => {
    if (table.columns.length <= 1) return
    const remainingCols = table.columns.filter((c) => c.id !== colId)
    const nextKeyId =
      table.keyColumnId === colId ? remainingCols[0].id : table.keyColumnId
    commitTable({
      ...table,
      columns: remainingCols,
      keyColumnId: nextKeyId,
      rows: table.rows.map((row) => {
        const nextCells = { ...row.cells }
        delete nextCells[colId]
        return { ...row, cells: nextCells }
      }),
    })
    setActiveColConfigId(null)
  }

  const moveColumn = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return
    const cols = [...table.columns]
    const fromIdx = cols.findIndex((c) => c.id === sourceId)
    const toIdx = cols.findIndex((c) => c.id === targetId)
    if (fromIdx === -1 || toIdx === -1) return
    const [moved] = cols.splice(fromIdx, 1)
    cols.splice(toIdx, 0, moved)
    commitTable({ ...table, columns: cols })
  }

  const moveRow = (sourceId: string, targetId: string) => {
    if (sourceId === targetId || isFilteredOrSorted) return
    const rows = [...table.rows]
    const fromIdx = rows.findIndex((r) => r.id === sourceId)
    const toIdx = rows.findIndex((r) => r.id === targetId)
    if (fromIdx === -1 || toIdx === -1) return
    const [moved] = rows.splice(fromIdx, 1)
    rows.splice(toIdx, 0, moved)
    commitTable({ ...table, rows })
  }

  const addRow = () => {
    const row = createTableRow(table.columns)
    commitTable({ ...table, rows: [...table.rows, row] })
  }

  const duplicateRow = (row: TableRow) => {
    const idx = table.rows.findIndex((r) => r.id === row.id)
    const copy: TableRow = {
      id: `row_${newId()}`,
      cells: Object.fromEntries(
        Object.entries(row.cells).map(([k, v]) => [k, { ...v }]),
      ),
      ...(row.excludeCards ? { excludeCards: true } : {}),
    }
    const next = [...table.rows]
    next.splice(idx + 1, 0, copy)
    commitTable({ ...table, rows: next })
  }

  const deleteRow = (rowId: string) => {
    commitTable({
      ...table,
      rows: table.rows.filter((r) => r.id !== rowId),
    })
  }

  const toggleSortColumn = (colId: string) => {
    setViewFilter((prev) => {
      if (prev.sortColumnId !== colId) {
        return { ...prev, sortColumnId: colId, sortDir: 'asc' }
      }
      if (prev.sortDir === 'asc') {
        return { ...prev, sortDir: 'desc' }
      }
      return { ...prev, sortColumnId: null, sortDir: 'none' }
    })
  }

  const startResizeColumn = (e: React.MouseEvent, col: TableColumn) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startWidth = col.width

    const onMove = (moveEvent: MouseEvent) => {
      const nextWidth = clampColumnWidth(startWidth + (moveEvent.clientX - startX))
      updateColumn(col.id, { width: nextWidth })
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const cellPadClass =
    table.density === 'compact' ? 'px-2 py-1 text-xs' : 'px-3 py-2 text-sm'

  return (
    <NodeViewWrapper className="my-2 select-none" data-table-interactive="">
      <div
        className={cn(
          'rounded-xl border bg-card/60 shadow-xs overflow-visible',
          props.selected && 'ring-2 ring-primary/50',
        )}
      >
        {/* Table Toolbar Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-card/80 px-3 py-2 rounded-t-xl">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <input
              value={table.title}
              onChange={(e) => commitTable({ ...table, title: e.target.value })}
              placeholder="Table title..."
              aria-label="Table title"
              className="bg-transparent text-sm font-semibold text-foreground outline-none focus:underline min-w-[140px] max-w-xs truncate"
            />
            <span
              title={`${activeCardCount} active FSRS flashcard${activeCardCount === 1 ? '' : 's'} generated from this table`}
              className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary shrink-0 tabular-nums"
            >
              <Sparkles className="size-3" />
              <span>
                {activeCardCount} card{activeCardCount === 1 ? '' : 's'}
              </span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1 relative">
            <button
              type="button"
              onClick={() => setFilterBarOpen((v) => !v)}
              className={cn(
                'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors cursor-pointer',
                filterBarOpen || viewFilter.search || viewFilter.value
                  ? 'border-primary/40 bg-primary/10 text-primary'
                  : 'bg-background text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              <Filter className="size-3" />
              <span className="hidden sm:inline">Filter</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setColumnsMenuOpen((v) => !v)
                  setSettingsMenuOpen(false)
                  setExportMenuOpen(false)
                }}
                className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
              >
                <Columns3 className="size-3" />
                <span className="hidden sm:inline">Columns</span>
              </button>
              {columnsMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 z-40 w-52 rounded-lg border bg-popover p-2 text-popover-foreground shadow-xl space-y-1">
                  <div className="px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Visible Columns
                  </div>
                  {table.columns.map((col) => (
                    <label
                      key={col.id}
                      className="flex items-center justify-between gap-2 rounded px-1.5 py-1 text-xs hover:bg-accent cursor-pointer"
                    >
                      <span className="truncate">{col.title || 'Column'}</span>
                      <input
                        type="checkbox"
                        checked={!col.hidden}
                        onChange={(e) =>
                          updateColumn(col.id, { hidden: !e.target.checked })
                        }
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setSettingsMenuOpen((v) => !v)
                  setColumnsMenuOpen(false)
                  setExportMenuOpen(false)
                }}
                className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
              >
                <SlidersHorizontal className="size-3" />
                <span className="hidden sm:inline">View</span>
              </button>
              {settingsMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 z-40 w-56 rounded-lg border bg-popover p-2.5 text-popover-foreground shadow-xl space-y-2 text-xs">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Show header row</span>
                    <input
                      type="checkbox"
                      checked={table.showHeaderRow}
                      onChange={(e) =>
                        commitTable({
                          ...table,
                          showHeaderRow: e.target.checked,
                        })
                      }
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Highlight key column</span>
                    <input
                      type="checkbox"
                      checked={table.highlightKeyColumn}
                      onChange={(e) =>
                        commitTable({
                          ...table,
                          highlightKeyColumn: e.target.checked,
                        })
                      }
                    />
                  </label>
                  <div className="flex items-center justify-between pt-1 border-t">
                    <span className="text-muted-foreground">Density</span>
                    <div className="inline-flex rounded border overflow-hidden">
                      {(['compact', 'comfortable'] as const).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => commitTable({ ...table, density: d })}
                          className={cn(
                            'px-2 py-0.5 text-[11px] capitalize cursor-pointer',
                            table.density === d
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-background text-muted-foreground hover:bg-accent',
                          )}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setExportMenuOpen((v) => !v)
                  setColumnsMenuOpen(false)
                  setSettingsMenuOpen(false)
                }}
                className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
              >
                <Download className="size-3" />
                <span className="hidden sm:inline">Export</span>
              </button>
              {exportMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 z-40 w-44 rounded-lg border bg-popover p-1 text-popover-foreground shadow-xl space-y-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      const slug =
                        table.title
                          .trim()
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '-') || 'table'
                      triggerFileDownload(
                        `${slug}.csv`,
                        tableToCsv(table),
                        'text/csv;charset=utf-8',
                      )
                      setExportMenuOpen(false)
                    }}
                    className="w-full rounded px-2.5 py-1.5 text-left hover:bg-accent cursor-pointer"
                  >
                    Export CSV (.csv)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const slug =
                        table.title
                          .trim()
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '-') || 'table'
                      triggerFileDownload(
                        `${slug}.md`,
                        tableToMarkdown(table),
                        'text/markdown;charset=utf-8',
                      )
                      setExportMenuOpen(false)
                    }}
                    className="w-full rounded px-2.5 py-1.5 text-left hover:bg-accent cursor-pointer"
                  >
                    Export Markdown (.md)
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={addColumn}
              className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs font-medium text-foreground hover:bg-accent cursor-pointer"
            >
              <Plus className="size-3" />
              <span>Column</span>
            </button>
          </div>
        </div>

        {/* Optional Search & Filter Bar */}
        {filterBarOpen && (
          <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-3 py-2 text-xs">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={viewFilter.search}
                onChange={(e) =>
                  setViewFilter((prev) => ({ ...prev, search: e.target.value }))
                }
                placeholder="Search table cells..."
                className="w-full rounded-md border bg-background pl-8 pr-2.5 py-1 outline-none focus:ring-1 focus:ring-ring"
              />
            </div>

            <select
              value={viewFilter.columnId ?? ''}
              onChange={(e) =>
                setViewFilter((prev) => ({
                  ...prev,
                  columnId: e.target.value || null,
                }))
              }
              className="rounded-md border bg-background px-2 py-1 outline-none"
            >
              <option value="">Any column</option>
              {table.columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>

            {viewFilter.columnId && (
              <input
                value={viewFilter.value}
                onChange={(e) =>
                  setViewFilter((prev) => ({ ...prev, value: e.target.value }))
                }
                placeholder="Contains value..."
                className="w-36 rounded-md border bg-background px-2 py-1 outline-none focus:ring-1 focus:ring-ring"
              />
            )}

            {isFilteredOrSorted && (
              <button
                type="button"
                onClick={() => setViewFilter(createEmptyTableViewFilter())}
                className="rounded px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        )}

        {/* Table Grid */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse table-fixed">
            {table.showHeaderRow && (
              <thead>
                <tr className="border-b bg-muted/40">
                  <th className="w-10 px-1 py-1.5 text-center text-[11px] text-muted-foreground border-r">
                    #
                  </th>
                  {visibleColumns.map((col) => {
                    const isKeyCol = col.id === table.keyColumnId
                    const isSorted = viewFilter.sortColumnId === col.id
                    return (
                      <th
                        key={col.id}
                        draggable
                        onDragStart={(e) => {
                          e.stopPropagation()
                          setDragColId(col.id)
                          e.dataTransfer.effectAllowed = 'move'
                        }}
                        onDragOver={(e) => {
                          if (dragColId && dragColId !== col.id) {
                            e.preventDefault()
                            e.stopPropagation()
                          }
                        }}
                        onDrop={(e) => {
                          if (!dragColId) return
                          e.preventDefault()
                          e.stopPropagation()
                          moveColumn(dragColId, col.id)
                          setDragColId(null)
                        }}
                        onDragEnd={() => setDragColId(null)}
                        style={{ width: `${col.width}px` }}
                        className={cn(
                          'relative group/col border-r px-2.5 py-2 font-medium text-xs text-foreground align-middle',
                          getCellSurfaceClass(col.color),
                          isKeyCol &&
                            table.highlightKeyColumn &&
                            'bg-primary/5',
                        )}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1 min-w-0">
                            <GripHorizontal className="size-3 text-muted-foreground/50 shrink-0 cursor-grab" />
                            {isKeyCol && (
                              <span title="Primary Key column for flashcards">
                                <KeyRound className="size-3 text-primary shrink-0" />
                              </span>
                            )}
                            <span className="truncate font-semibold">
                              {col.title || 'Column'}
                            </span>
                            {col.srEnabled && !isKeyCol && (
                              <span
                                title={`FSRS enabled (${col.srPattern === 'cell_cloze' ? 'Cell Cloze' : col.srDirection})`}
                                className="rounded bg-primary/15 px-1 py-0.2 text-[10px] text-primary shrink-0"
                              >
                                {col.srPattern === 'cell_cloze'
                                  ? '[…]'
                                  : col.srDirection === 'reverse'
                                    ? '←'
                                    : col.srDirection === 'bidirectional'
                                      ? '↔'
                                      : '→'}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              aria-label={`Sort by ${col.title}`}
                              onClick={() => toggleSortColumn(col.id)}
                              className={cn(
                                'rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer',
                                isSorted &&
                                  viewFilter.sortDir !== 'none' &&
                                  'text-primary',
                              )}
                            >
                              {isSorted && viewFilter.sortDir === 'asc' ? (
                                <ArrowUp className="size-3" />
                              ) : isSorted && viewFilter.sortDir === 'desc' ? (
                                <ArrowDown className="size-3" />
                              ) : (
                                <ArrowUpDown className="size-3 opacity-50 group-hover/col:opacity-100" />
                              )}
                            </button>
                            <button
                              type="button"
                              aria-label={`Configure column ${col.title}`}
                              onClick={() =>
                                setActiveColConfigId((cur) =>
                                  cur === col.id ? null : col.id,
                                )
                              }
                              className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                            >
                              <MoreHorizontal className="size-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Right-edge column width drag resizer */}
                        <div
                          onMouseDown={(e) => startResizeColumn(e, col)}
                          title="Drag to resize column"
                          className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-primary/50"
                        />
                      </th>
                    )
                  })}
                  <th className="w-16 px-1.5 py-1.5 text-[11px] font-normal text-muted-foreground text-center">
                    Actions
                  </th>
                </tr>
              </thead>
            )}

            <tbody>
              {visibleRows.map((row, rowIdx) => (
                <tr
                  key={row.id}
                  onDragOver={(e) => {
                    if (dragRowId && dragRowId !== row.id && !isFilteredOrSorted) {
                      e.preventDefault()
                      e.stopPropagation()
                    }
                  }}
                  onDrop={(e) => {
                    if (!dragRowId) return
                    e.preventDefault()
                    e.stopPropagation()
                    moveRow(dragRowId, row.id)
                    setDragRowId(null)
                  }}
                  className={cn(
                    'border-b last:border-b-0 group/row transition-colors hover:bg-muted/20',
                    row.excludeCards && 'opacity-65',
                  )}
                >
                  <td className="px-1 py-1 text-center text-[11px] text-muted-foreground border-r tabular-nums">
                    <div className="flex items-center justify-center gap-0.5">
                      {!isFilteredOrSorted && (
                        <button
                          type="button"
                          draggable
                          onDragStart={(e) => {
                            e.stopPropagation()
                            setDragRowId(row.id)
                            e.dataTransfer.effectAllowed = 'move'
                          }}
                          onDragEnd={() => setDragRowId(null)}
                          title="Drag row to reorder"
                          className="opacity-40 group-hover/row:opacity-100 cursor-grab active:cursor-grabbing"
                        >
                          <GripVertical className="size-3" />
                        </button>
                      )}
                      <span>{rowIdx + 1}</span>
                    </div>
                  </td>

                  {visibleColumns.map((col, colIdx) => {
                    const cell = row.cells[col.id] ?? { value: '' }
                    const isKeyCol = col.id === table.keyColumnId
                    const isEditing =
                      editingCell?.rowId === row.id &&
                      editingCell?.colId === col.id
                    const isCellMenuOpen =
                      cellMetaMenu?.rowId === row.id &&
                      cellMetaMenu?.colId === col.id
                    const bgClass =
                      getCellSurfaceClass(cell.color) ||
                      getCellSurfaceClass(col.color)

                    return (
                      <td
                        key={col.id}
                        style={{ width: `${col.width}px` }}
                        className={cn(
                          'relative border-r align-top group/cell',
                          cellPadClass,
                          getAlignClass(col.align),
                          bgClass,
                          isKeyCol &&
                            table.highlightKeyColumn &&
                            !bgClass &&
                            'bg-primary/5 font-medium',
                          cell.excludeCard && 'opacity-60',
                        )}
                      >
                        {col.type === 'checkbox' ? (
                          <div className="flex items-center justify-center py-0.5">
                            <button
                              type="button"
                              ref={(el) => registerCellRef(row.id, col.id, el)}
                              onKeyDown={(e) =>
                                handleCellKeyDown(e, rowIdx, colIdx)
                              }
                              onClick={() =>
                                updateCell(row.id, col.id, {
                                  value:
                                    cell.value === 'true' ? 'false' : 'true',
                                })
                              }
                              aria-label={`${col.title} row ${rowIdx + 1}`}
                              className={cn(
                                'size-4 rounded border flex items-center justify-center cursor-pointer',
                                cell.value === 'true'
                                  ? 'bg-primary border-primary text-primary-foreground'
                                  : 'border-muted-foreground/50 bg-background',
                              )}
                            >
                              {cell.value === 'true' && (
                                <Check className="size-3" />
                              )}
                            </button>
                          </div>
                        ) : col.type === 'select' ? (
                          <div className="space-y-1">
                            <select
                              ref={(el) => registerCellRef(row.id, col.id, el)}
                              value={cell.value}
                              onKeyDown={(e) =>
                                handleCellKeyDown(e, rowIdx, colIdx)
                              }
                              onChange={(e) =>
                                updateCell(row.id, col.id, {
                                  value: e.target.value,
                                })
                              }
                              className="w-full rounded border bg-background/80 px-1.5 py-0.5 text-xs outline-none"
                            >
                              <option value="">Select...</option>
                              {(col.options ?? []).map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                              {cell.value &&
                                !(col.options ?? []).includes(cell.value) && (
                                  <option value={cell.value}>
                                    {cell.value}
                                  </option>
                                )}
                            </select>
                          </div>
                        ) : col.type === 'multi_select' ? (
                          <div className="flex flex-wrap items-center gap-1">
                            {(cell.value
                              ? cell.value
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean)
                              : []
                            ).map((tag) => (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => {
                                  const nextTags = cell.value
                                    .split(',')
                                    .map((s) => s.trim())
                                    .filter((t) => t && t !== tag)
                                  updateCell(row.id, col.id, {
                                    value: nextTags.join(', '),
                                  })
                                }}
                                title="Click to remove tag"
                                className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] text-primary hover:bg-destructive/15 hover:text-destructive cursor-pointer"
                              >
                                {tag} ×
                              </button>
                            ))}
                            <input
                              ref={(el) => registerCellRef(row.id, col.id, el)}
                              value={isEditing ? cell.value : ''}
                              onFocus={() =>
                                setEditingCell({ rowId: row.id, colId: col.id })
                              }
                              onBlur={() => setEditingCell(null)}
                              onKeyDown={(e) =>
                                handleCellKeyDown(e, rowIdx, colIdx)
                              }
                              onChange={(e) =>
                                updateCell(row.id, col.id, {
                                  value: e.target.value,
                                })
                              }
                              placeholder={
                                isEditing ? 'tag1, tag2' : '+ tags...'
                              }
                              className="min-w-[60px] flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground/60"
                            />
                          </div>
                        ) : col.type === 'number' ? (
                          <input
                            ref={(el) => registerCellRef(row.id, col.id, el)}
                            type="text"
                            inputMode="decimal"
                            value={cell.value}
                            onKeyDown={(e) =>
                              handleCellKeyDown(e, rowIdx, colIdx)
                            }
                            onChange={(e) =>
                              updateCell(row.id, col.id, {
                                value: e.target.value,
                              })
                            }
                            placeholder="0"
                            className={cn(
                              'w-full bg-transparent outline-none tabular-nums placeholder:text-muted-foreground/40',
                              getAlignClass(col.align),
                            )}
                          />
                        ) : isEditing ? (
                          <input
                            autoFocus
                            ref={(el) => registerCellRef(row.id, col.id, el)}
                            value={cell.value}
                            onKeyDown={(e) =>
                              handleCellKeyDown(e, rowIdx, colIdx)
                            }
                            onChange={(e) =>
                              updateCell(row.id, col.id, {
                                value: e.target.value,
                              })
                            }
                            onBlur={() => setEditingCell(null)}
                            className={cn(
                              'w-full rounded bg-background px-1.5 py-0.5 text-sm outline-none ring-1 ring-primary/50',
                              getAlignClass(col.align),
                            )}
                          />
                        ) : (
                          <div
                            tabIndex={0}
                            ref={(el) => registerCellRef(row.id, col.id, el)}
                            onFocus={() =>
                              setEditingCell({ rowId: row.id, colId: col.id })
                            }
                            onClick={() =>
                              setEditingCell({ rowId: row.id, colId: col.id })
                            }
                            onKeyDown={(e) =>
                              handleCellKeyDown(e, rowIdx, colIdx)
                            }
                            className="min-h-[1.35rem] cursor-text break-words"
                          >
                            {cell.value ? (
                              col.type === 'link' &&
                              /^https?:\/\//i.test(cell.value.trim()) ? (
                                <a
                                  href={cell.value.trim()}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 text-sky-500 underline underline-offset-2"
                                >
                                  <span className="truncate">{cell.value}</span>
                                  <ExternalLink className="size-3 shrink-0" />
                                </a>
                              ) : (
                                <FormattedText
                                  text={cell.value}
                                  interactive={false}
                                />
                              )
                            ) : (
                              <span className="text-muted-foreground/35 text-xs">
                                Empty
                              </span>
                            )}
                          </div>
                        )}

                        {col.srEnabled && !isKeyCol && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setCellMetaMenu((cur) =>
                                cur?.rowId === row.id && cur?.colId === col.id
                                  ? null
                                  : { rowId: row.id, colId: col.id },
                              )
                            }}
                            title="Cell card options"
                            className={cn(
                              'absolute right-1 top-1 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer transition-opacity',
                              cell.excludeCard
                                ? 'opacity-100 text-amber-500'
                                : 'opacity-0 group-hover/cell:opacity-100',
                            )}
                          >
                            <Ban className="size-2.5" />
                          </button>
                        )}

                        {isCellMenuOpen && (
                          <div className="absolute right-1 top-full mt-1 z-40 w-44 rounded-lg border bg-popover p-2 text-popover-foreground shadow-xl space-y-2 text-xs">
                            <label className="flex items-center justify-between cursor-pointer">
                              <span>Exclude cell card</span>
                              <input
                                type="checkbox"
                                checked={Boolean(cell.excludeCard)}
                                onChange={(e) =>
                                  updateCell(row.id, col.id, {
                                    excludeCard: e.target.checked,
                                  })
                                }
                              />
                            </label>
                            <div className="flex items-center gap-1 flex-wrap pt-1 border-t">
                              <button
                                type="button"
                                onClick={() =>
                                  updateCell(row.id, col.id, { color: null })
                                }
                                className="rounded border px-1.5 py-0.5 text-[10px] hover:bg-accent cursor-pointer"
                              >
                                Clear
                              </button>
                              {HIGHLIGHT_COLORS.map((cfg) => (
                                <button
                                  key={cfg.id}
                                  type="button"
                                  aria-label={`Color cell ${cfg.label}`}
                                  onClick={() =>
                                    updateCell(row.id, col.id, {
                                      color: cfg.id,
                                    })
                                  }
                                  className={cn(
                                    'size-4 rounded-full border cursor-pointer',
                                    cfg.swatchClass,
                                  )}
                                />
                              ))}
                            </div>
                          </div>
                        )}
                      </td>
                    )
                  })}

                  <td className="px-1.5 py-1 text-center align-middle">
                    <div className="flex items-center justify-center gap-0.5 opacity-65 group-hover/row:opacity-100">
                      <button
                        type="button"
                        title={
                          row.excludeCards
                            ? 'Include row in FSRS'
                            : 'Exclude row from FSRS'
                        }
                        onClick={() =>
                          commitTable({
                            ...table,
                            rows: table.rows.map((r) =>
                              r.id === row.id
                                ? { ...r, excludeCards: !r.excludeCards }
                                : r,
                            ),
                          })
                        }
                        className={cn(
                          'rounded p-1 hover:bg-accent cursor-pointer',
                          row.excludeCards
                            ? 'text-amber-500'
                            : 'text-muted-foreground',
                        )}
                      >
                        <Ban className="size-3" />
                      </button>
                      <button
                        type="button"
                        title="Duplicate row"
                        onClick={() => duplicateRow(row)}
                        className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                      >
                        <Copy className="size-3" />
                      </button>
                      <button
                        type="button"
                        title="Delete row"
                        onClick={() => deleteRow(row.id)}
                        className="rounded p-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive cursor-pointer"
                      >
                        <Trash2 className="size-3" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t bg-card/40 px-3 py-1.5 rounded-b-xl text-xs">
          <button
            type="button"
            onClick={addRow}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
          >
            <Plus className="size-3.5" />
            <span>Add Row</span>
          </button>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {visibleRows.length}
            {visibleRows.length !== table.rows.length
              ? ` of ${table.rows.length}`
              : ''}{' '}
            row{table.rows.length === 1 ? '' : 's'}
          </span>
        </div>

        {/* Column Configuration Panel */}
        {activeColConfig && (
          <div className="border-t bg-popover/95 p-3.5 text-xs space-y-3 rounded-b-xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold">Column Settings:</span>
                <input
                  value={activeColConfig.title}
                  onChange={(e) =>
                    updateColumn(activeColConfig.id, { title: e.target.value })
                  }
                  className="rounded border bg-background px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              <div className="flex items-center gap-1.5">
                {table.keyColumnId !== activeColConfig.id && (
                  <button
                    type="button"
                    onClick={() =>
                      commitTable({
                        ...table,
                        keyColumnId: activeColConfig.id,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded border px-2 py-1 hover:bg-accent cursor-pointer"
                  >
                    <KeyRound className="size-3" />
                    <span>Set as Key Column</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => updateColumn(activeColConfig.id, { hidden: true })}
                  className="inline-flex items-center gap-1 rounded border px-2 py-1 hover:bg-accent cursor-pointer"
                >
                  <EyeOff className="size-3" />
                  <span>Hide</span>
                </button>
                <button
                  type="button"
                  onClick={() => duplicateColumn(activeColConfig.id)}
                  className="inline-flex items-center gap-1 rounded border px-2 py-1 hover:bg-accent cursor-pointer"
                >
                  <Copy className="size-3" />
                  <span>Duplicate</span>
                </button>
                <button
                  type="button"
                  disabled={table.columns.length <= 1}
                  onClick={() => deleteColumn(activeColConfig.id)}
                  className="inline-flex items-center gap-1 rounded border border-destructive/40 px-2 py-1 text-destructive hover:bg-destructive/10 disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="size-3" />
                  <span>Delete</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveColConfigId(null)}
                  className="rounded px-2 py-1 text-muted-foreground hover:bg-accent cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Column Type
                </div>
                <select
                  value={activeColConfig.type}
                  onChange={(e) =>
                    updateColumn(activeColConfig.id, {
                      type: e.target.value as TableColumnType,
                    })
                  }
                  className="w-full rounded border bg-background px-2 py-1 outline-none"
                >
                  {COLUMN_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Alignment
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['left', AlignLeft],
                      ['center', AlignCenter],
                      ['right', AlignRight],
                    ] as Array<[TableColumnAlign, typeof AlignLeft]>
                  ).map(([val, Icon]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() =>
                        updateColumn(activeColConfig.id, { align: val })
                      }
                      className={cn(
                        'flex items-center justify-center rounded border py-1 cursor-pointer',
                        activeColConfig.align === val
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background hover:bg-accent',
                      )}
                    >
                      <Icon className="size-3.5" />
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Column Tint
                </div>
                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateColumn(activeColConfig.id, { color: null })
                    }
                    className="rounded border px-1.5 py-0.5 text-[10px] hover:bg-accent cursor-pointer"
                  >
                    None
                  </button>
                  {HIGHLIGHT_COLORS.map((cfg) => (
                    <button
                      key={cfg.id}
                      type="button"
                      aria-label={`Tint column ${cfg.label}`}
                      onClick={() =>
                        updateColumn(activeColConfig.id, { color: cfg.id })
                      }
                      className={cn(
                        'size-4 rounded-full border cursor-pointer',
                        cfg.swatchClass,
                        activeColConfig.color === cfg.id &&
                          'ring-2 ring-primary ring-offset-1',
                      )}
                    />
                  ))}
                </div>
              </div>
            </div>

            {(activeColConfig.type === 'select' ||
              activeColConfig.type === 'multi_select') && (
              <div className="space-y-1.5 rounded-md border bg-card/50 p-2.5">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Select Options
                </div>
                <div className="flex flex-wrap gap-1">
                  {(activeColConfig.options ?? []).map((opt) => (
                    <span
                      key={opt}
                      className="inline-flex items-center gap-1 rounded-full border bg-background px-2 py-0.5 text-[11px]"
                    >
                      <span>{opt}</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateColumn(activeColConfig.id, {
                            options: (activeColConfig.options ?? []).filter(
                              (o) => o !== opt,
                            ),
                          })
                        }
                        className="text-muted-foreground hover:text-destructive cursor-pointer"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    value={newOptionDraft}
                    onChange={(e) => setNewOptionDraft(e.target.value)}
                    placeholder="Add option..."
                    className="flex-1 rounded border bg-background px-2 py-1 text-xs outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const trimmed = newOptionDraft.trim()
                      if (!trimmed) return
                      const existing = activeColConfig.options ?? []
                      if (!existing.includes(trimmed)) {
                        updateColumn(activeColConfig.id, {
                          options: [...existing, trimmed],
                        })
                      }
                      setNewOptionDraft('')
                    }}
                    className="rounded border bg-background px-2.5 py-1 hover:bg-accent cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>
            )}

            {activeColConfig.id !== table.keyColumnId && (
              <div className="rounded-md border bg-card/50 p-2.5 space-y-2">
                <label className="flex items-center justify-between cursor-pointer font-medium">
                  <span>Generate FSRS Flashcards for this column</span>
                  <input
                    type="checkbox"
                    checked={activeColConfig.srEnabled}
                    onChange={(e) =>
                      updateColumn(activeColConfig.id, {
                        srEnabled: e.target.checked,
                      })
                    }
                  />
                </label>

                {activeColConfig.srEnabled && (
                  <div className="grid sm:grid-cols-2 gap-2.5 pt-1">
                    <div className="space-y-1">
                      <span className="text-[11px] text-muted-foreground">
                        Study Pattern
                      </span>
                      <div className="grid grid-cols-2 gap-1">
                        {(
                          [
                            ['key_to_cell', 'Key ↔ Cell'],
                            ['cell_cloze', 'Cell Cloze'],
                          ] as Array<[TableCardPattern, string]>
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() =>
                              updateColumn(activeColConfig.id, {
                                srPattern: val,
                              })
                            }
                            className={cn(
                              'rounded border py-1 cursor-pointer',
                              activeColConfig.srPattern === val
                                ? 'bg-primary text-primary-foreground border-primary'
                                : 'bg-background hover:bg-accent',
                            )}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {activeColConfig.srPattern !== 'cell_cloze' && (
                      <div className="space-y-1">
                        <span className="text-[11px] text-muted-foreground">
                          Card Direction
                        </span>
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              ['forward', 'Forward'],
                              ['reverse', 'Reverse'],
                              ['bidirectional', 'Both'],
                            ] as Array<[CardDirection, string]>
                          ).map(([dirVal, label]) => (
                            <button
                              key={dirVal}
                              type="button"
                              onClick={() =>
                                updateColumn(activeColConfig.id, {
                                  srDirection: dirVal,
                                })
                              }
                              className={cn(
                                'rounded border py-1 cursor-pointer',
                                activeColConfig.srDirection === dirVal
                                  ? 'bg-primary text-primary-foreground border-primary'
                                  : 'bg-background hover:bg-accent',
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </NodeViewWrapper>
  )
}
