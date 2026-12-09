import { FormattedText } from '@/components/FormattedText'
import { getRemColorConfig } from '@/lib/remAppearance'
import { cn } from '@/lib/utils'
import type { Card, RemColor } from '@/types/domain'

interface TableFlashcardViewProps {
  card: Card
  revealed: boolean
  compact?: boolean
  accentColor?: RemColor | null
}

export function TableFlashcardView({
  card,
  revealed,
  compact = false,
  accentColor = null,
}: TableFlashcardViewProps) {
  const colorCfg = getRemColorConfig(accentColor)
  const meta = card.tableMeta
  if (!meta) {
    return (
      <div className="space-y-3">
        <div className="text-lg font-medium">
          <FormattedText text={card.prompt} interactive={false} />
        </div>
        {revealed && (
          <div className="border-t pt-3">
            <FormattedText text={card.answer} interactive={false} />
          </div>
        )}
      </div>
    )
  }

  const showCustomTitle =
    Boolean(meta.tableTitle.trim()) && meta.tableTitle.trim() !== 'Study Table'

  return (
    <div className={cn('space-y-4', compact && 'space-y-2')}>
      {showCustomTitle && (
        <div className="text-xs font-medium text-muted-foreground">
          {meta.tableTitle}
        </div>
      )}

      <div
        className={cn(
          compact
            ? 'text-sm font-medium'
            : 'text-lg sm:text-xl font-medium leading-relaxed',
        )}
      >
        {card.direction === 'reverse' ? (
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-muted-foreground">
              {meta.columnHeader}
            </div>
            <FormattedText
              text={meta.rowPreview.find((c) => c.isTarget)?.value || card.prompt}
              interactive={false}
            />
          </div>
        ) : (
          <div className={cn('flex flex-wrap items-center', compact ? 'gap-2' : 'gap-2.5')}>
            <FormattedText text={meta.rowHeader} interactive={false} />
            <span
              aria-hidden="true"
              className={cn(
                'inline-block rounded-full shrink-0',
                colorCfg?.swatchClass ?? 'bg-muted-foreground/80',
                compact ? 'size-1.5' : 'size-2',
              )}
            />
            <span className="text-muted-foreground font-medium">
              {meta.columnHeader}
            </span>
          </div>
        )}
      </div>

      {revealed && (
        <div className="border-t pt-3.5 study-reveal-enter">
          <div
            className={cn(
              compact
                ? 'text-sm'
                : 'text-base sm:text-lg text-foreground/90 leading-relaxed',
            )}
          >
            <FormattedText text={card.answer} interactive={false} />
          </div>
        </div>
      )}
    </div>
  )
}
