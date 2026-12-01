import { useMemo } from 'react'
import { simulateExamForecast } from '@/lib/examForecast'
import { cn } from '@/lib/utils'
import type { Card, ExamIntensity } from '@/types/domain'

interface ExamForecastChartProps {
  cards: Card[]
  examDate: number
  intensity: ExamIntensity
  now: number
  compact?: boolean
}

export function ExamForecastChart({
  cards,
  examDate,
  intensity,
  now,
  compact = false,
}: ExamForecastChartProps) {
  const days = useMemo(
    () =>
      simulateExamForecast({
        cards,
        examDate,
        intensity,
        now,
      }),
    [cards, examDate, intensity, now],
  )

  const maxCount = useMemo(
    () => Math.max(1, ...days.map((d) => d.count)),
    [days],
  )

  const totalReviews = useMemo(
    () => days.reduce((sum, d) => sum + d.count, 0),
    [days],
  )

  const peakCount = useMemo(
    () => Math.max(0, ...days.map((d) => d.count)),
    [days],
  )

  if (cards.length === 0) {
    return (
      <div className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
        No active cards in this scope to forecast.
      </div>
    )
  }

  return (
    <div className="rounded-lg border bg-background/60 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-medium text-muted-foreground">
          Daily Review Forecast (est. &quot;Good&quot; pace)
        </span>
        <div className="flex items-center gap-3 text-muted-foreground tabular-nums">
          <span>Peak: {peakCount}/day</span>
          <span>Total: {totalReviews} reviews</span>
        </div>
      </div>

      <div
        className={cn(
          'flex items-end gap-1 pt-2',
          compact ? 'h-20' : 'h-28',
        )}
      >
        {days.map((day) => {
          const heightPct =
            day.count === 0 ? 4 : Math.max(10, Math.round((day.count / maxCount) * 100))

          return (
            <div
              key={day.dayIndex}
              className="group relative flex-1 min-w-[6px] h-full flex flex-col justify-end items-center"
              title={`${day.label}${day.isExamDay ? ' (Exam)' : ''}: ${day.count} review${day.count === 1 ? '' : 's'}`}
            >
              {days.length <= 16 && day.count > 0 && (
                <span className="text-[9px] text-muted-foreground mb-0.5 tabular-nums leading-none">
                  {day.count}
                </span>
              )}
              <div
                style={{ height: `${heightPct}%` }}
                className={cn(
                  'w-full max-w-6 rounded-t-sm transition-all',
                  day.count === 0
                    ? 'bg-muted/60'
                    : day.isExamDay
                      ? 'bg-amber-500/85 group-hover:bg-amber-500'
                      : day.isToday
                        ? 'bg-primary group-hover:bg-primary/90'
                        : 'bg-primary/65 group-hover:bg-primary',
                )}
              />
            </div>
          )
        })}
      </div>

      {/* X-axis markers */}
      <div className="flex items-center justify-between text-[10px] text-muted-foreground tabular-nums border-t pt-1.5">
        <span>{days[0]?.label}</span>
        {days.length > 4 && (
          <span>{days[Math.floor(days.length / 2)]?.label}</span>
        )}
        <span className="text-amber-500 font-medium">
          {days[days.length - 1]?.label}
          {days[days.length - 1]?.isExamDay ? ' (Exam)' : ''}
        </span>
      </div>
    </div>
  )
}
