import type { CardKnowledge } from '@/lib/cardKnowledge'
import { cn } from '@/lib/utils'

export interface CardKnowledgeMeterProps {
  knowledge: CardKnowledge
  suspended?: boolean
  align?: 'start' | 'end'
  className?: string
}

export function CardKnowledgeMeter({
  knowledge,
  suspended = false,
  align = 'end',
  className,
}: CardKnowledgeMeterProps) {
  return (
    <div
      data-knowledge-meter=""
      data-knowledge-level={knowledge.level}
      title={knowledge.tooltip}
      aria-label={knowledge.tooltip}
      className={cn(
        'flex flex-col gap-1',
        align === 'start' ? 'items-start' : 'items-end',
        className,
      )}
    >
      <div className="flex items-baseline gap-1.5">
        <span
          className={cn(
            'text-[11px] font-medium',
            suspended ? 'text-muted-foreground' : knowledge.labelClass,
          )}
        >
          {knowledge.label}
        </span>
        {knowledge.retrievabilityPct !== null && (
          <span className="text-[11px] tabular-nums text-muted-foreground">
            {knowledge.retrievabilityPct}%
          </span>
        )}
      </div>
      <div className="flex items-center gap-1">
        {[0, 1, 2, 3].map((idx) => (
          <span
            key={idx}
            data-knowledge-segment={idx < knowledge.level ? 'filled' : 'empty'}
            className={cn(
              'h-1.5 w-4 rounded-full transition-colors',
              idx < knowledge.level
                ? suspended
                  ? 'bg-muted-foreground/35'
                  : knowledge.segmentClass
                : 'bg-muted',
            )}
          />
        ))}
      </div>
    </div>
  )
}
