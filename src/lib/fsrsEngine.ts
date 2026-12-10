import {
  createEmptyCard,
  fsrs,
  Rating,
  State,
  type Card as FsrsCard,
  type FSRSParameters,
  type Grade,
} from 'ts-fsrs'
import {
  computeExamPhases,
  getCardFinalReviewSlotMs,
  getExamTargetRetention,
} from '@/lib/examScheduler'
import {
  parseCustomWeights,
  parseStepUnits,
  type SchedulerSettings,
} from '@/lib/settingsStore'
import type { Card, ExamIntensity, FsrsCardState } from '@/types/domain'

const defaultScheduler = fsrs({
  request_retention: 0.9,
  enable_fuzz: false,
})

const examSchedulers: Record<ExamIntensity, ReturnType<typeof fsrs>> = {
  standard: fsrs({
    request_retention: getExamTargetRetention('standard'),
    enable_fuzz: false,
  }),
  intensive: fsrs({
    request_retention: getExamTargetRetention('intensive'),
    enable_fuzz: false,
  }),
  cram: fsrs({
    request_retention: getExamTargetRetention('cram'),
    enable_fuzz: false,
  }),
}

export type SchedulerPrefs = Pick<
  SchedulerSettings,
  | 'requestRetention'
  | 'maximumInterval'
  | 'enableFuzz'
  | 'enableShortTerm'
  | 'learningSteps'
  | 'relearningSteps'
  | 'customWeights'
>

function getScheduler(
  now: number,
  exam?: ExamScheduleConstraint | null,
  prefs?: Partial<SchedulerPrefs> | null,
): ReturnType<typeof fsrs> {
  if (exam && exam.examDate > now) {
    return examSchedulers[exam.intensity]
  }
  if (prefs) {
    const params: Partial<FSRSParameters> = {
      request_retention: prefs.requestRetention ?? 0.9,
      maximum_interval: prefs.maximumInterval ?? 36500,
      enable_fuzz: prefs.enableFuzz ?? false,
      enable_short_term: prefs.enableShortTerm ?? true,
    }
    if (prefs.learningSteps !== undefined) {
      const steps = parseStepUnits(prefs.learningSteps)
      if (steps.length > 0) params.learning_steps = steps
    }
    if (prefs.relearningSteps !== undefined) {
      const reSteps = parseStepUnits(prefs.relearningSteps)
      if (reSteps.length > 0) params.relearning_steps = reSteps
    }
    if (prefs.customWeights) {
      const weights = parseCustomWeights(prefs.customWeights)
      if (weights) params.w = weights
    }
    return fsrs(params)
  }
  return defaultScheduler
}

export interface ExamScheduleConstraint {
  examDate: number
  intensity: ExamIntensity
}

export type RatingValue = 1 | 2 | 3 | 4

export interface RatingOption {
  rating: RatingValue
  label: 'Forgot' | 'Hard' | 'Good' | 'Easy'
  shortcut: string
  nextDueAt: number
  intervalLabel: string
  examClamped: boolean
}

const STATE_TO_FSRS: Record<FsrsCardState, State> = {
  new: State.New,
  learning: State.Learning,
  review: State.Review,
  relearning: State.Relearning,
}

const FSRS_TO_STATE: Record<State, FsrsCardState> = {
  [State.New]: 'new',
  [State.Learning]: 'learning',
  [State.Review]: 'review',
  [State.Relearning]: 'relearning',
}

const RATING_MAP: Record<RatingValue, Grade> = {
  1: Rating.Again,
  2: Rating.Hard,
  3: Rating.Good,
  4: Rating.Easy,
}

const RATING_LABELS: Record<RatingValue, 'Forgot' | 'Hard' | 'Good' | 'Easy'> = {
  1: 'Forgot',
  2: 'Hard',
  3: 'Good',
  4: 'Easy',
}

export function createInitialCardSchedule(now = Date.now()): Pick<
  Card,
  | 'fsrsState'
  | 'stability'
  | 'difficulty'
  | 'elapsedDays'
  | 'scheduledDays'
  | 'reps'
  | 'lapses'
  | 'learningSteps'
  | 'dueAt'
  | 'lastReviewedAt'
> {
  const empty = createEmptyCard(new Date(now))
  return {
    fsrsState: FSRS_TO_STATE[empty.state],
    stability: empty.stability,
    difficulty: empty.difficulty,
    elapsedDays: 0,
    scheduledDays: empty.scheduled_days,
    reps: empty.reps,
    lapses: empty.lapses,
    learningSteps: empty.learning_steps,
    dueAt: empty.due.getTime(),
    lastReviewedAt: null,
  }
}

function toFsrsCard(card: Card): FsrsCard {
  return {
    due: new Date(card.dueAt),
    stability: card.stability,
    difficulty: card.difficulty,
    scheduled_days: card.scheduledDays,
    learning_steps: card.learningSteps ?? 0,
    reps: card.reps,
    lapses: card.lapses,
    state: STATE_TO_FSRS[card.fsrsState],
    last_review: card.lastReviewedAt ? new Date(card.lastReviewedAt) : undefined,
  }
}

export function formatInterval(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.round(hours / 24)
  if (days < 30) return `${days}d`
  const months = Math.round(days / 30)
  if (months < 12) return `${months}mo`
  const years = (days / 365).toFixed(1).replace(/\.0$/, '')
  return `${years}y`
}

export function clampDueDateForExam(
  cardId: string,
  rawDueAt: number,
  rating: RatingValue,
  now: number,
  exam?: ExamScheduleConstraint | null,
): { dueAt: number; clamped: boolean } {
  if (!exam || exam.examDate <= now) {
    return { dueAt: rawDueAt, clamped: false }
  }

  const phases = computeExamPhases(now, exam.examDate)
  if (now >= phases.finalReviewStartMs) {
    return { dueAt: rawDueAt, clamped: false }
  }

  if (rawDueAt > phases.finalReviewEndMs) {
    const slotMs = getCardFinalReviewSlotMs(cardId, phases)
    const target =
      rating === 4
        ? Math.min(phases.finalReviewEndMs, slotMs)
        : Math.max(now + 86_400_000, Math.min(phases.finalReviewEndMs, slotMs))
    return { dueAt: Math.max(now + 3_600_000, target), clamped: true }
  }

  return { dueAt: rawDueAt, clamped: false }
}

export function previewCardRatings(
  card: Card,
  now = Date.now(),
  exam?: ExamScheduleConstraint | null,
  prefs?: Partial<SchedulerPrefs> | null,
): RatingOption[] {
  const activeScheduler = getScheduler(now, exam, prefs)
  const preview = activeScheduler.repeat(toFsrsCard(card), new Date(now))
  const ratings: RatingValue[] = [1, 2, 3, 4]

  return ratings.map((rating) => {
    const grade = RATING_MAP[rating]
    const next = preview[grade].card
    const rawDueAt = next.due.getTime()
    const { dueAt, clamped } = clampDueDateForExam(
      card.id,
      rawDueAt,
      rating,
      now,
      exam,
    )

    return {
      rating,
      label: RATING_LABELS[rating],
      shortcut: String(rating),
      nextDueAt: dueAt,
      intervalLabel: formatInterval(Math.max(0, dueAt - now)),
      examClamped: clamped,
    }
  })
}

export function scheduleCardReview(
  card: Card,
  rating: RatingValue,
  now = Date.now(),
  exam?: ExamScheduleConstraint | null,
  prefs?: Partial<SchedulerPrefs> | null,
): {
  updatedFields: Pick<
    Card,
    | 'fsrsState'
    | 'stability'
    | 'difficulty'
    | 'elapsedDays'
    | 'scheduledDays'
    | 'reps'
    | 'lapses'
    | 'learningSteps'
    | 'dueAt'
    | 'lastReviewedAt'
  >
  stateBefore: FsrsCardState
  stateAfter: FsrsCardState
} {
  const activeScheduler = getScheduler(now, exam, prefs)
  const grade = RATING_MAP[rating]
  const result = activeScheduler.next(toFsrsCard(card), new Date(now), grade)
  const next = result.card
  const stateAfter = FSRS_TO_STATE[next.state]
  const { dueAt } = clampDueDateForExam(
    card.id,
    next.due.getTime(),
    rating,
    now,
    exam,
  )

  const elapsedDays = card.lastReviewedAt
    ? Math.max(0, Math.round((now - card.lastReviewedAt) / 86_400_000))
    : 0
  const scheduledDays = Math.max(0, Math.round((dueAt - now) / 86_400_000))

  return {
    stateBefore: card.fsrsState,
    stateAfter,
    updatedFields: {
      fsrsState: stateAfter,
      stability: next.stability,
      difficulty: next.difficulty,
      elapsedDays,
      scheduledDays,
      reps: next.reps,
      lapses: next.lapses,
      learningSteps: next.learning_steps,
      dueAt,
      lastReviewedAt: now,
    },
  }
}

/**
 * Simulates 4 consecutive "Good" ratings on a fresh card to preview
 * how current scheduler parameters space out intervals.
 */
export function simulateSampleProgression(
  prefs: Partial<SchedulerPrefs>,
): string[] {
  return simulateSchedulerPreview(prefs).goodPath.map((s) => s.interval)
}

export interface SchedulerPreviewResult {
  firstReview: Array<{ label: 'Forgot' | 'Hard' | 'Good' | 'Easy'; interval: string }>
  goodPath: Array<{ interval: string; phase: 'learning' | 'review' }>
  workloadHint: string
}

export function simulateSchedulerPreview(
  prefs: Partial<SchedulerPrefs>,
): SchedulerPreviewResult {
  let now = 1_700_000_000_000
  let card: Card = {
    id: 'sample',
    remId: 'sample',
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: 'Q',
    answer: 'A',
    ...createInitialCardSchedule(now),
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
  }

  const noFuzzPrefs = { ...prefs, enableFuzz: false }
  const firstOptions = previewCardRatings(card, now, null, noFuzzPrefs)
  const firstReview = firstOptions.map((opt) => ({
    label: opt.label,
    interval: opt.intervalLabel,
  }))

  const goodPath: Array<{ interval: string; phase: 'learning' | 'review' }> = []
  for (let i = 0; i < 4; i++) {
    const { updatedFields, stateAfter } = scheduleCardReview(
      card,
      3,
      now,
      null,
      noFuzzPrefs,
    )
    goodPath.push({
      interval: formatInterval(Math.max(60_000, updatedFields.dueAt - now)),
      phase: stateAfter === 'review' ? 'review' : 'learning',
    })
    card = { ...card, ...updatedFields }
    now = updatedFields.dueAt
  }

  const r = prefs.requestRetention ?? 0.9
  let workloadHint = 'Baseline review volume (90%)'
  if (r <= 0.85) workloadHint = 'Lighter workload (~0.6–0.7× reviews vs 90%)'
  else if (r <= 0.88) workloadHint = 'Moderate workload (~0.8× reviews vs 90%)'
  else if (r >= 0.96) workloadHint = 'Very heavy workload (~2.2×+ reviews vs 90%)'
  else if (r >= 0.93) workloadHint = 'Heavier workload (~1.5–1.8× reviews vs 90%)'
  else if (r >= 0.91) workloadHint = 'Slightly above baseline (~1.2× reviews vs 90%)'

  return {
    firstReview,
    goodPath,
    workloadHint,
  }
}

export interface SimulatedReviewPoint {
  dayOffset: number
  intervalLabel: string
  isShortTerm: boolean
}

export interface PresetSchedulePreview {
  intervals: string[]
  timelinePoints: SimulatedReviewPoint[]
  reviewsInWindow: number
}

const ONE_DAY_MS = 86_400_000

export function simulatePresetSchedule(
  prefs?: Partial<SchedulerPrefs> | null,
  windowDays = 30,
  maxIntervals = 4,
): PresetSchedulePreview {
  const startMs = Date.UTC(2026, 0, 1)
  let nowMs = startMs
  let fsrsCard = createEmptyCard(new Date(startMs))
  const scheduler = getScheduler(startMs, null, {
    ...prefs,
    enableFuzz: false,
  })

  const intervals: string[] = []
  const timelinePoints: SimulatedReviewPoint[] = []

  for (let i = 0; i < 12; i++) {
    const record = scheduler.repeat(fsrsCard, new Date(nowMs))[Rating.Good]
    const nextMs = record.card.due.getTime()
    const deltaMs = Math.max(60_000, nextMs - nowMs)
    const dayOffset = (nextMs - startMs) / ONE_DAY_MS
    const intervalLabel = formatInterval(deltaMs)

    if (intervals.length < maxIntervals) {
      intervals.push(intervalLabel)
    }
    if (dayOffset <= windowDays) {
      timelinePoints.push({
        dayOffset,
        intervalLabel,
        isShortTerm: deltaMs < ONE_DAY_MS,
      })
    }

    fsrsCard = record.card
    nowMs = nextMs

    if (dayOffset > windowDays && intervals.length >= maxIntervals) {
      break
    }
  }

  return {
    intervals,
    timelinePoints,
    reviewsInWindow: timelinePoints.length,
  }
}
