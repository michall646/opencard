import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Ban,
  Copy,
  Download,
  Eye,
  EyeOff,
  GripHorizontal,
  GripVertical,
  MoreHorizontal,
  Palette,
  Plus,
  Trash2,
  Zap,
} from 'lucide-react'
import { FloatingPortal } from '@/components/FloatingPortal'
import { useEditorHost } from '@/components/editor/useEditorHost'
import { focusOrInsertBlockBelow } from '@/components/editor/outlinerCommands'
import { FormattedText } from '@/components/FormattedText'
import { triggerFileDownload } from '@/lib/exportWorkspace'
import {
  rectFromDOMRect,
  type HorizontalAlign,
  type RectLike,
} from '@/lib/floatingPosition'
import { HIGHLIGHT_COLORS, getHighlightConfig } from '@/lib/highlights'
import {
  TABLE_DEFAULT_ROW_HEADER_WIDTH,
  TABLE_ROW_LABEL_COL_ID,
  clampColumnWidth,
  createDefaultTable,
  createTableColumn,
  createTableRow,
  normalizeTableData,
  tableToCsv,
  tableToMarkdown,
} from '@/lib/tableData'
import { newId } from '@/lib/tree'
import { useFloatingPosition } from '@/lib/useFloatingPosition'
import { cn } from '@/lib/utils'
import type {
  CardDirection,
  HighlightColor,
  RemTableData,
  TableCell,
  TableColumn,
  TableColumnAlign,
  TableRow,
} from '@/types/domain'

function TableFloatingMenu({
  anchorRect,
  align = 'end',
  width,
  fallbackHeight,
  className,
  children,
}: {
  anchorRect: RectLike
  align?: HorizontalAlign
  width: number
  fallbackHeight: number
  className: string
  children: ReactNode
}) {
  const { floatingRef, style } = useFloatingPosition({
    open: true,
    anchorRect,
    preferredPlacement: 'bottom',
    align,
    offset: 6,
    margin: 8,
    fallbackWidth: width,
    fallbackHeight,
  })

  return (
    <FloatingPortal>
      <div
        ref={floatingRef}
        data-table-interactive=""
        style={{
          ...style,
          width,
          maxWidth: style.maxWidth ?? 'calc(100vw - 16px)',
        }}
        className={cn('max-h-[calc(100dvh-24px)] overflow-y-auto', className)}
      >
        {children}
      </div>
    </FloatingPortal>
  )
}

function getSurfaceClass(color?: HighlightColor | null): string {
  if (!color) return ''
  return getHighlightConfig(color)?.bulletClass ?? ''
}

function getAlignClass(align: TableColumnAlign): string {
  if (align === 'center') return 'text-center'
  if (align === 'right') return 'text-right'
  return 'text-left'
}

function autoResizeTextarea(el: HTMLTextAreaElement | null) {
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

function canMoveVertical(
  el: HTMLInputElement | HTMLTextAreaElement,
  dir: 'up' | 'down',
): boolean {
  if (el.tagName !== 'TEXTAREA') return true
  const val = el.value
  const pos = el.selectionStart ?? 0
  if (el.selectionEnd !== pos) return false
  if (dir === 'up') {
    return !val.slice(0, pos).includes('\n')
  }
  return !val.slice(pos).includes('\n')
}

function canMoveHorizontal(
  el: HTMLInputElement | HTMLTextAreaElement,
  dir: 'left' | 'right',
): boolean {
  const start = el.selectionStart ?? 0
  const end = el.selectionEnd ?? 0
  if (start !== end) return false
  return dir === 'left' ? start === 0 : start === el.value.length
}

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

  const [tableMenuAnchor, setTableMenuAnchor] = useState<RectLike | null>(null)
  const [colMenuState, setColMenuState] = useState<{
    colId: string
    anchorRect: RectLike
  } | null>(null)
  const [rowMenuState, setRowMenuState] = useState<{
    rowId: string
    anchorRect: RectLike
  } | null>(null)
  const [cellColorMenu, setCellColorMenu] = useState<{
    rowId: string
    colId: string
    anchorRect: RectLike
  } | null>(null)
  const [editingCell, setEditingCell] = useState<{
    rowId: string
    colId: string
  } | null>(null)
  const [dragColId, setDragColId] = useState<string | null>(null)
  const [dragRowId, setDragRowId] = useState<string | null>(null)

  const cellFocusRefs = useRef<Map<string, HTMLElement>>(new Map())
  const colLabelRefs = useRef<Map<string, HTMLInputElement>>(new Map())

  const commitTable = (next: RemTableData) => {
    props.updateAttributes({ tableData: next })
  }

  const closeAllMenus = () => {
    setTableMenuAnchor(null)
    setColMenuState(null)
    setRowMenuState(null)
    setCellColorMenu(null)
  }

  const visibleColumns = useMemo(
    () => table.columns.filter((c) => !c.hidden),
    [table.columns],
  )
  const visibleRows = useMemo(
    () => table.rows.filter((r) => !r.hidden),
    [table.rows],
  )
  const hiddenColumns = useMemo(
    () => table.columns.filter((c) => c.hidden),
    [table.columns],
  )
  const hiddenRows = useMemo(
    () => table.rows.filter((r) => r.hidden),
    [table.rows],
  )
  const hiddenCount = hiddenColumns.length + hiddenRows.length

  const registerCellRef = (
    rowId: string,
    colId: string,
    el: HTMLElement | null,
  ) => {
    const key = `${rowId}:${colId}`
    if (el) cellFocusRefs.current.set(key, el)
    else cellFocusRefs.current.delete(key)
  }

  // gridColIdx === -1 targets Row Label input; 0..visibleColumns.length-1 target data squares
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
    setEditingCell({ rowId: targetRow.id, colId: targetCol.id })
    window.requestAnimationFrame(() => {
      const el = cellFocusRefs.current.get(`${targetRow.id}:${targetCol.id}`)
      el?.focus()
      if (el instanceof HTMLTextAreaElement) {
        autoResizeTextarea(el)
      }
    })
  }

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
    rowIdx: number,
    gridColIdx: number,
  ) => {
    const el = e.currentTarget

    if (e.key === 'Escape') {
      e.stopPropagation()
      setEditingCell(null)
      el.blur()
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
          const rowEl = cellFocusRefs.current.get(
            `${addedRow.id}:${TABLE_ROW_LABEL_COL_ID}`,
          )
          rowEl?.focus()
        })
        return
      }
      if (nextRowIdx >= 0) {
        focusGridCell(nextRowIdx, nextColIdx)
      }
      return
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      setEditingCell(null)
      if (remId) focusOrInsertBlockBelow(props.editor, remId)
      return
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      e.stopPropagation()
      if (rowIdx + 1 < visibleRows.length) {
        focusGridCell(rowIdx + 1, gridColIdx)
      } else {
        setEditingCell(null)
        el.blur()
      }
      return
    }
    if (e.key === 'ArrowDown' && canMoveVertical(el, 'down')) {
      e.preventDefault()
      e.stopPropagation()
      if (rowIdx + 1 < visibleRows.length) {
        focusGridCell(rowIdx + 1, gridColIdx)
      } else {
        setEditingCell(null)
        if (remId) focusOrInsertBlockBelow(props.editor, remId)
      }
      return
    }
    if (e.key === 'ArrowUp' && canMoveVertical(el, 'up')) {
      if (rowIdx - 1 >= 0) {
        e.preventDefault()
        e.stopPropagation()
        focusGridCell(rowIdx - 1, gridColIdx)
      }
      return
    }
    if (e.key === 'ArrowRight' && canMoveHorizontal(el, 'right')) {
      if (gridColIdx + 1 < visibleColumns.length) {
        e.preventDefault()
        e.stopPropagation()
        focusGridCell(rowIdx, gridColIdx + 1)
      }
      return
    }
    if (e.key === 'ArrowLeft' && canMoveHorizontal(el, 'left')) {
      if (gridColIdx - 1 >= -1) {
        e.preventDefault()
        e.stopPropagation()
        focusGridCell(rowIdx, gridColIdx - 1)
      }
    }
  }

  const updateRow = (rowId: string, patch: Partial<TableRow>) => {
    commitTable({
      ...table,
      rows: table.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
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

  const addColumn = () => {
    const newCol = createTableColumn({
      title: '',
      width: 180,
      srEnabled: true,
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
            ...(row.cells[src.id]?.excludeCard ? { excludeCard: true } : {}),
          },
        },
      })),
    })
    closeAllMenus()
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
    closeAllMenus()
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
    if (sourceId === targetId) return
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
      color: row.color ?? null,
      ...(row.excludeCards ? { excludeCards: true } : {}),
    }
    const next = [...table.rows]
    next.splice(idx + 1, 0, copy)
    commitTable({ ...table, rows: next })
    closeAllMenus()
  }

  const deleteRow = (rowId: string) => {
    if (table.rows.length <= 1) return
    commitTable({
      ...table,
      rows: table.rows.filter((r) => r.id !== rowId),
    })
    closeAllMenus()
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

  const isCompact = table.density === 'compact'
  const cellPadClass = isCompact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-sm'
  const headerPadClass = isCompact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs'
  const rowHeaderWidth =
    table.rowHeaderWidth ?? TABLE_DEFAULT_ROW_HEADER_WIDTH
  const rowHeaderMinWidth = rowHeaderWidth > 140 ? rowHeaderWidth : 112

  const anyMenuOpen = Boolean(
    tableMenuAnchor || colMenuState || rowMenuState || cellColorMenu,
  )

  useEffect(() => {
    if (!anyMenuOpen) return
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setTableMenuAnchor(null)
        setColMenuState(null)
        setRowMenuState(null)
        setCellColorMenu(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [anyMenuOpen])
  const colMenuTarget = colMenuState
    ? table.columns.find((c) => c.id === colMenuState.colId) ?? null
    : null
  const rowMenuTarget = rowMenuState
    ? table.rows.find((r) => r.id === rowMenuState.rowId) ?? null
    : null
  const cellColorRow = cellColorMenu
    ? table.rows.find((r) => r.id === cellColorMenu.rowId) ?? null
    : null
  const cellColorCol = cellColorMenu
    ? table.columns.find((c) => c.id === cellColorMenu.colId) ?? null
    : null

  return (
    <NodeViewWrapper className="my-2 select-none" data-table-interactive="">
      <div className="inline-flex max-w-full flex-col">
        {/* Matrix + Right Edge Add Column Strip */}
        <div className="flex max-w-full items-stretch">
          <div className="overflow-x-auto border-t border-l border-border/80 rounded-tl-lg bg-background">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-border/80 bg-muted/35">
                  {/* Top-Left Corner Cell (quiet count + hidden indicator + table options) */}
                  <th
                    style={{
                      width: `${rowHeaderWidth}px`,
                      minWidth: `${rowHeaderMinWidth}px`,
                    }}
                    className={cn(
                      'relative group/corner border-r border-border/70 text-left align-middle font-normal',
                      headerPadClass,
                    )}
                  >
                    <div className="flex items-center justify-between gap-1 min-h-5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={cn(
                            'text-[11px] tabular-nums truncate transition-opacity',
                            activeCardCount > 0
                              ? 'text-muted-foreground opacity-90'
                              : 'text-muted-foreground opacity-0 group-hover/corner:opacity-80',
                          )}
                        >
                          {table.title.trim()
                            ? `${table.title.trim()} · ${activeCardCount}`
                            : `${activeCardCount} card${activeCardCount === 1 ? '' : 's'}`}
                        </span>
                        {hiddenCount > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              const rect =
                                e.currentTarget.getBoundingClientRect()
                              setColMenuState(null)
                              setRowMenuState(null)
                              setCellColorMenu(null)
                              setTableMenuAnchor(rectFromDOMRect(rect))
                            }}
                            title="Show hidden rows or columns"
                            className="inline-flex items-center gap-0.5 rounded bg-muted px-1.5 py-0.5 text-[10px] text-foreground hover:bg-accent cursor-pointer shrink-0"
                          >
                            <Eye className="size-2.5" />
                            <span>{hiddenCount}</span>
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        aria-label="Table settings"
                        onClick={(e) => {
                          e.stopPropagation()
                          if (tableMenuAnchor) {
                            setTableMenuAnchor(null)
                          } else {
                            const rect =
                              e.currentTarget.getBoundingClientRect()
                            setColMenuState(null)
                            setRowMenuState(null)
                            setCellColorMenu(null)
                            setTableMenuAnchor(rectFromDOMRect(rect))
                          }
                        }}
                        className="rounded p-0.5 opacity-0 group-hover/corner:opacity-85 focus-visible:opacity-100 text-muted-foreground hover:bg-accent hover:text-foreground transition-opacity cursor-pointer shrink-0"
                      >
                        <MoreHorizontal className="size-3.5" />
                      </button>
                    </div>

                    <div
                      onMouseDown={startResizeRowHeader}
                      title="Drag to resize row labels"
                      className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-primary/40"
                    />
                  </th>

                  {/* Column Header Labels */}
                  {visibleColumns.map((col, colIdx) => {
                    const colPlaceholder = `Column ${colIdx + 1}`
                    const statusBadge = !col.srEnabled
                      ? 'off'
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
                          minWidth: `${col.width > 180 ? col.width : 130}px`,
                        }}
                        className={cn(
                          'relative group/col border-r last:border-r-0 border-border/70 font-medium align-middle',
                          headerPadClass,
                          getSurfaceClass(col.color),
                        )}
                      >
                        <div className="flex items-center gap-1">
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
                            className={cn(
                              'w-full min-w-0 bg-transparent text-xs font-semibold text-foreground caret-foreground placeholder:font-medium placeholder:text-muted-foreground/70 outline-none focus:underline',
                              getAlignClass(col.align),
                            )}
                          />

                          {statusBadge && (
                            <span
                              title={
                                col.srEnabled
                                  ? `Card direction: ${col.srDirection}`
                                  : 'Column flashcards paused'
                              }
                              className={cn(
                                'rounded px-1 text-[10px] shrink-0',
                                col.srEnabled
                                  ? 'bg-primary/15 text-primary'
                                  : 'bg-muted text-muted-foreground',
                              )}
                            >
                              {statusBadge}
                            </span>
                          )}

                          <button
                            type="button"
                            aria-label={`Column options for ${col.title || colPlaceholder}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              if (colMenuState?.colId === col.id) {
                                setColMenuState(null)
                              } else {
                                const rect =
                                  e.currentTarget.getBoundingClientRect()
                                setTableMenuAnchor(null)
                                setRowMenuState(null)
                                setCellColorMenu(null)
                                setColMenuState({
                                  colId: col.id,
                                  anchorRect: rectFromDOMRect(rect),
                                })
                              }
                            }}
                            className="rounded p-0.5 opacity-0 group-hover/col:opacity-85 focus-visible:opacity-100 group-focus-within/col:opacity-75 text-muted-foreground hover:bg-accent hover:text-foreground transition-opacity cursor-pointer shrink-0"
                          >
                            <MoreHorizontal className="size-3.5" />
                          </button>
                        </div>

                        <div
                          onMouseDown={(e) => startResizeColumn(e, col)}
                          title="Drag to resize column"
                          className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-primary/40"
                        />
                      </th>
                    )
                  })}
                </tr>
              </thead>

              <tbody>
                {visibleRows.map((row, rowIdx) => {
                  const rowPlaceholder = `Row ${rowIdx + 1}`
                  const rowHasValue = visibleColumns.some((col) =>
                    Boolean((row.cells[col.id]?.value ?? '').trim()),
                  )
                  const missingRowLabel =
                    !row.label.trim() && rowHasValue && !row.excludeCards

                  return (
                    <tr
                      key={row.id}
                      onDragOver={(e) => {
                        if (dragRowId && dragRowId !== row.id) {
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
                        'border-b last:border-b-0 border-border/70 group/row',
                        row.excludeCards && 'opacity-65',
                      )}
                    >
                      {/* Row Label Header */}
                      <th
                        scope="row"
                        style={{
                          width: `${rowHeaderWidth}px`,
                          minWidth: `${rowHeaderMinWidth}px`,
                        }}
                        className={cn(
                          'relative group/rowhead border-r border-border/70 text-left align-top font-semibold',
                          cellPadClass,
                          getSurfaceClass(row.color) || 'bg-muted/35',
                        )}
                      >
                        <div className="flex items-center gap-1 min-h-5">
                          <button
                            type="button"
                            draggable
                            aria-label={`Reorder ${row.label || rowPlaceholder}`}
                            onDragStart={(e) => {
                              e.stopPropagation()
                              setDragRowId(row.id)
                              e.dataTransfer.effectAllowed = 'move'
                            }}
                            onDragEnd={() => setDragRowId(null)}
                            className="opacity-0 group-hover/rowhead:opacity-75 focus-visible:opacity-100 text-muted-foreground hover:text-foreground shrink-0 cursor-grab active:cursor-grabbing transition-opacity"
                          >
                            <GripVertical className="size-3" />
                          </button>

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
                              updateRow(row.id, { label: e.target.value })
                            }
                            placeholder={rowPlaceholder}
                            aria-label={`${rowPlaceholder} label`}
                            className="w-full min-w-0 bg-transparent text-sm font-semibold text-foreground caret-foreground placeholder:font-medium placeholder:text-muted-foreground/70 outline-none focus:underline"
                          />

                          {row.excludeCards && (
                            <span
                              title="Row flashcards paused"
                              className="rounded bg-muted px-1 text-[10px] font-normal text-muted-foreground shrink-0"
                            >
                              off
                            </span>
                          )}

                          {missingRowLabel && (
                            <span
                              title="Label this row to generate flashcards for its squares"
                              className="size-2 rounded-full bg-amber-500 shrink-0"
                            />
                          )}

                          <button
                            type="button"
                            aria-label={`Row options for ${row.label || rowPlaceholder}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              if (rowMenuState?.rowId === row.id) {
                                setRowMenuState(null)
                              } else {
                                const rect =
                                  e.currentTarget.getBoundingClientRect()
                                setTableMenuAnchor(null)
                                setColMenuState(null)
                                setCellColorMenu(null)
                                setRowMenuState({
                                  rowId: row.id,
                                  anchorRect: rectFromDOMRect(rect),
                                })
                              }
                            }}
                            className="rounded p-0.5 opacity-0 group-hover/rowhead:opacity-85 focus-visible:opacity-100 group-focus-within/rowhead:opacity-75 text-muted-foreground hover:bg-accent hover:text-foreground transition-opacity cursor-pointer shrink-0"
                          >
                            <MoreHorizontal className="size-3.5" />
                          </button>
                        </div>
                      </th>

                      {/* Flashcard Squares */}
                      {visibleColumns.map((col, colIdx) => {
                        const cell = row.cells[col.id] ?? { value: '' }
                        const isEditing =
                          editingCell?.rowId === row.id &&
                          editingCell?.colId === col.id
                        const bgClass =
                          getSurfaceClass(cell.color) ||
                          getSurfaceClass(row.color) ||
                          getSurfaceClass(col.color)

                        const hasContent = Boolean(cell.value.trim())
                        const isRowColLabeled =
                          Boolean(row.label.trim()) && Boolean(col.title.trim())
                        const isParentEnabled =
                          col.srEnabled && !row.excludeCards
                        const isExcluded = Boolean(cell.excludeCard)
                        const isActiveFlashcard =
                          hasContent &&
                          isRowColLabeled &&
                          isParentEnabled &&
                          !isExcluded

                        return (
                          <td
                            key={col.id}
                            onContextMenu={(e) => {
                              e.preventDefault()
                              e.stopPropagation()
                              setTableMenuAnchor(null)
                              setColMenuState(null)
                              setRowMenuState(null)
                              setCellColorMenu({
                                rowId: row.id,
                                colId: col.id,
                                anchorRect: rectFromDOMRect(
                                  e.currentTarget.getBoundingClientRect(),
                                ),
                              })
                            }}
                            style={{
                              width: `${col.width}px`,
                              minWidth: `${col.width > 180 ? col.width : 130}px`,
                            }}
                            className={cn(
                              'relative border-r last:border-r-0 border-border/70 align-top group/cell transition-colors hover:bg-muted/20 focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring/60',
                              cellPadClass,
                              getAlignClass(col.align),
                              bgClass,
                              (!isParentEnabled || isExcluded) && 'opacity-70',
                            )}
                          >
                            {isEditing ? (
                              <textarea
                                autoFocus
                                rows={1}
                                ref={(el) => {
                                  registerCellRef(row.id, col.id, el)
                                  autoResizeTextarea(el)
                                }}
                                value={cell.value}
                                onKeyDown={(e) =>
                                  handleCellKeyDown(e, rowIdx, colIdx)
                                }
                                onChange={(e) => {
                                  updateCell(row.id, col.id, {
                                    value: e.target.value,
                                  })
                                  autoResizeTextarea(e.currentTarget)
                                }}
                                onBlur={() => setEditingCell(null)}
                                aria-label={`${row.label || rowPlaceholder} × ${col.title || `Column ${colIdx + 1}`}`}
                                className={cn(
                                  'block w-full resize-none overflow-hidden bg-transparent leading-5 text-foreground caret-foreground outline-none pr-8',
                                  getAlignClass(col.align),
                                )}
                              />
                            ) : (
                              <div
                                role="textbox"
                                tabIndex={0}
                                aria-label={`${row.label || rowPlaceholder} × ${col.title || `Column ${colIdx + 1}`}`}
                                ref={(el) => registerCellRef(row.id, col.id, el)}
                                onFocus={() =>
                                  setEditingCell({ rowId: row.id, colId: col.id })
                                }
                                onClick={() =>
                                  setEditingCell({ rowId: row.id, colId: col.id })
                                }
                                onKeyDown={(e) => {
                                  if (
                                    e.key === 'Enter' ||
                                    e.key === ' ' ||
                                    (e.key.length === 1 &&
                                      !e.ctrlKey &&
                                      !e.metaKey &&
                                      !e.altKey)
                                  ) {
                                    setEditingCell({
                                      rowId: row.id,
                                      colId: col.id,
                                    })
                                  } else {
                                    handleCellKeyDown(
                                      e as unknown as React.KeyboardEvent<HTMLTextAreaElement>,
                                      rowIdx,
                                      colIdx,
                                    )
                                  }
                                }}
                                className="min-h-5 cursor-text break-words leading-5 pr-8 outline-none"
                              >
                                {cell.value ? (
                                  <FormattedText
                                    text={cell.value}
                                    interactive={false}
                                  />
                                ) : null}
                              </div>
                            )}

                            {/* Top-right Square Controls: Color Tint + Direct 1-Click Flashcard Toggle */}
                            <div
                              onMouseDown={(e) => e.preventDefault()}
                              className="absolute right-1 top-1 flex items-center gap-0.5"
                            >
                              <button
                                type="button"
                                aria-label="Square highlight color"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  const isSame =
                                    cellColorMenu?.rowId === row.id &&
                                    cellColorMenu?.colId === col.id
                                  if (isSame) {
                                    setCellColorMenu(null)
                                  } else {
                                    const rect =
                                      e.currentTarget.getBoundingClientRect()
                                    setTableMenuAnchor(null)
                                    setColMenuState(null)
                                    setRowMenuState(null)
                                    setCellColorMenu({
                                      rowId: row.id,
                                      colId: col.id,
                                      anchorRect: rectFromDOMRect(rect),
                                    })
                                  }
                                }}
                                className={cn(
                                  'rounded p-0.5 hover:bg-accent transition-opacity cursor-pointer',
                                  cell.color
                                    ? 'opacity-70 group-hover/cell:opacity-100 text-foreground'
                                    : 'opacity-0 group-hover/cell:opacity-75 focus-visible:opacity-100 text-muted-foreground hover:text-foreground',
                                )}
                              >
                                <Palette className="size-3" />
                              </button>

                              <button
                                type="button"
                                aria-label={
                                  isExcluded
                                    ? 'Include square in flashcards'
                                    : 'Exclude square from flashcards'
                                }
                                title={
                                  !col.srEnabled
                                    ? 'Column flashcards are paused (open column menu to enable)'
                                    : row.excludeCards
                                      ? 'Row flashcards are paused (open row menu to enable)'
                                      : isExcluded
                                        ? 'Flashcard off — click to turn back on'
                                        : isActiveFlashcard
                                          ? `Flashcard: ${row.label} × ${col.title} — click to turn off`
                                          : 'Turn square flashcard off'
                                }
                                onClick={(e) => {
                                  e.stopPropagation()
                                  updateCell(row.id, col.id, {
                                    excludeCard: !cell.excludeCard,
                                  })
                                }}
                                className={cn(
                                  'rounded p-0.5 hover:bg-accent transition-opacity cursor-pointer',
                                  isExcluded
                                    ? 'opacity-80 text-muted-foreground hover:text-foreground'
                                    : isActiveFlashcard
                                      ? 'opacity-50 group-hover/cell:opacity-100 text-primary'
                                      : 'opacity-0 group-hover/cell:opacity-75 focus-visible:opacity-100 text-muted-foreground hover:text-foreground',
                                )}
                              >
                                {isExcluded || !isParentEnabled ? (
                                  <Ban className="size-3" />
                                ) : (
                                  <Zap className="size-3" />
                                )}
                              </button>
                            </div>
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Right-Edge Slim + Column Strip */}
          <button
            type="button"
            onClick={addColumn}
            aria-label="Add column"
            title="Add column"
            className="w-6 shrink-0 border-t border-r border-border/80 rounded-tr-lg bg-muted/20 hover:bg-muted/55 text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer"
          >
            <Plus className="size-3.5" />
          </button>
        </div>

        {/* Bottom-Edge Slim + Row Strip */}
        <button
          type="button"
          onClick={addRow}
          aria-label="Add row"
          title="Add row"
          className="h-6 w-full border-x border-b border-border/80 rounded-b-lg bg-muted/20 hover:bg-muted/55 text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer"
        >
          <Plus className="size-3.5" />
        </button>
      </div>

      {/* Fixed Click-Outside Backdrop */}
      {anyMenuOpen && (
        <FloatingPortal>
          <div
            className="fixed inset-0 z-40"
            data-table-interactive=""
            onClick={closeAllMenus}
          />
        </FloatingPortal>
      )}

      {/* Table Options Popover */}
      {tableMenuAnchor && (
        <TableFloatingMenu
          anchorRect={tableMenuAnchor}
          align="start"
          width={232}
          fallbackHeight={260}
          className="z-50 rounded-lg border bg-popover p-2.5 text-popover-foreground shadow-lg space-y-2.5 text-xs"
        >
          <div className="space-y-1">
            <label
              htmlFor={`table-title-${remId ?? 'default'}`}
              className="text-[11px] font-medium text-muted-foreground"
            >
              Table title (optional)
            </label>
            <input
              id={`table-title-${remId ?? 'default'}`}
              value={table.title}
              onChange={(e) => commitTable({ ...table, title: e.target.value })}
              placeholder="e.g. Spanish Conjugations"
              className="w-full rounded border bg-background px-2 py-1 text-xs caret-foreground outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div className="flex items-center justify-between border-t pt-2">
            <span className="text-muted-foreground">Size</span>
            <div className="inline-flex rounded border overflow-hidden">
              {(['comfortable', 'compact'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => commitTable({ ...table, density: d })}
                  className={cn(
                    'px-2 py-0.5 text-[11px] cursor-pointer',
                    table.density === d
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-background text-muted-foreground hover:bg-accent',
                  )}
                >
                  {d === 'comfortable' ? 'Default' : 'Compact'}
                </button>
              ))}
            </div>
          </div>

          {hiddenCount > 0 && (
            <div className="space-y-1 border-t pt-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Hidden ({hiddenCount})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    commitTable({
                      ...table,
                      columns: table.columns.map((c) => ({ ...c, hidden: false })),
                      rows: table.rows.map((r) => ({ ...r, hidden: false })),
                    })
                  }
                  className="text-[11px] text-primary hover:underline cursor-pointer"
                >
                  Show all
                </button>
              </div>
              {hiddenColumns.map((col, i) => (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => updateColumn(col.id, { hidden: false })}
                  className="flex w-full items-center justify-between rounded px-1.5 py-1 hover:bg-accent cursor-pointer"
                >
                  <span className="truncate">
                    Col: {col.title.trim() || `Column ${i + 1}`}
                  </span>
                  <Eye className="size-3 text-muted-foreground" />
                </button>
              ))}
              {hiddenRows.map((row, i) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => updateRow(row.id, { hidden: false })}
                  className="flex w-full items-center justify-between rounded px-1.5 py-1 hover:bg-accent cursor-pointer"
                >
                  <span className="truncate">
                    Row: {row.label.trim() || `Row ${i + 1}`}
                  </span>
                  <Eye className="size-3 text-muted-foreground" />
                </button>
              ))}
            </div>
          )}

          <div className="border-t pt-1.5 space-y-0.5">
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
                setTableMenuAnchor(null)
              }}
              className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-accent cursor-pointer"
            >
              <Download className="size-3.5 text-muted-foreground" />
              <span>Export Markdown (.md)</span>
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
                  `${slug}.csv`,
                  tableToCsv(table),
                  'text/csv;charset=utf-8',
                )
                setTableMenuAnchor(null)
              }}
              className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-accent cursor-pointer"
            >
              <Download className="size-3.5 text-muted-foreground" />
              <span>Export CSV (.csv)</span>
            </button>
          </div>
        </TableFloatingMenu>
      )}

      {/* Column Quick Menu */}
      {colMenuState && colMenuTarget && (
        <TableFloatingMenu
          anchorRect={colMenuState.anchorRect}
          align="end"
          width={212}
          fallbackHeight={260}
          className="z-50 rounded-lg border bg-popover p-2.5 text-popover-foreground shadow-lg space-y-2.5 text-xs"
        >
          <div className="space-y-1.5">
            <label className="flex items-center justify-between cursor-pointer font-medium">
              <span>Column flashcards</span>
              <input
                type="checkbox"
                checked={colMenuTarget.srEnabled}
                onChange={(e) =>
                  updateColumn(colMenuTarget.id, { srEnabled: e.target.checked })
                }
              />
            </label>
            {colMenuTarget.srEnabled && (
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
                      updateColumn(colMenuTarget.id, { srDirection: dirVal })
                    }
                    className={cn(
                      'rounded border py-0.5 text-[11px] cursor-pointer',
                      colMenuTarget.srDirection === dirVal
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background hover:bg-accent',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between border-t pt-2">
            <span className="text-muted-foreground">Align</span>
            <div className="inline-flex rounded border overflow-hidden">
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
                  onClick={() => updateColumn(colMenuTarget.id, { align: val })}
                  className={cn(
                    'p-1 cursor-pointer',
                    colMenuTarget.align === val
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-background text-muted-foreground hover:bg-accent',
                  )}
                >
                  <Icon className="size-3" />
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 border-t pt-2">
            <div className="text-[11px] text-muted-foreground">Color</div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => updateColumn(colMenuTarget.id, { color: null })}
                className="rounded border px-1.5 py-0.5 text-[10px] hover:bg-accent cursor-pointer"
              >
                None
              </button>
              {HIGHLIGHT_COLORS.map((cfg) => (
                <button
                  key={cfg.id}
                  type="button"
                  aria-label={`Color column ${cfg.label}`}
                  onClick={() =>
                    updateColumn(colMenuTarget.id, { color: cfg.id })
                  }
                  className={cn(
                    'size-4 rounded-full border cursor-pointer',
                    cfg.swatchClass,
                    colMenuTarget.color === cfg.id &&
                      'ring-2 ring-primary ring-offset-1',
                  )}
                />
              ))}
            </div>
          </div>

          <div className="border-t pt-1.5 space-y-0.5">
            <button
              type="button"
              onClick={() => {
                updateColumn(colMenuTarget.id, { hidden: true })
                closeAllMenus()
              }}
              className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-accent cursor-pointer"
            >
              <EyeOff className="size-3.5 text-muted-foreground" />
              <span>Hide column</span>
            </button>
            <button
              type="button"
              onClick={() => duplicateColumn(colMenuTarget.id)}
              className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-accent cursor-pointer"
            >
              <Copy className="size-3.5 text-muted-foreground" />
              <span>Duplicate column</span>
            </button>
            <button
              type="button"
              disabled={table.columns.length <= 1}
              onClick={() => deleteColumn(colMenuTarget.id)}
              className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-destructive hover:bg-destructive/10 disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="size-3.5" />
              <span>Delete column</span>
            </button>
          </div>
        </TableFloatingMenu>
      )}

      {/* Row Quick Menu */}
      {rowMenuState && rowMenuTarget && (
        <TableFloatingMenu
          anchorRect={rowMenuState.anchorRect}
          align="start"
          width={200}
          fallbackHeight={200}
          className="z-50 rounded-lg border bg-popover p-2.5 text-popover-foreground shadow-lg space-y-2.5 text-xs"
        >
          <label className="flex items-center justify-between cursor-pointer font-medium">
            <span>Row flashcards</span>
            <input
              type="checkbox"
              checked={!rowMenuTarget.excludeCards}
              onChange={(e) =>
                updateRow(rowMenuTarget.id, { excludeCards: !e.target.checked })
              }
            />
          </label>

          <div className="space-y-1.5 border-t pt-2">
            <div className="text-[11px] text-muted-foreground">Color</div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => updateRow(rowMenuTarget.id, { color: null })}
                className="rounded border px-1.5 py-0.5 text-[10px] hover:bg-accent cursor-pointer"
              >
                None
              </button>
              {HIGHLIGHT_COLORS.map((cfg) => (
                <button
                  key={cfg.id}
                  type="button"
                  aria-label={`Color row ${cfg.label}`}
                  onClick={() => updateRow(rowMenuTarget.id, { color: cfg.id })}
                  className={cn(
                    'size-4 rounded-full border cursor-pointer',
                    cfg.swatchClass,
                    rowMenuTarget.color === cfg.id &&
                      'ring-2 ring-primary ring-offset-1',
                  )}
                />
              ))}
            </div>
          </div>

          <div className="border-t pt-1.5 space-y-0.5">
            <button
              type="button"
              onClick={() => {
                updateRow(rowMenuTarget.id, { hidden: true })
                closeAllMenus()
              }}
              className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-accent cursor-pointer"
            >
              <EyeOff className="size-3.5 text-muted-foreground" />
              <span>Hide row</span>
            </button>
            <button
              type="button"
              onClick={() => duplicateRow(rowMenuTarget)}
              className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-accent cursor-pointer"
            >
              <Copy className="size-3.5 text-muted-foreground" />
              <span>Duplicate row</span>
            </button>
            <button
              type="button"
              disabled={table.rows.length <= 1}
              onClick={() => deleteRow(rowMenuTarget.id)}
              className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-destructive hover:bg-destructive/10 disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="size-3.5" />
              <span>Delete row</span>
            </button>
          </div>
        </TableFloatingMenu>
      )}

      {/* Square Color Swatch Bar */}
      {cellColorMenu && cellColorRow && cellColorCol && (
        <TableFloatingMenu
          anchorRect={cellColorMenu.anchorRect}
          align="end"
          width={188}
          fallbackHeight={56}
          className="z-50 rounded-lg border bg-popover p-2 text-popover-foreground shadow-lg flex items-center gap-1.5 flex-wrap"
        >
          <button
            type="button"
            onClick={() => {
              updateCell(cellColorRow.id, cellColorCol.id, { color: null })
              setCellColorMenu(null)
            }}
            className="rounded border px-1.5 py-0.5 text-[10px] hover:bg-accent cursor-pointer"
          >
            None
          </button>
          {HIGHLIGHT_COLORS.map((cfg) => (
            <button
              key={cfg.id}
              type="button"
              aria-label={`Color square ${cfg.label}`}
              onClick={() => {
                updateCell(cellColorRow.id, cellColorCol.id, { color: cfg.id })
                setCellColorMenu(null)
              }}
              className={cn(
                'size-4 rounded-full border cursor-pointer',
                cfg.swatchClass,
                cellColorRow.cells[cellColorCol.id]?.color === cfg.id &&
                  'ring-2 ring-primary ring-offset-1',
              )}
            />
          ))}
        </TableFloatingMenu>
      )}
    </NodeViewWrapper>
  )
}
