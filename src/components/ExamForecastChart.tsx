import { useMemo } from 'react'
import { Flag } from 'lucide-react'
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
    <div className="rounded-lg border bg-background/60 p-3 space-y-2.5 min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-medium text-muted-foreground">
          Study Plan Forecast
        </span>
        <div className="flex items-center gap-3 text-muted-foreground tabular-nums">
          <span>Peak: {peakCount}/day</span>
          <span>Total: {totalReviews} reviews</span>
        </div>
      </div>

      <div className="w-full overflow-x-auto pb-1">
        <div
          className={cn(
            'flex items-end gap-1 pt-2 min-w-full w-max',
            compact ? 'h-24' : 'h-32',
          )}
        >
          {days.map((day) => {
            if (day.isExamDay) {
              return (
                <div
                  key={day.dayIndex}
                  title={`${day.label}: Exam Day`}
                  className="flex flex-col items-center justify-end h-full shrink-0 px-1.5 border-l border-emerald-500/40"
                >
                  <div className="flex flex-col items-center gap-0.5 text-emerald-500 pb-1">
                    <Flag className="size-3.5" />
                    <span className="text-[9px] font-medium">Exam</span>
                  </div>
                </div>
              )
            }

            const totalPct =
              day.count === 0
                ? 4
                : Math.max(10, Math.round((day.count / maxCount) * 100))
            const newRatio = day.count > 0 ? (day.newCount / day.count) * 100 : 0
            const reviewRatio = 100 - newRatio

            return (
              <div
                key={day.dayIndex}
                className={cn(
                  'group relative flex-1 min-w-[22px] shrink-0 h-full flex flex-col justify-end items-center rounded-t px-0.5',
                  day.isFinalReview && 'bg-violet-500/10',
                )}
                title={`${day.label}${day.isFinalReview ? ' (Final Review)' : ''}: ${day.count} total (${day.newCount} new · ${day.reviewCount} reviews)`}
              >
                {day.count > 0 && (
                  <span className="text-[9px] text-muted-foreground mb-0.5 tabular-nums leading-none">
                    {day.count}
                  </span>
                )}
                <div
                  style={{ height: `${totalPct}%` }}
                  className="w-full max-w-6 rounded-t-sm overflow-hidden flex flex-col justify-end"
                >
                  {day.count === 0 ? (
                    <div className="w-full h-full bg-muted/40" />
                  ) : (
                    <>
                      {day.reviewCount > 0 && (
                        <div
                          style={{ height: `${reviewRatio}%` }}
                          className={cn(
                            'w-full transition-all',
                            day.isFinalReview
                              ? 'bg-violet-500 group-hover:bg-violet-400'
                              : 'bg-amber-400/90 group-hover:bg-amber-400',
                          )}
                        />
                      )}
                      {day.newCount > 0 && (
                        <div
                          style={{ height: `${newRatio}%` }}
                          className={cn(
                            'w-full transition-all',
                            day.isFinalReview
                              ? 'bg-violet-300/80'
                              : 'bg-amber-600/75 group-hover:bg-amber-600',
                          )}
                        />
                      )}
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Phase & Date Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground border-t pt-1.5">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-xs bg-amber-600/75" />
            New
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-xs bg-amber-400/90" />
            Reviews
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-xs bg-violet-500" />
            Final Review
          </span>
        </div>
        <div className="flex items-center gap-2 tabular-nums">
          <span>{days[0]?.label}</span>
          <span>→</span>
          <span className="text-emerald-500 font-medium">
            {days[days.length - 1]?.label}
          </span>
        </div>
      </div>
    </div>
  )
}
