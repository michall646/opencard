import { useState } from 'react'
import { Check, RotateCcw, ShieldOff, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { db } from '@/db/database'
import { DEFAULT_SETTINGS, type StatsSettings } from '@/lib/settingsStore'
import { cn } from '@/lib/utils'

export interface StatsSettingsTabProps {
  stats: StatsSettings
  dailyCardGoal: number
  onChangeStats: (next: StatsSettings) => void
  onChangeDailyCardGoal: (next: number) => void
  historyCounts?: {
    reviews: number
    pomos: number
  }
}

function BufferedNumberInput({
  value,
  min,
  max,
  step = 1,
  onCommit,
  className,
}: {
  value: number
  min: number
  max: number
  step?: number
  onCommit: (next: number) => void
  className?: string
}) {
  const [text, setText] = useState(String(value))
  const [editing, setEditing] = useState(false)

  const displayValue = editing ? text : String(value)

  function commitValue(raw: string) {
    const num = Number(raw)
    if (!Number.isFinite(num) || raw.trim() === '') {
      setText(String(value))
      return
    }
    const clamped = Math.max(min, Math.min(max, num))
    setText(String(clamped))
    onCommit(clamped)
  }

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={displayValue}
      onFocus={() => {
        setText(String(value))
        setEditing(true)
      }}
      onBlur={(e) => {
        setEditing(false)
        commitValue(e.target.value)
      }}
      onChange={(e) => {
        const raw = e.target.value
        setText(raw)
        const num = Number(raw)
        if (
          raw.trim() !== '' &&
          Number.isFinite(num) &&
          num >= min &&
          num <= max
        ) {
          onCommit(num)
        }
      }}
      className={className}
    />
  )
}

export function StatsSettingsTab({
  stats,
  dailyCardGoal,
  onChangeStats,
  onChangeDailyCardGoal,
  historyCounts,
}: StatsSettingsTabProps) {
  const [confirmClear, setConfirmClear] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [clearedNotice, setClearedNotice] = useState(false)

  function update(patch: Partial<StatsSettings>) {
    onChangeStats({ ...stats, ...patch })
  }

  async function handleClearHistory() {
    setClearing(true)
    try {
      await db.transaction(
        'rw',
        [db.reviewLogs, db.pomoLogs, db.exams, db.examItems],
        async () => {
          await Promise.all([
            db.reviewLogs.clear(),
            db.pomoLogs.clear(),
            db.exams.clear(),
            db.examItems.clear(),
          ])
        },
      )
      setConfirmClear(false)
      setClearedNotice(true)
    } finally {
      setClearing(false)
    }
  }

  const masterPaused = !stats.trackingEnabled

  return (
    <div className="space-y-5">
      {/* Master Tracking Toggle */}
      <div className="rounded-lg border bg-card/60 p-4 space-y-2.5">
        <label className="flex items-start justify-between gap-4 cursor-pointer">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-foreground">
              Enable study statistics &amp; activity tracking
            </div>
            <div className="text-[11px] text-muted-foreground leading-relaxed">
              Pausing stops recording new review, Pomodoro, and exam history logs
              while keeping FSRS card scheduling working.
            </div>
          </div>
          <input
            type="checkbox"
            checked={stats.trackingEnabled}
            onChange={(e) => update({ trackingEnabled: e.target.checked })}
            className="accent-primary size-5 sm:size-4 shrink-0 mt-0.5"
          />
        </label>

        {masterPaused && (
          <div className="flex items-center gap-1.5 rounded-md bg-muted/50 px-2.5 py-1.5 text-[11px] text-muted-foreground">
            <ShieldOff className="size-3.5 shrink-0 text-amber-500" />
            <span>
              Activity logging is paused. Spaced repetition intervals continue
              updating normally.
            </span>
          </div>
        )}
      </div>

      {/* Granular Privacy Toggles */}
      <div className="space-y-3 border-t pt-4">
        <div className="text-xs font-medium text-foreground">
          Privacy &amp; Analytics Controls
        </div>

        <label
          className={cn(
            'flex items-center justify-between gap-4',
            masterPaused ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
          )}
        >
          <div className="min-w-0">
            <div className="text-xs font-medium text-foreground">
              Track response timing
            </div>
            <div className="text-[11px] text-muted-foreground">
              Record per-card thinking time (when off, elapsed time is saved as
              0).
            </div>
          </div>
          <input
            type="checkbox"
            disabled={masterPaused}
            checked={stats.trackResponseTime}
            onChange={(e) => update({ trackResponseTime: e.target.checked })}
            className="accent-primary size-5 sm:size-4 shrink-0"
          />
        </label>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div className="min-w-0">
            <div className="text-xs font-medium text-foreground">
              Show session &amp; fatigue analytics
            </div>
            <div className="text-[11px] text-muted-foreground">
              Compute and display study sessions, fatigue curves, and behavioral
              tendencies.
            </div>
          </div>
          <input
            type="checkbox"
            checked={stats.trackSessionAnalytics}
            onChange={(e) =>
              update({ trackSessionAnalytics: e.target.checked })
            }
            className="accent-primary size-5 sm:size-4 shrink-0"
          />
        </label>

        <label
          className={cn(
            'flex items-center justify-between gap-4',
            masterPaused ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
          )}
        >
          <div className="min-w-0">
            <div className="text-xs font-medium text-foreground">
              Track Pomodoro &amp; Exam history
            </div>
            <div className="text-[11px] text-muted-foreground">
              Record completed Pomodoro focus blocks and Practice Quiz history.
            </div>
          </div>
          <input
            type="checkbox"
            disabled={masterPaused}
            checked={stats.trackPomodoroAndExams}
            onChange={(e) =>
              update({ trackPomodoroAndExams: e.target.checked })
            }
            className="accent-primary size-5 sm:size-4 shrink-0"
          />
        </label>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div className="min-w-0">
            <div className="text-xs font-medium text-foreground">
              Show streaks &amp; goals on Overview
            </div>
            <div className="text-[11px] text-muted-foreground">
              Display daily/weekly goal progress and streak counters on
              Flashcards Overview.
            </div>
          </div>
          <input
            type="checkbox"
            checked={stats.showStreaksAndGoals}
            onChange={(e) => update({ showStreaksAndGoals: e.target.checked })}
            className="accent-primary size-5 sm:size-4 shrink-0"
          />
        </label>
      </div>

      {/* Goal Targets */}
      <div className="space-y-3 border-t pt-4">
        <div className="text-xs font-medium text-foreground">Goal Targets</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1.5">
            <span className="block text-xs font-medium text-foreground">
              Daily card goal
            </span>
            <BufferedNumberInput
              min={1}
              max={1000}
              value={dailyCardGoal}
              onCommit={(v) => onChangeDailyCardGoal(Math.round(v))}
              className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 text-base sm:text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring"
            />
            <span className="block text-[11px] text-muted-foreground">
              Synced with Profile daily goal
            </span>
          </label>

          <label className="space-y-1.5">
            <span className="block text-xs font-medium text-foreground">
              Daily study minutes goal
            </span>
            <BufferedNumberInput
              min={1}
              max={600}
              value={stats.dailyMinutesGoal}
              onCommit={(v) => update({ dailyMinutesGoal: Math.round(v) })}
              className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 text-base sm:text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring"
            />
            <span className="block text-[11px] text-muted-foreground">
              Target active study time per day
            </span>
          </label>

          <label className="space-y-1.5">
            <span className="block text-xs font-medium text-foreground">
              Weekly study days goal
            </span>
            <BufferedNumberInput
              min={1}
              max={7}
              value={stats.weeklyDaysGoal}
              onCommit={(v) => update({ weeklyDaysGoal: Math.round(v) })}
              className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 text-base sm:text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring"
            />
            <span className="block text-[11px] text-muted-foreground">
              1 to 7 days per week
            </span>
          </label>

          <label className="space-y-1.5">
            <span className="block text-xs font-medium text-foreground">
              Target retention (%)
            </span>
            <BufferedNumberInput
              min={70}
              max={99}
              value={stats.targetRetentionPercent}
              onCommit={(v) =>
                update({ targetRetentionPercent: Math.round(v) })
              }
              className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 text-base sm:text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring"
            />
            <span className="block text-[11px] text-muted-foreground">
              Benchmark line on retention charts
            </span>
          </label>
        </div>
      </div>

      {/* Calibration */}
      <div className="space-y-3 border-t pt-4">
        <div className="text-xs font-medium text-foreground">Calibration</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1.5">
            <span className="block text-xs font-medium text-foreground">
              Idle time outlier cap (seconds)
            </span>
            <BufferedNumberInput
              min={30}
              max={300}
              value={stats.idleCapSeconds}
              onCommit={(v) => update({ idleCapSeconds: Math.round(v) })}
              className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 text-base sm:text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring"
            />
            <span className="block text-[11px] text-muted-foreground">
              Caps per-card time (30–300s) to ignore AFK pauses
            </span>
          </label>

          <label className="space-y-1.5">
            <span className="block text-xs font-medium text-foreground">
              Session inactivity gap (minutes)
            </span>
            <BufferedNumberInput
              min={5}
              max={60}
              value={stats.sessionGapMinutes}
              onCommit={(v) => update({ sessionGapMinutes: Math.round(v) })}
              className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 text-base sm:text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring"
            />
            <span className="block text-[11px] text-muted-foreground">
              Inactivity longer than this (5–60m) splits sessions
            </span>
          </label>
        </div>
      </div>

      {/* Danger / Privacy Action */}
      <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3.5 sm:p-4 space-y-2.5">
        <div className="text-xs font-semibold text-destructive">
          Clear Study &amp; Stats History
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Delete all recorded review logs, Pomodoro logs, and Practice Quiz
          history
          {historyCounts
            ? ` (${historyCounts.reviews} reviews, ${historyCounts.pomos} Pomodoro sessions)`
            : ''}
          . Your notes, flashcards, FSRS scheduling state, and exam plans will
          not be deleted.
        </p>

        {clearedNotice && (
          <div className="flex items-center gap-1.5 text-xs text-emerald-500 font-medium">
            <Check className="size-3.5" />
            <span>Study &amp; stats history cleared.</span>
          </div>
        )}

        {!confirmClear ? (
          <Button
            variant="outline"
            size="sm"
            className="h-9 sm:h-8 gap-1.5 border-destructive/50 text-destructive hover:bg-destructive/10"
            onClick={() => {
              setConfirmClear(true)
              setClearedNotice(false)
            }}
          >
            <Trash2 className="size-3.5" />
            <span>Clear Study &amp; Stats History</span>
          </Button>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="destructive"
              size="sm"
              className="h-9 sm:h-8"
              disabled={clearing}
              onClick={() => void handleClearHistory()}
            >
              {clearing ? 'Clearing...' : 'Confirm Clear History'}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-9 sm:h-8"
              disabled={clearing}
              onClick={() => setConfirmClear(false)}
            >
              Cancel
            </Button>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="pt-1">
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5 text-muted-foreground hover:text-foreground px-2"
          onClick={() => onChangeStats(DEFAULT_SETTINGS.stats)}
        >
          <RotateCcw className="size-3.5" />
          <span>Reset defaults</span>
        </Button>
      </div>
    </div>
  )
}
