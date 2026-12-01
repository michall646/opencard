import {
  createEmptyCard,
  fsrs,
  Rating,
  State,
  type Card as FsrsCard,
  type Grade,
} from 'ts-fsrs'
import type { Card, ExamIntensity, FsrsCardState } from '@/types/domain'

const defaultScheduler = fsrs({
  request_retention: 0.9,
  enable_fuzz: false,
})

const EXAM_RETENTION: Record<ExamIntensity, number> = {
  standard: 0.93,
  intensive: 0.95,
  cram: 0.97,
}

const EXAM_CAP_RATIO: Record<ExamIntensity, number> = {
  standard: 0.5,
  intensive: 0.35,
  cram: 0.2,
}

const examSchedulers: Record<ExamIntensity, ReturnType<typeof fsrs>> = {
  standard: fsrs({ request_retention: EXAM_RETENTION.standard, enable_fuzz: false }),
  intensive: fsrs({ request_retention: EXAM_RETENTION.intensive, enable_fuzz: false }),
  cram: fsrs({ request_retention: EXAM_RETENTION.cram, enable_fuzz: false }),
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
 * Computes the maximum allowed due timestamp when an active exam is upcoming.
 * Shortens intervals proportionally to days remaining and never schedules past exam day.
 */
export function clampDueDateForExam(
  rawDueAt: number,
  rating: RatingValue,
  now: number,
  exam?: ExamScheduleConstraint | null,
): { dueAt: number; clamped: boolean } {
  if (!exam || exam.examDate <= now) {
    return { dueAt: rawDueAt, clamped: false }
  }

  const msRemaining = exam.examDate - now
  const ratio = EXAM_CAP_RATIO[exam.intensity]
  // Scale factor slightly by rating so Easy still spaces slightly further than Hard
  const ratingBoost = rating === 4 ? 1.25 : rating === 3 ? 1.0 : 0.75
  const maxExamIntervalMs = Math.max(
    6 * 3_600_000, // at least 6 hours unless exam is sooner
    Math.min(msRemaining - 2 * 3_600_000, msRemaining * ratio * ratingBoost),
  )

  const hardCap = Math.max(now + 60_000, Math.min(exam.examDate - 60_000, now + maxExamIntervalMs))
  if (rawDueAt > hardCap) {
    return { dueAt: hardCap, clamped: true }
  }
  return { dueAt: rawDueAt, clamped: false }
}

/**
 * Determines whether a card whose normal dueAt is in the future should be
 * pulled forward now because of an upcoming exam.
 */
export function getExamAdjustedDueAt(
  card: Card,
  now: number,
  exam?: ExamScheduleConstraint | null,
): number {
  if (!exam || exam.examDate <= now) return card.dueAt
  if (card.dueAt <= now) return card.dueAt

  // If the card isn't scheduled to be seen again before the exam, pull it forward
  if (card.dueAt > exam.examDate) {
    if (card.lastReviewedAt === null) return now
    const { dueAt } = clampDueDateForExam(card.dueAt, 3, card.lastReviewedAt, exam)
    return Math.min(card.dueAt, Math.max(now, dueAt))
  }

  // Even if dueAt <= examDate, check if the interval since last review exceeds the exam cap
  if (card.lastReviewedAt !== null) {
    const { dueAt } = clampDueDateForExam(card.dueAt, 3, card.lastReviewedAt, exam)
    return Math.min(card.dueAt, dueAt)
  }

  return card.dueAt
}

export function previewCardRatings(
  card: Card,
  now = Date.now(),
  exam?: ExamScheduleConstraint | null,
): RatingOption[] {
  const activeScheduler =
    exam && exam.examDate > now ? examSchedulers[exam.intensity] : defaultScheduler
  const preview = activeScheduler.repeat(toFsrsCard(card), new Date(now))
  const ratings: RatingValue[] = [1, 2, 3, 4]

  return ratings.map((rating) => {
    const grade = RATING_MAP[rating]
    const next = preview[grade].card
    const rawDueAt = next.due.getTime()
    const { dueAt, clamped } = clampDueDateForExam(rawDueAt, rating, now, exam)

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
  const activeScheduler =
    exam && exam.examDate > now ? examSchedulers[exam.intensity] : defaultScheduler
  const grade = RATING_MAP[rating]
  const result = activeScheduler.next(toFsrsCard(card), new Date(now), grade)
  const next = result.card
  const stateAfter = FSRS_TO_STATE[next.state]
  const { dueAt } = clampDueDateForExam(next.due.getTime(), rating, now, exam)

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
