import { useEffect } from 'react'
import type { Editor } from '@tiptap/core'
import {
  ArrowDown,
  ArrowDownUp,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  CopyPlus,
  Eraser,
  IndentDecrease,
  IndentIncrease,
  Trash2,
  ZoomIn,
} from 'lucide-react'
import { FloatingPortal } from '@/components/FloatingPortal'
import {
  deleteRemBlocksByIds,
  duplicateRemBlockById,
  findRemBlockById,
  indentSelectedBlocks,
  moveSelectedBlocks,
  outdentSelectedBlocks,
  rewriteOrInsertCardDirection,
  setRemBlocksHighlightColor,
  swapRemBlocksCardSides,
  turnRemBlocksInto,
  type BlockTurnIntoType,
} from '@/components/editor/outlinerCommands'
import { rectFromDOMRect } from '@/lib/floatingPosition'
import { HIGHLIGHT_COLORS } from '@/lib/highlights'
import { useFloatingPosition } from '@/lib/useFloatingPosition'

interface BlockActionsMenuProps {
  editor: Editor
  remId: string
  anchorRect: DOMRect
  hasBasicDelimiter: boolean
  onZoomRem: (id: string) => void
  onClose: () => void
}

export function BlockActionsMenu({
  editor,
  remId,
  anchorRect,
  hasBasicDelimiter,
  onZoomRem,
  onClose,
}: BlockActionsMenuProps) {
  const { floatingRef, style } = useFloatingPosition({
    open: true,
    anchorRect: rectFromDOMRect(anchorRect),
    preferredPlacement: 'bottom',
    align: 'start',
    offset: 4,
    margin: 8,
    fallbackWidth: 224,
    fallbackHeight: 360,
  })

  useEffect(() => {
    function handleDown(e: PointerEvent) {
      if (floatingRef.current && !floatingRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('pointerdown', handleDown)
    window.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('pointerdown', handleDown)
      window.removeEventListener('keydown', handleKey)
    }
  }, [onClose, floatingRef])

  function focusBlockFirst() {
    const found = findRemBlockById(editor.state.doc, remId)
    if (found) {
      editor.chain().setTextSelection(found.pos + 2).run()
    }
  }

  return (
    <FloatingPortal>
      <div
        ref={floatingRef}
        style={style}
        onMouseDown={(e) => e.preventDefault()}
        className="z-50 w-[min(14rem,calc(100vw-20px))] max-h-[calc(100dvh-24px)] overflow-y-auto rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-2xl space-y-1.5 text-xs"
      >
      <div className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        Turn into
      </div>
      <div className="grid grid-cols-2 gap-0.5">
        {(
          [
            ['paragraph', 'Text'],
            ['h1', 'Heading 1'],
            ['h2', 'Heading 2'],
            ['h3', 'Heading 3'],
            ['todo', 'To-do'],
            ['quote', 'Quote'],
            ['code', 'Code'],
            ['math', 'Math'],
            ['divider', 'Divider'],
          ] as Array<[BlockTurnIntoType, string]>
        ).map(([type, label]) => (
          <button
            key={type}
            type="button"
            onClick={() => {
              turnRemBlocksInto(editor, [remId], type)
              onClose()
            }}
            className="rounded px-2 py-1.5 sm:py-1 text-left hover:bg-accent cursor-pointer"
          >
            {label}
          </button>
        ))}
      </div>

      <div className="border-t pt-1.5">
        <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Block Color
        </div>
        <div className="flex items-center gap-1 px-1.5">
          {HIGHLIGHT_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              title={c.label}
              onClick={() => {
                setRemBlocksHighlightColor(editor, [remId], c.id)
                onClose()
              }}
              className="rounded p-1.5 sm:p-1 hover:bg-accent cursor-pointer"
            >
              <span className={`block size-3.5 rounded-full ${c.swatchClass}`} />
            </button>
          ))}
          <button
            type="button"
            title="Clear color"
            onClick={() => {
              setRemBlocksHighlightColor(editor, [remId], null)
              onClose()
            }}
            className="rounded p-1.5 sm:p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
          >
            <Eraser className="size-3.5" />
          </button>
        </div>
      </div>

      <div className="border-t pt-1.5">
        <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Flashcard
        </div>
        <div className="flex items-center gap-1 px-1">
          <button
            type="button"
            title="Forward (::)"
            onClick={() => {
              rewriteOrInsertCardDirection(editor, remId, 'forward')
              onClose()
            }}
            className="flex-1 rounded border py-2 sm:py-1 flex items-center justify-center hover:bg-accent cursor-pointer"
          >
            <ArrowRight className="size-3.5" />
          </button>
          <button
            type="button"
            title="Reverse (<<)"
            onClick={() => {
              rewriteOrInsertCardDirection(editor, remId, 'reverse')
              onClose()
            }}
            className="flex-1 rounded border py-2 sm:py-1 flex items-center justify-center hover:bg-accent cursor-pointer"
          >
            <ArrowLeft className="size-3.5" />
          </button>
          <button
            type="button"
            title="Both (<>)"
            onClick={() => {
              rewriteOrInsertCardDirection(editor, remId, 'bidirectional')
              onClose()
            }}
            className="flex-1 rounded border py-2 sm:py-1 flex items-center justify-center hover:bg-accent cursor-pointer"
          >
            <ArrowLeftRight className="size-3.5" />
          </button>
          {hasBasicDelimiter && (
            <button
              type="button"
              title="Swap front & back"
              onClick={() => {
                swapRemBlocksCardSides(editor, [remId])
                onClose()
              }}
              className="rounded border px-2.5 sm:px-2 py-2 sm:py-1 flex items-center justify-center hover:bg-accent cursor-pointer"
            >
              <ArrowDownUp className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="border-t pt-1 space-y-0.5">
        <div className="grid grid-cols-4 gap-0.5">
          <button
            type="button"
            title="Outdent"
            onClick={() => {
              focusBlockFirst()
              outdentSelectedBlocks(editor)
              onClose()
            }}
            className="rounded py-2 sm:py-1.5 flex items-center justify-center hover:bg-accent cursor-pointer"
          >
            <IndentDecrease className="size-3.5" />
          </button>
          <button
            type="button"
            title="Indent"
            onClick={() => {
              focusBlockFirst()
              indentSelectedBlocks(editor)
              onClose()
            }}
            className="rounded py-2 sm:py-1.5 flex items-center justify-center hover:bg-accent cursor-pointer"
          >
            <IndentIncrease className="size-3.5" />
          </button>
          <button
            type="button"
            title="Move up"
            onClick={() => {
              focusBlockFirst()
              moveSelectedBlocks(editor, -1)
              onClose()
            }}
            className="rounded py-2 sm:py-1.5 flex items-center justify-center hover:bg-accent cursor-pointer"
          >
            <ArrowUp className="size-3.5" />
          </button>
          <button
            type="button"
            title="Move down"
            onClick={() => {
              focusBlockFirst()
              moveSelectedBlocks(editor, 1)
              onClose()
            }}
            className="rounded py-2 sm:py-1.5 flex items-center justify-center hover:bg-accent cursor-pointer"
          >
            <ArrowDown className="size-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            onZoomRem(remId)
            onClose()
          }}
          className="flex w-full items-center gap-2 rounded px-2 py-2 sm:py-1.5 hover:bg-accent cursor-pointer"
        >
          <ZoomIn className="size-3.5" />
          <span>Zoom into block</span>
        </button>
        <button
          type="button"
          onClick={() => {
            duplicateRemBlockById(editor, remId)
            onClose()
          }}
          className="flex w-full items-center gap-2 rounded px-2 py-2 sm:py-1.5 hover:bg-accent cursor-pointer"
        >
          <CopyPlus className="size-3.5" />
          <span>Duplicate</span>
        </button>
        <button
          type="button"
          onClick={() => {
            deleteRemBlocksByIds(editor, [remId])
            onClose()
          }}
          className="flex w-full items-center gap-2 rounded px-2 py-2 sm:py-1.5 text-destructive hover:bg-destructive/15 cursor-pointer"
        >
          <Trash2 className="size-3.5" />
          <span>Delete</span>
        </button>
      </div>
      </div>
    </FloatingPortal>
  )
}
