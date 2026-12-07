import * as React from 'react'
import { cn } from '@/lib/utils'

export interface HeatmapDayItem {
  /** Date key in YYYY-MM-DD format */
  dateKey: string
  /** Optional formatted label for tooltip */
  dateLabel?: string
  /** Number of card reviews on this day */
  reviews: number
  /** Study minutes on this day */
  minutes: number
  /** Optional precomputed intensity level (0 = none, 1..4 = increasing activity) */
  level?: 0 | 1 | 2 | 3 | 4
  /** Optional precomputed daily goal completion flag */
  goalMet?: boolean
}

export interface ActivityHeatmapProps {
  days: HeatmapDayItem[]
  dailyCardGoal?: number
  dailyMinutesGoal?: number
  endDateKey?: string
  className?: string
}

interface GridCell {
  dateKey: string
  dateLabel: string
  reviews: number
  minutes: number
  level: 0 | 1 | 2 | 3 | 4
  goalMet: boolean
  inRange: boolean
  col: number
  row: number
}

const CELL_SIZE = 12
const CELL_GAP = 3
const STEP = CELL_SIZE + CELL_GAP
const LABEL_LEFT_WIDTH = 30
const HEADER_TOP_HEIGHT = 18
const ROWS = 7

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

const WEEKDAY_LABELS: Array<{ row: number; label: string }> = [
  { row: 1, label: 'Mon' },
  { row: 3, label: 'Wed' },
  { row: 5, label: 'Fri' },
]

const LEVEL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'fill-zinc-100 dark:fill-zinc-800/80 stroke-zinc-200/70 dark:stroke-zinc-700/40',
  1: 'fill-emerald-200 dark:fill-emerald-900/90 stroke-emerald-300/60 dark:stroke-emerald-800/60',
  2: 'fill-emerald-400 dark:fill-emerald-700 stroke-emerald-500/40 dark:stroke-emerald-600/50',
  3: 'fill-emerald-500 dark:fill-emerald-500 stroke-emerald-600/40 dark:stroke-emerald-400/40',
  4: 'fill-emerald-600 dark:fill-emerald-400 stroke-emerald-700/40 dark:stroke-emerald-300/50',
}

function parseLocalDate(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

function formatDateKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function formatReadableDate(date: Date): string {
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function computeLevel(
  reviews: number,
  minutes: number,
  dailyCardGoal: number,
  dailyMinutesGoal: number,
): 0 | 1 | 2 | 3 | 4 {
  if (reviews <= 0 && minutes <= 0) return 0
  const cardRatio = dailyCardGoal > 0 ? reviews / dailyCardGoal : 0
  const minRatio = dailyMinutesGoal > 0 ? minutes / dailyMinutesGoal : 0
  const ratio = Math.max(cardRatio, minRatio)
  if (ratio >= 1.75) return 4
  if (ratio >= 1.0) return 3
  if (ratio >= 0.45) return 2
  return 1
}

export function ActivityHeatmap({
  days,
  dailyCardGoal = 30,
  dailyMinutesGoal = 20,
  endDateKey,
  className,
}: ActivityHeatmapProps) {
  const [fallbackToday] = React.useState(() => {
    const now = new Date()
    now.setHours(0, 0, 0, 0)
    return now
  })
  const [hovered, setHovered] = React.useState<{
    cell: GridCell
    x: number
    y: number
  } | null>(null)

  const { cells, weekCount, monthLabels } = React.useMemo(() => {
    const byKey = new Map<string, HeatmapDayItem>()
    for (const item of days) {
      byKey.set(item.dateKey, item)
    }

    const endDate = endDateKey
      ? parseLocalDate(endDateKey)
      : days.length > 0
        ? parseLocalDate(days[days.length - 1].dateKey)
        : new Date(fallbackToday)
    endDate.setHours(0, 0, 0, 0)

    const rangeStart = new Date(endDate)
    rangeStart.setDate(rangeStart.getDate() - 364)

    const gridStart = new Date(rangeStart)
    gridStart.setDate(gridStart.getDate() - gridStart.getDay())

    const gridEnd = new Date(endDate)
    gridEnd.setDate(gridEnd.getDate() + (6 - gridEnd.getDay()))

    const builtCells: GridCell[] = []
    const months: Array<{ col: number; label: string }> = []
    let lastMonthCol = -4

    const cursor = new Date(gridStart)
    let index = 0

    while (cursor <= gridEnd) {
      const col = Math.floor(index / ROWS)
      const row = index % ROWS
      const key = formatDateKey(cursor)
      const inRange = cursor >= rangeStart && cursor <= endDate
      const existing = byKey.get(key)

      if (inRange && cursor.getDate() === 1 && col - lastMonthCol >= 3) {
        months.push({ col, label: MONTH_NAMES[cursor.getMonth()] })
        lastMonthCol = col
      } else if (index === 0 && inRange) {
        months.push({ col, label: MONTH_NAMES[cursor.getMonth()] })
        lastMonthCol = col
      }

      const reviews = existing?.reviews ?? 0
      const minutes = existing?.minutes ?? 0
      const goalMet =
        existing?.goalMet ??
        ((dailyCardGoal > 0 && reviews >= dailyCardGoal) ||
          (dailyMinutesGoal > 0 && minutes >= dailyMinutesGoal))
      const level =
        existing?.level ??
        computeLevel(reviews, minutes, dailyCardGoal, dailyMinutesGoal)

      builtCells.push({
        dateKey: key,
        dateLabel: existing?.dateLabel ?? formatReadableDate(cursor),
        reviews,
        minutes,
        level,
        goalMet,
        inRange,
        col,
        row,
      })

      cursor.setDate(cursor.getDate() + 1)
      index += 1
    }

    return {
      cells: builtCells,
      weekCount: Math.ceil(index / ROWS),
      monthLabels: months,
    }
  }, [days, dailyCardGoal, dailyMinutesGoal, endDateKey, fallbackToday])

  const svgWidth = LABEL_LEFT_WIDTH + weekCount * STEP
  const svgHeight = HEADER_TOP_HEIGHT + ROWS * STEP

  return (
    <div className={cn('relative select-none', className)}>
      <div className="overflow-x-auto pb-1">
        <div className="relative inline-block min-w-full">
          <svg
            width={svgWidth}
            height={svgHeight}
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="block overflow-visible"
            role="img"
            aria-label="365-day study activity heatmap"
          >
            {monthLabels.map((m) => (
              <text
                key={`${m.col}-${m.label}`}
                x={LABEL_LEFT_WIDTH + m.col * STEP}
                y={11}
                className="fill-muted-foreground text-[10px] font-medium"
              >
                {m.label}
              </text>
            ))}

            {WEEKDAY_LABELS.map((w) => (
              <text
                key={w.row}
                x={0}
                y={HEADER_TOP_HEIGHT + w.row * STEP + CELL_SIZE - 2}
                className="fill-muted-foreground text-[10px]"
              >
                {w.label}
              </text>
            ))}

            {cells.map((cell) => {
              if (!cell.inRange) {
                return null
              }
              const x = LABEL_LEFT_WIDTH + cell.col * STEP
              const y = HEADER_TOP_HEIGHT + cell.row * STEP
              const isSelected = hovered?.cell.dateKey === cell.dateKey

              return (
                <rect
                  key={cell.dateKey}
                  x={x}
                  y={y}
                  width={CELL_SIZE}
                  height={CELL_SIZE}
                  rx={2.5}
                  ry={2.5}
                  strokeWidth={isSelected ? 1.5 : 0.75}
                  tabIndex={0}
                  aria-label={`${cell.dateLabel}: ${cell.reviews} reviews, ${cell.minutes} minutes`}
                  className={cn(
                    'cursor-pointer transition-opacity outline-none',
                    LEVEL_CLASSES[cell.level],
                    isSelected && 'stroke-foreground opacity-100',
                  )}
                  onMouseEnter={() => setHovered({ cell, x, y })}
                  onMouseLeave={() =>
                    setHovered((prev) =>
                      prev?.cell.dateKey === cell.dateKey ? null : prev,
                    )
                  }
                  onFocus={() => setHovered({ cell, x, y })}
                  onBlur={() =>
                    setHovered((prev) =>
                      prev?.cell.dateKey === cell.dateKey ? null : prev,
                    )
                  }
                />
              )
            })}
          </svg>

          {hovered && (
            <div
              role="status"
              className="border-border bg-popover text-popover-foreground pointer-events-none absolute z-30 w-52 -translate-x-1/2 -translate-y-full rounded-lg border px-2.5 py-2 text-xs shadow-lg"
              style={{
                left: `${Math.min(
                  Math.max(hovered.x + CELL_SIZE / 2, 108),
                  svgWidth - 108,
                )}px`,
                top: `${Math.max(hovered.y - 6, 0)}px`,
              }}
            >
              <div className="font-medium">{hovered.cell.dateLabel}</div>
              <div className="text-muted-foreground mt-0.5 flex items-center justify-between gap-2 tabular-nums">
                <span>
                  {hovered.cell.reviews}{' '}
                  {hovered.cell.reviews === 1 ? 'review' : 'reviews'}
                </span>
                <span>{Math.round(hovered.cell.minutes)} min</span>
              </div>
              <div className="mt-1">
                {hovered.cell.goalMet ? (
                  <span className="inline-flex items-center rounded-sm bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                    Daily goal met
                  </span>
                ) : hovered.cell.reviews > 0 || hovered.cell.minutes > 0 ? (
                  <span className="bg-muted text-muted-foreground inline-flex items-center rounded-sm px-1.5 py-0.5 text-[10px] font-medium">
                    Below daily goal
                  </span>
                ) : (
                  <span className="bg-muted text-muted-foreground inline-flex items-center rounded-sm px-1.5 py-0.5 text-[10px] font-medium">
                    No activity
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="text-muted-foreground mt-2 flex items-center justify-between text-[11px]">
        <span>Last 365 days</span>
        <div className="flex items-center gap-1.5">
          <span>Less</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <svg key={lvl} width={11} height={11} aria-hidden="true">
              <rect
                x={0.5}
                y={0.5}
                width={10}
                height={10}
                rx={2}
                strokeWidth={0.75}
                className={LEVEL_CLASSES[lvl]}
              />
            </svg>
          ))}
          <span>More</span>
        </div>
      </div>
    </div>
  )
}
