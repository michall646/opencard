import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  Compass,
  Copy,
  RotateCcw,
  Smartphone,
} from 'lucide-react'
import {
  DailyCardGoalControl,
  SettingRow,
  SettingsGroup,
  SettingsSelect,
} from '@/components/settings/SettingsPrimitives'
import { Button } from '@/components/ui/button'
import { LOCALE_OPTIONS } from '@/lib/i18n'
import { getOnboardingCopy } from '@/lib/onboarding/onboardingI18n'
import type { AppSettings, SupportedLocale } from '@/lib/settingsStore'
import type { SettingsTabId } from '@/lib/settingsSearchIndex'
import { cn } from '@/lib/utils'

const ANDROID_EDGE_TO_EDGE_FLAG =
  'chrome://flags/#web-app-short-edges-cutout-mode'

const ACCENT_COLORS: Array<{ color: string; label: string }> = [
  { color: '#10b981', label: 'Emerald' },
  { color: '#3b82f6', label: 'Blue' },
  { color: '#8b5cf6', label: 'Violet' },
  { color: '#f59e0b', label: 'Amber' },
  { color: '#ec4899', label: 'Pink' },
  { color: '#64748b', label: 'Slate' },
]

export interface GeneralSettingsTabProps {
  settings: AppSettings
  onUpdateSettings: (next: AppSettings) => void
  stats: {
    docs: number
    cards: number
    reviews: number
    focusMin: number
  }
  highlightedSettingId?: string | null
  onNavigateTab?: (tab: SettingsTabId) => void
  onClose?: () => void
  onReplayTour?: () => void
  onReplaySetup?: () => void
}

export function GeneralSettingsTab({
  settings,
  onUpdateSettings,
  stats,
  highlightedSettingId,
  onNavigateTab,
  onClose,
  onReplayTour,
  onReplaySetup,
}: GeneralSettingsTabProps) {
  const onboardingCopy = getOnboardingCopy(settings.language)
  const [copiedFlag, setCopiedFlag] = useState(false)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const isStandalonePwa =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone ===
        true)

  async function handleCopyFlag() {
    try {
      await navigator.clipboard?.writeText(ANDROID_EDGE_TO_EDGE_FLAG)
      setCopiedFlag(true)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedFlag(false)
        copyTimerRef.current = null
      }, 2000)
    } catch {
      // Clipboard API may be unavailable or denied; fail gracefully.
    }
  }

  return (
    <div className="space-y-6">
      <SettingsGroup title="Profile">
        {/* Profile Header + Workspace Summary */}
        <div className="p-3.5 space-y-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div
              style={{ backgroundColor: settings.profile.accentColor }}
              className="size-11 rounded-full flex items-center justify-center text-white font-semibold text-base shrink-0 shadow-2xs"
            >
              {(settings.profile.displayName || 'S')
                .trim()
                .slice(0, 2)
                .toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">
                {settings.profile.displayName || 'Student'}
              </div>
              <div className="text-xs text-muted-foreground truncate">
                {settings.profile.studyGoal || 'Daily Active Recall'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { label: 'Documents', value: stats.docs },
              { label: 'Flashcards', value: stats.cards },
              {
                label: 'Total Reviews',
                value: stats.reviews,
                paused: !settings.stats.trackingEnabled,
              },
              {
                label: 'Focus Mins',
                value: stats.focusMin,
                paused:
                  !settings.stats.trackingEnabled ||
                  !settings.stats.trackPomodoroAndExams,
              },
            ].map((s) => (
              <div
                key={s.label}
                className="rounded-md border bg-background/60 px-2.5 py-2 text-center"
              >
                <div className="text-base font-semibold tabular-nums">
                  {s.value}
                </div>
                <div className="text-[11px] text-muted-foreground truncate">
                  {s.label}
                  {s.paused ? ' (paused)' : ''}
                </div>
              </div>
            ))}
          </div>
        </div>

        <SettingRow
          settingId="display-name"
          highlighted={highlightedSettingId === 'display-name'}
          label="Display Name"
          htmlFor="settings-display-name"
          description="Shown in the sidebar header and study profile."
        >
          <input
            id="settings-display-name"
            value={settings.profile.displayName}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                profile: {
                  ...settings.profile,
                  displayName: e.target.value,
                },
              })
            }
            placeholder="Student"
            className="w-full sm:w-56 rounded-md border border-input bg-background px-3 py-1.5 min-h-10 sm:min-h-8 text-sm sm:text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </SettingRow>

        <SettingRow
          settingId="study-goal"
          highlighted={highlightedSettingId === 'study-goal'}
          label="Study Focus / Goal"
          htmlFor="settings-study-goal"
          description="Short personal tagline under your name."
        >
          <input
            id="settings-study-goal"
            value={settings.profile.studyGoal}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                profile: {
                  ...settings.profile,
                  studyGoal: e.target.value,
                },
              })
            }
            placeholder="Daily Active Recall"
            className="w-full sm:w-56 rounded-md border border-input bg-background px-3 py-1.5 min-h-10 sm:min-h-8 text-sm sm:text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </SettingRow>

        <SettingRow
          settingId="avatar-color"
          highlighted={highlightedSettingId === 'avatar-color'}
          label="Avatar Color"
          description="Badge tint for your profile initials."
        >
          <div className="flex flex-wrap items-center gap-2 py-0.5">
            {ACCENT_COLORS.map(({ color, label }) => {
              const selected = settings.profile.accentColor === color
              return (
                <button
                  key={color}
                  type="button"
                  title={label}
                  aria-label={`Avatar color ${label}`}
                  aria-pressed={selected}
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      profile: { ...settings.profile, accentColor: color },
                    })
                  }
                  style={{ backgroundColor: color }}
                  className={cn(
                    'size-7 sm:size-6 rounded-full cursor-pointer transition-transform flex items-center justify-center border border-foreground/15',
                    selected &&
                      'ring-2 ring-ring ring-offset-2 ring-offset-background scale-105',
                  )}
                >
                  {selected && <Check className="size-3.5 text-white" />}
                </button>
              )
            })}
          </div>
        </SettingRow>
      </SettingsGroup>

      {/* Prominent Daily Study Goal */}
      <SettingsGroup
        title="Daily Study Goal"
        settingId="daily-card-goal"
        highlighted={highlightedSettingId === 'daily-card-goal'}
      >
        <DailyCardGoalControl
          value={settings.profile.dailyCardGoal}
          onChange={(nextGoal) =>
            onUpdateSettings({
              ...settings,
              profile: { ...settings.profile, dailyCardGoal: nextGoal },
            })
          }
          inputId="general-daily-card-goal"
        />

        <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-muted/25 text-[11px] text-muted-foreground">
          <span className="tabular-nums">
            {settings.stats.dailyMinutesGoal} min/day ·{' '}
            {settings.stats.weeklyDaysGoal} days/wk ·{' '}
            {settings.stats.targetRetentionPercent}% retention benchmark
          </span>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('stats')}
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline cursor-pointer shrink-0"
            >
              <span>All study goals</span>
              <ArrowRight className="size-3" />
            </button>
          )}
        </div>
      </SettingsGroup>

      <SettingsGroup title="Language & Region">
        <SettingRow
          settingId="language"
          highlighted={highlightedSettingId === 'language'}
          label="Interface Language"
          htmlFor="settings-language"
          description="Controls navigation, buttons, and flashcard review labels."
        >
          <SettingsSelect
            id="settings-language"
            aria-label="Interface language"
            value={settings.language}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                language: e.target.value as SupportedLocale,
              })
            }
          >
            {LOCALE_OPTIONS.map((loc) => (
              <option key={loc.code} value={loc.code}>
                {loc.nativeName} ({loc.code.toUpperCase()})
              </option>
            ))}
          </SettingsSelect>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup
        title="Install App (PWA)"
        description="Use openCard offline from your home screen or desktop."
        settingId="pwa-install"
        highlighted={highlightedSettingId === 'pwa-install'}
      >
        <div
          data-testid="pwa-install-tips"
          className="p-3.5 space-y-3 text-xs text-muted-foreground leading-relaxed"
        >
          <div className="flex items-start gap-2.5">
            <Smartphone className="size-4 text-muted-foreground shrink-0 mt-0.5" />
            <p>
              {isStandalonePwa ? (
                <>
                  <strong className="text-foreground">Installed:</strong>{' '}
                  openCard is running as a standalone app.
                </>
              ) : (
                <>
                  Install from your browser menu (
                  <strong className="text-foreground">Install app</strong> /{' '}
                  <strong className="text-foreground">Add to Home screen</strong>{' '}
                  on Android Chrome, or{' '}
                  <strong className="text-foreground">
                    Share → Add to Home Screen
                  </strong>{' '}
                  on iOS Safari) for offline access and a dedicated app window.
                </>
              )}
            </p>
          </div>

          <div className="rounded-lg border bg-muted/35 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-foreground">
                Chrome on Android — Edge-to-Edge Tip
              </strong>
              <span className="rounded-full border border-border/70 bg-background/80 px-2 py-0.5 text-[10px] font-medium text-muted-foreground shrink-0">
                Experimental
              </span>
            </div>
            <p>
              Chrome on Android currently keeps installed standalone PWAs out of
              edge-to-edge mode by default, which shows a solid bar under the
              navigation area. For the best edge-to-edge experience:
            </p>
            <ol className="list-decimal pl-4 space-y-1">
              <li>
                Copy and open{' '}
                <code className="rounded bg-muted px-1 py-0.5 text-[11px] font-mono text-foreground">
                  {ANDROID_EDGE_TO_EDGE_FLAG}
                </code>{' '}
                in Chrome (or search{' '}
                <strong className="text-foreground">
                  Web App Short Edges Cutout Mode
                </strong>{' '}
                in{' '}
                <code className="rounded bg-muted px-1 py-0.5 text-[11px] font-mono text-foreground">
                  chrome://flags
                </code>
                ).
              </li>
              <li>
                Set it to{' '}
                <strong className="text-foreground">
                  Enabled (Standalone also enabled)
                </strong>{' '}
                (or <strong className="text-foreground">Enabled</strong> if only
                one option is shown).
              </li>
              <li>
                Tap <strong className="text-foreground">Relaunch</strong>, then
                reopen openCard from your home screen.
              </li>
            </ol>
            <div className="flex items-center justify-between gap-2 rounded-md border bg-background/80 px-2.5 py-1.5">
              <code className="text-[11px] font-mono text-foreground truncate select-all">
                {ANDROID_EDGE_TO_EDGE_FLAG}
              </code>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="copy-pwa-edge-flag-btn"
                className="h-7 px-2 gap-1 text-[11px] shrink-0"
                onClick={() => void handleCopyFlag()}
              >
                {copiedFlag ? (
                  <>
                    <Check className="size-3" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="size-3" />
                    <span>Copy</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      </SettingsGroup>

      {(onReplayTour || onReplaySetup) && (
        <SettingsGroup
          title={onboardingCopy.replay.sectionTitle}
          description={onboardingCopy.replay.sectionDescription}
          settingId="onboarding-replay"
          highlighted={highlightedSettingId === 'onboarding-replay'}
        >
          <div className="p-3.5 flex flex-wrap gap-2">
            {onReplayTour && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="settings-replay-tour-btn"
                className="gap-1.5 min-h-10 sm:min-h-8"
                onClick={() => {
                  onClose?.()
                  onReplayTour()
                }}
              >
                <Compass className="size-3.5" />
                <span>{onboardingCopy.replay.replayTourBtn}</span>
              </Button>
            )}
            {onReplaySetup && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="settings-replay-setup-btn"
                className="gap-1.5 min-h-10 sm:min-h-8"
                onClick={() => {
                  onClose?.()
                  onReplaySetup()
                }}
              >
                <RotateCcw className="size-3.5" />
                <span>{onboardingCopy.replay.replaySetupBtn}</span>
              </Button>
            )}
          </div>
        </SettingsGroup>
      )}
    </div>
  )
}
