import { useMemo, useState } from 'react'
import { ChevronRight, RotateCcw } from 'lucide-react'
import {
  BufferedNumberInput,
  SettingRow,
  SettingsGroup,
  SettingsSelect,
  SettingsSlider,
} from '@/components/settings/SettingsPrimitives'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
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
  forceExpandAdvanced?: boolean
  highlightedSettingId?: string | null
}

const REVIEW_ORDER_DESCRIPTIONS: Record<ReviewOrder, string> = {
  random: 'Picks due & overdue cards in a random order each study session.',
  document_order: 'Follows your document order.',
  due_oldest: 'Prioritizes cards that have been overdue the longest.',
  shortest_interval: 'Starts with shorter-interval cards first.',
}

export function SchedulerSettingsTab({
  scheduler,
  onChange,
  forceExpandAdvanced = false,
  highlightedSettingId,
}: SchedulerSettingsTabProps) {
  const [showAdvanced, setShowAdvanced] = useState(forceExpandAdvanced)
  const [prevForceExpand, setPrevForceExpand] = useState(forceExpandAdvanced)
  if (forceExpandAdvanced !== prevForceExpand) {
    setPrevForceExpand(forceExpandAdvanced)
    if (forceExpandAdvanced) setShowAdvanced(true)
  }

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

  const activePreset = SCHEDULER_PRESETS.find((preset) =>
    Object.entries(preset.patch).every(
      ([key, val]) => scheduler[key as keyof SchedulerSettings] === val,
    ),
  )

  const retentionPercent = Math.round(scheduler.requestRetention * 100)
  const goodAfterFirst = preview.goodPath[1]?.interval

  return (
    <div className="space-y-6">
      {/* Presets & Retention */}
      <SettingsGroup title="FSRS Scheduling">
        <SettingRow
          settingId="scheduler-preset"
          highlighted={highlightedSettingId === 'scheduler-preset'}
          label="Scheduler Preset"
          htmlFor="scheduler-preset-select"
          description={
            activePreset
              ? activePreset.description
              : 'Custom retention or learning step configuration.'
          }
        >
          <SettingsSelect
            id="scheduler-preset-select"
            aria-label="Scheduler Preset"
            value={activePreset?.id ?? 'custom'}
            onChange={(e) => {
              const found = SCHEDULER_PRESETS.find(
                (p) => p.id === e.target.value,
              )
              if (found) update(found.patch)
            }}
          >
            {SCHEDULER_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
            {!activePreset && <option value="custom">Custom</option>}
          </SettingsSelect>
        </SettingRow>

        <div
          data-setting-id="target-retention"
          className={cn(
            'px-3.5 py-3.5 space-y-2.5 transition-colors',
            highlightedSettingId === 'target-retention' &&
              'bg-primary/8 ring-2 ring-inset ring-primary/50',
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <label
                htmlFor="scheduler-retention-range"
                className="text-xs font-medium text-foreground"
              >
                Target Retention
              </label>
              <p className="text-[11px] text-muted-foreground">
                Desired recall probability when cards become due (75%–97%).
              </p>
            </div>
            <span className="text-xs font-semibold tabular-nums text-foreground shrink-0 pt-0.5">
              {retentionPercent}%
            </span>
          </div>

          <div className="space-y-2">
            <div className="space-y-1">
              <SettingsSlider
                id="scheduler-retention-range"
                aria-label="Target Retention"
                min={75}
                max={97}
                step={1}
                value={retentionPercent}
                onValueChange={(nextPct) =>
                  update({ requestRetention: nextPct / 100 })
                }
              />
              <div className="flex justify-between text-[10px] text-muted-foreground/80 tabular-nums px-1.5">
                <span>75% · Fewer reviews</span>
                <span>97% · Higher recall</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border bg-background/70 px-3 py-2 text-[11px] text-muted-foreground">
              <span className="font-medium text-foreground/80">
                New card preview:
              </span>
              {preview.firstReview.map((item) => (
                <span key={item.label} className="tabular-nums">
                  {item.label}{' '}
                  <span className="text-foreground font-medium">
                    {item.interval}
                  </span>
                </span>
              ))}
              {goodAfterFirst && (
                <span className="tabular-nums text-muted-foreground/80">
                  · 2nd Good{' '}
                  <span className="text-foreground font-medium">
                    {goodAfterFirst}
                  </span>
                </span>
              )}
            </div>
          </div>
        </div>
      </SettingsGroup>

      {/* Daily Limits & Queue */}
      <SettingsGroup title="Daily Limits & Queue">
        <div
          data-setting-id="daily-limits"
          className={cn(
            'p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 transition-colors',
            highlightedSettingId === 'daily-limits' &&
              'bg-primary/8 ring-2 ring-inset ring-primary/50',
          )}
        >
          <label className="space-y-1">
            <span className="block text-xs font-medium text-foreground">
              New cards / day
            </span>
            <BufferedNumberInput
              min={0}
              max={9999}
              value={scheduler.dailyNewLimit}
              onCommit={(v) => update({ dailyNewLimit: Math.round(v) })}
            />
            <span className="block text-[11px] text-muted-foreground">
              0 for unlimited
            </span>
          </label>

          <label className="space-y-1">
            <span className="block text-xs font-medium text-foreground">
              Max reviews / day
            </span>
            <BufferedNumberInput
              min={0}
              max={9999}
              value={scheduler.dailyReviewLimit}
              onCommit={(v) => update({ dailyReviewLimit: Math.round(v) })}
            />
            <span className="block text-[11px] text-muted-foreground">
              0 for unlimited
            </span>
          </label>
        </div>

        <SettingRow
          settingId="queue-order"
          highlighted={highlightedSettingId === 'queue-order'}
          label="Queue Order"
          htmlFor="scheduler-queue-order"
          description={REVIEW_ORDER_DESCRIPTIONS[scheduler.reviewOrder]}
        >
          <SettingsSelect
            id="scheduler-queue-order"
            aria-label="Queue Order"
            value={scheduler.reviewOrder}
            onChange={(e) =>
              update({ reviewOrder: e.target.value as ReviewOrder })
            }
          >
            <option value="random">Random</option>
            <option value="due_oldest">Most Overdue</option>
            <option value="shortest_interval">Shortest Interval</option>
          </SettingsSelect>
        </SettingRow>

        <SettingRow
          label="New vs Review Mix"
          htmlFor="scheduler-new-review-mix"
          description="Choose whether unseen cards appear before, after, or mixed with due reviews."
        >
          <SettingsSelect
            id="scheduler-new-review-mix"
            aria-label="New vs Review Mix"
            value={scheduler.newReviewMix}
            onChange={(e) =>
              update({ newReviewMix: e.target.value as NewReviewMix })
            }
          >
            <option value="reviews_first">Reviews First</option>
            <option value="interleave">Mixed</option>
            <option value="new_first">New First</option>
          </SettingsSelect>
        </SettingRow>
      </SettingsGroup>

      {/* Learning Steps */}
      <SettingsGroup
        title="Learning Steps"
        settingId="learning-steps"
        highlighted={highlightedSettingId === 'learning-steps'}
      >
        <SettingRow
          label="Short-term learning steps"
          htmlFor="scheduler-short-term"
          inlineControl
          description="Same-day warm-up steps (e.g. 1m, 10m) before multi-day intervals."
        >
          <Switch
            id="scheduler-short-term"
            aria-label="Short-term learning steps"
            checked={scheduler.enableShortTerm}
            onCheckedChange={(checked) =>
              update({ enableShortTerm: checked })
            }
          />
        </SettingRow>

        {scheduler.enableShortTerm && (
          <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-muted-foreground">
                Learning steps
              </span>
              <input
                value={scheduler.learningSteps}
                onChange={(e) => update({ learningSteps: e.target.value })}
                placeholder="1m, 10m"
                className={cn(
                  'w-full rounded-md border border-input bg-background px-2.5 py-1.5 min-h-10 sm:min-h-8 text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-ring',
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
                  'w-full rounded-md border border-input bg-background px-2.5 py-1.5 min-h-10 sm:min-h-8 text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-ring',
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
      </SettingsGroup>

      {/* Advanced Options (collapsed by default) */}
      <SettingsGroup>
        <button
          type="button"
          aria-expanded={showAdvanced}
          onClick={() => setShowAdvanced((v) => !v)}
          className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-xs font-medium text-foreground hover:bg-accent/35 transition-colors cursor-pointer"
        >
          <span>Advanced options</span>
          <ChevronRight
            className={cn(
              'size-4 text-muted-foreground transition-transform',
              showAdvanced && 'rotate-90',
            )}
          />
        </button>

        {showAdvanced && (
          <div className="divide-y divide-border/70">
            <div
              data-setting-id="advanced-scheduler"
              className={cn(
                'p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3 transition-colors',
                highlightedSettingId === 'advanced-scheduler' &&
                  'bg-primary/8 ring-2 ring-inset ring-primary/50',
              )}
            >
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-muted-foreground">
                  Max interval (days)
                </span>
                <BufferedNumberInput
                  min={1}
                  max={36500}
                  value={scheduler.maximumInterval}
                  onCommit={(v) => update({ maximumInterval: Math.round(v) })}
                  className="text-xs"
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-muted-foreground">
                  Next day starts at
                </span>
                <SettingsSelect
                  wrapperClassName="sm:w-full sm:min-w-0"
                  value={scheduler.dayStartHour}
                  onChange={(e) =>
                    update({ dayStartHour: Number(e.target.value) })
                  }
                >
                  {[0, 1, 2, 3, 4, 5, 6].map((h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, '0')}:00
                    </option>
                  ))}
                </SettingsSelect>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-muted-foreground">
                  In-session limit (min)
                </span>
                <BufferedNumberInput
                  min={5}
                  max={240}
                  value={scheduler.inSessionLimitMinutes}
                  onCommit={(v) =>
                    update({ inSessionLimitMinutes: Math.round(v) })
                  }
                  className="text-xs"
                />
              </label>
            </div>

            <div
              data-setting-id="leech-settings"
              className={cn(
                'p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 items-end transition-colors',
                highlightedSettingId === 'leech-settings' &&
                  'bg-primary/8 ring-2 ring-inset ring-primary/50',
              )}
            >
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-muted-foreground">
                  Leech threshold (0 = off)
                </span>
                <BufferedNumberInput
                  min={0}
                  max={100}
                  value={scheduler.leechThreshold}
                  onCommit={(v) => update({ leechThreshold: Math.round(v) })}
                  className="text-xs"
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-muted-foreground">
                  Leech action
                </span>
                <SettingsSelect
                  aria-label="Leech Action"
                  wrapperClassName="sm:w-full sm:min-w-0"
                  value={scheduler.leechAction}
                  onChange={(e) =>
                    update({ leechAction: e.target.value as LeechAction })
                  }
                >
                  <option value="suspend">Suspend</option>
                  <option value="warn">Warn</option>
                </SettingsSelect>
              </label>
            </div>

            <div
              data-setting-id="bury-siblings"
              className={cn(
                'divide-y divide-border/70 transition-colors',
                highlightedSettingId === 'bury-siblings' &&
                  'bg-primary/8 ring-2 ring-inset ring-primary/50',
              )}
            >
              <SettingRow
                label="Bury sibling cards until tomorrow"
                htmlFor="scheduler-bury-siblings"
                inlineControl
                description="Avoid seeing related clozes or siblings in the same study session."
              >
                <Switch
                  id="scheduler-bury-siblings"
                  aria-label="Bury sibling cards until tomorrow"
                  checked={scheduler.burySiblings}
                  onCheckedChange={(checked) =>
                    update({ burySiblings: checked })
                  }
                />
              </SettingRow>

              <SettingRow
                label="Enable interval fuzzing"
                htmlFor="scheduler-fuzz"
                inlineControl
                description="Slightly randomize long intervals so reviews spread evenly across days."
              >
                <Switch
                  id="scheduler-fuzz"
                  aria-label="Enable interval fuzzing"
                  checked={scheduler.enableFuzz}
                  onCheckedChange={(checked) => update({ enableFuzz: checked })}
                />
              </SettingRow>
            </div>

            <div
              data-setting-id="custom-weights"
              className={cn(
                'p-3.5 transition-colors',
                highlightedSettingId === 'custom-weights' &&
                  'bg-primary/8 ring-2 ring-inset ring-primary/50',
              )}
            >
              <label className="block space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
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
                  className="w-full rounded-md border border-input bg-background p-2 text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
            </div>
          </div>
        )}
      </SettingsGroup>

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
