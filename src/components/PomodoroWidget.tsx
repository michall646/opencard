import { memo, useEffect, useRef, useState } from 'react'
import { Pause, Play, RotateCcw, Timer } from 'lucide-react'
import { FloatingPortal } from '@/components/FloatingPortal'
import { Button } from '@/components/ui/button'
import { useFloatingPosition } from '@/lib/useFloatingPosition'
import {
  formatPomodoroClock,
  usePomodoroClock,
  type PomodoroController,
} from '@/lib/usePomodoro'
import { cn } from '@/lib/utils'

interface PomodoroWidgetProps {
  controller: PomodoroController
  trackingEnabled?: boolean
}

export const PomodoroWidget = memo(function PomodoroWidget({
  controller,
  trackingEnabled = true,
}: PomodoroWidgetProps) {
  const [open, setOpen] = useState(false)
  const popoverRef = useRef<HTMLDivElement>(null)
  const { floatingRef, style } = useFloatingPosition({
    open,
    anchorRef: popoverRef,
    preferredPlacement: 'bottom',
    align: 'end',
    offset: 8,
    margin: 10,
    fallbackWidth: 288,
    fallbackHeight: 340,
  })

  const secondsLeft = usePomodoroClock(controller)
  const formattedTime = formatPomodoroClock(secondsLeft)

  const {
    config,
    phase,
    running,
    todayStats,
    toggleRun,
    switchPhase,
    applyPreset,
    updateField,
    setAutoStart,
  } = controller

  useEffect(() => {
    if (!open) return
    function handleOutsideClick(e: MouseEvent) {
      const target = e.target as Node
      if (
        !popoverRef.current?.contains(target) &&
        !floatingRef.current?.contains(target)
      ) {
        setOpen(false)
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', handleOutsideClick)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handleOutsideClick)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, floatingRef])

  return (
    <div className="relative" ref={popoverRef}>
      {/* Mobile compact trigger: icon when idle, slim pill when running */}
      <div className="sm:hidden flex items-center">
        {running ? (
          <button
            type="button"
            onClick={() => setOpen((prev) => !prev)}
            aria-label="Pomodoro timer running"
            title="Pomodoro timer running"
            className="h-8 px-2 rounded-full bg-accent/80 text-foreground inline-flex items-center gap-1.5 text-xs font-medium tabular-nums hover:bg-accent transition-colors cursor-pointer"
          >
            <span
              className={cn(
                'size-1.5 rounded-full animate-pulse',
                phase === 'focus' ? 'bg-success' : 'bg-warning',
              )}
            />
            <span>{formattedTime}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setOpen((prev) => !prev)}
            aria-label="Pomodoro timer"
            title="Pomodoro timer settings"
            className="size-9 rounded-md inline-flex items-center justify-center text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
          >
            <Timer className="size-4" />
          </button>
        )}
      </div>

      {/* Desktop split pill trigger */}
      <div className="hidden sm:flex items-center rounded-md border bg-card/80 h-8 overflow-hidden">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          title="Pomodoro timer settings"
          className="flex items-center gap-1.5 px-2.5 h-full text-xs font-medium hover:bg-accent transition-colors cursor-pointer"
        >
          <span
            className={cn(
              'size-1.5 rounded-full',
              phase === 'focus'
                ? running
                  ? 'bg-success animate-pulse'
                  : 'bg-primary'
                : 'bg-warning',
            )}
          />
          <Timer className="size-3.5 text-muted-foreground" />
          <span className="tabular-nums">{formattedTime}</span>
        </button>

        <button
          type="button"
          aria-label={running ? 'Pause Pomodoro' : 'Start Pomodoro'}
          onClick={toggleRun}
          className="h-full px-2 border-l text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
        >
          {running ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
        </button>
      </div>

      {open && (
        <FloatingPortal>
          <div
            ref={floatingRef}
            style={style}
            className="w-[min(18rem,calc(100vw-20px))] max-h-[calc(100dvh-24px)] overflow-y-auto rounded-xl border bg-popover p-3.5 sm:p-4 text-popover-foreground shadow-xl z-50 space-y-4"
          >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Pomodoro Timer
            </span>
            <button
              type="button"
              onClick={() => switchPhase(phase)}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <RotateCcw className="size-3" />
              <span>Reset</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2">
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  'size-2 rounded-full',
                  phase === 'focus'
                    ? running
                      ? 'bg-success animate-pulse'
                      : 'bg-primary'
                    : 'bg-warning',
                )}
              />
              <span className="text-sm font-semibold tabular-nums">
                {formattedTime}
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              variant={running ? 'outline' : 'default'}
              className="h-8 px-3 text-xs gap-1.5"
              onClick={toggleRun}
            >
              {running ? (
                <>
                  <Pause className="size-3.5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="size-3.5" />
                  <span>Start</span>
                </>
              )}
            </Button>
          </div>

          <div className="grid grid-cols-3 gap-1">
            {(
              [
                ['focus', 'Focus'],
                ['short_break', 'Short'],
                ['long_break', 'Long'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => switchPhase(key)}
                className={cn(
                  'rounded-md py-2 sm:py-1.5 text-xs font-medium border transition-colors cursor-pointer',
                  phase === key
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background text-muted-foreground hover:bg-accent',
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-muted-foreground">
              Presets
            </div>
            <div className="grid grid-cols-3 gap-1">
              {[
                { label: '25 / 5', f: 25, s: 5, l: 15 },
                { label: '50 / 10', f: 50, s: 10, l: 20 },
                { label: '15 / 3', f: 15, s: 3, l: 10 },
              ].map((p) => (
                <Button
                  key={p.label}
                  variant="outline"
                  size="sm"
                  className="h-8 sm:h-7 text-xs"
                  onClick={() => applyPreset(p.f, p.s, p.l)}
                >
                  {p.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['focusMin', 'Focus (m)'],
                ['shortBreakMin', 'Short (m)'],
                ['longBreakMin', 'Long (m)'],
              ] as const
            ).map(([field, label]) => (
              <label key={field} className="space-y-1">
                <span className="block text-[10px] text-muted-foreground">
                  {label}
                </span>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={config[field]}
                  onChange={(e) => updateField(field, Number(e.target.value))}
                  className="w-full rounded border bg-background px-2 py-1 text-base sm:text-xs outline-none focus:ring-1 focus:ring-ring"
                />
              </label>
            ))}
          </div>

          <label className="flex items-center justify-between gap-2 py-1 text-xs cursor-pointer">
            <span className="text-muted-foreground">
              Auto-start next interval
            </span>
            <input
              type="checkbox"
              checked={config.autoStart}
              onChange={(e) => setAutoStart(e.target.checked)}
              className="size-4 accent-primary"
            />
          </label>

          <div className="border-t pt-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span>Today: {todayStats.minutes}m focused</span>
            <span>
              {!trackingEnabled
                ? 'Tracking paused'
                : `${todayStats.sessions} session${todayStats.sessions === 1 ? '' : 's'}`}
            </span>
          </div>
          </div>
        </FloatingPortal>
      )}
    </div>
  )
})
