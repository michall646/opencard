import { useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Ban,
  Bold,
  CheckCircle2,
  Code,
  Eraser,
  Highlighter,
  Italic,
  MessageSquare,
  MoreHorizontal,
  Sparkles,
} from 'lucide-react'
import { FloatingPortal } from '@/components/FloatingPortal'
import { rewriteRemBlocksCardDirection } from '@/components/editor/outlinerCommands'
import { rectFromPoint, type RectLike } from '@/lib/floatingPosition'
import { HIGHLIGHT_COLORS } from '@/lib/highlights'
import { useFloatingPosition } from '@/lib/useFloatingPosition'
import { cn } from '@/lib/utils'
import type { CardDirection } from '@/types/domain'

interface FloatingBubbleMenuProps {
  editor: Editor
  position: { top: number; left: number }
  anchorRect?: RectLike
  selectionRange: { from: number; to: number }
  touchedBlockIds: string[]
  hasBasicDelimiterCards: boolean
  hasCards: boolean
  allCardsSuspended: boolean
  onToggleCardsSuspended: (blockIds: string[], nextSuspended: boolean) => void
  onOpenMoreMenu: () => void
  aiConfigured?: boolean
  onGenerateCards?: (blockIds: string[]) => void
  onAskAi?: (blockIds: string[]) => void
}

export function FloatingBubbleMenu({
  editor,
  position,
  anchorRect,
  selectionRange,
  touchedBlockIds,
  hasBasicDelimiterCards,
  hasCards,
  allCardsSuspended,
  onToggleCardsSuspended,
  onOpenMoreMenu,
  aiConfigured = false,
  onGenerateCards,
  onAskAi,
}: FloatingBubbleMenuProps) {
  const [showHighlightPicker, setShowHighlightPicker] = useState(false)
  const highlightBtnRef = useRef<HTMLButtonElement>(null)

  const resolvedAnchor =
    anchorRect ?? rectFromPoint(position.left, position.top)

  const { floatingRef, style } = useFloatingPosition({
    open: true,
    anchorRect: resolvedAnchor,
    preferredPlacement: 'top',
    align: 'center',
    offset: 10,
    margin: 8,
    fallbackWidth: 280,
    fallbackHeight: 40,
    scrollable: false,
  })

  const { floatingRef: pickerRef, style: pickerStyle } = useFloatingPosition({
    open: showHighlightPicker,
    anchorRef: highlightBtnRef,
    preferredPlacement: 'bottom',
    align: 'center',
    offset: 6,
    margin: 8,
    fallbackWidth: 220,
    fallbackHeight: 38,
  })

  function runWithSelection(fn: () => void) {
    const maxPos = editor.state.doc.content.size
    const from = Math.min(selectionRange.from, maxPos)
    const to = Math.min(selectionRange.to, maxPos)
    editor.chain().focus().setTextSelection({ from, to }).run()
    fn()
  }

  return (
    <FloatingPortal>
      <div
        ref={floatingRef}
        style={style}
        onMouseDown={(e) => e.preventDefault()}
        className="z-40 max-w-[calc(100vw-16px)] rounded-xl border bg-popover/95 backdrop-blur px-1.5 py-1 text-popover-foreground shadow-2xl flex flex-wrap items-center gap-0.5"
      >
      {/* Core inline formatting */}
      <button
        type="button"
        title="Bold (Ctrl+B)"
        onClick={() =>
          runWithSelection(() => editor.chain().focus().toggleBold().run())
        }
        className={cn(
          'rounded-md p-2 sm:p-1.5 hover:bg-accent cursor-pointer',
          editor.isActive('bold') && 'bg-accent text-primary',
        )}
      >
        <Bold className="size-3.5" />
      </button>

      <button
        type="button"
        title="Italic (Ctrl+I)"
        onClick={() =>
          runWithSelection(() => editor.chain().focus().toggleItalic().run())
        }
        className={cn(
          'rounded-md p-2 sm:p-1.5 hover:bg-accent cursor-pointer',
          editor.isActive('italic') && 'bg-accent text-primary',
        )}
      >
        <Italic className="size-3.5" />
      </button>

      <button
        type="button"
        title="Inline code (Ctrl+E)"
        onClick={() =>
          runWithSelection(() => editor.chain().focus().toggleCode().run())
        }
        className={cn(
          'rounded-md p-2 sm:p-1.5 hover:bg-accent cursor-pointer',
          editor.isActive('code') && 'bg-accent text-primary',
        )}
      >
        <Code className="size-3.5" />
      </button>

      <button
        type="button"
        title="Cloze deletion (Ctrl+Shift+C)"
        onClick={() =>
          runWithSelection(() => editor.chain().focus().toggleCloze(1).run())
        }
        className={cn(
          'rounded-md px-2 py-1.5 sm:px-1.5 sm:py-1 text-[11px] font-mono font-medium hover:bg-accent cursor-pointer',
          editor.isActive('cloze') && 'bg-accent text-primary',
        )}
      >
        {'{{c}}'}
      </button>

      {/* Inline highlight color picker */}
      <div className="relative">
        <button
          ref={highlightBtnRef}
          type="button"
          title="Text highlight color"
          onClick={() => setShowHighlightPicker((p) => !p)}
          className={cn(
            'rounded-md p-2 sm:p-1.5 hover:bg-accent cursor-pointer',
            (showHighlightPicker || editor.isActive('highlight')) &&
              'bg-accent text-primary',
          )}
        >
          <Highlighter className="size-3.5" />
        </button>

        {showHighlightPicker && (
          <FloatingPortal>
            <div
              ref={pickerRef}
              style={pickerStyle}
              onMouseDown={(e) => e.preventDefault()}
              className="max-w-[calc(100vw-16px)] rounded-lg border bg-popover p-1.5 shadow-xl flex flex-wrap items-center gap-1 z-50"
            >
              {HIGHLIGHT_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  title={`Highlight ${c.label}`}
                  onClick={() => {
                    runWithSelection(() =>
                      editor.chain().focus().setHighlight({ color: c.id }).run(),
                    )
                    setShowHighlightPicker(false)
                  }}
                  className="rounded p-1.5 sm:p-1 hover:bg-accent cursor-pointer"
                >
                  <span className={`block size-3.5 rounded-full ${c.swatchClass}`} />
                </button>
              ))}
              <button
                type="button"
                title="Remove text highlight"
                onClick={() => {
                  runWithSelection(() =>
                    editor.chain().focus().unsetHighlight().run(),
                  )
                  setShowHighlightPicker(false)
                }}
                className="rounded p-1.5 sm:p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
              >
                <Eraser className="size-3.5" />
              </button>
            </div>
          </FloatingPortal>
        )}
      </div>

      {/* Quick card direction & enable/disable controls when cards are selected */}
      {(hasBasicDelimiterCards || hasCards) && (
        <>
          <div className="h-4 w-px bg-border mx-0.5" />
          {hasBasicDelimiterCards &&
            (
              [
                ['forward', 'Forward (::)', ArrowRight],
                ['reverse', 'Reverse (<<)', ArrowLeft],
                ['bidirectional', 'Bidirectional (<>)', ArrowLeftRight],
              ] as Array<[CardDirection, string, typeof ArrowRight]>
            ).map(([dir, label, Icon]) => (
              <button
                key={dir}
                type="button"
                title={label}
                onClick={() =>
                  rewriteRemBlocksCardDirection(editor, touchedBlockIds, dir)
                }
                className="rounded-md p-2 sm:p-1.5 hover:bg-accent cursor-pointer"
              >
                <Icon className="size-3.5" />
              </button>
            ))}
          {hasCards && (
            <button
              type="button"
              data-bubble-toggle-suspend=""
              title={allCardsSuspended ? 'Enable card(s)' : 'Disable card(s)'}
              aria-label={allCardsSuspended ? 'Enable cards' : 'Disable cards'}
              onClick={() =>
                onToggleCardsSuspended(touchedBlockIds, !allCardsSuspended)
              }
              className={cn(
                'rounded-md p-2 sm:p-1.5 hover:bg-accent cursor-pointer',
                allCardsSuspended && 'bg-accent text-emerald-500',
              )}
            >
              {allCardsSuspended ? (
                <CheckCircle2 className="size-3.5" />
              ) : (
                <Ban className="size-3.5" />
              )}
            </button>
          )}
        </>
      )}

      {aiConfigured && (onGenerateCards || onAskAi) && (
        <>
          <div className="h-4 w-px bg-border mx-0.5" />
          {onGenerateCards && (
            <button
              type="button"
              data-testid="bubble-generate-cards-btn"
              title="Generate flashcards with AI"
              aria-label="Generate flashcards with AI"
              onClick={() => onGenerateCards(touchedBlockIds)}
              className="rounded-md p-2 sm:p-1.5 text-primary hover:bg-accent cursor-pointer"
            >
              <Sparkles className="size-3.5" />
            </button>
          )}
          {onAskAi && (
            <button
              type="button"
              data-testid="bubble-ask-ai-btn"
              title="Ask AI about selection"
              aria-label="Ask AI about selection"
              onClick={() => onAskAi(touchedBlockIds)}
              className="rounded-md p-2 sm:p-1.5 hover:bg-accent cursor-pointer"
            >
              <MessageSquare className="size-3.5" />
            </button>
          )}
        </>
      )}

      <div className="h-4 w-px bg-border mx-0.5" />

      {/* 3-dots button opens full-screen actions menu */}
      <button
        type="button"
        title="More actions"
        aria-label="More actions"
        onClick={onOpenMoreMenu}
        className="rounded-md p-2 sm:p-1.5 hover:bg-accent cursor-pointer"
      >
        <MoreHorizontal className="size-3.5" />
      </button>
      </div>
    </FloatingPortal>
  )
}
