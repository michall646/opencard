import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import {
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  Braces,
  CheckSquare,
  ChevronDown,
  ChevronsUpDown,
  ChevronUp,
  Code2,
  CornerDownRight,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Indent,
  Layers,
  Link2,
  List,
  ListOrdered,
  Minus,
  MoreHorizontal,
  Outdent,
  Plus,
  Quote,
  Sigma,
  Sparkles,
  SquareSigma,
  Table2,
  type LucideIcon,
} from 'lucide-react'
import { FloatingPortal } from '@/components/FloatingPortal'
import {
  findDeepestRemBlockAtPos,
  indentSelectedBlocks,
  moveSelectedBlocks,
  outdentSelectedBlocks,
} from '@/components/editor/outlinerCommands'
import { useFloatingPosition } from '@/lib/useFloatingPosition'
import type { InsertToolbarMode } from '@/lib/settingsStore'
import { cn } from '@/lib/utils'

const TOOLBAR_COLLAPSED_KEY = 'opencard-bottom-toolbar-collapsed'

type ToolbarMenuKind = 'cards' | 'blocks'

interface BottomInsertToolbarProps {
  editor: Editor
  mode?: InsertToolbarMode
  onExecuteCommand: (commandId: string) => void
  onOpenBlockActions?: () => void
  aiConfigured?: boolean
  hasAiCardGenerator?: boolean
  portalTarget?: HTMLElement | null
}

interface CardMenuItem {
  id: string
  label: string
  description: string
  syntax: string
  operator?: string
  icon: LucideIcon
}

interface BlockMenuItem {
  id: string
  label: string
  syntax: string
  activeMatch?: string
  icon: LucideIcon
}

const CARD_MENU_ITEMS: ReadonlyArray<CardMenuItem> = [
  {
    id: 'card-forward',
    label: 'Forward Card',
    description: 'Front → Back recall',
    syntax: '::',
    operator: '::',
    icon: ArrowRight,
  },
  {
    id: 'card-reverse',
    label: 'Reverse Card',
    description: 'Back → Front recall',
    syntax: '<<',
    operator: '<<',
    icon: ArrowLeft,
  },
  {
    id: 'card-bidi',
    label: 'Both Ways',
    description: 'Bidirectional recall',
    syntax: '<>',
    operator: '<>',
    icon: ArrowLeftRight,
  },
  {
    id: 'card-multi',
    label: 'Multiline Card',
    description: 'Nested child answers',
    syntax: ':::',
    operator: ':::',
    icon: CornerDownRight,
  },
  {
    id: 'card-list',
    label: 'Unordered List',
    description: 'Set of child bullets',
    syntax: '::*',
    operator: '::*',
    icon: List,
  },
  {
    id: 'card-ordered-list',
    label: 'Ordered List',
    description: 'Step-by-step sequence',
    syntax: '::1',
    operator: '::1',
    icon: ListOrdered,
  },
  {
    id: 'cloze',
    label: 'Cloze Deletion',
    description: 'Fill-in-the-blank',
    syntax: '{{c}}',
    icon: Braces,
  },
]

const BLOCK_MEDIA_ITEMS: ReadonlyArray<BlockMenuItem> = [
  { id: 'image', label: 'Image', syntax: 'Img', icon: ImagePlus },
  { id: 'table', label: 'Table (FSRS)', syntax: 'Grid', icon: Table2 },
  { id: 'math-inline', label: 'Inline Math', syntax: '$…$', icon: Sigma },
  { id: 'math', label: 'Math Block', syntax: '$$', icon: SquareSigma },
  { id: 'link', label: 'Wiki-Link', syntax: '[[', icon: Link2 },
  { id: 'embed', label: 'Embed Note', syntax: 'Ref', icon: Layers },
]

const BLOCK_STRUCTURE_ITEMS: ReadonlyArray<BlockMenuItem> = [
  {
    id: 'h1',
    label: 'Heading 1',
    syntax: '#',
    activeMatch: 'h1',
    icon: Heading1,
  },
  {
    id: 'h2',
    label: 'Heading 2',
    syntax: '##',
    activeMatch: 'h2',
    icon: Heading2,
  },
  {
    id: 'h3',
    label: 'Heading 3',
    syntax: '###',
    activeMatch: 'h3',
    icon: Heading3,
  },
  {
    id: 'todo',
    label: 'To-do',
    syntax: '[ ]',
    activeMatch: 'bulletTodo',
    icon: CheckSquare,
  },
  {
    id: 'quote',
    label: 'Blockquote',
    syntax: '>',
    activeMatch: 'blockquote',
    icon: Quote,
  },
  {
    id: 'code',
    label: 'Code Block',
    syntax: '```',
    activeMatch: 'codeBlock',
    icon: Code2,
  },
  {
    id: 'divider',
    label: 'Divider',
    syntax: '---',
    activeMatch: 'horizontalRule',
    icon: Minus,
  },
]

function readStoredCollapsed(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      window.localStorage.getItem(TOOLBAR_COLLAPSED_KEY) === '1'
    )
  } catch {
    return false
  }
}

function writeStoredCollapsed(next: boolean): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(TOOLBAR_COLLAPSED_KEY, next ? '1' : '0')
    }
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

interface EditorToolbarSnapshot {
  isFocused: boolean
  isClozeActive: boolean
  activeCardOperator: string | null
  activeBlockType: string | null
}

function readEditorSnapshot(editor: Editor): EditorToolbarSnapshot {
  const { state } = editor
  const info = findDeepestRemBlockAtPos(state.doc, state.selection.from)
  const body = info?.remNode.firstChild ?? null

  let activeCardOperator: string | null = null
  if (body) {
    body.descendants((child) => {
      if (child.type.name === 'cardDelimiter') {
        activeCardOperator = String(child.attrs.operator ?? '::')
        return false
      }
    })
  }

  let activeBlockType: string | null = null
  if (body) {
    if (body.type.name === 'heading') {
      activeBlockType = `h${String(body.attrs.level ?? 1)}`
    } else {
      activeBlockType = body.type.name
    }
  }

  return {
    isFocused: editor.isFocused,
    isClozeActive: editor.isActive('cloze'),
    activeCardOperator,
    activeBlockType,
  }
}

function DesktopTooltipButton({
  label,
  shortcut,
  menuOpen,
  active = false,
  onClick,
  dataAttr,
  dataToggle,
  children,
}: {
  label: string
  shortcut?: string
  menuOpen: boolean
  active?: boolean
  onClick: () => void
  dataAttr?: string
  dataToggle?: string
  children: ReactNode
}) {
  return (
    <div
      className="relative bottom-toolbar-tooltip-host"
      data-menu-open={menuOpen ? 'true' : 'false'}
    >
      <button
        type="button"
        aria-label={label}
        data-toolbar-action={dataAttr}
        data-toolbar-toggle={dataToggle}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
        className={cn(
          'bottom-toolbar-btn flex h-8 items-center justify-center gap-1 rounded-xl px-2 text-xs font-medium cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          active
            ? 'bg-primary/12 text-primary'
            : 'text-muted-foreground hover:bg-accent hover:text-foreground',
        )}
      >
        {children}
      </button>
      <div
        role="tooltip"
        className="bottom-toolbar-tooltip absolute bottom-full left-1/2 mb-2 whitespace-nowrap rounded-lg border border-border/80 bg-popover/85 backdrop-blur-lg px-2 py-1 text-[11px] font-medium text-popover-foreground shadow-md z-50 flex items-center gap-1.5"
      >
        <span>{label}</span>
        {shortcut && (
          <kbd className="rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground">
            {shortcut}
          </kbd>
        )}
      </div>
    </div>
  )
}

export function BottomInsertToolbar({
  editor,
  mode = 'focused',
  onExecuteCommand,
  onOpenBlockActions,
  aiConfigured = false,
  hasAiCardGenerator = false,
  portalTarget,
}: BottomInsertToolbarProps) {
  const [collapsed, setCollapsed] = useState<boolean>(readStoredCollapsed)
  const [openMenu, setOpenMenu] = useState<ToolbarMenuKind | null>(null)
  const [keyboardOffset, setKeyboardOffset] = useState(0)
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false)
  const [debouncedFocused, setDebouncedFocused] = useState<boolean>(
    () => editor.isFocused,
  )
  const [snapshot, setSnapshot] = useState<EditorToolbarSnapshot>(() =>
    readEditorSnapshot(editor),
  )

  const toolbarRootRef = useRef<HTMLDivElement>(null)
  const activeTriggerRef = useRef<HTMLButtonElement | null>(null)
  const blurTimerRef = useRef<number | null>(null)
  const baselineViewportRef = useRef<{ width: number; height: number } | null>(
    null,
  )

  const isPopoverOpen = mode !== 'off' && openMenu !== null && !collapsed

  const { floatingRef: popoverRef, style: popoverStyle } = useFloatingPosition({
    open: isPopoverOpen,
    anchorRef: activeTriggerRef,
    preferredPlacement: 'top',
    align: 'center',
    offset: 10,
    margin: 8,
    maxHeightCap: 390,
    fallbackWidth: openMenu === 'cards' ? 280 : 352,
    fallbackHeight: openMenu === 'cards' ? 320 : 340,
  })

  // Keep active card/block indicators and debounced focus synchronized with editor state
  useEffect(() => {
    const sync = () => {
      setSnapshot(readEditorSnapshot(editor))
    }
    const handleFocus = () => {
      if (blurTimerRef.current !== null) {
        window.clearTimeout(blurTimerRef.current)
        blurTimerRef.current = null
      }
      setDebouncedFocused(true)
      sync()
    }
    const handleBlur = () => {
      if (blurTimerRef.current !== null) {
        window.clearTimeout(blurTimerRef.current)
      }
      blurTimerRef.current = window.setTimeout(() => {
        blurTimerRef.current = null
        setDebouncedFocused(editor.isFocused)
      }, 80)
      sync()
    }

    sync()
    editor.on('focus', handleFocus)
    editor.on('blur', handleBlur)
    editor.on('selectionUpdate', sync)
    editor.on('transaction', sync)
    return () => {
      if (blurTimerRef.current !== null) {
        window.clearTimeout(blurTimerRef.current)
        blurTimerRef.current = null
      }
      editor.off('focus', handleFocus)
      editor.off('blur', handleBlur)
      editor.off('selectionUpdate', sync)
      editor.off('transaction', sync)
    }
  }, [editor])

  // Lift mobile docked bar above soft keyboard via visualViewport when open
  // and detect resizes-content keyboard visibility so safe-area insets drop cleanly
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return
    const vv = window.visualViewport
    let rafId: number | null = null

    const updateOffset = () => {
      if (window.innerWidth >= 768) {
        setKeyboardOffset(0)
        setIsKeyboardOpen(false)
        return
      }
      const portalRect = portalTarget?.getBoundingClientRect()
      const anchorBottom =
        portalRect && portalRect.bottom > 0
          ? portalRect.bottom
          : document.documentElement.clientHeight || window.innerHeight
      const visibleBottom = vv.offsetTop + vv.height
      const rawOffset = Math.max(0, anchorBottom - visibleBottom)
      const nextOffset = rawOffset > 2 ? Math.ceil(rawOffset) : 0
      setKeyboardOffset(nextOffset)

      const maxObserved = Math.max(window.innerHeight || 0, vv.height || 0)
      const baseline = baselineViewportRef.current
      if (!baseline || Math.abs(window.innerWidth - baseline.width) > 50) {
        baselineViewportRef.current = {
          width: window.innerWidth,
          height: maxObserved,
        }
      } else if (maxObserved > baseline.height) {
        baseline.height = maxObserved
      }
      const currentBaselineHeight =
        baselineViewportRef.current?.height ?? maxObserved

      const currentHeight = Math.min(
        window.innerHeight || visibleBottom,
        vv.height || window.innerHeight,
      )
      const layoutShrink = Math.max(0, currentBaselineHeight - currentHeight)
      const activeEl =
        typeof document !== 'undefined'
          ? (document.activeElement as HTMLElement | null)
          : null
      const isEditableFocused =
        editor.isFocused ||
        Boolean(
          activeEl &&
            (activeEl.tagName === 'INPUT' ||
              activeEl.tagName === 'TEXTAREA' ||
              activeEl.isContentEditable),
        )
      const screenHeight =
        typeof window.screen !== 'undefined' ? window.screen.height : 0
      const screenRatioOpen =
        screenHeight > 0 &&
        currentHeight > 0 &&
        isEditableFocused &&
        screenHeight - currentHeight >= Math.max(220, screenHeight * 0.28)

      setIsKeyboardOpen(
        nextOffset > 0 ||
          (isEditableFocused && (layoutShrink >= 120 || screenRatioOpen)),
      )
    }

    const scheduleUpdate = () => {
      updateOffset()
      if (typeof window.requestAnimationFrame === 'function') {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId)
        }
        rafId = window.requestAnimationFrame(() => {
          rafId = null
          updateOffset()
        })
      }
    }

    scheduleUpdate()
    vv.addEventListener('resize', scheduleUpdate)
    vv.addEventListener('scroll', scheduleUpdate)
    window.addEventListener('resize', scheduleUpdate)
    window.addEventListener('scroll', scheduleUpdate)
    window.addEventListener('orientationchange', scheduleUpdate)
    window.addEventListener('focusin', scheduleUpdate)
    window.addEventListener('focusout', scheduleUpdate)
    editor.on('focus', scheduleUpdate)
    editor.on('blur', scheduleUpdate)

    let resizeObserver: ResizeObserver | null = null
    const resizeTarget =
      portalTarget?.parentElement ??
      (typeof document !== 'undefined' ? document.documentElement : null)
    if (resizeTarget && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleUpdate)
      resizeObserver.observe(resizeTarget)
    }

    return () => {
      if (rafId !== null && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId)
      }
      vv.removeEventListener('resize', scheduleUpdate)
      vv.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
      window.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('orientationchange', scheduleUpdate)
      window.removeEventListener('focusin', scheduleUpdate)
      window.removeEventListener('focusout', scheduleUpdate)
      editor.off('focus', scheduleUpdate)
      editor.off('blur', scheduleUpdate)
      resizeObserver?.disconnect()
    }
  }, [portalTarget, editor])

  // Close open popover on outside click or Escape
  useEffect(() => {
    if (!isPopoverOpen) return
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (
        !toolbarRootRef.current?.contains(target) &&
        !popoverRef.current?.contains(target)
      ) {
        setOpenMenu(null)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpenMenu(null)
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [isPopoverOpen, popoverRef])

  function setCollapsedState(next: boolean) {
    setCollapsed(next)
    writeStoredCollapsed(next)
    if (next) setOpenMenu(null)
  }

  function handleToggleMenu(
    menu: ToolbarMenuKind,
    e: ReactMouseEvent<HTMLButtonElement>,
  ) {
    activeTriggerRef.current = e.currentTarget
    setOpenMenu((cur) => (cur === menu ? null : menu))
  }

  function handleRunCommand(commandId: string) {
    setOpenMenu(null)
    onExecuteCommand(commandId)
  }

  function handleToggleCollapseBlock() {
    const info = findDeepestRemBlockAtPos(
      editor.state.doc,
      editor.state.selection.from,
    )
    if (!info) return
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(info.remPos, undefined, {
        ...info.remNode.attrs,
        collapsed: !info.remNode.attrs.collapsed,
      }),
    )
    editor.commands.focus()
  }

  if (mode === 'off') {
    return null
  }

  const isVisible = mode === 'always' || debouncedFocused || isPopoverOpen
  const shellOpen = isVisible && !collapsed
  const restoreOpen = isVisible && collapsed

  const hasActiveCard = snapshot.activeCardOperator !== null
  const isFwdActive =
    snapshot.activeCardOperator === '::' || snapshot.activeCardOperator === '>>'
  const isBidiActive = snapshot.activeCardOperator === '<>'

  const mobileLiftStyle =
    keyboardOffset > 0 ? { bottom: `${keyboardOffset}px` } : undefined

  const toolbarContent = (
    <div
      ref={toolbarRootRef}
      data-bottom-insert-toolbar=""
      data-mode={mode}
      data-visible={isVisible ? 'true' : 'false'}
      data-collapsed={collapsed ? 'true' : 'false'}
      data-editor-focused={snapshot.isFocused ? 'true' : 'false'}
      data-keyboard-open={isKeyboardOpen ? 'true' : 'false'}
      style={mobileLiftStyle}
      onMouseDown={(e) => e.preventDefault()}
      className={cn(
        'bottom-toolbar-mount relative w-full flex flex-col items-center',
        !portalTarget &&
          'fixed bottom-0 inset-x-0 z-30 pointer-events-none md:bottom-3.5',
      )}
    >
      {/* Expanded bar (Desktop floating pill + Mobile docked bar) */}
      <div
        data-state={shellOpen ? 'open' : 'closed'}
        aria-hidden={!shellOpen}
        className={cn(
          'bottom-toolbar-shell w-full flex justify-center',
          shellOpen ? 'pointer-events-auto' : 'pointer-events-none',
        )}
      >
        {/* Desktop Floating Pill */}
        <div
          role="toolbar"
          aria-label="Insert flashcards and blocks"
          className={cn(
            'hidden md:flex items-center gap-0.5 rounded-2xl border bg-popover/72 dark:bg-popover/65 backdrop-blur-xl backdrop-saturate-150 px-2 py-1.5 text-popover-foreground shadow-[0_10px_30px_-10px_rgb(0_0_0/0.22),0_2px_8px_-2px_rgb(0_0_0/0.08)] max-w-[calc(100%-1.5rem)] transition-colors',
            snapshot.isFocused ? 'border-border' : 'border-border/75',
          )}
        >
          {/* Flashcard quick actions */}
          <DesktopTooltipButton
            label="Forward Card"
            shortcut="::"
            menuOpen={isPopoverOpen}
            active={isFwdActive}
            dataAttr="card-forward"
            onClick={() => handleRunCommand('card-forward')}
          >
            <ArrowRight className="size-3.5" />
            <span className="font-mono text-[11px] font-semibold leading-none">
              ::
            </span>
          </DesktopTooltipButton>

          <DesktopTooltipButton
            label="Bidirectional Card"
            shortcut="<>"
            menuOpen={isPopoverOpen}
            active={isBidiActive}
            dataAttr="card-bidi"
            onClick={() => handleRunCommand('card-bidi')}
          >
            <ArrowLeftRight className="size-3.5" />
          </DesktopTooltipButton>

          <DesktopTooltipButton
            label="Cloze Deletion"
            shortcut="{{c}}"
            menuOpen={isPopoverOpen}
            active={snapshot.isClozeActive}
            dataAttr="cloze"
            onClick={() => handleRunCommand('cloze')}
          >
            <span className="font-mono text-[11px] font-semibold leading-none">
              {'{{c}}'}
            </span>
          </DesktopTooltipButton>

          <button
            type="button"
            data-toolbar-menu="cards"
            aria-label="All flashcard types"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'cards'}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => handleToggleMenu('cards', e)}
            className={cn(
              'bottom-toolbar-btn flex h-8 items-center gap-1 rounded-xl px-2 text-xs font-medium cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              openMenu === 'cards' || hasActiveCard
                ? 'bg-primary/12 text-primary'
                : 'text-foreground/85 hover:bg-accent hover:text-foreground',
            )}
          >
            <span className="hidden lg:inline">Cards</span>
            <ChevronUp
              className={cn(
                'size-3.5 transition-transform duration-150',
                openMenu === 'cards' && 'rotate-180',
              )}
            />
          </button>

          <div className="mx-1 h-5 w-px bg-border/80 shrink-0" aria-hidden="true" />

          {/* Rich blocks & links quick actions */}
          <DesktopTooltipButton
            label="Insert Image"
            menuOpen={isPopoverOpen}
            dataAttr="image"
            onClick={() => handleRunCommand('image')}
          >
            <ImagePlus className="size-3.5" />
          </DesktopTooltipButton>

          <DesktopTooltipButton
            label="Table (FSRS)"
            menuOpen={isPopoverOpen}
            dataAttr="table"
            onClick={() => handleRunCommand('table')}
          >
            <Table2 className="size-3.5" />
          </DesktopTooltipButton>

          <DesktopTooltipButton
            label="Inline Math"
            shortcut="$"
            menuOpen={isPopoverOpen}
            dataAttr="math-inline"
            onClick={() => handleRunCommand('math-inline')}
          >
            <Sigma className="size-3.5" />
          </DesktopTooltipButton>

          <DesktopTooltipButton
            label="Wiki-Link"
            shortcut="[["
            menuOpen={isPopoverOpen}
            dataAttr="link"
            onClick={() => handleRunCommand('link')}
          >
            <Link2 className="size-3.5" />
          </DesktopTooltipButton>

          <button
            type="button"
            data-toolbar-menu="blocks"
            aria-label="Insert block"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'blocks'}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => handleToggleMenu('blocks', e)}
            className={cn(
              'bottom-toolbar-btn flex h-8 items-center gap-1 rounded-xl px-2 text-xs font-medium cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              openMenu === 'blocks'
                ? 'bg-primary/12 text-primary'
                : 'text-foreground/85 hover:bg-accent hover:text-foreground',
            )}
          >
            <Plus className="size-3.5" />
            <span className="hidden lg:inline">Blocks</span>
            <ChevronUp
              className={cn(
                'size-3.5 transition-transform duration-150',
                openMenu === 'blocks' && 'rotate-180',
              )}
            />
          </button>

          <div className="mx-1 h-5 w-px bg-border/80 shrink-0" aria-hidden="true" />

          <DesktopTooltipButton
            label="Hide insert toolbar"
            menuOpen={isPopoverOpen}
            dataToggle="collapse"
            onClick={() => setCollapsedState(true)}
          >
            <ChevronDown className="size-3.5" />
          </DesktopTooltipButton>
        </div>

        {/* Mobile Docked Bottom Bar */}
        <div
          role="toolbar"
          aria-label="Mobile insert and outliner toolbar"
          className="bottom-toolbar-mobile-bar flex md:hidden w-full items-center gap-1 border-t border-border/80 bg-background/75 dark:bg-background/68 backdrop-blur-xl backdrop-saturate-150 px-2 pt-1.5 shadow-[0_-6px_24px_-8px_rgb(0_0_0/0.16)]"
        >
          <div className="bottom-toolbar-scroll no-scrollbar flex-1 min-w-0 flex items-center gap-1 overflow-x-auto pr-2 [mask-image:linear-gradient(to_right,black_calc(100%-16px),transparent)]">
            <button
              type="button"
              data-toolbar-menu="cards"
              aria-label="Insert flashcard"
              aria-haspopup="menu"
              aria-expanded={openMenu === 'cards'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => handleToggleMenu('cards', e)}
              className={cn(
                'bottom-toolbar-btn shrink-0 flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium cursor-pointer select-none',
                openMenu === 'cards' || hasActiveCard
                  ? 'border-primary/35 bg-primary/12 text-primary'
                  : 'border-border/70 bg-card/70 text-foreground hover:bg-accent',
              )}
            >
              <ArrowRight className="size-3.5" />
              <span>Cards</span>
              <ChevronUp
                className={cn(
                  'size-3 transition-transform duration-150',
                  openMenu === 'cards' && 'rotate-180',
                )}
              />
            </button>

            <button
              type="button"
              data-toolbar-menu="blocks"
              aria-label="Insert block"
              aria-haspopup="menu"
              aria-expanded={openMenu === 'blocks'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => handleToggleMenu('blocks', e)}
              className={cn(
                'bottom-toolbar-btn shrink-0 flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium cursor-pointer select-none',
                openMenu === 'blocks'
                  ? 'border-primary/35 bg-primary/12 text-primary'
                  : 'border-border/70 bg-card/70 text-foreground hover:bg-accent',
              )}
            >
              <Plus className="size-3.5" />
              <span>Insert</span>
              <ChevronUp
                className={cn(
                  'size-3 transition-transform duration-150',
                  openMenu === 'blocks' && 'rotate-180',
                )}
              />
            </button>

            <button
              type="button"
              aria-label="Insert flashcard delimiter"
              title="Insert :: flashcard delimiter"
              data-toolbar-action="mobile-card-forward"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleRunCommand('card-forward')}
              className={cn(
                'bottom-toolbar-btn shrink-0 flex h-8 w-8 items-center justify-center rounded-lg font-mono text-xs font-semibold cursor-pointer',
                isFwdActive
                  ? 'bg-primary/12 text-primary'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              ::
            </button>

            <button
              type="button"
              aria-label="Toggle cloze"
              title="Wrap Cloze"
              data-toolbar-action="mobile-cloze"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleRunCommand('cloze')}
              className={cn(
                'bottom-toolbar-btn shrink-0 flex h-8 w-8 items-center justify-center rounded-lg cursor-pointer',
                snapshot.isClozeActive
                  ? 'bg-primary/12 text-primary'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              <Braces className="size-4" />
            </button>

            <div className="mx-0.5 h-4 w-px bg-border/80 shrink-0" aria-hidden="true" />

            <button
              type="button"
              aria-label="Outdent block"
              title="Outdent (Shift+Tab)"
              data-toolbar-action="outdent"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => outdentSelectedBlocks(editor)}
              className="bottom-toolbar-btn shrink-0 flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <Outdent className="size-4" />
            </button>

            <button
              type="button"
              aria-label="Indent block"
              title="Indent (Tab)"
              data-toolbar-action="indent"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => indentSelectedBlocks(editor)}
              className="bottom-toolbar-btn shrink-0 flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <Indent className="size-4" />
            </button>

            <button
              type="button"
              aria-label="Move block up"
              title="Move up (Alt+Up)"
              data-toolbar-action="move-up"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => moveSelectedBlocks(editor, -1)}
              className="bottom-toolbar-btn shrink-0 flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <ArrowUp className="size-4" />
            </button>

            <button
              type="button"
              aria-label="Move block down"
              title="Move down (Alt+Down)"
              data-toolbar-action="move-down"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => moveSelectedBlocks(editor, 1)}
              className="bottom-toolbar-btn shrink-0 flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <ArrowDown className="size-4" />
            </button>

            <button
              type="button"
              aria-label="Toggle collapse"
              title="Toggle collapse"
              data-toolbar-action="toggle-collapse"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleToggleCollapseBlock}
              className="bottom-toolbar-btn shrink-0 flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <ChevronsUpDown className="size-4" />
            </button>

          </div>

          <div className="shrink-0 flex items-center gap-0.5 pl-1 border-l border-border/70">
            {onOpenBlockActions && (
              <button
                type="button"
                aria-label="Block actions"
                title="Block actions"
                data-toolbar-action="block-actions"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setOpenMenu(null)
                  onOpenBlockActions()
                }}
                className="bottom-toolbar-btn flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
              >
                <MoreHorizontal className="size-4" />
              </button>
            )}
            <button
              type="button"
              aria-label="Hide insert toolbar"
              data-toolbar-toggle="collapse"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setCollapsedState(true)}
              className="bottom-toolbar-btn flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <ChevronDown className="size-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Collapsed Restore Pill */}
      <div
        data-state={restoreOpen ? 'open' : 'closed'}
        aria-hidden={!restoreOpen}
        className={cn(
          'bottom-toolbar-restore absolute bottom-0 right-0 flex justify-end px-3 md:px-5 md:pb-0',
          restoreOpen ? 'pointer-events-auto' : 'pointer-events-none',
        )}
      >
        <button
          type="button"
          tabIndex={restoreOpen ? 0 : -1}
          data-toolbar-toggle="expand"
          aria-label="Show insert toolbar"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setCollapsedState(false)}
          className="bottom-toolbar-btn inline-flex h-9 items-center gap-1.5 rounded-full border border-border/85 bg-popover/72 dark:bg-popover/68 backdrop-blur-xl backdrop-saturate-150 px-3 text-xs font-medium text-popover-foreground shadow-lg hover:bg-accent cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="size-3.5 text-primary" />
          <span>Insert</span>
          <ChevronUp className="size-3.5 text-muted-foreground" />
        </button>
      </div>

      {/* Upward Sub-Menu Popover */}
      {isPopoverOpen && (
        <FloatingPortal>
          <div
            key={openMenu}
            ref={popoverRef}
            style={popoverStyle}
            role="menu"
            aria-label={
              openMenu === 'cards' ? 'Flashcard types' : 'Document blocks'
            }
            data-toolbar-popover={openMenu}
            onMouseDown={(e) => e.preventDefault()}
            className={cn(
              'bottom-toolbar-popover z-50 max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-2xl border border-border/85 bg-popover/80 dark:bg-popover/74 backdrop-blur-xl backdrop-saturate-150 p-1.5 text-popover-foreground shadow-[0_16px_40px_-12px_rgb(0_0_0/0.28)]',
              openMenu === 'cards'
                ? 'w-[min(17.5rem,calc(100vw-1rem))]'
                : 'w-[min(22rem,calc(100vw-1rem))]',
            )}
          >
            {openMenu === 'cards' ? (
              <div className="space-y-0.5">
                <div className="px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">
                  Insert Flashcard
                </div>
                {CARD_MENU_ITEMS.map((item) => {
                  const Icon = item.icon
                  const isActive =
                    item.id === 'cloze'
                      ? snapshot.isClozeActive
                      : Boolean(
                          item.operator &&
                            snapshot.activeCardOperator === item.operator,
                        )
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      data-toolbar-item={item.id}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleRunCommand(item.id)}
                      className={cn(
                        'bottom-toolbar-btn flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 sm:py-1.5 text-left transition-colors cursor-pointer',
                        isActive
                          ? 'bg-primary/10 text-foreground'
                          : 'hover:bg-accent/80 text-foreground',
                      )}
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        <span
                          className={cn(
                            'flex size-7 shrink-0 items-center justify-center rounded-lg border',
                            isActive
                              ? 'border-primary/35 bg-primary/15 text-primary'
                              : 'border-border/70 bg-muted/50 text-muted-foreground',
                          )}
                        >
                          <Icon className="size-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">
                            {item.label}
                          </div>
                          <div className="text-[11px] text-muted-foreground truncate">
                            {item.description}
                          </div>
                        </div>
                      </div>
                      <kbd className="shrink-0 rounded-md border border-border/70 bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
                        {item.syntax}
                      </kbd>
                    </button>
                  )
                })}

                {aiConfigured && hasAiCardGenerator && (
                  <>
                    <div className="my-1 border-t border-border/70" />
                    <button
                      type="button"
                      role="menuitem"
                      data-toolbar-item="ai-cards"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleRunCommand('ai-cards')}
                      className="bottom-toolbar-btn flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 sm:py-1.5 text-left hover:bg-accent/80 cursor-pointer"
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-primary/25 bg-primary/10 text-primary">
                          <Sparkles className="size-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">
                            Generate with AI
                          </div>
                          <div className="text-[11px] text-muted-foreground truncate">
                            Draft cards from this bullet
                          </div>
                        </div>
                      </div>
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-2 p-0.5">
                <div>
                  <div className="px-2 pb-1 text-[11px] font-semibold text-muted-foreground">
                    Media, Math &amp; Links
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {BLOCK_MEDIA_ITEMS.map((item) => {
                      const Icon = item.icon
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="menuitem"
                          data-toolbar-item={item.id}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleRunCommand(item.id)}
                          className="bottom-toolbar-btn flex items-center justify-between gap-2 rounded-xl px-2 py-2 sm:py-1.5 text-left text-xs hover:bg-accent/80 cursor-pointer"
                        >
                          <span className="min-w-0 flex items-center gap-2">
                            <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                            <span className="font-medium truncate">
                              {item.label}
                            </span>
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                            {item.syntax}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="border-t border-border/70 pt-1.5">
                  <div className="px-2 pb-1 text-[11px] font-semibold text-muted-foreground">
                    Text &amp; Structure
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {BLOCK_STRUCTURE_ITEMS.map((item) => {
                      const Icon = item.icon
                      const isActive =
                        item.activeMatch !== undefined &&
                        snapshot.activeBlockType === item.activeMatch
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="menuitem"
                          data-toolbar-item={item.id}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleRunCommand(item.id)}
                          className={cn(
                            'bottom-toolbar-btn flex items-center justify-between gap-2 rounded-xl px-2 py-2 sm:py-1.5 text-left text-xs cursor-pointer',
                            isActive
                              ? 'bg-primary/10 text-primary'
                              : 'hover:bg-accent/80 text-foreground',
                          )}
                        >
                          <span className="min-w-0 flex items-center gap-2">
                            <Icon
                              className={cn(
                                'size-3.5 shrink-0',
                                isActive
                                  ? 'text-primary'
                                  : 'text-muted-foreground',
                              )}
                            />
                            <span className="font-medium truncate">
                              {item.label}
                            </span>
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                            {item.syntax}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </FloatingPortal>
      )}
    </div>
  )

  if (portalTarget) {
    return createPortal(toolbarContent, portalTarget)
  }

  return toolbarContent
}
