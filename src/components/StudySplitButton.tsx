import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import {
  BookOpen,
  ChevronDown,
  Layers,
  ListOrdered,
  Play,
  Shuffle,
} from 'lucide-react'
import type { ReviewOrder } from '@/lib/settingsStore'
import {
  computeFloatingPosition,
  getVisualViewportRect,
  rectFromDOMRect,
} from '@/lib/floatingPosition'
import { cn } from '@/lib/utils'

interface StudySplitButtonProps {
  dueCount: number
  totalCards: number
  onStudy: (cram: boolean, order?: ReviewOrder) => void
  label?: string
  practiceLabel?: string
  practiceCountLabel?: string
  size?: 'xs' | 'sm' | 'lg'
  showCounts?: boolean
  icon?: 'book' | 'play'
  title?: string
  className?: string
}

const VIEWPORT_MARGIN = 8
const ANCHOR_GAP = 4

export function StudySplitButton({
  dueCount,
  totalCards,
  onStudy,
  label = 'Study',
  practiceLabel = 'Practice',
  practiceCountLabel,
  size = 'sm',
  showCounts = false,
  icon = 'book',
  title,
  className,
}: StudySplitButtonProps) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{
    top: number
    left: number
    maxWidth: number
    maxHeight: number
    ready: boolean
  }>({
    top: 0,
    left: 0,
    maxWidth: 0,
    maxHeight: 0,
    ready: false,
  })

  const hasDue = dueCount > 0
  const isPracticeOnly = !hasDue && totalCards > 0

  const updatePosition = useCallback(() => {
    if (!open || !wrapRef.current || !menuRef.current) return
    const rect = wrapRef.current.getBoundingClientRect()
    const menuRect = menuRef.current.getBoundingClientRect()
    const next = computeFloatingPosition({
      anchor: rectFromDOMRect(rect),
      floating: {
        width: menuRect.width || 240,
        height: menuRect.height || 180,
      },
      viewport: getVisualViewportRect(),
      preferredPlacement: 'bottom',
      align: 'end',
      offset: ANCHOR_GAP,
      margin: VIEWPORT_MARGIN,
    })

    setPos({
      top: next.top,
      left: next.left,
      maxWidth: next.maxWidth,
      maxHeight: next.maxHeight,
      ready: true,
    })
  }, [open])

  useLayoutEffect(() => {
    if (!open) return
    updatePosition()
    const raf = window.requestAnimationFrame(updatePosition)
    const vv = window.visualViewport
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    vv?.addEventListener('resize', updatePosition)
    vv?.addEventListener('scroll', updatePosition)
    return () => {
      window.cancelAnimationFrame(raf)
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
      vv?.removeEventListener('resize', updatePosition)
      vv?.removeEventListener('scroll', updatePosition)
    }
  }, [open, updatePosition])

  useEffect(() => {
    if (!open) return
    function handlePointerDown(e: MouseEvent | PointerEvent) {
      const target = e.target as Node | null
      if (!target) return
      if (menuRef.current?.contains(target)) return
      if (wrapRef.current?.contains(target)) return
      setOpen(false)
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const LeadIcon = icon === 'play' ? Play : BookOpen
  const leadIconClass = cn(
    size === 'lg' ? 'size-4' : size === 'xs' ? 'size-3' : 'size-3.5',
    icon === 'play' && hasDue && 'fill-current',
  )

  const containerStyle = hasDue
    ? 'bg-primary text-primary-foreground shadow-xs'
    : 'border border-input bg-background text-foreground shadow-xs'

  const itemHoverStyle = hasDue
    ? 'hover:bg-primary/90 active:bg-primary/85'
    : 'hover:bg-accent hover:text-accent-foreground'

  const dividerStyle = hasDue
    ? 'border-l border-primary-foreground/20'
    : 'border-l border-border'

  const mainHeight =
    size === 'lg' ? 'h-10' : size === 'xs' ? 'h-8 sm:h-7' : 'h-8'
  const mainPad =
    size === 'lg'
      ? 'px-4 sm:px-5 text-sm gap-2'
      : size === 'xs'
        ? 'px-2.5 text-xs gap-1'
        : 'px-2.5 sm:px-3 text-xs gap-1.5'
  const arrowPad =
    size === 'lg'
      ? 'px-3 sm:px-2.5'
      : size === 'xs'
        ? 'px-2 sm:px-1.5'
        : 'px-2'

  function pickOption(cram: boolean, order: ReviewOrder) {
    setOpen(false)
    onStudy(cram, order)
  }

  return (
    <div
      ref={wrapRef}
      className={cn(
        'inline-flex items-stretch max-w-full rounded-md overflow-hidden shrink-0 select-none',
        containerStyle,
        className,
      )}
    >
      <button
        type="button"
        data-testid="study-primary-btn"
        title={title}
        onClick={() => onStudy(isPracticeOnly, undefined)}
        className={cn(
          'inline-flex flex-1 min-w-0 items-center justify-center font-medium transition-colors cursor-pointer whitespace-nowrap',
          mainHeight,
          mainPad,
          itemHoverStyle,
        )}
      >
        <LeadIcon className={leadIconClass} />
        <span>{hasDue ? label : practiceLabel}</span>
        {showCounts && hasDue && (
          <span className="rounded bg-primary-foreground/15 px-1.5 py-0.5 text-[11px] font-medium leading-none tabular-nums">
            <span className="sm:hidden">
              {dueCount}/{totalCards}
            </span>
            <span className="hidden sm:inline">
              {dueCount} due · {totalCards}
            </span>
          </span>
        )}
        {showCounts && isPracticeOnly && (
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {practiceCountLabel ?? `0 / ${totalCards}`}
          </span>
        )}
      </button>

      <button
        type="button"
        data-testid="study-options-trigger"
        aria-label="Study options"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Study queue order & practice options"
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'inline-flex items-center justify-center transition-colors cursor-pointer shrink-0',
          mainHeight,
          arrowPad,
          dividerStyle,
          itemHoverStyle,
        )}
      >
        <ChevronDown
          className={cn(
            'size-3.5 transition-transform duration-150',
            open && 'rotate-180',
          )}
        />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            data-testid="study-options-menu"
            style={{
              top: pos.top,
              left: pos.left,
              maxWidth: pos.maxWidth || undefined,
              maxHeight: pos.maxHeight || undefined,
              visibility: pos.ready ? 'visible' : 'hidden',
            }}
            className="fixed z-50 w-60 overflow-y-auto rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-xl"
          >
            {hasDue ? (
              <>
                <button
                  type="button"
                  role="menuitem"
                  data-study-option="due-random"
                  onClick={() => pickOption(false, 'random')}
                  className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent transition-colors cursor-pointer"
                >
                  <Shuffle className="size-3.5 mt-0.5 text-primary shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium text-foreground">
                      Study due · Random
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Shuffled queue
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-study-option="due-document-order"
                  onClick={() => pickOption(false, 'document_order')}
                  className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent transition-colors cursor-pointer"
                >
                  <ListOrdered className="size-3.5 mt-0.5 text-primary shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium text-foreground">
                      Study due · In order
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Follow note outline
                    </div>
                  </div>
                </button>
                {totalCards > dueCount && (
                  <>
                    <div className="my-1 border-t border-border" />
                    <button
                      type="button"
                      role="menuitem"
                      data-study-option="all-random"
                      onClick={() => pickOption(true, 'random')}
                      className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent transition-colors cursor-pointer"
                    >
                      <Layers className="size-3.5 mt-0.5 text-muted-foreground shrink-0" />
                      <div className="min-w-0">
                        <div className="font-medium text-foreground">
                          Practice all · Random
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          All {totalCards} cards
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      data-study-option="all-document-order"
                      onClick={() => pickOption(true, 'document_order')}
                      className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent transition-colors cursor-pointer"
                    >
                      <ListOrdered className="size-3.5 mt-0.5 text-muted-foreground shrink-0" />
                      <div className="min-w-0">
                        <div className="font-medium text-foreground">
                          Practice all · In order
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          All {totalCards} cards in outline order
                        </div>
                      </div>
                    </button>
                  </>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  role="menuitem"
                  data-study-option="all-random"
                  onClick={() => pickOption(true, 'random')}
                  className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent transition-colors cursor-pointer"
                >
                  <Shuffle className="size-3.5 mt-0.5 text-primary shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium text-foreground">
                      Practice all · Random
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      All {totalCards} cards shuffled
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-study-option="all-document-order"
                  onClick={() => pickOption(true, 'document_order')}
                  className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent transition-colors cursor-pointer"
                >
                  <ListOrdered className="size-3.5 mt-0.5 text-primary shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium text-foreground">
                      Practice all · In order
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Follow note outline
                    </div>
                  </div>
                </button>
              </>
            )}
          </div>,
          document.body,
        )}
    </div>
  )
}
