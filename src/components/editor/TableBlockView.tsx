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
  Copy,
  Download,
  ExternalLink,
  EyeOff,
  GripHorizontal,
  GripVertical,
  MoreHorizontal,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import { useEditorHost } from '@/components/editor/useEditorHost'
import { FormattedText } from '@/components/FormattedText'
import { triggerFileDownload } from '@/lib/exportWorkspace'
import { HIGHLIGHT_COLORS, getHighlightConfig } from '@/lib/highlights'
import {
  TABLE_DEFAULT_ROW_HEADER_WIDTH,
  TABLE_ROW_LABEL_COL_ID,
  clampColumnWidth,
  createDefaultTable,
  createEmptyTableViewFilter,
  createTableColumn,
  createTableRow,
  filterAndSortTableRows,
  normalizeTableData,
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

interface AnchorCoords {
  top: number
  left: number
}

function getFixedPopoverCoords(
  rect: DOMRect,
  menuWidth: number,
  estimatedHeight: number,
): AnchorCoords {
  const margin = 8
  const maxLeft = Math.max(margin, window.innerWidth - menuWidth - margin)
  const left = Math.max(margin, Math.min(rect.right - menuWidth, maxLeft))
  const fitsBelow = rect.bottom + 6 + estimatedHeight <= window.innerHeight - margin
  const top = fitsBelow
    ? rect.bottom + 6
    : Math.max(margin, rect.top - estimatedHeight - 6)
  return { top, left }
}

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
    () =>
      normalizeTableData(props.node.attrs.tableData as RemTableData | null) ??
      createDefaultTable(),
    [props.node.attrs.tableData],
  )

  const cards = remId ? host.cardsByRem.get(remId) ?? [] : []
  const activeCardCount = cards.filter((c) => !c.suspended).length

  const [viewFilter, setViewFilter] = useState<TableViewFilter>(() =>
    createEmptyTableViewFilter(),
  )
  const [filterBarOpen, setFilterBarOpen] = useState(false)
  const [optionsMenuAnchor, setOptionsMenuAnchor] =
    useState<AnchorCoords | null>(null)
  const [rowMenuState, setRowMenuState] = useState<{
    rowId: string
    coords: AnchorCoords
  } | null>(null)
  const [cellMetaMenu, setCellMetaMenu] = useState<{
    rowId: string
    colId: string
    coords: AnchorCoords
  } | null>(null)
  const [activeColConfigId, setActiveColConfigId] = useState<string | null>(null)
  const [editingCell, setEditingCell] = useState<{
    rowId: string
    colId: string
  } | null>(null)
  const [dragColId, setDragColId] = useState<string | null>(null)
  const [dragRowId, setDragRowId] = useState<string | null>(null)
  const [newOptionDraft, setNewOptionDraft] = useState('')

  const cellFocusRefs = useRef<Map<string, HTMLElement>>(new Map())
  const colLabelRefs = useRef<Map<string, HTMLInputElement>>(new Map())

  const commitTable = (next: RemTableData) => {
    props.updateAttributes({ tableData: next })
  }

  const closeAllMenus = () => {
    setOptionsMenuAnchor(null)
    setRowMenuState(null)
    setCellMetaMenu(null)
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

  const hasActiveFilter = Boolean(
    viewFilter.search.trim() || viewFilter.value.trim(),
  )

  const activeColConfig = useMemo(
    () => table.columns.find((c) => c.id === activeColConfigId) ?? null,
    [table.columns, activeColConfigId],
  )

  const activeSrColumns = useMemo(
    () => table.columns.filter((c) => c.srEnabled),
    [table.columns],
  )

  const tablePatternMode: TableCardPattern =
    activeSrColumns.length > 0 &&
    activeSrColumns.every((c) => c.srPattern === 'cell_cloze')
      ? 'cell_cloze'
      : 'key_to_cell'

  const registerCellRef = (
    rowId: string,
    colId: string,
    el: HTMLElement | null,
  ) => {
    const key = `${rowId}:${colId}`
    if (el) cellFocusRefs.current.set(key, el)
    else cellFocusRefs.current.delete(key)
  }

  const focusGridCell = (rowIdx: number, gridColIdx: number) => {
    const targetRow = visibleRows[rowIdx]
    if (!targetRow) return

    if (gridColIdx === -1) {
      setEditingCell(null)
      window.requestAnimationFrame(() => {
        const el = cellFocusRefs.current.get(
          `${targetRow.id}:${TABLE_ROW_LABEL_COL_ID}`,
        )
        el?.focus()
      })
      return
    }

    const targetCol = visibleColumns[gridColIdx]
    if (!targetCol) return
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
    gridColIdx: number,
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
      let nextColIdx = gridColIdx + delta
      let nextRowIdx = rowIdx
      if (nextColIdx >= visibleColumns.length) {
        nextColIdx = -1
        nextRowIdx += 1
      } else if (nextColIdx < -1) {
        nextColIdx = visibleColumns.length - 1
        nextRowIdx -= 1
      }

      if (nextRowIdx >= visibleRows.length) {
        const addedRow = createTableRow(table.columns)
        commitTable({ ...table, rows: [...table.rows, addedRow] })
        setEditingCell(null)
        window.requestAnimationFrame(() => {
          const el = cellFocusRefs.current.get(
            `${addedRow.id}:${TABLE_ROW_LABEL_COL_ID}`,
          )
          el?.focus()
        })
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
        focusGridCell(rowIdx + 1, gridColIdx)
      }
      return
    }
    if (e.key === 'ArrowUp') {
      if (rowIdx - 1 >= 0) {
        e.preventDefault()
        e.stopPropagation()
        focusGridCell(rowIdx - 1, gridColIdx)
      }
      return
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      e.stopPropagation()
      if (rowIdx + 1 < visibleRows.length) {
        focusGridCell(rowIdx + 1, gridColIdx)
      } else {
        setEditingCell(null)
      }
    }
  }

  const updateRowLabel = (rowId: string, label: string) => {
    commitTable({
      ...table,
      rows: table.rows.map((r) => (r.id === rowId ? { ...r, label } : r)),
    })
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

  const setAllColumnsPattern = (pattern: TableCardPattern) => {
    commitTable({
      ...table,
      columns: table.columns.map((c) => ({ ...c, srPattern: pattern })),
    })
  }

  const addColumn = () => {
    const newCol = createTableColumn({
      title: '',
      width: 220,
      srEnabled: true,
      srPattern: tablePatternMode,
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
    window.requestAnimationFrame(() => {
      const input = colLabelRefs.current.get(newCol.id)
      input?.focus()
    })
  }

  const duplicateColumn = (colId: string) => {
    const idx = table.columns.findIndex((c) => c.id === colId)
    if (idx === -1) return
    const src = table.columns[idx]
    const copy = createTableColumn({
      ...src,
      id: `col_${newId()}`,
      title: src.title ? `${src.title} Copy` : '',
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
            ...(row.cells[src.id]?.color
              ? { color: row.cells[src.id]?.color }
              : {}),
          },
        },
      })),
    })
    setActiveColConfigId(null)
  }

  const deleteColumn = (colId: string) => {
    if (table.columns.length <= 1) return
    const remainingCols = table.columns.filter((c) => c.id !== colId)
    commitTable({
      ...table,
      columns: remainingCols,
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
    window.requestAnimationFrame(() => {
      const el = cellFocusRefs.current.get(`${row.id}:${TABLE_ROW_LABEL_COL_ID}`)
      el?.focus()
    })
  }

  const duplicateRow = (row: TableRow) => {
    const idx = table.rows.findIndex((r) => r.id === row.id)
    const copy: TableRow = {
      id: `row_${newId()}`,
      label: row.label ? `${row.label} Copy` : '',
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

  const startResizeRowHeader = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startWidth = table.rowHeaderWidth ?? TABLE_DEFAULT_ROW_HEADER_WIDTH

    const onMove = (moveEvent: MouseEvent) => {
      const nextWidth = clampColumnWidth(startWidth + (moveEvent.clientX - startX))
      commitTable({ ...table, rowHeaderWidth: nextWidth })
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const cellPadClass =
    table.density === 'compact' ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2.5 text-sm'
  const headerPadClass =
    table.density === 'compact' ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2.5 text-xs'
  const rowHeaderWidth =
    table.rowHeaderWidth ?? TABLE_DEFAULT_ROW_HEADER_WIDTH
  const rowHeaderMinWidth = rowHeaderWidth > 136 ? rowHeaderWidth : 104
  const isRowSorted = viewFilter.sortColumnId === TABLE_ROW_LABEL_COL_ID
  const anyMenuOpen = Boolean(optionsMenuAnchor || rowMenuState || cellMetaMenu)

  const rowMenuTarget = rowMenuState
    ? table.rows.find((r) => r.id === rowMenuState.rowId) ?? null
    : null
  const cellMenuTargetRow = cellMetaMenu
    ? table.rows.find((r) => r.id === cellMetaMenu.rowId) ?? null
    : null
  const cellMenuTargetCol = cellMetaMenu
    ? table.columns.find((c) => c.id === cellMetaMenu.colId) ?? null
    : null

  return (
    <NodeViewWrapper className="my-3 select-none" data-table-interactive="">
      <div
        className={cn(
          'rounded-lg border border-border/80 bg-card/30 transition-shadow',
          props.selected && 'ring-2 ring-ring/40',
        )}
      >
        {/* Minimal, Never-Clumped Toolbar */}
        <div className="flex items-center justify-between gap-3 border-b border-border/70 px-3 py-2">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <input
              value={table.title}
              onChange={(e) => commitTable({ ...table, title: e.target.value })}
              placeholder="Untitled table"
              aria-label="Table title"
              className="min-w-0 flex-1 max-w-xs truncate bg-transparent text-sm font-semibold text-foreground caret-foreground placeholder:text-muted-foreground/70 outline-none focus:underline"
            />
            <span
              title="Every labeled row × labeled column square with content automatically generates an FSRS flashcard"
              className={cn(
                'text-xs tabular-nums shrink-0',
                activeCardCount > 0
                  ? 'text-primary font-medium'
                  : 'text-muted-foreground',
              )}
            >
              {activeCardCount} card{activeCardCount === 1 ? '' : 's'}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              aria-label="Filter and search table"
              aria-expanded={filterBarOpen}
              onClick={() => setFilterBarOpen((v) => !v)}
              className={cn(
                'inline-flex size-7 items-center justify-center rounded-md transition-colors cursor-pointer',
                filterBarOpen || hasActiveFilter
                  ? 'bg-accent text-foreground'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              <Search className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label="Table options"
              aria-expanded={Boolean(optionsMenuAnchor)}
              onClick={(e) => {
                e.stopPropagation()
                if (optionsMenuAnchor) {
                  setOptionsMenuAnchor(null)
                } else {
                  const rect = e.currentTarget.getBoundingClientRect()
                  setRowMenuState(null)
                  setCellMetaMenu(null)
                  setOptionsMenuAnchor(getFixedPopoverCoords(rect, 256, 360))
                }
              }}
              className={cn(
                'inline-flex size-7 items-center justify-center rounded-md transition-colors cursor-pointer',
                optionsMenuAnchor
                  ? 'bg-accent text-foreground'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              <SlidersHorizontal className="size-3.5" />
            </button>
          </div>
        </div>

        {/* Collapsible Search & Filter Bar */}
        {filterBarOpen && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border/70 bg-muted/20 px-3 py-2 text-xs">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={viewFilter.search}
                onChange={(e) =>
                  setViewFilter((prev) => ({ ...prev, search: e.target.value }))
                }
                placeholder="Filter rows or squares..."
                aria-label="Search table"
                className="w-full rounded-md border border-border/80 bg-background pl-8 pr-2.5 py-1 text-foreground caret-foreground placeholder:text-muted-foreground/70 outline-none focus:ring-1 focus:ring-ring"
              />
            </div>

            <select
              aria-label="Filter by axis"
              value={viewFilter.columnId ?? ''}
              onChange={(e) =>
                setViewFilter((prev) => ({
                  ...prev,
                  columnId: e.target.value || null,
                }))
              }
              className="rounded-md border border-border/80 bg-background px-2 py-1 outline-none"
            >
              <option value="">Any column</option>
              <option value={TABLE_ROW_LABEL_COL_ID}>
                {table.rowHeaderLabel.trim() || 'Row labels'}
              </option>
              {table.columns.map((c, idx) => (
                <option key={c.id} value={c.id}>
                  {c.title.trim() || `Column ${idx + 1}`}
                </option>
              ))}
            </select>

            {viewFilter.columnId && (
              <input
                value={viewFilter.value}
                onChange={(e) =>
                  setViewFilter((prev) => ({ ...prev, value: e.target.value }))
                }
                placeholder="Contains..."
                aria-label="Filter value"
                className="w-36 rounded-md border border-border/80 bg-background px-2 py-1 caret-foreground placeholder:text-muted-foreground/70 outline-none focus:ring-1 focus:ring-ring"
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

        {/* Row Label × Column Label Matrix Grid */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            {table.showHeaderRow && (
              <thead>
                <tr className="border-b border-border/70 bg-muted/30">
                  {/* Top-left Row Axis Header Corner */}
                  <th
                    style={{
                      width: `${rowHeaderWidth}px`,
                      minWidth: `${rowHeaderMinWidth}px`,
                    }}
                    className={cn(
                      'relative group/corner border-r border-border/60 text-left align-middle font-medium',
                      headerPadClass,
                      table.highlightRowHeaders && 'bg-muted/45',
                    )}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <input
                        spellCheck={false}
                        value={table.rowHeaderLabel}
                        onChange={(e) =>
                          commitTable({
                            ...table,
                            rowHeaderLabel: e.target.value,
                          })
                        }
                        placeholder="Label"
                        aria-label="Row axis label"
                        className="w-full min-w-0 bg-transparent text-xs font-medium text-muted-foreground caret-foreground placeholder:text-muted-foreground/70 outline-none focus:text-foreground"
                      />
                      <button
                        type="button"
                        aria-label="Sort by row labels"
                        onClick={() => toggleSortColumn(TABLE_ROW_LABEL_COL_ID)}
                        className={cn(
                          'rounded p-0.5 transition-opacity cursor-pointer shrink-0',
                          isRowSorted && viewFilter.sortDir !== 'none'
                            ? 'opacity-100 text-primary'
                            : 'opacity-0 group-hover/corner:opacity-75 focus-visible:opacity-100 text-muted-foreground hover:bg-accent hover:text-foreground',
                        )}
                      >
                        {isRowSorted && viewFilter.sortDir === 'asc' ? (
                          <ArrowUp className="size-3" />
                        ) : isRowSorted && viewFilter.sortDir === 'desc' ? (
                          <ArrowDown className="size-3" />
                        ) : (
                          <ArrowUpDown className="size-3" />
                        )}
                      </button>
                    </div>

                    <div
                      onMouseDown={startResizeRowHeader}
                      title="Drag to resize row label width"
                      className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-primary/40"
                    />
                  </th>

                  {/* Column Label Headers */}
                  {visibleColumns.map((col, colIdx) => {
                    const isSorted = viewFilter.sortColumnId === col.id
                    const colPlaceholder = `Column ${colIdx + 1}`
                    const statusBadge = !col.srEnabled
                      ? 'off'
                      : col.srPattern === 'cell_cloze'
                        ? 'grid'
                        : col.srDirection === 'reverse'
                          ? '←'
                          : col.srDirection === 'bidirectional'
                            ? '↔'
                            : null

                    return (
                      <th
                        key={col.id}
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
                        style={{
                          width: `${col.width}px`,
                          minWidth: `${col.width > 180 ? col.width : 120}px`,
                        }}
                        className={cn(
                          'relative group/col border-r border-border/60 font-medium text-xs text-foreground align-middle',
                          headerPadClass,
                          getCellSurfaceClass(col.color),
                        )}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1 min-w-0 flex-1">
                            <button
                              type="button"
                              draggable
                              aria-label={`Reorder ${col.title || colPlaceholder}`}
                              onDragStart={(e) => {
                                e.stopPropagation()
                                setDragColId(col.id)
                                e.dataTransfer.effectAllowed = 'move'
                              }}
                              onDragEnd={() => setDragColId(null)}
                              className="opacity-0 group-hover/col:opacity-75 focus-visible:opacity-100 text-muted-foreground hover:text-foreground shrink-0 cursor-grab active:cursor-grabbing transition-opacity"
                            >
                              <GripHorizontal className="size-3" />
                            </button>
                            <input
                              spellCheck={false}
                              ref={(el) => {
                                if (el) colLabelRefs.current.set(col.id, el)
                                else colLabelRefs.current.delete(col.id)
                              }}
                              value={col.title}
                              onChange={(e) =>
                                updateColumn(col.id, { title: e.target.value })
                              }
                              placeholder={colPlaceholder}
                              aria-label={colPlaceholder}
                              className="w-full min-w-0 bg-transparent font-semibold text-foreground caret-foreground placeholder:font-medium placeholder:text-muted-foreground/70 outline-none focus:underline"
                            />
                            {statusBadge && (
                              <span
                                title={
                                  col.srEnabled
                                    ? `Study pattern: ${col.srPattern === 'cell_cloze' ? 'Cloze Grid' : col.srDirection}`
                                    : 'Flashcards paused for this column'
                                }
                                className={cn(
                                  'rounded px-1 py-0.2 text-[10px] shrink-0',
                                  col.srEnabled
                                    ? 'bg-primary/15 text-primary'
                                    : 'bg-muted text-muted-foreground',
                                )}
                              >
                                {statusBadge}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              aria-label={`Sort by ${col.title || colPlaceholder}`}
                              onClick={() => toggleSortColumn(col.id)}
                              className={cn(
                                'rounded p-0.5 transition-opacity cursor-pointer',
                                isSorted && viewFilter.sortDir !== 'none'
                                  ? 'opacity-100 text-primary'
                                  : 'opacity-0 group-hover/col:opacity-75 focus-visible:opacity-100 text-muted-foreground hover:bg-accent hover:text-foreground',
                              )}
                            >
                              {isSorted && viewFilter.sortDir === 'asc' ? (
                                <ArrowUp className="size-3" />
                              ) : isSorted && viewFilter.sortDir === 'desc' ? (
                                <ArrowDown className="size-3" />
                              ) : (
                                <ArrowUpDown className="size-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              aria-label={`Column settings for ${col.title || colPlaceholder}`}
                              onClick={() =>
                                setActiveColConfigId((cur) =>
                                  cur === col.id ? null : col.id,
                                )
                              }
                              className="rounded p-0.5 opacity-0 group-hover/col:opacity-75 focus-visible:opacity-100 group-focus-within/col:opacity-75 text-muted-foreground hover:bg-accent hover:text-foreground transition-opacity cursor-pointer"
                            >
                              <MoreHorizontal className="size-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Right-edge column width drag resizer */}
                        <div
                          onMouseDown={(e) => startResizeColumn(e, col)}
                          title="Drag to resize column"
                          className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-primary/40"
                        />
                      </th>
                    )
                  })}

                  <th
                    style={{ width: '36px', minWidth: '36px' }}
                    className="px-1 py-1.5 text-center align-middle"
                  >
                    <button
                      type="button"
                      onClick={addColumn}
                      title="Add column"
                      aria-label="Add column"
                      className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
                    >
                      <Plus className="size-3.5" />
                    </button>
                  </th>
                </tr>
              </thead>
            )}

            <tbody>
              {visibleRows.map((row, rowIdx) => {
                const rowHasSquareValue = visibleColumns.some((col) =>
                  Boolean((row.cells[col.id]?.value ?? '').trim()),
                )
                const missingRowLabel =
                  !row.label.trim() && rowHasSquareValue && !row.excludeCards

                return (
                  <tr
                    key={row.id}
                    onDragOver={(e) => {
                      if (
                        dragRowId &&
                        dragRowId !== row.id &&
                        !isFilteredOrSorted
                      ) {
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
                      'border-b border-border/60 last:border-b-0 group/row transition-colors',
                      row.excludeCards && 'opacity-65',
                    )}
                  >
                    {/* Editable Row Label Axis Cell */}
                    <th
                      scope="row"
                      style={{
                        width: `${rowHeaderWidth}px`,
                        minWidth: `${rowHeaderMinWidth}px`,
                      }}
                      className={cn(
                        'border-r border-border/60 text-left align-middle font-medium',
                        cellPadClass,
                        table.highlightRowHeaders
                          ? 'bg-muted/25'
                          : 'bg-transparent',
                      )}
                    >
                      <div className="flex items-center gap-1">
                        {!isFilteredOrSorted && (
                          <button
                            type="button"
                            draggable
                            aria-label={`Reorder row ${rowIdx + 1}`}
                            onDragStart={(e) => {
                              e.stopPropagation()
                              setDragRowId(row.id)
                              e.dataTransfer.effectAllowed = 'move'
                            }}
                            onDragEnd={() => setDragRowId(null)}
                            className="opacity-0 group-hover/row:opacity-75 focus-visible:opacity-100 text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing shrink-0 transition-opacity"
                          >
                            <GripVertical className="size-3" />
                          </button>
                        )}
                        <input
                          spellCheck={false}
                          ref={(el) =>
                            registerCellRef(
                              row.id,
                              TABLE_ROW_LABEL_COL_ID,
                              el,
                            )
                          }
                          value={row.label}
                          onKeyDown={(e) => handleCellKeyDown(e, rowIdx, -1)}
                          onChange={(e) =>
                            updateRowLabel(row.id, e.target.value)
                          }
                          placeholder={`Row ${rowIdx + 1}`}
                          aria-label={`Row ${rowIdx + 1} label`}
                          className="w-full min-w-0 bg-transparent font-medium text-foreground caret-foreground placeholder:font-normal placeholder:text-muted-foreground/70 outline-none focus:underline"
                        />
                        {missingRowLabel && (
                          <span
                            title="Add a row label to activate flashcards for this row"
                            className="size-2 rounded-full bg-amber-500 shrink-0"
                          />
                        )}
                      </div>
                    </th>

                    {/* Flashcard Intersection Squares */}
                    {visibleColumns.map((col, colIdx) => {
                      const cell = row.cells[col.id] ?? { value: '' }
                      const isEditing =
                        editingCell?.rowId === row.id &&
                        editingCell?.colId === col.id
                      const bgClass =
                        getCellSurfaceClass(cell.color) ||
                        getCellSurfaceClass(col.color)

                      return (
                        <td
                          key={col.id}
                          style={{
                            width: `${col.width}px`,
                            minWidth: `${col.width > 180 ? col.width : 120}px`,
                          }}
                          className={cn(
                            'relative border-r border-border/60 align-top group/cell transition-colors hover:bg-muted/20 focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring/50',
                            cellPadClass,
                            getAlignClass(col.align),
                            bgClass,
                            (cell.excludeCard || !col.srEnabled) && 'opacity-65',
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
                                aria-label={`${row.label || `Row ${rowIdx + 1}`} × ${col.title || `Column ${colIdx + 1}`}`}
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
                            <select
                              ref={(el) => registerCellRef(row.id, col.id, el)}
                              aria-label={`${row.label || `Row ${rowIdx + 1}`} × ${col.title || `Column ${colIdx + 1}`}`}
                              value={cell.value}
                              onKeyDown={(e) =>
                                handleCellKeyDown(e, rowIdx, colIdx)
                              }
                              onChange={(e) =>
                                updateCell(row.id, col.id, {
                                  value: e.target.value,
                                })
                              }
                              className="w-full rounded border border-border/80 bg-background/80 px-1.5 py-0.5 text-xs outline-none"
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
                          ) : col.type === 'multi_select' ? (
                            <div className="flex flex-wrap items-center gap-1 pr-4">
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
                                  isEditing ? 'tag1, tag2' : '+ tag'
                                }
                                className="min-w-[60px] flex-1 bg-transparent text-xs caret-foreground outline-none placeholder:text-muted-foreground/70"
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
                              aria-label={`${row.label || `Row ${rowIdx + 1}`} × ${col.title || `Column ${colIdx + 1}`}`}
                              className={cn(
                                'w-full bg-transparent caret-foreground outline-none tabular-nums',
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
                              aria-label={`${row.label || `Row ${rowIdx + 1}`} × ${col.title || `Column ${colIdx + 1}`}`}
                              className={cn(
                                'w-full bg-transparent text-foreground caret-foreground outline-none',
                                getAlignClass(col.align),
                              )}
                            />
                          ) : (
                            <div
                              role="textbox"
                              tabIndex={0}
                              aria-label={`${row.label || `Row ${rowIdx + 1}`} × ${col.title || `Column ${colIdx + 1}`}`}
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
                              className="min-h-[1.35rem] cursor-text break-words pr-4 outline-none"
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
                              ) : null}
                            </div>
                          )}

                          {/* Hover-only square menu trigger (pinned when excluded) */}
                          <button
                            type="button"
                            aria-label="Square options"
                            onClick={(e) => {
                              e.stopPropagation()
                              const isSame =
                                cellMetaMenu?.rowId === row.id &&
                                cellMetaMenu?.colId === col.id
                              if (isSame) {
                                setCellMetaMenu(null)
                              } else {
                                const rect =
                                  e.currentTarget.getBoundingClientRect()
                                setOptionsMenuAnchor(null)
                                setRowMenuState(null)
                                setCellMetaMenu({
                                  rowId: row.id,
                                  colId: col.id,
                                  coords: getFixedPopoverCoords(rect, 196, 130),
                                })
                              }
                            }}
                            className={cn(
                              'absolute right-1 top-1.5 rounded p-0.5 hover:bg-accent cursor-pointer transition-opacity',
                              cell.excludeCard
                                ? 'opacity-100 text-amber-500'
                                : 'opacity-0 group-hover/cell:opacity-75 focus-visible:opacity-100 text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {cell.excludeCard ? (
                              <Ban className="size-2.5" />
                            ) : (
                              <MoreHorizontal className="size-3" />
                            )}
                          </button>
                        </td>
                      )
                    })}

                    {/* Single hover-revealed row action button */}
                    <td
                      style={{ width: '36px', minWidth: '36px' }}
                      className="px-1 py-1.5 text-center align-middle"
                    >
                      <button
                        type="button"
                        aria-label={`Row ${rowIdx + 1} actions`}
                        onClick={(e) => {
                          e.stopPropagation()
                          if (rowMenuState?.rowId === row.id) {
                            setRowMenuState(null)
                          } else {
                            const rect =
                              e.currentTarget.getBoundingClientRect()
                            setOptionsMenuAnchor(null)
                            setCellMetaMenu(null)
                            setRowMenuState({
                              rowId: row.id,
                              coords: getFixedPopoverCoords(rect, 180, 128),
                            })
                          }
                        }}
                        className={cn(
                          'inline-flex size-6 items-center justify-center rounded hover:bg-accent cursor-pointer transition-opacity',
                          row.excludeCards
                            ? 'opacity-100 text-amber-500'
                            : 'opacity-0 group-hover/row:opacity-80 focus-visible:opacity-100 text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {row.excludeCards ? (
                          <Ban className="size-3" />
                        ) : (
                          <MoreHorizontal className="size-3.5" />
                        )}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {/* Calm Footer with Clear Guidance */}
        <div className="flex items-center justify-between gap-2 border-t border-border/70 px-3 py-1.5 text-xs">
          <button
            type="button"
            onClick={addRow}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
          >
            <Plus className="size-3.5" />
            <span>Add row</span>
          </button>
          <span className="text-[11px] text-muted-foreground tabular-nums truncate">
            {activeCardCount === 0
              ? 'Label rows & columns — each filled square is a flashcard'
              : `${visibleRows.length}${visibleRows.length !== table.rows.length ? `/${table.rows.length}` : ''} × ${visibleColumns.length}`}
          </span>
        </div>

        {/* Column Configuration Panel */}
        {activeColConfig && (
          <div className="border-t border-border/80 bg-popover/95 p-3.5 text-xs space-y-3 rounded-b-lg">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold">Column Settings</span>
                <input
                  value={activeColConfig.title}
                  placeholder="Column label..."
                  aria-label="Edit column label"
                  onChange={(e) =>
                    updateColumn(activeColConfig.id, { title: e.target.value })
                  }
                  className="rounded border border-border/80 bg-background px-2 py-1 text-xs caret-foreground placeholder:text-muted-foreground/70 outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    updateColumn(activeColConfig.id, { hidden: true })
                  }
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
                  aria-label="Column type"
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
                      aria-label={`Align ${val}`}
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
                        aria-label={`Remove option ${opt}`}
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
                    aria-label="New select option"
                    className="flex-1 rounded border bg-background px-2 py-1 text-xs caret-foreground outline-none"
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

            <div className="rounded-md border bg-card/50 p-2.5 space-y-2">
              <label className="flex items-center justify-between cursor-pointer font-medium">
                <span>Generate FSRS Flashcards for squares in this column</span>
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
                          ['key_to_cell', 'Row × Col → Cell'],
                          ['cell_cloze', 'Cloze Grid'],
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
          </div>
        )}
      </div>

      {/* Click-outside backdrop for unclipped fixed popovers */}
      {anyMenuOpen && (
        <div
          className="fixed inset-0 z-40"
          data-table-interactive=""
          onClick={closeAllMenus}
        />
      )}

      {/* Unified Table Options Popover */}
      {optionsMenuAnchor && (
        <div
          data-table-interactive=""
          style={{
            top: `${optionsMenuAnchor.top}px`,
            left: `${optionsMenuAnchor.left}px`,
            width: '256px',
          }}
          className="fixed z-50 rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg space-y-3 text-xs"
        >
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-muted-foreground">
              Study Style
            </div>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setAllColumnsPattern('key_to_cell')}
                className={cn(
                  'rounded border py-1 cursor-pointer',
                  tablePatternMode === 'key_to_cell'
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background hover:bg-accent',
                )}
              >
                Row × Col
              </button>
              <button
                type="button"
                onClick={() => setAllColumnsPattern('cell_cloze')}
                className={cn(
                  'rounded border py-1 cursor-pointer',
                  tablePatternMode === 'cell_cloze'
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background hover:bg-accent',
                )}
              >
                Cloze Grid
              </button>
            </div>
          </div>

          <div className="space-y-1.5 border-t pt-2.5">
            <div className="text-[11px] font-medium text-muted-foreground">
              Display
            </div>
            <label className="flex items-center justify-between cursor-pointer py-0.5">
              <span>Show column headers</span>
              <input
                type="checkbox"
                checked={table.showHeaderRow}
                onChange={(e) =>
                  commitTable({ ...table, showHeaderRow: e.target.checked })
                }
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer py-0.5">
              <span>Highlight row labels</span>
              <input
                type="checkbox"
                checked={table.highlightRowHeaders}
                onChange={(e) =>
                  commitTable({
                    ...table,
                    highlightRowHeaders: e.target.checked,
                  })
                }
              />
            </label>
            <div className="flex items-center justify-between pt-1">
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

          <div className="space-y-1 border-t pt-2.5">
            <div className="text-[11px] font-medium text-muted-foreground">
              Visible Columns
            </div>
            {table.columns.map((col, idx) => (
              <label
                key={col.id}
                className="flex items-center justify-between gap-2 rounded py-0.5 hover:bg-accent px-1 cursor-pointer"
              >
                <span className="truncate">
                  {col.title.trim() || `Column ${idx + 1}`}
                </span>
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

          <div className="border-t pt-2 space-y-1">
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
                setOptionsMenuAnchor(null)
              }}
              className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-accent cursor-pointer"
            >
              <Download className="size-3.5 text-muted-foreground" />
              <span>Export CSV (.csv)</span>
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
                setOptionsMenuAnchor(null)
              }}
              className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-accent cursor-pointer"
            >
              <Download className="size-3.5 text-muted-foreground" />
              <span>Export Markdown (.md)</span>
            </button>
          </div>
        </div>
      )}

      {/* Fixed Row Actions Menu */}
      {rowMenuState && rowMenuTarget && (
        <div
          data-table-interactive=""
          style={{
            top: `${rowMenuState.coords.top}px`,
            left: `${rowMenuState.coords.left}px`,
            width: '180px',
          }}
          className="fixed z-50 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg space-y-0.5 text-xs"
        >
          <button
            type="button"
            onClick={() => {
              commitTable({
                ...table,
                rows: table.rows.map((r) =>
                  r.id === rowMenuTarget.id
                    ? { ...r, excludeCards: !r.excludeCards }
                    : r,
                ),
              })
              setRowMenuState(null)
            }}
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent cursor-pointer"
          >
            <Ban className="size-3.5 text-muted-foreground" />
            <span>
              {rowMenuTarget.excludeCards
                ? 'Include row in study'
                : 'Exclude row from study'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              duplicateRow(rowMenuTarget)
              setRowMenuState(null)
            }}
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent cursor-pointer"
          >
            <Copy className="size-3.5 text-muted-foreground" />
            <span>Duplicate row</span>
          </button>
          <button
            type="button"
            onClick={() => {
              deleteRow(rowMenuTarget.id)
              setRowMenuState(null)
            }}
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-destructive hover:bg-destructive/10 cursor-pointer"
          >
            <Trash2 className="size-3.5" />
            <span>Delete row</span>
          </button>
        </div>
      )}

      {/* Fixed Square Options Popover */}
      {cellMetaMenu && cellMenuTargetRow && cellMenuTargetCol && (
        <div
          data-table-interactive=""
          style={{
            top: `${cellMetaMenu.coords.top}px`,
            left: `${cellMetaMenu.coords.left}px`,
            width: '196px',
          }}
          className="fixed z-50 rounded-lg border bg-popover p-2.5 text-popover-foreground shadow-lg space-y-2.5 text-xs"
        >
          <div className="text-[11px] font-medium text-muted-foreground truncate">
            {cellMenuTargetRow.label.trim() || 'Row'} ×{' '}
            {cellMenuTargetCol.title.trim() || 'Column'}
          </div>
          {cellMenuTargetCol.srEnabled && (
            <label className="flex items-center justify-between cursor-pointer">
              <span>Exclude this square</span>
              <input
                type="checkbox"
                checked={Boolean(
                  cellMenuTargetRow.cells[cellMenuTargetCol.id]?.excludeCard,
                )}
                onChange={(e) =>
                  updateCell(cellMenuTargetRow.id, cellMenuTargetCol.id, {
                    excludeCard: e.target.checked,
                  })
                }
              />
            </label>
          )}
          <div className="flex items-center gap-1.5 flex-wrap pt-1.5 border-t">
            <button
              type="button"
              onClick={() =>
                updateCell(cellMenuTargetRow.id, cellMenuTargetCol.id, {
                  color: null,
                })
              }
              className="rounded border px-1.5 py-0.5 text-[10px] hover:bg-accent cursor-pointer"
            >
              Clear
            </button>
            {HIGHLIGHT_COLORS.map((cfg) => (
              <button
                key={cfg.id}
                type="button"
                aria-label={`Color square ${cfg.label}`}
                onClick={() =>
                  updateCell(cellMenuTargetRow.id, cellMenuTargetCol.id, {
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
    </NodeViewWrapper>
  )
}
