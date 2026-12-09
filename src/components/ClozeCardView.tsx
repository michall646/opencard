import { useMemo } from 'react'
import { FormattedText } from '@/components/FormattedText'
import {
  buildClozeSegments,
  buildClozeSegmentsFromPromptAnswer,
} from '@/lib/cardParser'
import { stripBlockPrefix } from '@/lib/markdownParser'
import { cn } from '@/lib/utils'

interface ClozeCardViewProps {
  sourceText?: string | null
  prompt: string
  answer: string
  clozeIndex?: number | null
  revealed: boolean
  compact?: boolean
  className?: string
}

export function ClozeCardView({
  sourceText,
  prompt,
  answer,
  clozeIndex = 1,
  revealed,
  compact = false,
  className,
}: ClozeCardViewProps) {
  const { segments, slotCount } = useMemo(() => {
    const targetIdx = clozeIndex ?? 1
    let resolved = sourceText
      ? buildClozeSegments(stripBlockPrefix(sourceText).trim(), targetIdx)
      : []

    if (!resolved.some((seg) => seg.kind === 'slot')) {
      resolved = buildClozeSegmentsFromPromptAnswer(prompt, answer, targetIdx)
    }

    const slots = resolved.filter((seg) => seg.kind === 'slot').length
    return { segments: resolved, slotCount: slots }
  }, [sourceText, prompt, answer, clozeIndex])

  return (
    <span className={cn('inline leading-relaxed', className)} data-cloze-card>
      {segments.map((seg, i) => {
        if (seg.kind === 'text') {
          return (
            <FormattedText
              key={`txt-${i}`}
              text={seg.text}
              interactive={false}
              compact={compact}
            />
          )
        }

        if (!revealed) {
          return (
            <span
              key={`slot-${seg.slotIndex}`}
              data-cloze-slot="hidden"
              data-cloze-index={seg.clozeIndex}
              data-cloze-hint={seg.hint ?? undefined}
              className="inline-flex items-baseline gap-1 rounded-md border border-dashed border-primary/40 bg-primary/5 px-1.5 py-0.5 mx-0.5 text-[0.9em] font-normal text-primary/90 select-none align-baseline"
            >
              {seg.hint ? (
                <span className="italic">{seg.hint}</span>
              ) : (
                <span
                  aria-label="blank"
                  className="inline-block min-w-[1.75rem] text-center tracking-widest"
                >
                  …
                </span>
              )}
              {slotCount > 1 && (
                <span className="text-[0.68em] font-mono opacity-75">
                  c{seg.clozeIndex}
                </span>
              )}
            </span>
          )
        }

        return (
          <span
            key={`slot-${seg.slotIndex}`}
            data-cloze-slot="revealed"
            data-cloze-index={seg.clozeIndex}
            title={slotCount > 1 ? `Cloze c${seg.clozeIndex}` : undefined}
            className="inline rounded-md border border-emerald-500/30 bg-emerald-500/10 dark:bg-emerald-500/15 px-1.5 py-0.5 mx-0.5 font-normal text-emerald-700 dark:text-emerald-300 study-cloze-reveal"
          >
            <FormattedText
              text={seg.answer}
              interactive={false}
              compact={compact}
            />
          </span>
        )
      })}
    </span>
  )
}
