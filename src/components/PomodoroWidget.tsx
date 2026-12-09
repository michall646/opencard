import { useEffect, useRef, useState } from 'react'
import { Pause, Play, RotateCcw, Timer } from 'lucide-react'
import { FloatingPortal } from '@/components/FloatingPortal'
import { Button } from '@/components/ui/button'
import { useFloatingPosition } from '@/lib/useFloatingPosition'
import type { PomodoroController } from '@/lib/usePomodoro'
import { cn } from '@/lib/utils'

interface PomodoroWidgetProps {
  controller: PomodoroController
  trackingEnabled?: boolean
}

export function PomodoroWidget({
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

  const {
    config,
    phase,
    formattedTime,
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
    document.addEventListener('mousedown', handleOutsideClick)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, floatingRef])

  return (
    <div className="relative" ref={popoverRef}>
      <div className="flex items-center rounded-md border bg-card/80 h-8 overflow-hidden">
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
                  ? 'bg-emerald-500 animate-pulse'
                  : 'bg-primary'
                : 'bg-amber-500',
            )}
          />
          <Timer className="size-3.5 text-muted-foreground hidden sm:inline" />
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
            className="w-72 rounded-xl border bg-popover p-4 text-popover-foreground shadow-xl z-50 space-y-4"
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
                  'rounded-md py-1.5 text-xs font-medium border transition-colors cursor-pointer',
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
                  className="h-7 text-xs"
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
                  className="w-full rounded border bg-background px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-ring"
                />
              </label>
            ))}
          </div>

          <label className="flex items-center justify-between text-xs cursor-pointer">
            <span className="text-muted-foreground">
              Auto-start next interval
            </span>
            <input
              type="checkbox"
              checked={config.autoStart}
              onChange={(e) => setAutoStart(e.target.checked)}
              className="accent-primary"
            />
          </label>

          <div className="border-t pt-2.5 flex items-center justify-between text-xs text-muted-foreground">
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
}
