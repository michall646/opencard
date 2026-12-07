import { FormattedText } from '@/components/FormattedText'
import { stripBlockPrefix } from '@/lib/markdownParser'
import {
  groupOrderedSteps,
  parseStructuredItems,
  type StructuredCardVariant,
} from '@/lib/structuredCard'
import type { StructuredCardItem } from '@/types/domain'

interface StructuredCardListProps {
  items?: StructuredCardItem[] | null
  fallbackText: string
  variant: StructuredCardVariant
  revealedStepCount?: number
  compact?: boolean
}

export function StructuredCardList({
  items,
  fallbackText,
  variant,
  revealedStepCount,
  compact = false,
}: StructuredCardListProps) {
  const resolved = parseStructuredItems(items, fallbackText)
  if (resolved.length === 0) {
    return <FormattedText text={fallbackText} interactive={false} />
  }

  const spaceClass = compact ? 'space-y-1 text-sm' : 'space-y-2'

  if (variant === 'ordered_list') {
    const groups = groupOrderedSteps(resolved)
    const minDepth = resolved.reduce(
      (min, item) => Math.min(min, item.depth),
      resolved[0]?.depth ?? 0,
    )

    return (
      <ol className={spaceClass} data-structured-list="ordered_list">
        {groups.map((group) => {
          const isStepRevealed =
            revealedStepCount === undefined || group.stepIndex < revealedStepCount

          if (!isStepRevealed) {
            return (
              <li
                key={`step-${group.stepNumber}`}
                className="flex items-center gap-2 text-muted-foreground/60 select-none"
                data-hidden-step={group.stepNumber}
              >
                <span className="font-mono text-xs tabular-nums min-w-[1.5rem]">
                  {group.stepNumber}.
                </span>
                <span className="inline-block h-2.5 w-24 rounded bg-muted/70" />
              </li>
            )
          }

          return (
            <li
              key={`step-${group.stepNumber}`}
              className="space-y-1"
              data-revealed-step={group.stepNumber}
            >
              {group.rows.map((row, rowIdx) => {
                const subDepth = Math.max(0, row.depth - minDepth)
                if (rowIdx === 0) {
                  return (
                    <div key={row.remId} className="flex items-start gap-2">
                      <span className="font-mono text-xs tabular-nums text-muted-foreground mt-1 min-w-[1.5rem] shrink-0">
                        {group.stepNumber}.
                      </span>
                      <span className="min-w-0 flex-1">
                        <FormattedText
                          text={stripBlockPrefix(row.text)}
                          interactive={false}
                        />
                      </span>
                    </div>
                  )
                }
                return (
                  <div
                    key={row.remId}
                    className="flex items-start gap-2 text-foreground/85"
                    style={{ paddingLeft: `${subDepth * 1.25 + 1.5}rem` }}
                  >
                    <span className="text-muted-foreground mt-0.5 shrink-0">
                      ◦
                    </span>
                    <span className="min-w-0 flex-1">
                      <FormattedText
                        text={stripBlockPrefix(row.text)}
                        interactive={false}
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

  return (
    <ul className={spaceClass} data-structured-list={variant}>
      {resolved.map((item) => {
        const bulletGlyph =
          item.depth === 0 ? '•' : item.depth === 1 ? '◦' : '▪'
        return (
          <li
            key={item.remId}
            className="flex items-start gap-2"
            style={{ paddingLeft: `${item.depth * 1.25}rem` }}
          >
            <span
              aria-hidden="true"
              className="text-muted-foreground shrink-0 select-none"
            >
              {bulletGlyph}
            </span>
            <span className="min-w-0 flex-1">
              <FormattedText
                text={stripBlockPrefix(item.text)}
                interactive={false}
              />
            </span>
          </li>
        )
      })}
    </ul>
  )
}
