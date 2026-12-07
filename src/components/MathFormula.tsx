import { useMemo } from 'react'
import { renderKatex } from '@/lib/math'
import { cn } from '@/lib/utils'

interface MathFormulaProps {
  latex: string
  displayMode?: boolean
  compact?: boolean
  className?: string
}

export function MathFormula({
  latex,
  displayMode = false,
  compact = false,
  className,
}: MathFormulaProps) {
  const effectiveDisplay = Boolean(displayMode && !compact)
  const result = useMemo(
    () => renderKatex(latex, effectiveDisplay),
    [latex, effectiveDisplay],
  )

  if (!result.ok) {
    const raw = displayMode ? `$$${latex}$$` : `$${latex}$`
    return (
      <span
        data-math-error="true"
        title={result.error}
        className={cn(
          'inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 font-mono text-[0.85em] text-destructive',
          effectiveDisplay && 'my-1',
          className,
        )}
      >
        {raw}
      </span>
    )
  }

  return (
    <span
      data-math-rendered=""
      data-math-display={effectiveDisplay ? 'true' : 'false'}
      className={cn(
        effectiveDisplay
          ? 'block my-1.5 overflow-x-auto text-center'
          : 'inline-block align-baseline',
        className,
      )}
      dangerouslySetInnerHTML={{ __html: result.html }}
    />
  )
}
