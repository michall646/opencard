import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Ban,
  BookOpen,
  CheckCircle2,
  X,
} from 'lucide-react'
import { FloatingPortal } from '@/components/FloatingPortal'
import { Button } from '@/components/ui/button'
import {
  setCardsSuspendedByIds,
  setRemCardsSuspended,
} from '@/db/cardRepository'
import { updateRemContent } from '@/db/remRepository'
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

function getStateBadge(card: Card): { label: string; className: string } {
  if (card.suspended) {
    return {
      label: 'Suspended',
      className: 'border-border bg-muted text-muted-foreground',
    }
  }
  switch (card.fsrsState) {
    case 'review':
      return {
        label: 'Review',
        className:
          'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
      }
    case 'learning':
      return {
        label: 'Learning',
        className:
          'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300',
      }
    case 'relearning':
      return {
        label: 'Relearning',
        className:
          'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300',
      }
    case 'new':
    default:
      return {
        label: 'New',
        className: 'border-primary/35 bg-primary/10 text-primary',
      }
  }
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
  const isFloating = Boolean(anchorRect)
  const { floatingRef, style } = useFloatingPosition({
    open: isFloating,
    anchorRect: anchorRect ? rectFromDOMRect(anchorRect) : null,
    preferredPlacement: 'bottom',
    align: 'start',
    offset: 6,
    margin: 10,
    fallbackWidth: 320,
    fallbackHeight: 340,
  })
  const containerRef = isFloating ? floatingRef : inlineRef
  const delim = extractCardDelimiter(rem.content)
  const isDirectionEditable = delim !== null
  const isChildCard = Boolean(delim?.isMultiline)
  const allSuspended = cards.length > 0 && cards.every((c) => c.suspended)
  const activeCount = cards.filter((c) => !c.suspended).length
  const hasOcclusionCards = cards.some((c) => c.cardType === 'image_occlusion')

  useEffect(() => {
    function handlePointerDown(e: MouseEvent) {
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
    document.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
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
      style={isFloating ? style : undefined}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        'w-80 rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg space-y-3',
        isFloating ? 'z-50' : 'z-30 mt-1.5',
      )}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-medium">
          <span>Card Settings</span>
          <span className="rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground tabular-nums">
            {activeCount < cards.length
              ? `${activeCount}/${cards.length} active`
              : `${cards.length} ${hasOcclusionCards ? (cards.length === 1 ? 'group' : 'groups') : cards.length === 1 ? 'card' : 'cards'}`}
          </span>
        </div>
        <button
          type="button"
          aria-label="Close card settings"
          onClick={onClose}
          className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>

      {cards.length > 0 && (
        <div className="space-y-1.5 max-h-44 overflow-y-auto">
          {cards.map((card, idx) => {
            const stateBadge = getStateBadge(card)
            const dueStatus = formatCardDueStatus(card, now)
            const isLeech =
              leechThreshold > 0 && card.lapses >= leechThreshold
            const showLabel =
              cards.length > 1 || card.cardType === 'image_occlusion'
            const showPerCardToggle =
              cards.length > 1 || card.cardType === 'image_occlusion'

            return (
              <div
                key={card.id}
                className={cn(
                  'rounded-md border bg-card/50 px-2.5 py-2 space-y-1',
                  card.suspended && 'opacity-75',
                )}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {showLabel && (
                      <span
                        className={cn(
                          'font-medium text-foreground truncate',
                          card.suspended && 'line-through text-muted-foreground',
                        )}
                      >
                        {getCardLabel(card, idx)}
                      </span>
                    )}
                    <span
                      className={cn(
                        'rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none shrink-0',
                        stateBadge.className,
                      )}
                    >
                      {stateBadge.label}
                    </span>
                    {isLeech && (
                      <span className="rounded border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium leading-none text-destructive shrink-0">
                        Leech
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={cn(
                        'text-[11px] font-medium tabular-nums',
                        dueStatus.isOverdue
                          ? 'text-destructive'
                          : dueStatus.isDue
                            ? 'text-primary'
                            : 'text-muted-foreground',
                      )}
                    >
                      {dueStatus.label}
                    </span>
                    {showPerCardToggle && (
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
                        className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer transition-colors"
                      >
                        {card.suspended ? (
                          <CheckCircle2 className="size-3.5 text-emerald-500" />
                        ) : (
                          <Ban className="size-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>

                <div className="text-[11px] text-muted-foreground tabular-nums">
                  {card.reps} rev · {card.lapses}{' '}
                  {card.lapses === 1 ? 'lapse' : 'lapses'}
                  {card.reps > 0 && card.stability > 0 && (
                    <span>
                      {' '}
                      ·{' '}
                      {card.stability >= 1
                        ? `${Math.round(card.stability)}d`
                        : '<1d'}{' '}
                      stab
                    </span>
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
          <div className="grid grid-cols-3 gap-1">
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
                  onClick={() => void handleChildKindChange(kindVal)}
                  className={cn(
                    'rounded-md border px-2 py-1.5 text-xs transition-colors cursor-pointer',
                    active
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background text-muted-foreground hover:bg-accent hover:text-foreground',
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
          <div className="grid grid-cols-3 gap-1">
            {directionOptions.map((opt) => {
              const Icon = opt.icon
              const active = delim.direction === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => void handleDirectionChange(opt.value)}
                  className={cn(
                    'flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 text-xs transition-colors cursor-pointer',
                    active
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background text-muted-foreground hover:bg-accent hover:text-foreground',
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

      <div className="flex items-center justify-between gap-2 pt-1 border-t">
        <Button
          variant={allSuspended ? 'default' : 'outline'}
          size="sm"
          className="flex-1 h-8 gap-1.5 text-xs"
          onClick={() => void handleToggleDisabled()}
        >
          {allSuspended ? (
            <>
              <CheckCircle2 className="size-3.5" />
              <span>{cards.length > 1 ? 'Enable All' : 'Enable Card'}</span>
            </>
          ) : (
            <>
              <Ban className="size-3.5" />
              <span>{cards.length > 1 ? 'Disable All' : 'Disable Card'}</span>
            </>
          )}
        </Button>

        <Button
          variant="ghost"
          size="sm"
          className="h-8 gap-1.5 text-xs"
          disabled={allSuspended}
          onClick={() => {
            onClose()
            onStudyThisRem(rem.id)
          }}
        >
          <BookOpen className="size-3.5" />
          <span>Practice</span>
        </Button>
      </div>
    </div>
  )

  return isFloating ? <FloatingPortal>{content}</FloatingPortal> : content
}
