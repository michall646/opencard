import { useState } from 'react'
import { Check, ChevronDown, RotateCcw, ShieldCheck, ShieldOff, Trash2 } from 'lucide-react'
import {
  BufferedNumberInput,
  CompactUnitInput,
  DailyCardGoalControl,
  SettingRow,
  SettingsGroup,
  SettingsSlider,
} from '@/components/settings/SettingsPrimitives'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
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
  highlightedSettingId?: string | null
}

export function StatsSettingsTab({
  stats,
  dailyCardGoal,
  onChangeStats,
  onChangeDailyCardGoal,
  historyCounts,
  highlightedSettingId,
}: StatsSettingsTabProps) {
  const [confirmClear, setConfirmClear] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [clearedNotice, setClearedNotice] = useState(false)
  const [privacyPolicyExpanded, setPrivacyPolicyExpanded] = useState(false)

  const privacyPolicyOpen =
    privacyPolicyExpanded || highlightedSettingId === 'privacy-policy'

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
    <div className="space-y-6">
      {/* Study Goals (top of section for immediate visibility) */}
      <SettingsGroup
        title="Study Goals"
        description="Daily targets and retention benchmarks shown across Overview and charts."
        settingId="goal-targets"
        highlighted={highlightedSettingId === 'goal-targets'}
      >
        <DailyCardGoalControl
          value={dailyCardGoal}
          onChange={onChangeDailyCardGoal}
          inputId="stats-daily-card-goal"
          description="Target flashcards reviewed per day."
        />

        {/* Daily Study Minutes */}
        <div className="px-3.5 py-3.5 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <label
                htmlFor="stats-daily-minutes-input"
                className="text-xs font-medium text-foreground"
              >
                Daily study minutes
              </label>
              <p className="text-[11px] text-muted-foreground">
                Target active study time per day.
              </p>
            </div>

            <CompactUnitInput
              id="stats-daily-minutes-input"
              aria-label="Daily study minutes goal"
              min={1}
              max={600}
              unit="min"
              value={stats.dailyMinutesGoal}
              onCommit={(v) => update({ dailyMinutesGoal: Math.round(v) })}
            />
          </div>

          <div className="space-y-1">
            <SettingsSlider
              min={5}
              max={120}
              step={5}
              aria-label="Daily study minutes goal slider"
              value={stats.dailyMinutesGoal}
              onValueChange={(v) => update({ dailyMinutesGoal: Math.round(v) })}
            />
            <div className="flex justify-between text-[10px] text-muted-foreground/80 tabular-nums px-1.5">
              <span>5m</span>
              <span>120m</span>
            </div>
          </div>
        </div>

        {/* Weekly Study Days */}
        <div className="px-3.5 py-3.5 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <span className="text-xs font-medium text-foreground">
                Weekly study days
              </span>
              <p className="text-[11px] text-muted-foreground">
                Days per week required to stay on pace.
              </p>
            </div>

            <span className="text-xs font-semibold tabular-nums text-foreground shrink-0 pt-0.5">
              {stats.weeklyDaysGoal} / 7 days
            </span>
          </div>

          <div className="space-y-1">
            <div className="grid grid-cols-7 gap-1.5 px-1.5">
              {[1, 2, 3, 4, 5, 6, 7].map((day) => {
                const filled = day <= stats.weeklyDaysGoal
                return (
                  <button
                    key={day}
                    type="button"
                    aria-label={`Set weekly goal to ${day} days`}
                    aria-pressed={day === stats.weeklyDaysGoal}
                    onClick={() => update({ weeklyDaysGoal: day })}
                    className="group py-2 flex items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                  >
                    <span
                      className={cn(
                        'h-1.5 w-full rounded-full transition-colors',
                        filled
                          ? 'bg-primary'
                          : 'bg-foreground/15 group-hover:bg-foreground/30',
                      )}
                    />
                  </button>
                )
              })}
            </div>
            <div className="flex justify-between text-[10px] text-muted-foreground/80 tabular-nums px-1.5">
              <span>1 day</span>
              <span>7 days</span>
            </div>
          </div>
        </div>

        {/* Target Retention Benchmark */}
        <div className="px-3.5 py-3.5 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <label
                htmlFor="stats-retention-input"
                className="text-xs font-medium text-foreground"
              >
                Target retention benchmark
              </label>
              <p className="text-[11px] text-muted-foreground">
                Benchmark line overlaid on retention charts.
              </p>
            </div>

            <CompactUnitInput
              id="stats-retention-input"
              aria-label="Target retention benchmark"
              min={70}
              max={99}
              unit="%"
              value={stats.targetRetentionPercent}
              onCommit={(v) =>
                update({ targetRetentionPercent: Math.round(v) })
              }
            />
          </div>

          <div className="space-y-1">
            <SettingsSlider
              min={70}
              max={99}
              step={1}
              aria-label="Target retention benchmark slider"
              value={stats.targetRetentionPercent}
              onValueChange={(v) =>
                update({ targetRetentionPercent: Math.round(v) })
              }
            />
            <div className="flex justify-between text-[10px] text-muted-foreground/80 tabular-nums px-1.5">
              <span>70%</span>
              <span>99%</span>
            </div>
          </div>
        </div>
      </SettingsGroup>

      {/* Master Tracking Toggle */}
      <SettingsGroup
        title="Activity Tracking"
        settingId="tracking-enabled"
        highlighted={highlightedSettingId === 'tracking-enabled'}
      >
        <SettingRow
          label="Enable study statistics & activity tracking"
          htmlFor="stats-tracking-enabled"
          inlineControl
          description="Pausing stops recording new review, Pomodoro, and exam history logs while keeping FSRS card scheduling working."
        >
          <Switch
            id="stats-tracking-enabled"
            aria-label="Enable study statistics and activity tracking"
            checked={stats.trackingEnabled}
            onCheckedChange={(checked) => update({ trackingEnabled: checked })}
          />
        </SettingRow>

        {masterPaused && (
          <div className="px-3.5 py-2.5 flex items-center gap-2 text-[11px] text-muted-foreground bg-muted/35">
            <ShieldOff className="size-3.5 shrink-0 text-warning" />
            <span>
              Activity logging is paused. Spaced repetition intervals continue
              updating normally.
            </span>
          </div>
        )}
      </SettingsGroup>

      {/* Granular Privacy Toggles */}
      <SettingsGroup
        title="Privacy & Analytics Controls"
        settingId="privacy-controls"
        highlighted={highlightedSettingId === 'privacy-controls'}
      >
        <SettingRow
          label="Track response timing"
          htmlFor="stats-track-response"
          inlineControl
          disabled={masterPaused}
          description="Record per-card thinking time (when off, elapsed time is saved as 0)."
        >
          <Switch
            id="stats-track-response"
            aria-label="Track response timing"
            disabled={masterPaused}
            checked={stats.trackResponseTime}
            onCheckedChange={(checked) =>
              update({ trackResponseTime: checked })
            }
          />
        </SettingRow>

        <SettingRow
          label="Show session & fatigue analytics"
          htmlFor="stats-session-analytics"
          inlineControl
          description="Compute and display study sessions, fatigue curves, and behavioral tendencies."
        >
          <Switch
            id="stats-session-analytics"
            aria-label="Show session and fatigue analytics"
            checked={stats.trackSessionAnalytics}
            onCheckedChange={(checked) =>
              update({ trackSessionAnalytics: checked })
            }
          />
        </SettingRow>

        <SettingRow
          label="Track Pomodoro & Exam history"
          htmlFor="stats-track-pomo"
          inlineControl
          disabled={masterPaused}
          description="Record completed Pomodoro focus blocks and Practice Quiz history."
        >
          <Switch
            id="stats-track-pomo"
            aria-label="Track Pomodoro and Exam history"
            disabled={masterPaused}
            checked={stats.trackPomodoroAndExams}
            onCheckedChange={(checked) =>
              update({ trackPomodoroAndExams: checked })
            }
          />
        </SettingRow>

        <SettingRow
          label="Show streaks & goals on Overview"
          htmlFor="stats-show-streaks"
          inlineControl
          description="Display daily/weekly goal progress and streak counters on Flashcards Overview."
        >
          <Switch
            id="stats-show-streaks"
            aria-label="Show streaks and goals on Overview"
            checked={stats.showStreaksAndGoals}
            onCheckedChange={(checked) =>
              update({ showStreaksAndGoals: checked })
            }
          />
        </SettingRow>
      </SettingsGroup>

      {/* Calibration */}
      <SettingsGroup
        title="Calibration"
        settingId="stats-calibration"
        highlighted={highlightedSettingId === 'stats-calibration'}
      >
        <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="block text-xs font-medium text-foreground">
              Idle time outlier cap (seconds)
            </span>
            <BufferedNumberInput
              min={30}
              max={300}
              value={stats.idleCapSeconds}
              onCommit={(v) => update({ idleCapSeconds: Math.round(v) })}
            />
            <span className="block text-[11px] text-muted-foreground">
              Caps per-card time (30–300s) to ignore AFK pauses
            </span>
          </label>

          <label className="space-y-1">
            <span className="block text-xs font-medium text-foreground">
              Session inactivity gap (minutes)
            </span>
            <BufferedNumberInput
              min={5}
              max={60}
              value={stats.sessionGapMinutes}
              onCommit={(v) => update({ sessionGapMinutes: Math.round(v) })}
            />
            <span className="block text-[11px] text-muted-foreground">
              Inactivity longer than this (5–60m) splits sessions
            </span>
          </label>
        </div>
      </SettingsGroup>

      {/* Danger / Privacy Action */}
      <SettingsGroup
        title="Clear Study & Stats History"
        variant="danger"
        settingId="clear-stats-history"
        highlighted={highlightedSettingId === 'clear-stats-history'}
      >
        <div className="p-3.5 space-y-2.5">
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
            <div className="flex items-center gap-1.5 text-xs text-success font-medium">
              <Check className="size-3.5" />
              <span>Study &amp; stats history cleared.</span>
            </div>
          )}

          {!confirmClear ? (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 border-destructive/50 text-destructive hover:bg-destructive/10 min-h-10 sm:min-h-8"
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
                className="min-h-10 sm:min-h-8"
                disabled={clearing}
                onClick={() => void handleClearHistory()}
              >
                {clearing ? 'Clearing...' : 'Confirm Clear History'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="min-h-10 sm:min-h-8"
                disabled={clearing}
                onClick={() => setConfirmClear(false)}
              >
                Cancel
              </Button>
            </div>
          )}
        </div>
      </SettingsGroup>

      {/* Privacy Policy & License */}
      <SettingsGroup
        settingId="privacy-policy"
        highlighted={highlightedSettingId === 'privacy-policy'}
      >
        <button
          type="button"
          aria-expanded={privacyPolicyOpen}
          data-testid="privacy-policy-toggle"
          onClick={() => setPrivacyPolicyExpanded((v) => !v)}
          className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:bg-accent/35 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="size-4 text-muted-foreground shrink-0" />
            <div>
              <div className="text-xs font-medium text-foreground">
                Privacy Policy &amp; License
              </div>
              <div className="text-[11px] text-muted-foreground">
                Local-first storage, optional external connections, and MIT License
              </div>
            </div>
          </div>
          <ChevronDown
            className={cn(
              'size-4 text-muted-foreground transition-transform shrink-0',
              privacyPolicyOpen && 'rotate-180',
            )}
          />
        </button>

        {privacyPolicyOpen && (
          <div
            data-testid="privacy-policy-content"
            className="p-3.5 space-y-2.5 text-xs text-muted-foreground leading-relaxed"
          >
            <p>
              <strong className="text-foreground">Local-First Storage:</strong>{' '}
              Notes, flashcards, schedules, and media are stored locally in your
              browser&apos;s IndexedDB and{' '}
              <code className="rounded bg-muted px-1 py-0.5 text-[11px]">
                localStorage
              </code>{' '}
              with zero central accounts, telemetry, or tracking cookies.
            </p>
            <p>
              <strong className="text-foreground">
                Optional External Connections:
              </strong>{' '}
              Network requests only occur if you enable GitHub BYOS sync (
              <code className="rounded bg-muted px-1 py-0.5 text-[11px]">
                api.github.com
              </code>
              ), configure an AI provider (BYOK), or opt in to online Google
              Fonts.
            </p>
            <p>
              <strong className="text-foreground">Your Controls:</strong> Export
              backups anytime in <em>Data &amp; More</em>, pause or clear study
              history above, or erase all local workspace data in{' '}
              <em>Data &amp; More → Clear Local Workspace</em>.
            </p>
            <p>
              <strong className="text-foreground">
                Open-Source License &amp; AI Notice:
              </strong>{' '}
              Licensed under the{' '}
              <strong className="text-foreground">MIT License</strong> and
              provided &ldquo;AS IS&rdquo; without warranty. AI-generated
              explanations and cards come from third-party models and should be
              verified.
            </p>
          </div>
        )}
      </SettingsGroup>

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
