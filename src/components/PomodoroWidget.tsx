import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play, RotateCcw, Timer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { db } from '@/db/database'
import { recordPomodoroSession } from '@/db/pomoRepository'
import { useLiveQuery } from '@/db/useLiveQuery'
import { cn } from '@/lib/utils'
import type { PomodoroLog, ReviewLog } from '@/types/domain'

type TimerPhase = 'focus' | 'short_break' | 'long_break'

interface PomodoroConfig {
  focusMin: number
  shortBreakMin: number
  longBreakMin: number
  autoStart: boolean
}

const PREFS_KEY = 'opencard-pomo-prefs'

const DEFAULT_CONFIG: PomodoroConfig = {
  focusMin: 25,
  shortBreakMin: 5,
  longBreakMin: 15,
  autoStart: false,
}

function loadPrefs(): PomodoroConfig {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return DEFAULT_CONFIG
    const parsed = JSON.parse(raw) as Partial<PomodoroConfig>
    return {
      focusMin: Math.max(1, Number(parsed.focusMin) || 25),
      shortBreakMin: Math.max(1, Number(parsed.shortBreakMin) || 5),
      longBreakMin: Math.max(1, Number(parsed.longBreakMin) || 15),
      autoStart: Boolean(parsed.autoStart),
    }
  } catch {
    return DEFAULT_CONFIG
  }
}

function playChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime

    const notes = [523.25, 659.25, 783.99]
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, now + idx * 0.12)
      gain.gain.setValueAtTime(0.001, now + idx * 0.12)
      gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.12 + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.12 + 0.45)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + idx * 0.12)
      osc.stop(now + idx * 0.12 + 0.5)
    })
  } catch {
    // Ignore audio context blocks
  }
}

function formatClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60)
  const secs = totalSeconds % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

interface PomodoroWidgetProps {
  activeRemId: string | null
}

export function PomodoroWidget({ activeRemId }: PomodoroWidgetProps) {
  const [config, setConfig] = useState<PomodoroConfig>(loadPrefs)
  const [phase, setPhase] = useState<TimerPhase>('focus')
  const [secondsLeft, setSecondsLeft] = useState(() => loadPrefs().focusMin * 60)
  const [running, setRunning] = useState(false)
  const [open, setOpen] = useState(false)
  const [completedFocusCount, setCompletedFocusCount] = useState(0)
  const [dayStartMs] = useState(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d.getTime()
  })

  const popoverRef = useRef<HTMLDivElement>(null)
  const focusStartedAtRef = useRef<number | null>(null)

  const pomoLogs = useLiveQuery<PomodoroLog[]>(() => db.pomoLogs.toArray(), [], [])
  const reviewLogs = useLiveQuery<ReviewLog[]>(() => db.reviewLogs.toArray(), [], [])

  useEffect(() => {
    localStorage.setItem(PREFS_KEY, JSON.stringify(config))
  }, [config])

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node)
      ) {
        setOpen(false)
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleOutsideClick)
      return () => document.removeEventListener('mousedown', handleOutsideClick)
    }
  }, [open])

  const durationForPhase = useCallback(
    (targetPhase: TimerPhase, cfg = config) => {
      if (targetPhase === 'focus') return cfg.focusMin * 60
      if (targetPhase === 'short_break') return cfg.shortBreakMin * 60
      return cfg.longBreakMin * 60
    },
    [config],
  )

  const handlePhaseComplete = useCallback(async () => {
    playChime()

    if (
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    ) {
      new Notification(
        phase === 'focus' ? 'Focus session complete!' : 'Break finished!',
        {
          body:
            phase === 'focus'
              ? 'Time for a short break.'
              : 'Ready to start your next focus block.',
        },
      )
    }

    if (phase === 'focus') {
      const startedAt = focusStartedAtRef.current ?? Date.now() - config.focusMin * 60_000
      const cardsDuringSession = reviewLogs.filter(
        (log) => log.reviewedAt >= startedAt,
      ).length

      await recordPomodoroSession({
        targetRemId: activeRemId,
        durationSec: config.focusMin * 60,
        cardsReviewed: cardsDuringSession,
      })

      const nextCount = completedFocusCount + 1
      setCompletedFocusCount(nextCount)
      const nextPhase: TimerPhase =
        nextCount % 4 === 0 ? 'long_break' : 'short_break'
      setPhase(nextPhase)
      setSecondsLeft(durationForPhase(nextPhase))
      setRunning(config.autoStart)
      focusStartedAtRef.current = config.autoStart ? Date.now() : null
    } else {
      setPhase('focus')
      setSecondsLeft(durationForPhase('focus'))
      setRunning(config.autoStart)
      focusStartedAtRef.current = config.autoStart ? Date.now() : null
    }
  }, [
    phase,
    config,
    reviewLogs,
    activeRemId,
    completedFocusCount,
    durationForPhase,
  ])

  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer)
          void handlePhaseComplete()
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [running, handlePhaseComplete])

  function toggleRun() {
    if (!running) {
      if (
        typeof Notification !== 'undefined' &&
        Notification.permission === 'default'
      ) {
        void Notification.requestPermission()
      }
      if (phase === 'focus' && focusStartedAtRef.current === null) {
        focusStartedAtRef.current = Date.now()
      }
    }
    setRunning((prev) => !prev)
  }

  function switchPhase(nextPhase: TimerPhase, nextCfg = config) {
    setRunning(false)
    setPhase(nextPhase)
    setSecondsLeft(durationForPhase(nextPhase, nextCfg))
    focusStartedAtRef.current = null
  }

  function applyPreset(focusMin: number, shortBreakMin: number, longBreakMin: number) {
    const nextCfg = { ...config, focusMin, shortBreakMin, longBreakMin }
    setConfig(nextCfg)
    setRunning(false)
    setSecondsLeft(durationForPhase(phase, nextCfg))
    focusStartedAtRef.current = null
  }

  const todayStats = useMemo(() => {
    const todays = pomoLogs.filter((l) => l.completedAt >= dayStartMs)
    const minutes = Math.round(
      todays.reduce((sum, l) => sum + l.durationSec, 0) / 60,
    )
    return {
      sessions: todays.length,
      minutes,
    }
  }, [pomoLogs, dayStartMs])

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
          <span className="tabular-nums">{formatClock(secondsLeft)}</span>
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
        <div className="absolute right-0 mt-2 w-72 rounded-xl border bg-popover p-4 text-popover-foreground shadow-xl z-50 space-y-4">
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
                  onChange={(e) => {
                    const val = Math.max(1, Number(e.target.value) || 1)
                    const nextCfg = { ...config, [field]: val }
                    setConfig(nextCfg)
                    if (!running) {
                      setSecondsLeft(durationForPhase(phase, nextCfg))
                    }
                  }}
                  className="w-full rounded border bg-background px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-ring"
                />
              </label>
            ))}
          </div>

          <label className="flex items-center justify-between text-xs cursor-pointer">
            <span className="text-muted-foreground">Auto-start next interval</span>
            <input
              type="checkbox"
              checked={config.autoStart}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, autoStart: e.target.checked }))
              }
              className="accent-primary"
            />
          </label>

          <div className="border-t pt-2.5 flex items-center justify-between text-xs text-muted-foreground">
            <span>Today: {todayStats.minutes}m focused</span>
            <span>
              {todayStats.sessions} session{todayStats.sessions === 1 ? '' : 's'}
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
