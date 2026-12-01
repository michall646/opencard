import {
  createEmptyCard,
  fsrs,
  Rating,
  State,
  type Card as FsrsCard,
  type Grade,
} from 'ts-fsrs'
import type { Card, FsrsCardState } from '@/types/domain'

const scheduler = fsrs({
  request_retention: 0.9,
  enable_fuzz: false,
})

export type RatingValue = 1 | 2 | 3 | 4

export interface RatingOption {
  rating: RatingValue
  label: 'Forgot' | 'Hard' | 'Good' | 'Easy'
  shortcut: string
  nextDueAt: number
  intervalLabel: string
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
    learning_steps: 0,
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

export function previewCardRatings(card: Card, now = Date.now()): RatingOption[] {
  const preview = scheduler.repeat(toFsrsCard(card), new Date(now))
  const ratings: RatingValue[] = [1, 2, 3, 4]

  return ratings.map((rating) => {
    const grade = RATING_MAP[rating]
    const next = preview[grade].card
    const nextDueAt = next.due.getTime()
    return {
      rating,
      label: RATING_LABELS[rating],
      shortcut: String(rating),
      nextDueAt,
      intervalLabel: formatInterval(Math.max(0, nextDueAt - now)),
    }
  })
}

export function scheduleCardReview(
  card: Card,
  rating: RatingValue,
  now = Date.now(),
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
    | 'dueAt'
    | 'lastReviewedAt'
  >
  stateBefore: FsrsCardState
  stateAfter: FsrsCardState
} {
  const grade = RATING_MAP[rating]
  const result = scheduler.next(toFsrsCard(card), new Date(now), grade)
  const next = result.card
  const stateAfter = FSRS_TO_STATE[next.state]

  const elapsedDays = card.lastReviewedAt
    ? Math.max(0, Math.round((now - card.lastReviewedAt) / 86_400_000))
    : 0

  return {
    stateBefore: card.fsrsState,
    stateAfter,
    updatedFields: {
      fsrsState: stateAfter,
      stability: next.stability,
      difficulty: next.difficulty,
      elapsedDays,
      scheduledDays: next.scheduled_days,
      reps: next.reps,
      lapses: next.lapses,
      dueAt: next.due.getTime(),
      lastReviewedAt: now,
    },
  }
}
