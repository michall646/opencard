import { Table as TableIcon } from 'lucide-react'
import { FormattedText } from '@/components/FormattedText'
import { cn } from '@/lib/utils'
import type { Card } from '@/types/domain'

interface TableFlashcardViewProps {
  card: Card
  revealed: boolean
  compact?: boolean
}

export function TableFlashcardView({
  card,
  revealed,
  compact = false,
}: TableFlashcardViewProps) {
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

  if (meta.pattern === 'cell_cloze') {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1 rounded border bg-muted/50 px-2 py-0.5 font-medium text-foreground">
            <TableIcon className="size-3" />
            <span>{meta.tableTitle}</span>
          </span>
          <span>
            Complete{' '}
            <strong>
              {meta.rowHeader} × {meta.columnHeader}
            </strong>
          </span>
        </div>

        <div className="overflow-x-auto rounded-lg border bg-background/80">
          <table className="w-full border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                {meta.rowPreview.map((cell) => (
                  <th
                    key={cell.columnId}
                    className={cn(
                      'border-r last:border-r-0 px-3 py-2 font-semibold',
                      cell.isKey && 'bg-muted/70 text-muted-foreground',
                      cell.isTarget && 'bg-primary/10 text-primary',
                    )}
                  >
                    {cell.columnHeader}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {meta.rowPreview.map((cell) =>
                  cell.isKey ? (
                    <th
                      key={cell.columnId}
                      scope="row"
                      className="border-r bg-muted/40 px-3 py-2.5 text-left font-semibold align-top"
                    >
                      {cell.value ? (
                        <FormattedText text={cell.value} interactive={false} />
                      ) : (
                        <span className="text-muted-foreground/40">—</span>
                      )}
                    </th>
                  ) : (
                    <td
                      key={cell.columnId}
                      className={cn(
                        'border-r last:border-r-0 px-3 py-2.5 align-top',
                        cell.isTarget && 'bg-primary/5',
                      )}
                    >
                      {cell.isTarget ? (
                        revealed ? (
                          <span className="font-semibold text-primary">
                            <FormattedText
                              text={card.answer}
                              interactive={false}
                            />
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded border border-dashed border-primary/50 bg-primary/10 px-2 py-0.5 font-mono text-xs text-primary">
                            [ ... ]
                          </span>
                        )
                      ) : cell.value ? (
                        <FormattedText text={cell.value} interactive={false} />
                      ) : (
                        <span className="text-muted-foreground/40">—</span>
                      )}
                    </td>
                  ),
                )}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  return (
    <div className={cn('space-y-4', compact && 'space-y-2')}>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1 rounded border bg-muted/50 px-2 py-0.5 font-medium text-foreground">
          <TableIcon className="size-3" />
          <span>{meta.tableTitle}</span>
        </span>
        <span>
          {card.direction === 'reverse'
            ? `${meta.columnHeader} → ${meta.keyColumnHeader}`
            : `${meta.rowHeader} × ${meta.columnHeader}`}
        </span>
      </div>

      <div
        className={cn(
          compact
            ? 'text-sm font-medium'
            : 'text-lg sm:text-xl font-medium leading-relaxed',
        )}
      >
        {card.direction === 'reverse' ? (
          <div className="space-y-1.5">
            <div className="text-xs font-normal text-muted-foreground">
              Which <strong>{meta.keyColumnHeader}</strong> has{' '}
              <strong>{meta.columnHeader}</strong>:
            </div>
            <FormattedText
              text={
                meta.rowPreview.find((c) => c.isTarget)?.value || card.prompt
              }
              interactive={false}
            />
          </div>
        ) : (
          <div className="flex flex-wrap items-baseline gap-2">
            <FormattedText text={meta.rowHeader} interactive={false} />
            <span className="text-muted-foreground/60 text-sm font-normal">
              ×
            </span>
            <span className="inline-flex items-center rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
              {meta.columnHeader}
            </span>
          </div>
        )}
      </div>

      {revealed && (
        <div className="border-t pt-3.5 space-y-3 study-reveal-enter">
          <div
            className={cn(
              compact
                ? 'text-sm'
                : 'text-base sm:text-lg text-foreground/90 leading-relaxed',
            )}
          >
            <FormattedText text={card.answer} interactive={false} />
          </div>

          {!compact && meta.rowPreview.length > 2 && (
            <div className="rounded-lg border bg-muted/25 px-3 py-2 text-xs space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Row Context
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {meta.rowPreview
                  .filter((c) => c.value)
                  .map((c) => (
                    <span
                      key={c.columnId}
                      className="inline-flex items-baseline gap-1"
                    >
                      <span className="text-muted-foreground">
                        {c.columnHeader}:
                      </span>
                      <span
                        className={cn(
                          (c.isTarget || c.isKey) && 'font-medium text-primary',
                        )}
                      >
                        <FormattedText text={c.value} interactive={false} />
                      </span>
                    </span>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
