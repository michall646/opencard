import { useEffect, useRef } from 'react'
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Ban,
  BookOpen,
  CheckCircle2,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { setRemCardsSuspended } from '@/db/cardRepository'
import { updateRemContent } from '@/db/remRepository'
import { extractCardDelimiter, rewriteCardDirection } from '@/lib/cardParser'
import { cn } from '@/lib/utils'
import type { Card, CardDirection, Rem } from '@/types/domain'

interface CardConfigPopoverProps {
  rem: Rem
  cards: Card[]
  onClose: () => void
  onStudyThisRem: (remId: string) => void
}

export function CardConfigPopover({
  rem,
  cards,
  onClose,
  onStudyThisRem,
}: CardConfigPopoverProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const delim = extractCardDelimiter(rem.content)
  const isBasicEditable = delim !== null && delim.operator !== ':::'
  const allSuspended = cards.length > 0 && cards.every((c) => c.suspended)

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
  }, [onClose])

  async function handleDirectionChange(direction: CardDirection) {
    const nextContent = rewriteCardDirection(rem.content, direction)
    if (nextContent !== rem.content) {
      await updateRemContent(rem.id, nextContent)
    }
  }

  async function handleToggleDisabled() {
    await setRemCardsSuspended(rem.id, !allSuspended)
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

  return (
    <div
      ref={containerRef}
      onClick={(e) => e.stopPropagation()}
      className="z-30 mt-1.5 w-72 rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg space-y-3"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-medium">
          <span>Card Settings</span>
          <span className="rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground">
            {cards.length} {cards.length === 1 ? 'card' : 'cards'}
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

      {isBasicEditable && delim && (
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
              <span>Enable Card</span>
            </>
          ) : (
            <>
              <Ban className="size-3.5" />
              <span>Disable Card</span>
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
}
