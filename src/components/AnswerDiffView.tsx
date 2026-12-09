import { useMemo } from 'react'
import { diffAnswerText } from '@/lib/answerDiff'
import { cn } from '@/lib/utils'

interface AnswerDiffViewProps {
  expected: string
  actual: string
  className?: string
}

export function AnswerDiffView({
  expected,
  actual,
  className,
}: AnswerDiffViewProps) {
  const segments = useMemo(
    () => diffAnswerText(expected, actual),
    [expected, actual],
  )

  if (segments.length === 0) return null

  const isCharDiff =
    !expected.trim().includes(' ') && !actual.trim().includes(' ')

  return (
    <div
      data-testid="answer-diff-view"
      className={cn(
        'flex flex-wrap items-baseline text-sm leading-relaxed',
        isCharDiff ? 'gap-0 font-mono' : 'gap-1.5',
        className,
      )}
    >
      {segments.map((seg, idx) => {
        if (seg.kind === 'match') {
          return (
            <span
              key={idx}
              data-diff-kind="match"
              className="rounded px-1 py-0.5 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-medium"
            >
              {seg.text}
            </span>
          )
        }
        if (seg.kind === 'extra') {
          return (
            <del
              key={idx}
              data-diff-kind="extra"
              title="Typed extra / mismatch"
              className="rounded px-1 py-0.5 bg-destructive/15 text-destructive line-through"
            >
              {seg.text}
            </del>
          )
        }
        return (
          <span
            key={idx}
            data-diff-kind="missing"
            title="Expected"
            className="rounded px-1 py-0.5 border border-dashed border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-medium"
          >
            {seg.text}
          </span>
        )
      })}
    </div>
  )
}
