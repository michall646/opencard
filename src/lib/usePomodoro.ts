import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { recordPomodoroSession } from '@/db/pomoRepository'
import { safeLocalStorageGet, safeLocalStorageSet } from '@/lib/storageHealth'
import type { PomodoroLog, ReviewLog } from '@/types/domain'

export type TimerPhase = 'focus' | 'short_break' | 'long_break'

export interface PomodoroConfig {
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
    const raw = safeLocalStorageGet(PREFS_KEY)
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

export function formatPomodoroClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60)
  const secs = totalSeconds % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export interface PomodoroController {
  config: PomodoroConfig
  phase: TimerPhase
  running: boolean
  completedFocusCount: number
  todayStats: { sessions: number; minutes: number }
  subscribeClock: (listener: () => void) => () => void
  getSecondsLeft: () => number
  durationForPhase: (targetPhase: TimerPhase, cfg?: PomodoroConfig) => number
  toggleRun: () => void
  switchPhase: (nextPhase: TimerPhase, nextCfg?: PomodoroConfig) => void
  applyPreset: (
    focusMin: number,
    shortBreakMin: number,
    longBreakMin: number,
  ) => void
  updateField: (
    field: 'focusMin' | 'shortBreakMin' | 'longBreakMin',
    value: number,
  ) => void
  setAutoStart: (autoStart: boolean) => void
}

export function usePomodoroClock(
  controller: Pick<PomodoroController, 'subscribeClock' | 'getSecondsLeft'>,
): number {
  return useSyncExternalStore(
    controller.subscribeClock,
    controller.getSecondsLeft,
    controller.getSecondsLeft,
  )
}

export function usePomodoro(params: {
  activeRemId: string | null
  trackingEnabled: boolean
  pomoLogs: PomodoroLog[]
  reviewLogs: ReviewLog[]
}): PomodoroController {
  const { activeRemId, trackingEnabled, pomoLogs, reviewLogs } = params

  const [config, setConfig] = useState<PomodoroConfig>(loadPrefs)
  const [phase, setPhase] = useState<TimerPhase>('focus')
  const secondsLeftRef = useRef<number>(config.focusMin * 60)
  const clockListenersRef = useRef<Set<() => void>>(new Set())
  const [running, setRunning] = useState(false)
  const [completedFocusCount, setCompletedFocusCount] = useState(0)
  const [dayStartMs] = useState(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d.getTime()
  })

  const focusStartedAtRef = useRef<number | null>(null)

  const subscribeClock = useCallback((listener: () => void) => {
    clockListenersRef.current.add(listener)
    return () => {
      clockListenersRef.current.delete(listener)
    }
  }, [])

  const getSecondsLeft = useCallback(() => secondsLeftRef.current, [])

  const emitSecondsLeft = useCallback((next: number) => {
    if (secondsLeftRef.current === next) return
    secondsLeftRef.current = next
    for (const listener of clockListenersRef.current) {
      listener()
    }
  }, [])

  useEffect(() => {
    safeLocalStorageSet(PREFS_KEY, JSON.stringify(config))
  }, [config])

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
      if (trackingEnabled) {
        const startedAt =
          focusStartedAtRef.current ?? Date.now() - config.focusMin * 60_000
        const cardsDuringSession = reviewLogs.filter(
          (log) => log.reviewedAt >= startedAt,
        ).length

        await recordPomodoroSession({
          targetRemId: activeRemId,
          durationSec: config.focusMin * 60,
          cardsReviewed: cardsDuringSession,
        })
      }

      const nextCount = completedFocusCount + 1
      setCompletedFocusCount(nextCount)
      const nextPhase: TimerPhase =
        nextCount % 4 === 0 ? 'long_break' : 'short_break'
      setPhase(nextPhase)
      emitSecondsLeft(durationForPhase(nextPhase))
      setRunning(config.autoStart)
      focusStartedAtRef.current = config.autoStart ? Date.now() : null
    } else {
      setPhase('focus')
      emitSecondsLeft(durationForPhase('focus'))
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
    trackingEnabled,
    emitSecondsLeft,
  ])

  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => {
      const prev = secondsLeftRef.current
      if (prev <= 1) {
        window.clearInterval(timer)
        emitSecondsLeft(0)
        void handlePhaseComplete()
        return
      }
      emitSecondsLeft(prev - 1)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [running, handlePhaseComplete, emitSecondsLeft])

  const toggleRun = useCallback(() => {
    setRunning((prev) => {
      if (!prev) {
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
      return !prev
    })
  }, [phase])

  const switchPhase = useCallback(
    (nextPhase: TimerPhase, nextCfg = config) => {
      setRunning(false)
      setPhase(nextPhase)
      emitSecondsLeft(durationForPhase(nextPhase, nextCfg))
      focusStartedAtRef.current = null
    },
    [config, durationForPhase, emitSecondsLeft],
  )

  const applyPreset = useCallback(
    (focusMin: number, shortBreakMin: number, longBreakMin: number) => {
      const nextCfg = { ...config, focusMin, shortBreakMin, longBreakMin }
      setConfig(nextCfg)
      setRunning(false)
      emitSecondsLeft(durationForPhase(phase, nextCfg))
      focusStartedAtRef.current = null
    },
    [config, durationForPhase, phase, emitSecondsLeft],
  )

  const updateField = useCallback(
    (field: 'focusMin' | 'shortBreakMin' | 'longBreakMin', value: number) => {
      const val = Math.max(1, value || 1)
      const nextCfg = { ...config, [field]: val }
      setConfig(nextCfg)
      if (!running) {
        emitSecondsLeft(durationForPhase(phase, nextCfg))
      }
    },
    [config, durationForPhase, phase, running, emitSecondsLeft],
  )

  const setAutoStart = useCallback((autoStart: boolean) => {
    setConfig((prev) => ({ ...prev, autoStart }))
  }, [])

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

  return useMemo(
    () => ({
      config,
      phase,
      running,
      completedFocusCount,
      todayStats,
      subscribeClock,
      getSecondsLeft,
      durationForPhase,
      toggleRun,
      switchPhase,
      applyPreset,
      updateField,
      setAutoStart,
    }),
    [
      config,
      phase,
      running,
      completedFocusCount,
      todayStats,
      subscribeClock,
      getSecondsLeft,
      durationForPhase,
      toggleRun,
      switchPhase,
      applyPreset,
      updateField,
      setAutoStart,
    ],
  )
}
