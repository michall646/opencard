import { useMemo, useState, type CSSProperties } from 'react'
import { Check } from 'lucide-react'
import { FormattedText } from '@/components/FormattedText'
import { stripBlockPrefix } from '@/lib/markdownParser'
import { getRemColorConfig } from '@/lib/remAppearance'
import {
  groupOrderedSteps,
  parseStructuredItems,
  type StructuredCardVariant,
} from '@/lib/structuredCard'
import { cn } from '@/lib/utils'
import type { RemColor, StructuredCardItem } from '@/types/domain'

interface StructuredCardListProps {
  items?: StructuredCardItem[] | null
  fallbackText: string
  variant: StructuredCardVariant
  revealedStepCount?: number
  revealedGroupCount?: number
  hiddenPreview?: boolean
  checkable?: boolean
  compact?: boolean
  accentColor?: RemColor | null
  onRevealNextGroup?: () => void
}

const SKELETON_WIDTHS = ['w-36', 'w-48', 'w-28', 'w-40', 'w-32', 'w-44']

function IndentGuides({ depth, offsetRem = 0.2 }: { depth: number; offsetRem?: number }) {
  if (depth <= 0) return null
  return (
    <>
      {Array.from({ length: depth }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          data-indent-guide={i + 1}
          style={{
            left: `calc(${i} * var(--structured-indent-step, 1.25rem) + ${offsetRem}rem)`,
          }}
          className="pointer-events-none absolute top-0 bottom-0 w-px bg-border/75"
        />
      ))}
    </>
  )
}

function GeometricBullet({ depth, dotClass }: { depth: number; dotClass?: string }) {
  if (depth === 0) {
    return (
      <span
        aria-hidden="true"
        data-bullet-depth="0"
        className={cn(
          'mt-[0.55em] size-1.5 rounded-full shrink-0 select-none',
          dotClass ?? 'bg-primary/75',
        )}
      />
    )
  }
  if (depth === 1) {
    return (
      <span
        aria-hidden="true"
        data-bullet-depth="1"
        className="mt-[0.55em] size-1.5 rounded-full border border-muted-foreground/80 shrink-0 select-none"
      />
    )
  }
  return (
    <span
      aria-hidden="true"
      data-bullet-depth={String(depth)}
      className="mt-[0.55em] size-1.5 rounded-[2px] bg-muted-foreground/60 shrink-0 select-none"
    />
  )
}

export function StructuredCardList({
  items,
  fallbackText,
  variant,
  revealedStepCount,
  revealedGroupCount,
  hiddenPreview = false,
  checkable = false,
  compact = false,
  accentColor = null,
  onRevealNextGroup,
}: StructuredCardListProps) {
  const colorCfg = getRemColorConfig(accentColor)
  const topBulletDotClass = colorCfg ? cn(colorCfg.swatchClass, 'opacity-85') : undefined
  const resolved = useMemo(
    () => parseStructuredItems(items, fallbackText),
    [items, fallbackText],
  )
  const [checkedByScope, setCheckedByScope] = useState<
    Record<string, Record<string, boolean>>
  >({})

  const scopeKey = useMemo(
    () =>
      `${variant}:${Boolean(hiddenPreview)}:${resolved.map((i) => i.remId).join('|')}`,
    [variant, hiddenPreview, resolved],
  )

  if (resolved.length === 0) {
    return (
      <FormattedText
        text={fallbackText}
        interactive={false}
        compact={compact}
      />
    )
  }

  const spaceClass = compact ? 'space-y-1.5 text-sm' : 'space-y-2'
  const minDepth = resolved.reduce(
    (min, item) => Math.min(min, item.depth),
    resolved[0]?.depth ?? 0,
  )

  if (variant === 'ordered_list') {
    const groups = groupOrderedSteps(resolved)

    return (
      <ol className={spaceClass} data-structured-list="ordered_list">
        {groups.map((group) => {
          const isStepRevealed =
            revealedStepCount === undefined || group.stepIndex < revealedStepCount

          if (!isStepRevealed) {
            return (
              <li
                key={`step-${group.stepNumber}`}
                className="flex items-center gap-2.5 text-muted-foreground/60 select-none"
                data-hidden-step={group.stepNumber}
              >
                <span className="size-5 rounded-full border border-dashed border-border bg-muted/50 font-mono text-[11px] font-medium tabular-nums flex items-center justify-center shrink-0">
                  {group.stepNumber}
                </span>
                <span
                  className={cn(
                    'inline-block h-2.5 rounded-full bg-muted/75',
                    SKELETON_WIDTHS[group.stepIndex % SKELETON_WIDTHS.length],
                  )}
                />
              </li>
            )
          }

          return (
            <li
              key={`step-${group.stepNumber}`}
              className={cn(
                'space-y-1.5',
                revealedStepCount !== undefined && 'study-reveal-enter',
              )}
              data-revealed-step={group.stepNumber}
            >
              {group.rows.map((row, rowIdx) => {
                const subDepth = Math.max(0, row.depth - minDepth)
                if (rowIdx === 0) {
                  return (
                    <div key={row.remId} className="flex items-start gap-2.5">
                      <span
                        className={cn(
                          'size-5 rounded-full font-mono text-[11px] font-semibold tabular-nums flex items-center justify-center mt-0.5 shrink-0',
                          colorCfg?.stepBadgeClass ?? 'bg-primary/12 text-primary',
                        )}
                      >
                        {group.stepNumber}
                      </span>
                      <span
                        className={cn(
                          'min-w-0 flex-1',
                          group.rows.length > 1 && 'font-medium text-foreground',
                        )}
                      >
                        <FormattedText
                          text={stripBlockPrefix(row.text)}
                          interactive={false}
                          compact={compact}
                        />
                      </span>
                    </div>
                  )
                }
                return (
                  <div
                    key={row.remId}
                    data-structured-sub-depth={subDepth}
                    className="relative flex items-start gap-2.5 text-[0.94em] text-foreground/85"
                    style={
                      {
                        '--structured-sub-depth': String(subDepth),
                        paddingLeft: `${subDepth * 1.25 + 1.5}rem`,
                      } as CSSProperties
                    }
                  >
                    <IndentGuides depth={subDepth} offsetRem={0.625} />
                    <GeometricBullet depth={subDepth} dotClass={topBulletDotClass} />
                    <span className="min-w-0 flex-1 break-words">
                      <FormattedText
                        text={stripBlockPrefix(row.text)}
                        interactive={false}
                        compact={compact}
                      />
                    </span>
                  </div>
                )
              })}
            </li>
          )
        })}
      </ol>
    )
  }

  // Group items by top-level bullet so multiline progressive reveal can reveal whole point groups
  const groups = groupOrderedSteps(resolved)
  const itemGroupIndex = new Map<string, number>()
  for (const g of groups) {
    for (const row of g.rows) {
      itemGroupIndex.set(row.remId, g.stepIndex)
    }
  }

  const checkedMap = checkedByScope[scopeKey] ?? {}
  const checkedCount = resolved.filter((item) => checkedMap[item.remId]).length

  function toggleChecked(remId: string) {
    setCheckedByScope((prev) => {
      const current = prev[scopeKey] ?? {}
      return {
        ...prev,
        [scopeKey]: {
          ...current,
          [remId]: !current[remId],
        },
      }
    })
  }

  const maxHiddenRows = 6
  const showAllHidden =
    checkable || revealedGroupCount !== undefined || resolved.length <= maxHiddenRows
  const visibleItems =
    hiddenPreview && !showAllHidden && (!revealedGroupCount || revealedGroupCount === 0)
      ? resolved.slice(0, maxHiddenRows)
      : resolved
  const hiddenOverflowCount = resolved.length - visibleItems.length

  return (
    <div className="space-y-2">
      {checkable && variant === 'list' && (
        <div
          data-testid="list-selfcheck-status"
          className="flex items-center justify-between text-[11px] text-muted-foreground"
        >
          <span>
            {hiddenPreview
              ? 'Tap slots as you recall each item'
              : 'Tap items you recalled'}
          </span>
          <span className="font-medium tabular-nums">
            {checkedCount} / {resolved.length}{' '}
            {hiddenPreview ? 'recalled' : 'checked'}
          </span>
        </div>
      )}

      <ul className={cn('relative', spaceClass)} data-structured-list={variant}>
        {visibleItems.map((item, idx) => {
          const groupIdx = itemGroupIndex.get(item.remId) ?? 0
          const isGroupRevealed =
            !hiddenPreview ||
            (revealedGroupCount !== undefined && groupIdx < revealedGroupCount)

          const normalizedDepth = Math.max(0, item.depth - minDepth)
          const nextItem = resolved[idx + 1]
          const hasChildren =
            nextItem !== undefined && nextItem.depth > item.depth
          const isChecked = Boolean(checkedMap[item.remId])

          if (!isGroupRevealed) {
            const widthClass =
              SKELETON_WIDTHS[(idx + item.depth) % SKELETON_WIDTHS.length]
            return (
              <li
                key={item.remId}
                data-hidden-item={item.remId}
                data-structured-depth={item.depth}
                className="relative flex items-center gap-2.5 select-none"
                style={
                  {
                    '--structured-depth': String(item.depth),
                    paddingLeft: `${item.depth * 1.25}rem`,
                  } as CSSProperties
                }
              >
                <IndentGuides depth={normalizedDepth} offsetRem={0.2} />
                {checkable && variant === 'list' ? (
                  <button
                    type="button"
                    aria-pressed={isChecked}
                    aria-label={`Mark point ${idx + 1} recalled`}
                    data-check-item={item.remId}
                    onClick={() => toggleChecked(item.remId)}
                    className={cn(
                      'inline-flex items-center gap-2.5 rounded-md px-1.5 py-1.5 sm:py-0.5 -ml-1.5 transition-colors cursor-pointer',
                      isChecked
                        ? (colorCfg?.checkedRowClass ??
                            'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300')
                        : 'hover:bg-accent/50',
                    )}
                  >
                    <span
                      className={cn(
                        'size-5 sm:size-4 rounded border flex items-center justify-center shrink-0 transition-colors',
                        isChecked
                          ? (colorCfg?.checkedBoxClass ??
                              'border-emerald-500 bg-emerald-500 text-white')
                          : 'border-muted-foreground/45 bg-background',
                      )}
                    >
                      {isChecked && <Check className="size-3 stroke-[2.5]" />}
                    </span>
                    <span
                      className={cn(
                        'inline-block h-2.5 rounded-full transition-colors',
                        widthClass,
                        isChecked
                          ? (colorCfg?.checkedBarClass ?? 'bg-emerald-500/35')
                          : 'bg-muted/80',
                      )}
                    />
                  </button>
                ) : onRevealNextGroup ? (
                  <button
                    type="button"
                    onClick={onRevealNextGroup}
                    title="Click to reveal next point"
                    className="flex items-center gap-2.5 py-1.5 sm:py-0.5 text-left hover:opacity-85 transition-opacity cursor-pointer"
                  >
                    <GeometricBullet depth={item.depth} dotClass={topBulletDotClass} />
                    <span
                      className={cn(
                        'inline-block h-2.5 rounded-full bg-muted/80',
                        widthClass,
                      )}
                    />
                  </button>
                ) : (
                  <div className="flex items-center gap-2.5 py-0.5">
                    <GeometricBullet depth={item.depth} dotClass={topBulletDotClass} />
                    <span
                      className={cn(
                        'inline-block h-2.5 rounded-full bg-muted/80',
                        widthClass,
                      )}
                    />
                  </div>
                )}
              </li>
            )
          }

          return (
            <li
              key={item.remId}
              data-revealed-item={item.remId}
              data-structured-depth={item.depth}
              className={cn(
                'relative flex items-start gap-2.5',
                revealedGroupCount !== undefined && 'study-reveal-enter',
              )}
              style={
                {
                  '--structured-depth': String(item.depth),
                  paddingLeft: `${item.depth * 1.25}rem`,
                } as CSSProperties
              }
            >
              <IndentGuides depth={normalizedDepth} offsetRem={0.2} />
              {checkable && variant === 'list' ? (
                <button
                  type="button"
                  aria-pressed={isChecked}
                  data-check-item={item.remId}
                  onClick={() => toggleChecked(item.remId)}
                  className={cn(
                    'flex items-start gap-2.5 text-left w-full rounded-md px-1.5 py-1.5 sm:py-0.5 -mx-1.5 transition-colors cursor-pointer',
                    isChecked
                      ? (colorCfg?.checkedRowBgClass ?? 'bg-emerald-500/10')
                      : 'hover:bg-accent/40',
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 sm:mt-1 size-5 sm:size-4 rounded border flex items-center justify-center shrink-0 transition-colors',
                      isChecked
                        ? (colorCfg?.checkedBoxClass ??
                            'border-emerald-500 bg-emerald-500 text-white')
                        : 'border-muted-foreground/45 bg-background',
                    )}
                  >
                    {isChecked && <Check className="size-3 stroke-[2.5]" />}
                  </span>
                  <span
                    className={cn(
                      'min-w-0 flex-1',
                      item.depth === 0 && hasChildren
                        ? 'font-medium text-foreground'
                        : item.depth > 0
                          ? 'text-[0.94em] text-foreground/85'
                          : 'text-foreground/95',
                      isChecked && 'text-foreground',
                    )}
                  >
                    <FormattedText
                      text={stripBlockPrefix(item.text)}
                      interactive={false}
                      compact={compact}
                    />
                  </span>
                </button>
              ) : (
                <>
                  <GeometricBullet depth={item.depth} dotClass={topBulletDotClass} />
                  <span
                    className={cn(
                      'min-w-0 flex-1',
                      item.depth === 0 && hasChildren
                        ? 'font-medium text-foreground'
                        : item.depth > 0
                          ? 'text-[0.94em] text-foreground/85'
                          : 'text-foreground/95',
                    )}
                  >
                    <FormattedText
                      text={stripBlockPrefix(item.text)}
                      interactive={false}
                      compact={compact}
                    />
                  </span>
                </>
              )}
            </li>
          )
        })}

        {hiddenOverflowCount > 0 && (
          <li className="text-[11px] text-muted-foreground pl-4 select-none">
            +{hiddenOverflowCount} more point{hiddenOverflowCount === 1 ? '' : 's'}
          </li>
        )}
      </ul>
    </div>
  )
}
