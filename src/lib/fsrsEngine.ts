import {
  createEmptyCard,
  fsrs,
  Rating,
  State,
  type Card as FsrsCard,
  type Grade,
} from 'ts-fsrs'
import {
  computeExamPhases,
  getCardFinalReviewSlotMs,
  getExamTargetRetention,
} from '@/lib/examScheduler'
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

export interface SchedulerPrefs {
  requestRetention: number
  maximumInterval: number
  enableFuzz: boolean
}

function getScheduler(
  now: number,
  exam?: ExamScheduleConstraint | null,
  prefs?: SchedulerPrefs | null,
): ReturnType<typeof fsrs> {
  if (exam && exam.examDate > now) {
    return examSchedulers[exam.intensity]
  }
  if (prefs) {
    return fsrs({
      request_retention: prefs.requestRetention,
      maximum_interval: prefs.maximumInterval,
      enable_fuzz: prefs.enableFuzz,
    })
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

/**
 * In RemNote's 3-phase Exam Scheduler:
 * - During Learning / Practice: FSRS runs with higher retention, and intervals
 *   that would overshoot the Final Review Period are pulled into a distributed
 *   Final Review slot right before the exam.
 * - During Final Review: passing a card schedules naturally past exam day.
 */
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

  // Once already in the Final Review window, don't loop cards repeatedly before exam day
  if (now >= phases.finalReviewStartMs) {
    return { dueAt: rawDueAt, clamped: false }
  }

  // Only clamp if FSRS schedules past the Final Review window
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
  prefs?: SchedulerPrefs | null,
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
  prefs?: SchedulerPrefs | null,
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
