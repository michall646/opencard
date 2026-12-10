import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import {
  ArrowDown,
  ArrowDownUp,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  Ban,
  Bold,
  CheckCircle2,
  CheckSquare,
  Code,
  Copy,
  Eraser,
  Heading1,
  Heading2,
  Heading3,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link,
  MessageSquare,
  Minus,
  Quote,
  RemoveFormatting,
  Search,
  Sparkles,
  Strikethrough,
  Trash2,
  Type,
} from 'lucide-react'
import {
  clearBlocksFormatting,
  deleteRemBlocksByIds,
  findRemBlockById,
  indentSelectedBlocks,
  outdentSelectedBlocks,
  rewriteRemBlocksCardDirection,
  serializeBlocksToMarkdown,
  setRemBlocksHighlightColor,
  swapRemBlocksCardSides,
  turnRemBlocksInto,
  type BlockTurnIntoType,
} from '@/components/editor/outlinerCommands'
import { HIGHLIGHT_COLORS } from '@/lib/highlights'
import { cn } from '@/lib/utils'
import type { CardDirection, HighlightColor } from '@/types/domain'

export interface FullScreenActionsMenuProps {
  editor: Editor
  selectionRange: { from: number; to: number }
  touchedBlockIds: string[]
  hasCards: boolean
  hasBasicDelimiterCards: boolean
  allCardsSuspended: boolean
  onToggleCardsSuspended: (blockIds: string[], nextSuspended: boolean) => void
  onClose: () => void
  aiConfigured?: boolean
  onGenerateCards?: (blockIds: string[]) => void
  onAskAi?: (blockIds: string[]) => void
}

interface ActionItem {
  id: string
  group: string
  label: string
  keywords: string
  shortcut?: string
  icon: ReactNode
  destructive?: boolean
  run: () => void
}

export function FullScreenActionsMenu({
  editor,
  selectionRange,
  touchedBlockIds,
  hasCards,
  hasBasicDelimiterCards,
  allCardsSuspended,
  onToggleCardsSuspended,
  onClose,
  aiConfigured = false,
  onGenerateCards,
  onAskAi,
}: FullScreenActionsMenuProps) {
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  const contextChips = useMemo(() => {
    const chips: string[] = []
    for (const id of touchedBlockIds.slice(0, 2)) {
      const found = findRemBlockById(editor.state.doc, id)
      const text = found?.node.firstChild?.textContent.trim() ?? ''
      if (text) {
        chips.push(text.length > 26 ? `${text.slice(0, 26)}…` : text)
      }
    }
    if (touchedBlockIds.length > 2) {
      chips.push(`+${touchedBlockIds.length - 2} more`)
    }
    if (chips.length === 0) {
      chips.push(
        `${touchedBlockIds.length} ${touchedBlockIds.length === 1 ? 'block' : 'blocks'}`,
      )
    }
    return chips
  }, [editor, touchedBlockIds])

  function restoreEditorSelection() {
    const maxPos = editor.state.doc.content.size
    const from = Math.min(selectionRange.from, maxPos)
    const to = Math.min(selectionRange.to, maxPos)
    editor.chain().focus().setTextSelection({ from, to }).run()
  }

  function runWithSelection(fn: () => void) {
    restoreEditorSelection()
    fn()
    onClose()
  }

  function handleCloseAndRefocus() {
    restoreEditorSelection()
    onClose()
  }

  const allItems = useMemo<ActionItem[]>(() => {
    const items: ActionItem[] = []

    // Formatting
    items.push(
      {
        id: 'bold',
        group: 'Formatting',
        label: 'Bold',
        keywords: 'bold format inline strong',
        shortcut: 'Ctrl+B',
        icon: <Bold className="size-4 text-muted-foreground" />,
        run: () =>
          runWithSelection(() => editor.chain().focus().toggleBold().run()),
      },
      {
        id: 'italic',
        group: 'Formatting',
        label: 'Italic',
        keywords: 'italic format inline emphasis',
        shortcut: 'Ctrl+I',
        icon: <Italic className="size-4 text-muted-foreground" />,
        run: () =>
          runWithSelection(() => editor.chain().focus().toggleItalic().run()),
      },
      {
        id: 'strike',
        group: 'Formatting',
        label: 'Strikethrough',
        keywords: 'strike strikethrough format inline',
        icon: <Strikethrough className="size-4 text-muted-foreground" />,
        run: () =>
          runWithSelection(() => editor.chain().focus().toggleStrike().run()),
      },
      {
        id: 'code-inline',
        group: 'Formatting',
        label: 'Inline Code',
        keywords: 'code inline monospace',
        shortcut: 'Ctrl+E',
        icon: <Code className="size-4 text-muted-foreground" />,
        run: () =>
          runWithSelection(() => editor.chain().focus().toggleCode().run()),
      },
      {
        id: 'cloze',
        group: 'Formatting',
        label: 'Cloze Deletion',
        keywords: 'cloze flashcard c1',
        shortcut: '{{c}}',
        icon: (
          <span className="text-[11px] font-mono font-semibold text-muted-foreground">
            {'{c}'}
          </span>
        ),
        run: () =>
          runWithSelection(() => editor.chain().focus().toggleCloze(1).run()),
      },
      {
        id: 'link',
        group: 'Formatting',
        label: 'Add / Edit Link',
        keywords: 'link url href hyperlink',
        icon: <Link className="size-4 text-muted-foreground" />,
        run: () => {
          const prevHref = editor.getAttributes('link').href as
            | string
            | undefined
          const url = window.prompt('Enter URL:', prevHref || 'https://')
          if (url === null) return
          const trimmed = url.trim()
          runWithSelection(() => {
            if (!trimmed) {
              editor.chain().focus().extendMarkRange('link').unsetLink().run()
            } else {
              editor
                .chain()
                .focus()
                .extendMarkRange('link')
                .setLink({ href: trimmed })
                .run()
            }
          })
        },
      },
      {
        id: 'clear-format',
        group: 'Formatting',
        label: 'Clear Formatting',
        keywords: 'clear remove reset formatting',
        icon: <RemoveFormatting className="size-4 text-muted-foreground" />,
        run: () => {
          clearBlocksFormatting(editor, touchedBlockIds)
          onClose()
        },
      },
    )

    // Turn Into
    const turnOptions: Array<
      [BlockTurnIntoType, string, string, typeof Type]
    > = [
      ['paragraph', 'Turn into Text', 'p', Type],
      ['h1', 'Turn into Heading 1', 'h1', Heading1],
      ['h2', 'Turn into Heading 2', 'h2', Heading2],
      ['h3', 'Turn into Heading 3', 'h3', Heading3],
      ['todo', 'Turn into To-do', 'todo', CheckSquare],
      ['quote', 'Turn into Quote', 'quote', Quote],
      ['code', 'Turn into Code Block', 'code', Code],
      ['divider', 'Turn into Divider', 'hr', Minus],
    ]
    for (const [type, label, shortcut, Icon] of turnOptions) {
      items.push({
        id: `turn-${type}`,
        group: 'Turn Into',
        label,
        keywords: `turn into ${label} ${type}`,
        shortcut,
        icon: <Icon className="size-4 text-muted-foreground" />,
        run: () => {
          turnRemBlocksInto(editor, touchedBlockIds, type)
          onClose()
        },
      })
    }

    // Bullet Color
    for (const c of HIGHLIGHT_COLORS) {
      items.push({
        id: `bullet-color-${c.id}`,
        group: 'Bullet Color',
        label: `Bullet Color: ${c.label}`,
        keywords: `bullet block background color highlight ${c.label} ${c.id}`,
        icon: <span className={`size-3.5 rounded-full ${c.swatchClass}`} />,
        run: () => {
          setRemBlocksHighlightColor(
            editor,
            touchedBlockIds,
            c.id as HighlightColor,
          )
          onClose()
        },
      })
    }
    items.push({
      id: 'bullet-color-clear',
      group: 'Bullet Color',
      label: 'Clear Bullet Color',
      keywords: 'clear remove bullet block color highlight',
      icon: <Eraser className="size-4 text-muted-foreground" />,
      run: () => {
        setRemBlocksHighlightColor(editor, touchedBlockIds, null)
        onClose()
      },
    })

    // Text Highlight
    for (const c of HIGHLIGHT_COLORS) {
      items.push({
        id: `text-hl-${c.id}`,
        group: 'Text Highlight',
        label: `Highlight Text: ${c.label}`,
        keywords: `text inline highlight mark ${c.label} ${c.id}`,
        icon: <span className={`size-3.5 rounded-sm ${c.swatchClass}`} />,
        run: () =>
          runWithSelection(() =>
            editor.chain().focus().setHighlight({ color: c.id }).run(),
          ),
      })
    }
    items.push({
      id: 'text-hl-clear',
      group: 'Text Highlight',
      label: 'Clear Text Highlight',
      keywords: 'clear remove text inline highlight',
      icon: <Eraser className="size-4 text-muted-foreground" />,
      run: () =>
        runWithSelection(() => editor.chain().focus().unsetHighlight().run()),
    })

    // Flashcards
    if (hasBasicDelimiterCards) {
      const dirs: Array<[CardDirection, string, string, typeof ArrowRight]> = [
        ['forward', 'Flashcard: Forward', '::', ArrowRight],
        ['reverse', 'Flashcard: Reverse', '<<', ArrowLeft],
        ['bidirectional', 'Flashcard: Bidirectional', '<>', ArrowLeftRight],
      ]
      for (const [dir, label, shortcut, Icon] of dirs) {
        items.push({
          id: `card-dir-${dir}`,
          group: 'Flashcards',
          label,
          keywords: `flashcard card direction ${label} ${shortcut}`,
          shortcut,
          icon: <Icon className="size-4 text-muted-foreground" />,
          run: () => {
            rewriteRemBlocksCardDirection(editor, touchedBlockIds, dir)
            onClose()
          },
        })
      }
      items.push({
        id: 'card-swap',
        group: 'Flashcards',
        label: 'Swap Front & Back',
        keywords: 'flashcard swap front back flip',
        icon: <ArrowDownUp className="size-4 text-muted-foreground" />,
        run: () => {
          swapRemBlocksCardSides(editor, touchedBlockIds)
          onClose()
        },
      })
    }

    if (hasCards) {
      items.push({
        id: 'card-suspend',
        group: 'Flashcards',
        label: allCardsSuspended ? 'Enable Cards' : 'Disable Cards',
        keywords: 'flashcard card enable disable suspend practice',
        icon: allCardsSuspended ? (
          <CheckCircle2 className="size-4 text-emerald-500" />
        ) : (
          <Ban className="size-4 text-muted-foreground" />
        ),
        run: () => {
          onToggleCardsSuspended(touchedBlockIds, !allCardsSuspended)
          onClose()
        },
      })
    }

    if (aiConfigured && (onGenerateCards || onAskAi)) {
      if (onGenerateCards) {
        items.push({
          id: 'ai-generate-cards',
          group: 'AI',
          label: 'Generate Flashcards (AI)',
          keywords: 'ai generate flashcards cards tutor',
          icon: <Sparkles className="size-4 text-primary" />,
          run: () => {
            onClose()
            onGenerateCards(touchedBlockIds)
          },
        })
      }
      if (onAskAi) {
        items.push({
          id: 'ai-ask-selection',
          group: 'AI',
          label: 'Ask AI about Selection',
          keywords: 'ai ask tutor explain selection',
          icon: <MessageSquare className="size-4 text-muted-foreground" />,
          run: () => {
            onClose()
            onAskAi(touchedBlockIds)
          },
        })
      }
    }

    // Block & Outline
    items.push(
      {
        id: 'indent',
        group: 'Outline & Block',
        label: 'Indent Block',
        keywords: 'indent tab nest right',
        shortcut: 'Tab',
        icon: <IndentIncrease className="size-4 text-muted-foreground" />,
        run: () => runWithSelection(() => indentSelectedBlocks(editor)),
      },
      {
        id: 'outdent',
        group: 'Outline & Block',
        label: 'Outdent Block',
        keywords: 'outdent shift+tab unnest left',
        shortcut: 'Shift+Tab',
        icon: <IndentDecrease className="size-4 text-muted-foreground" />,
        run: () => runWithSelection(() => outdentSelectedBlocks(editor)),
      },
      {
        id: 'copy-md',
        group: 'Outline & Block',
        label: 'Copy as Markdown',
        keywords: 'copy markdown export clipboard',
        icon: <Copy className="size-4 text-muted-foreground" />,
        run: () => {
          const md = serializeBlocksToMarkdown(editor, touchedBlockIds)
          if (md) void navigator.clipboard?.writeText(md)
          handleCloseAndRefocus()
        },
      },
      {
        id: 'delete',
        group: 'Outline & Block',
        label:
          touchedBlockIds.length > 1
            ? `Delete ${touchedBlockIds.length} Blocks`
            : 'Delete Block',
        keywords: 'delete remove trash block',
        destructive: true,
        icon: <Trash2 className="size-4 text-destructive" />,
        run: () => {
          deleteRemBlocksByIds(editor, touchedBlockIds)
          onClose()
        },
      },
    )

    return items
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    editor,
    touchedBlockIds,
    hasCards,
    hasBasicDelimiterCards,
    allCardsSuspended,
    selectionRange,
    aiConfigured,
    onGenerateCards,
    onAskAi,
  ])

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return allItems
    return allItems.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q),
    )
  }, [allItems, query])

  const activeIndex =
    filteredItems.length === 0
      ? 0
      : Math.min(selectedIndex, filteredItems.length - 1)

  const groupedSections = useMemo(() => {
    const map = new Map<string, Array<{ item: ActionItem; flatIdx: number }>>()
    filteredItems.forEach((item, idx) => {
      const list = map.get(item.group) ?? []
      list.push({ item, flatIdx: idx })
      map.set(item.group, list)
    })
    return Array.from(map.entries())
  }, [filteredItems])

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        handleCloseAndRefocus()
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        e.stopPropagation()
        setSelectedIndex((i) =>
          filteredItems.length === 0 ? 0 : (i + 1) % filteredItems.length,
        )
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        e.stopPropagation()
        setSelectedIndex((i) =>
          filteredItems.length === 0
            ? 0
            : (i - 1 + filteredItems.length) % filteredItems.length,
        )
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        const target = filteredItems[activeIndex]
        if (target) target.run()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  })

  useEffect(() => {
    const el = listRef.current?.querySelector(
      `[data-action-idx="${activeIndex}"]`,
    )
    el?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex])

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command actions menu"
      data-testid="fullscreen-actions-menu"
      onClick={handleCloseAndRefocus}
      className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[1px] flex items-start justify-center pt-[max(0.75rem,5vh)] sm:pt-[10vh] px-2.5 sm:px-4 pb-[env(safe-area-inset-bottom)]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-xl border bg-popover text-popover-foreground shadow-2xl overflow-hidden flex flex-col max-h-[84dvh] sm:max-h-[76vh]"
      >
        {/* Context chips (like RemNote command palette header tags) */}
        <div className="flex flex-wrap items-center gap-1.5 px-3.5 pt-3 pb-1">
          {contextChips.map((chip, idx) => (
            <span
              key={idx}
              className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-foreground/85"
            >
              {chip}
            </span>
          ))}
        </div>

        {/* Search commands input */}
        <div className="flex items-center gap-2.5 border-b px-3.5 py-2.5">
          <Search className="size-4 text-muted-foreground shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setSelectedIndex(0)
            }}
            placeholder="Type to search commands..."
            className="min-w-0 flex-1 bg-transparent text-base sm:text-sm outline-none placeholder:text-muted-foreground"
          />
          <button
            type="button"
            onClick={handleCloseAndRefocus}
            className="sm:hidden shrink-0 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
          >
            Close
          </button>
        </div>

        {/* Scrollable command list */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-1.5 space-y-2">
          {groupedSections.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No matching commands.
            </div>
          ) : (
            groupedSections.map(([group, entries]) => (
              <div key={group} className="space-y-0.5">
                <div className="px-3 py-1 text-[11px] font-medium text-muted-foreground">
                  {group}
                </div>
                {entries.map(({ item, flatIdx }) => {
                  const isActive = flatIdx === activeIndex
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-action-idx={flatIdx}
                      onMouseEnter={() => setSelectedIndex(flatIdx)}
                      onClick={item.run}
                      className={cn(
                        'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 sm:py-2 text-left text-sm transition-colors cursor-pointer',
                        isActive
                          ? 'bg-accent text-accent-foreground'
                          : 'hover:bg-accent/60',
                        item.destructive && 'text-destructive',
                      )}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="flex size-5 items-center justify-center shrink-0">
                          {item.icon}
                        </span>
                        <span className="truncate font-normal">
                          {item.label}
                        </span>
                      </span>
                      {item.shortcut && (
                        <kbd className="hidden sm:inline-block rounded border bg-background/70 px-1.5 py-0.5 text-[11px] font-mono text-muted-foreground shrink-0">
                          {item.shortcut}
                        </kbd>
                      )}
                    </button>
                  )
                })}
              </div>
            ))
          )}
        </div>

        {/* Bottom navigation hint bar */}
        <div className="hidden sm:flex items-center justify-between border-t bg-muted/20 px-3.5 py-1.5 text-xs text-muted-foreground">
          <span>Esc to close</span>
          <span className="flex items-center gap-1.5">
            <kbd className="inline-flex size-5 items-center justify-center rounded border bg-background/70">
              <ArrowUp className="size-3" />
            </kbd>
            <kbd className="inline-flex size-5 items-center justify-center rounded border bg-background/70">
              <ArrowDown className="size-3" />
            </kbd>
            <span>Select</span>
          </span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
