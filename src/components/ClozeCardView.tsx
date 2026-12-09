import { useMemo } from 'react'
import { FormattedText } from '@/components/FormattedText'
import {
  buildClozeSegments,
  buildClozeSegmentsFromPromptAnswer,
} from '@/lib/cardParser'
import { stripBlockPrefix } from '@/lib/markdownParser'
import { getRemColorConfig } from '@/lib/remAppearance'
import { cn } from '@/lib/utils'
import type { RemColor } from '@/types/domain'

interface ClozeCardViewProps {
  sourceText?: string | null
  prompt: string
  answer: string
  clozeIndex?: number | null
  revealed: boolean
  compact?: boolean
  accentColor?: RemColor | null
  className?: string
}

export function ClozeCardView({
  sourceText,
  prompt,
  answer,
  clozeIndex = 1,
  revealed,
  compact = false,
  accentColor = null,
  className,
}: ClozeCardViewProps) {
  const colorCfg = getRemColorConfig(accentColor)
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
              data-accent-color={colorCfg?.id}
              className={cn(
                'inline-flex items-baseline gap-1 rounded-md border border-dashed px-1.5 py-0.5 mx-0.5 text-[0.9em] font-normal select-none align-baseline',
                colorCfg?.dashedPillClass ?? 'cloze-slot-hidden-default',
              )}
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
            data-accent-color={colorCfg?.id}
            title={slotCount > 1 ? `Cloze c${seg.clozeIndex}` : undefined}
            className={cn(
              'inline rounded-md border px-1.5 py-0.5 mx-0.5 font-normal study-cloze-reveal',
              colorCfg?.pillClass ?? 'cloze-slot-revealed-default',
            )}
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
