import { useEffect } from 'react'
import {
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Sparkles,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getOnboardingCopy } from '@/lib/onboarding/onboardingI18n'
import type {
  ChecklistEvaluation,
  ChecklistItemId,
} from '@/lib/onboarding/onboardingStore'
import type { SupportedLocale } from '@/lib/settingsStore'
import { cn } from '@/lib/utils'

export interface OnboardingChecklistProps {
  variant: 'desktop' | 'mobile'
  language: SupportedLocale
  evaluation: ChecklistEvaluation
  collapsed: boolean
  hasToastAbove?: boolean
  onToggleCollapsed: () => void
  onCollapse: () => void
  onDismiss: () => void
  onReplayTour: () => void
  onFocusEditor: () => void
  onStartStudy: () => void
  onCreateNote: () => void
  onOpenSearch: () => void
  onOpenExam: () => void
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  return Boolean(target.closest('.ProseMirror, [contenteditable="true"]'))
}

export function OnboardingChecklist({
  variant,
  language,
  evaluation,
  collapsed,
  hasToastAbove = false,
  onToggleCollapsed,
  onCollapse,
  onDismiss,
  onReplayTour,
  onFocusEditor,
  onStartStudy,
  onCreateNote,
  onOpenSearch,
  onOpenExam,
}: OnboardingChecklistProps) {
  const copy = getOnboardingCopy(language)
  const { items, completedCount, totalCount, allDone } = evaluation
  const progressPercent =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0

  // On mobile, collapse automatically when the user focuses the editor or an input
  // so the checklist never competes with the keyboard or BottomInsertToolbar.
  useEffect(() => {
    if (variant !== 'mobile' || collapsed) return
    function handleFocusIn(e: FocusEvent) {
      if (isEditableTarget(e.target)) {
        onCollapse()
      }
    }
    document.addEventListener('focusin', handleFocusIn)
    return () => document.removeEventListener('focusin', handleFocusIn)
  }, [variant, collapsed, onCollapse])

  function handlePrimaryAction(id: ChecklistItemId) {
    if (variant === 'mobile') onCollapse()
    if (id === 'create_card') {
      onFocusEditor()
    } else if (id === 'first_review') {
      onStartStudy()
    } else if (id === 'create_note') {
      onCreateNote()
    } else {
      onOpenSearch()
    }
  }

  const itemList = (
    <div className="space-y-1.5">
      {items.map((item) => {
        const itemCopy = copy.checklist.items[item.id]
        return (
          <div
            key={item.id}
            data-testid={`onboarding-task-${item.id}`}
            data-done={item.done ? 'true' : 'false'}
            className={cn(
              'flex items-start gap-2.5 rounded-lg px-2.5 py-2 transition-colors',
              item.done ? 'bg-muted/35' : 'bg-card/70 border border-border/70',
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                'mt-0.5 size-4 rounded-full flex items-center justify-center shrink-0 border transition-colors',
                item.done
                  ? 'border-success bg-success text-background'
                  : 'border-muted-foreground/40 bg-background',
              )}
            >
              {item.done && <Check className="size-2.5 stroke-[2.75]" />}
            </span>

            <div className="min-w-0 flex-1 space-y-1">
              <div
                className={cn(
                  'text-xs font-medium leading-snug',
                  item.done
                    ? 'line-through text-muted-foreground'
                    : 'text-foreground',
                )}
              >
                {itemCopy.title}
              </div>
              {!item.done && (
                <>
                  <p className="text-[11px] text-muted-foreground leading-snug">
                    {variant === 'desktop'
                      ? itemCopy.desktopHint
                      : itemCopy.mobileHint}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => handlePrimaryAction(item.id)}
                      className="rounded border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-accent transition-colors cursor-pointer"
                    >
                      {itemCopy.ctaLabel}
                    </button>
                    {item.id === 'explore_power_tool' &&
                      itemCopy.secondaryCtaLabel && (
                        <button
                          type="button"
                          onClick={() => {
                            if (variant === 'mobile') onCollapse()
                            onOpenExam()
                          }}
                          className="rounded border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-accent transition-colors cursor-pointer"
                        >
                          {itemCopy.secondaryCtaLabel}
                        </button>
                      )}
                  </div>
                </>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )

  const celebrationBody = (
    <div className="rounded-lg border border-success/40 bg-success/10 p-3 space-y-2">
      <div className="flex items-center gap-2 text-xs font-semibold text-success">
        <Sparkles className="size-3.5 shrink-0" />
        <span>{copy.checklist.allDoneTitle}</span>
      </div>
      <p className="text-xs text-muted-foreground">
        {copy.checklist.allDoneSubtitle}
      </p>
      <Button
        type="button"
        size="sm"
        onClick={onDismiss}
        className="h-7 text-xs w-full"
      >
        {copy.checklist.doneButton}
      </Button>
    </div>
  )

  if (variant === 'mobile') {
    return (
      <div
        data-testid="onboarding-checklist-mobile"
        className="md:hidden border-b bg-card shrink-0"
      >
        <div className="h-10 px-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-expanded={!collapsed}
            className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
          >
            <span className="text-xs font-semibold truncate">
              {allDone ? copy.checklist.allDoneTitle : copy.checklist.title}
            </span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground shrink-0">
              {copy.checklist.progressLabel(completedCount, totalCount)}
            </span>
            <span className="flex-1 max-w-20 h-1.5 rounded-full bg-muted overflow-hidden">
              <span
                className="block h-full bg-primary transition-all duration-200"
                style={{ width: `${progressPercent}%` }}
              />
            </span>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label={
                collapsed ? copy.checklist.expand : copy.checklist.collapse
              }
              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              {collapsed ? (
                <ChevronDown className="size-3.5" />
              ) : (
                <ChevronUp className="size-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onDismiss}
              aria-label={copy.checklist.dismiss}
              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>

        {!collapsed && (
          <div className="px-3 pb-3 pt-1 space-y-2.5 max-h-[48vh] overflow-y-auto border-t border-border/60">
            {allDone ? celebrationBody : itemList}
            <div className="flex items-center justify-end pt-0.5">
              <button
                type="button"
                onClick={onReplayTour}
                className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <Compass className="size-3" />
                <span>{copy.checklist.replayTour}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }

  // Desktop floating widget
  return (
    <div
      data-testid="onboarding-checklist-desktop"
      className={cn(
        'hidden md:block fixed right-4 z-30 transition-all duration-200',
        hasToastAbove ? 'bottom-16' : 'bottom-4',
      )}
    >
      {collapsed ? (
        <div className="flex items-center gap-1 rounded-full border bg-popover pl-3 pr-1.5 py-1.5 shadow-xl">
          <button
            type="button"
            onClick={onToggleCollapsed}
            className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer"
          >
            <span>
              {allDone ? copy.checklist.allDoneTitle : copy.checklist.title}
            </span>
            <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-primary">
              {copy.checklist.progressLabel(completedCount, totalCount)}
            </span>
            <ChevronUp className="size-3.5 text-muted-foreground" />
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label={copy.checklist.dismiss}
            className="rounded-full p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
          >
            <X className="size-3" />
          </button>
        </div>
      ) : (
        <div className="w-80 rounded-xl border bg-popover text-popover-foreground shadow-2xl overflow-hidden onboarding-slide-up">
          <div className="px-3.5 py-2.5 border-b space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-semibold truncate">
                  {copy.checklist.title}
                </span>
                <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-muted-foreground">
                  {copy.checklist.progressLabel(completedCount, totalCount)}
                </span>
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={onToggleCollapsed}
                  aria-label={copy.checklist.collapse}
                  className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                >
                  <ChevronDown className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onDismiss}
                  aria-label={copy.checklist.dismiss}
                  className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            </div>

            <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
              <div
                className="h-full bg-primary transition-all duration-200"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          <div className="p-3 space-y-2.5">
            {allDone ? celebrationBody : itemList}
            <div className="flex items-center justify-between pt-0.5 text-[11px] text-muted-foreground">
              <button
                type="button"
                onClick={onReplayTour}
                className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
              >
                <Compass className="size-3" />
                <span>{copy.checklist.replayTour}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
