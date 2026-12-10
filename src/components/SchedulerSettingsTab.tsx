import { useMemo, useState } from 'react'
import { ChevronRight, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { simulateSchedulerPreview } from '@/lib/fsrsEngine'
import {
  DEFAULT_SETTINGS,
  inspectCustomWeights,
  parseStepUnits,
  SCHEDULER_PRESETS,
  type LeechAction,
  type NewReviewMix,
  type ReviewOrder,
  type SchedulerSettings,
} from '@/lib/settingsStore'
import { cn } from '@/lib/utils'

interface SchedulerSettingsTabProps {
  scheduler: SchedulerSettings
  onChange: (next: SchedulerSettings) => void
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
        if (raw.trim() !== '' && Number.isFinite(num) && num >= min && num <= max) {
          onCommit(num)
        }
      }}
      className={className}
    />
  )
}

function SegmentedOptionRow<T extends string>({
  options,
  value,
  onSelect,
  gridClassName,
}: {
  options: Array<[T, string]>
  value: T
  onSelect: (val: T) => void
  gridClassName?: string
}) {
  return (
    <div
      className={cn(
        'grid gap-1 rounded-lg border bg-muted/35 p-1',
        gridClassName,
      )}
      style={
        gridClassName
          ? undefined
          : { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }
      }
    >
      {options.map(([val, label]) => {
        const active = value === val
        return (
          <button
            key={val}
            type="button"
            onClick={() => onSelect(val)}
            className={cn(
              'rounded-md py-2 sm:py-1.5 text-xs font-medium transition-colors cursor-pointer truncate px-2',
              active
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {label}
          </button>
        )
      })}
    </div>
  )
}

export function SchedulerSettingsTab({
  scheduler,
  onChange,
}: SchedulerSettingsTabProps) {
  const [showAdvanced, setShowAdvanced] = useState(false)

  const preview = useMemo(
    () => simulateSchedulerPreview(scheduler),
    [scheduler],
  )
  const learningValid = useMemo(
    () => parseStepUnits(scheduler.learningSteps).length > 0,
    [scheduler.learningSteps],
  )
  const relearningValid = useMemo(
    () => parseStepUnits(scheduler.relearningSteps).length > 0,
    [scheduler.relearningSteps],
  )
  const weightInfo = useMemo(
    () => inspectCustomWeights(scheduler.customWeights),
    [scheduler.customWeights],
  )

  function update(patch: Partial<SchedulerSettings>) {
    onChange({ ...scheduler, ...patch })
  }

  function isPresetActive(patch: Partial<SchedulerSettings>): boolean {
    return Object.entries(patch).every(
      ([key, val]) => scheduler[key as keyof SchedulerSettings] === val,
    )
  }

  const retentionPercent = Math.round(scheduler.requestRetention * 100)
  const goodAfterFirst = preview.goodPath[1]?.interval

  return (
    <div className="space-y-5">
      {/* Presets + Compact Preview */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 rounded-lg border bg-muted/35 p-1">
          {SCHEDULER_PRESETS.map((preset) => {
            const active = isPresetActive(preset.patch)
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                onClick={() => update(preset.patch)}
                className={cn(
                  'rounded-md py-2 sm:py-1.5 px-2 text-xs font-medium transition-colors cursor-pointer truncate',
                  active
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {preset.label}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground/80">New card:</span>
          {preview.firstReview.map((item) => (
            <span key={item.label} className="tabular-nums">
              {item.label}{' '}
              <span className="text-foreground font-medium">{item.interval}</span>
            </span>
          ))}
          {goodAfterFirst && (
            <span className="tabular-nums text-muted-foreground/80">
              · 2nd Good{' '}
              <span className="text-foreground font-medium">{goodAfterFirst}</span>
            </span>
          )}
        </div>
      </div>

      {/* Retention */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-foreground">
            Target Retention
          </span>
          <span className="text-xs font-semibold tabular-nums text-foreground">
            {retentionPercent}%
          </span>
        </div>
        <input
          type="range"
          min={75}
          max={97}
          step={1}
          value={retentionPercent}
          onChange={(e) =>
            update({ requestRetention: Number(e.target.value) / 100 })
          }
          className="w-full accent-primary cursor-pointer"
        />
        <div className="flex justify-between text-[11px] text-muted-foreground">
          <span>Fewer reviews</span>
          <span>Higher recall</span>
        </div>
      </div>

      {/* Daily Limits */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="space-y-1.5">
          <span className="block text-xs font-medium text-foreground">
            New cards / day
          </span>
          <BufferedNumberInput
            min={0}
            max={9999}
            value={scheduler.dailyNewLimit}
            onCommit={(v) => update({ dailyNewLimit: Math.round(v) })}
            className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 text-base sm:text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring"
          />
          <span className="block text-[11px] text-muted-foreground">
            0 for unlimited
          </span>
        </label>

        <label className="space-y-1.5">
          <span className="block text-xs font-medium text-foreground">
            Max reviews / day
          </span>
          <BufferedNumberInput
            min={0}
            max={9999}
            value={scheduler.dailyReviewLimit}
            onCommit={(v) => update({ dailyReviewLimit: Math.round(v) })}
            className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 text-base sm:text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring"
          />
          <span className="block text-[11px] text-muted-foreground">
            0 for unlimited
          </span>
        </label>
      </div>

      {/* Queue Order */}
      <div className="space-y-3">
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-foreground">
            Queue Order
          </span>
          <SegmentedOptionRow<ReviewOrder>
            value={scheduler.reviewOrder}
            onSelect={(val) => update({ reviewOrder: val })}
            gridClassName="grid-cols-1 sm:grid-cols-3"
            options={[
              ['random', 'Random'],
              ['due_oldest', 'Most Overdue'],
              ['shortest_interval', 'Shortest Interval'],
            ]}
          />
          <span className="block text-[11px] text-muted-foreground">
            {scheduler.reviewOrder === 'random'
              ? 'Picks due & overdue cards in a random order each study session.'
              : scheduler.reviewOrder === 'due_oldest'
                ? 'Prioritizes cards that have been overdue the longest.'
                : 'Starts with shorter-interval cards first.'}
          </span>
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-foreground">
            New vs Review Mix
          </span>
          <SegmentedOptionRow<NewReviewMix>
            value={scheduler.newReviewMix}
            onSelect={(val) => update({ newReviewMix: val })}
            gridClassName="grid-cols-1 sm:grid-cols-3"
            options={[
              ['reviews_first', 'Reviews First'],
              ['interleave', 'Mixed'],
              ['new_first', 'New First'],
            ]}
          />
        </div>
      </div>

      {/* Learning Steps */}
      <div className="space-y-3 border-t pt-4">
        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div className="min-w-0">
            <div className="text-xs font-medium text-foreground">
              Short-term learning steps
            </div>
            <div className="text-[11px] text-muted-foreground">
              Same-day warm-up steps (e.g. 1m, 10m) before multi-day intervals.
            </div>
          </div>
          <input
            type="checkbox"
            checked={scheduler.enableShortTerm}
            onChange={(e) => update({ enableShortTerm: e.target.checked })}
            className="accent-primary size-5 sm:size-4 shrink-0"
          />
        </label>

        {scheduler.enableShortTerm && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-muted-foreground">
                Learning steps
              </span>
              <input
                value={scheduler.learningSteps}
                onChange={(e) => update({ learningSteps: e.target.value })}
                placeholder="1m, 10m"
                className={cn(
                  'w-full h-10 sm:h-9 rounded-md border bg-background px-2.5 py-1.5 text-base sm:text-xs font-mono outline-none focus:ring-2 focus:ring-ring',
                  !learningValid && 'border-destructive',
                )}
              />
              {!learningValid && (
                <span className="block text-[10px] text-destructive">
                  Use m, h, or d units (e.g. 1m, 10m)
                </span>
              )}
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-muted-foreground">
                Relearning steps
              </span>
              <input
                value={scheduler.relearningSteps}
                onChange={(e) => update({ relearningSteps: e.target.value })}
                placeholder="10m"
                className={cn(
                  'w-full h-10 sm:h-9 rounded-md border bg-background px-2.5 py-1.5 text-base sm:text-xs font-mono outline-none focus:ring-2 focus:ring-ring',
                  !relearningValid && 'border-destructive',
                )}
              />
              {!relearningValid && (
                <span className="block text-[10px] text-destructive">
                  Use m, h, or d units (e.g. 10m)
                </span>
              )}
            </label>
          </div>
        )}
      </div>

      {/* Advanced Options (collapsed by default) */}
      <div className="border-t pt-3 space-y-4">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="flex items-center gap-1.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
        >
          <ChevronRight
            className={cn(
              'size-3.5 transition-transform',
              showAdvanced && 'rotate-90',
            )}
          />
          <span>Advanced options</span>
        </button>

        {showAdvanced && (
          <div className="space-y-4 pl-1">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-muted-foreground">
                  Max interval (days)
                </span>
                <BufferedNumberInput
                  min={1}
                  max={36500}
                  value={scheduler.maximumInterval}
                  onCommit={(v) => update({ maximumInterval: Math.round(v) })}
                  className="w-full h-10 sm:h-9 rounded-md border bg-background px-2.5 py-1.5 text-base sm:text-xs tabular-nums outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-muted-foreground">
                  Next day starts at
                </span>
                <select
                  value={scheduler.dayStartHour}
                  onChange={(e) =>
                    update({ dayStartHour: Number(e.target.value) })
                  }
                  className="w-full h-10 sm:h-9 rounded-md border bg-background px-2 py-1.5 text-base sm:text-xs outline-none focus:ring-2 focus:ring-ring"
                >
                  {[0, 1, 2, 3, 4, 5, 6].map((h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, '0')}:00
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-muted-foreground">
                  In-session limit (min)
                </span>
                <BufferedNumberInput
                  min={0}
                  max={180}
                  value={scheduler.inSessionLimitMinutes}
                  onCommit={(v) =>
                    update({ inSessionLimitMinutes: Math.round(v) })
                  }
                  className="w-full h-10 sm:h-9 rounded-md border bg-background px-2.5 py-1.5 text-base sm:text-xs tabular-nums outline-none focus:ring-2 focus:ring-ring"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-muted-foreground">
                  Leech threshold (0 = off)
                </span>
                <BufferedNumberInput
                  min={0}
                  max={100}
                  value={scheduler.leechThreshold}
                  onCommit={(v) => update({ leechThreshold: Math.round(v) })}
                  className="w-full h-10 sm:h-9 rounded-md border bg-background px-2.5 py-1.5 text-base sm:text-xs tabular-nums outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <div className="space-y-1">
                <span className="block text-[11px] font-medium text-muted-foreground">
                  Leech action
                </span>
                <SegmentedOptionRow<LeechAction>
                  value={scheduler.leechAction}
                  onSelect={(val) => update({ leechAction: val })}
                  options={[
                    ['suspend', 'Suspend'],
                    ['warn', 'Warn'],
                  ]}
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <label className="flex items-center justify-between gap-4 cursor-pointer">
                <span className="text-xs text-foreground">
                  Bury sibling cards until tomorrow
                </span>
                <input
                  type="checkbox"
                  checked={scheduler.burySiblings}
                  onChange={(e) => update({ burySiblings: e.target.checked })}
                  className="accent-primary size-5 sm:size-4 shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-4 cursor-pointer">
                <span className="text-xs text-foreground">
                  Enable interval fuzzing
                </span>
                <input
                  type="checkbox"
                  checked={scheduler.enableFuzz}
                  onChange={(e) => update({ enableFuzz: e.target.checked })}
                  className="accent-primary size-5 sm:size-4 shrink-0"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-muted-foreground">
                  Custom FSRS weights (w)
                </span>
                <span
                  className={cn(
                    weightInfo.valid
                      ? 'text-muted-foreground'
                      : 'text-destructive',
                  )}
                >
                  {weightInfo.label}
                </span>
              </div>
              <textarea
                rows={2}
                value={scheduler.customWeights}
                onChange={(e) => update({ customWeights: e.target.value })}
                placeholder="Paste 17, 19, or 21 comma-separated weights..."
                className="w-full rounded-md border bg-background p-2 text-base sm:text-xs font-mono outline-none focus:ring-2 focus:ring-ring"
              />
            </label>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="pt-1">
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5 text-muted-foreground hover:text-foreground px-2"
          onClick={() => onChange(DEFAULT_SETTINGS.scheduler)}
        >
          <RotateCcw className="size-3.5" />
          <span>Reset defaults</span>
        </Button>
      </div>
    </div>
  )
}
