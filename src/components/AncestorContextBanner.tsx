import { CornerDownRight } from 'lucide-react'
import { FormattedText } from '@/components/FormattedText'
import { cn } from '@/lib/utils'

interface AncestorContextBannerProps {
  ancestors: string[]
  className?: string
}

export function AncestorContextBanner({
  ancestors,
  className,
}: AncestorContextBannerProps) {
  if (ancestors.length === 0) return null

  return (
    <div
      data-testid="ancestor-context-banner"
      className={cn(
        'flex items-start gap-2 rounded-lg border border-border/60 bg-muted/35 px-3 py-1.5 text-xs sm:text-[13px] text-muted-foreground leading-snug',
        className,
      )}
    >
      <CornerDownRight className="size-3.5 shrink-0 mt-0.5 opacity-65" />
      <div className="min-w-0 flex-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
        {ancestors.map((text, idx) => (
          <span key={idx} className="inline-flex items-baseline gap-1.5 min-w-0">
            {idx > 0 && <span className="opacity-45 select-none">›</span>}
            <span className="truncate max-w-full">
              <FormattedText text={text} interactive={false} compact />
            </span>
          </span>
        ))}
      </div>
    </div>
  )
}
