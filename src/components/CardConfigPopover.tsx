import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Ban,
  BookOpen,
  CheckCircle2,
  RotateCcw,
  X,
} from 'lucide-react'
import { CardKnowledgeMeter } from '@/components/CardKnowledgeMeter'
import { FloatingPortal } from '@/components/FloatingPortal'
import { Button } from '@/components/ui/button'
import {
  resetCardsProgress,
  setCardsSuspendedByIds,
  setRemCardsSuspended,
} from '@/db/cardRepository'
import { updateRemContent } from '@/db/remRepository'
import { getCardKnowledge } from '@/lib/cardKnowledge'
import {
  extractCardDelimiter,
  rewriteCardDirection,
  rewriteCardKindAndDirection,
  type ChildCardKind,
} from '@/lib/cardParser'
import { formatCardDueStatus } from '@/lib/docContext'
import { rectFromDOMRect, type RectLike } from '@/lib/floatingPosition'
import { useFloatingPosition } from '@/lib/useFloatingPosition'
import { cn } from '@/lib/utils'
import type { Card, CardDirection, Rem } from '@/types/domain'

interface CardConfigPopoverProps {
  rem: Rem
  cards: Card[]
  leechThreshold?: number
  anchorRect?: DOMRect | RectLike | null
  onClose: () => void
  onStudyThisRem: (remId: string) => void
}

function getCardLabel(card: Card, idx: number): string {
  if (card.cardType === 'cloze') {
    return `Cloze ${card.clozeIndex ?? idx + 1}`
  }
  if (card.cardType === 'image_occlusion') {
    const groupNum = card.clozeIndex ?? card.occlusion?.targetGroupIndex ?? idx + 1
    return `Occlusion Group ${groupNum} (c${groupNum})`
  }
  if (card.cardType === 'list') {
    return card.direction === 'reverse' ? 'List (Reverse)' : 'List'
  }
  if (card.cardType === 'ordered_list') {
    return card.direction === 'reverse' ? 'Ordered (Reverse)' : 'Ordered'
  }
  if (card.cardType === 'multiline') {
    return card.direction === 'reverse' ? 'Multiline (Reverse)' : 'Multiline'
  }
  if (card.cardType === 'table') {
    return card.tableMeta
      ? `Table: ${card.tableMeta.rowHeader} · ${card.tableMeta.columnHeader}`
      : 'Table'
  }
  return card.direction === 'reverse' ? 'Reverse' : 'Forward'
}

export function CardConfigPopover({
  rem,
  cards,
  leechThreshold = 0,
  anchorRect,
  onClose,
  onStudyThisRem,
}: CardConfigPopoverProps) {
  const inlineRef = useRef<HTMLDivElement>(null)
  const [now] = useState(() => Date.now())
  const [confirmReset, setConfirmReset] = useState(false)
  const isFloating = Boolean(anchorRect)
  const { floatingRef, style } = useFloatingPosition({
    open: isFloating,
    anchorRect: anchorRect ? rectFromDOMRect(anchorRect) : null,
    preferredPlacement: 'bottom',
    align: 'start',
    offset: 6,
    margin: 10,
    fallbackWidth: 336,
    fallbackHeight: 340,
  })
  const containerRef = isFloating ? floatingRef : inlineRef
  const delim = extractCardDelimiter(rem.content)
  const isDirectionEditable = delim !== null
  const isChildCard = Boolean(delim?.isMultiline)
  const allSuspended = cards.length > 0 && cards.every((c) => c.suspended)
  const activeCount = cards.filter((c) => !c.suspended).length
  const hasOcclusionCards = cards.some((c) => c.cardType === 'image_occlusion')
  const hasProgress = cards.some((c) => c.reps > 0 || c.lapses > 0)

  useEffect(() => {
    function handlePointerDown(e: PointerEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        onClose()
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose, containerRef])

  async function handleDirectionChange(direction: CardDirection) {
    const nextContent = rewriteCardDirection(rem.content, direction)
    if (nextContent !== rem.content) {
      await updateRemContent(rem.id, nextContent)
    }
  }

  async function handleChildKindChange(nextKind: ChildCardKind) {
    if (!delim) return
    const nextContent = rewriteCardKindAndDirection(
      rem.content,
      nextKind,
      delim.direction,
    )
    if (nextContent !== rem.content) {
      await updateRemContent(rem.id, nextContent)
    }
  }

  async function handleToggleDisabled() {
    await setRemCardsSuspended(rem.id, !allSuspended)
  }

  async function handleToggleSingleCard(card: Card) {
    await setCardsSuspendedByIds([card.id], !card.suspended)
  }

  const directionOptions: Array<{
    value: CardDirection
    label: string
    icon: typeof ArrowRight
  }> = [
    { value: 'forward', label: 'Forward', icon: ArrowRight },
    { value: 'reverse', label: 'Reverse', icon: ArrowLeft },
    { value: 'bidirectional', label: 'Both', icon: ArrowLeftRight },
  ]

  const content = (
    <div
      ref={containerRef}
      role="dialog"
      aria-label="Card settings"
      style={isFloating ? style : undefined}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        'w-[336px] max-w-[calc(100vw-20px)] rounded-xl border bg-popover p-3.5 text-popover-foreground shadow-xl space-y-3.5',
        isFloating
          ? 'z-50 max-h-[calc(100dvh-24px)] overflow-y-auto'
          : 'z-30 mt-1.5',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="text-sm font-semibold tracking-tight">
            Card Settings
          </h3>
          <span className="rounded-md bg-muted/70 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
            {activeCount < cards.length
              ? `${activeCount}/${cards.length} active`
              : `${cards.length} ${hasOcclusionCards ? (cards.length === 1 ? 'group' : 'groups') : cards.length === 1 ? 'card' : 'cards'}`}
          </span>
        </div>
        <button
          type="button"
          aria-label="Close card settings"
          onClick={onClose}
          className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" />
        </button>
      </div>

      {cards.length > 0 && (
        <div className="rounded-lg border divide-y bg-card/40 overflow-hidden max-h-52 overflow-y-auto">
          {cards.map((card, idx) => {
            const knowledge = getCardKnowledge(card, now)
            const dueStatus = formatCardDueStatus(card, now)
            const isUnseen = card.reps === 0 && card.fsrsState === 'new'
            const isLeech =
              leechThreshold > 0 && card.lapses >= leechThreshold
            const showLabel =
              cards.length > 1 ||
              card.cardType === 'image_occlusion' ||
              card.cardType === 'table'
            const showPerCardToggle =
              cards.length > 1 || card.cardType === 'image_occlusion'
            const dueLabel = isUnseen
              ? showLabel
                ? 'Ready'
                : 'Ready to study'
              : dueStatus.label

            return (
              <div
                key={card.id}
                className={cn(
                  'px-3 py-2.5 flex items-center justify-between gap-3',
                  card.suspended && 'opacity-70',
                )}
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {showLabel ? (
                      <span
                        className={cn(
                          'font-medium text-xs text-foreground truncate',
                          card.suspended && 'line-through text-muted-foreground',
                        )}
                      >
                        {getCardLabel(card, idx)}
                      </span>
                    ) : card.suspended ? null : (
                      <span
                        className={cn(
                          'text-xs font-medium tabular-nums',
                          dueStatus.isOverdue
                            ? 'text-destructive'
                            : dueStatus.isDue && !isUnseen
                              ? 'text-foreground'
                              : 'text-foreground/90',
                        )}
                      >
                        {dueLabel}
                      </span>
                    )}
                    {card.suspended && (
                      <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground shrink-0">
                        Suspended
                      </span>
                    )}
                    {isLeech && (
                      <span className="rounded-md bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive shrink-0">
                        Leech
                      </span>
                    )}
                  </div>

                  <div className="text-[11px] text-muted-foreground tabular-nums flex flex-wrap items-center gap-x-1.5">
                    {showLabel && !card.suspended && (
                      <span
                        className={cn(
                          dueStatus.isOverdue
                            ? 'text-destructive font-medium'
                            : dueStatus.isDue && !isUnseen
                              ? 'text-foreground/85 font-medium'
                              : '',
                        )}
                      >
                        {dueLabel}
                      </span>
                    )}
                    {card.reps === 0 ? (
                      (!showLabel || card.suspended) && (
                        <span>Not reviewed yet</span>
                      )
                    ) : (
                      <>
                        {showLabel && !card.suspended && <span>·</span>}
                        <span>
                          {card.reps} {card.reps === 1 ? 'review' : 'reviews'}
                        </span>
                        {card.lapses > 0 && (
                          <span>
                            · {card.lapses}{' '}
                            {card.lapses === 1 ? 'lapse' : 'lapses'}
                          </span>
                        )}
                        {!showLabel && knowledge.stabilityLabel && (
                          <span>· {knowledge.stabilityLabel} stability</span>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <CardKnowledgeMeter
                    knowledge={knowledge}
                    suspended={card.suspended}
                  />
                  {showPerCardToggle && (
                    <div className="border-l border-border/60 pl-1.5">
                      <button
                        type="button"
                        data-card-toggle-suspend={card.id}
                        aria-label={
                          card.suspended
                            ? `Enable ${getCardLabel(card, idx)}`
                            : `Disable ${getCardLabel(card, idx)}`
                        }
                        title={
                          card.suspended ? 'Enable this card' : 'Disable this card'
                        }
                        onClick={() => void handleToggleSingleCard(card)}
                        className={cn(
                          'size-7 rounded-md flex items-center justify-center text-muted-foreground hover:bg-accent cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          card.suspended
                            ? 'hover:text-emerald-500'
                            : 'hover:text-foreground',
                        )}
                      >
                        {card.suspended ? (
                          <CheckCircle2 className="size-3.5 text-emerald-500" />
                        ) : (
                          <Ban className="size-3.5" />
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {isChildCard && delim && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-muted-foreground">
            Answer Format
          </div>
          <div
            role="group"
            aria-label="Answer format"
            className="grid grid-cols-3 gap-0.5 rounded-lg border bg-muted/40 p-0.5"
          >
            {(
              [
                ['multiline', 'Multiline'],
                ['list', 'Unordered'],
                ['ordered_list', 'Ordered'],
              ] as Array<[ChildCardKind, string]>
            ).map(([kindVal, label]) => {
              const active = delim.cardKind === kindVal
              return (
                <button
                  key={kindVal}
                  type="button"
                  aria-pressed={active}
                  onClick={() => void handleChildKindChange(kindVal)}
                  className={cn(
                    'rounded-md px-2 py-1.5 text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    active
                      ? 'bg-background text-foreground shadow-xs ring-1 ring-border/70 font-medium'
                      : 'text-muted-foreground hover:text-foreground hover:bg-background/50',
                  )}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {isDirectionEditable && delim && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-muted-foreground">
            Direction
          </div>
          <div
            role="group"
            aria-label="Card direction"
            className="grid grid-cols-3 gap-0.5 rounded-lg border bg-muted/40 p-0.5"
          >
            {directionOptions.map((opt) => {
              const Icon = opt.icon
              const active = delim.direction === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => void handleDirectionChange(opt.value)}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    active
                      ? 'bg-background text-foreground shadow-xs ring-1 ring-border/70 font-medium'
                      : 'text-muted-foreground hover:text-foreground hover:bg-background/50',
                  )}
                >
                  <Icon className="size-3.5" />
                  <span>{opt.label}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="pt-2.5 border-t flex flex-wrap items-center gap-1.5">
        {confirmReset ? (
          <>
            <span className="text-xs text-muted-foreground flex-1 min-w-[110px]">
              Reset card progress?
            </span>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="h-8 sm:h-7 px-2.5 text-xs"
              onClick={async () => {
                await resetCardsProgress(cards.map((c) => c.id))
                setConfirmReset(false)
              }}
            >
              Confirm
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 sm:h-7 px-2 text-xs"
              onClick={() => setConfirmReset(false)}
            >
              Cancel
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="default"
              size="sm"
              className="flex-1 h-9 sm:h-8 gap-1.5 text-xs"
              disabled={cards.length === 0 || allSuspended}
              onClick={() => {
                onClose()
                onStudyThisRem(rem.id)
              }}
            >
              <BookOpen className="size-3.5" />
              <span>Practice</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className={cn(
                'h-9 sm:h-8 gap-1.5 text-xs px-2.5',
                allSuspended &&
                  'border-emerald-500/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10',
              )}
              onClick={() => void handleToggleDisabled()}
            >
              {allSuspended ? (
                <>
                  <CheckCircle2 className="size-3.5" />
                  <span>{cards.length > 1 ? 'Enable All' : 'Enable'}</span>
                </>
              ) : (
                <>
                  <Ban className="size-3.5" />
                  <span>{cards.length > 1 ? 'Disable All' : 'Disable'}</span>
                </>
              )}
            </Button>

            {hasProgress && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9 sm:size-8 text-muted-foreground hover:text-destructive shrink-0"
                title="Reset FSRS progress"
                aria-label="Reset card progress"
                onClick={() => setConfirmReset(true)}
              >
                <RotateCcw className="size-3.5" />
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  )

  return isFloating ? <FloatingPortal>{content}</FloatingPortal> : content
}
