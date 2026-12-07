import { formatInterval } from '@/lib/fsrsEngine'
import type { Card } from '@/types/domain'

export type KnowledgeLevel = 0 | 1 | 2 | 3 | 4

export interface CardKnowledge {
  level: KnowledgeLevel
  label: 'Unseen' | 'Learning' | 'Familiar' | 'Strong' | 'Mastered'
  retrievabilityPct: number | null
  stabilityLabel: string | null
  segmentClass: string
  labelClass: string
  tooltip: string
}

export function computeRetrievability(card: Card, now: number): number | null {
  if (card.reps === 0 || card.stability <= 0 || card.lastReviewedAt === null) {
    return null
  }
  const elapsedDays = Math.max(0, (now - card.lastReviewedAt) / 86_400_000)
  const r = Math.pow(1 + (19 / 81) * (elapsedDays / card.stability), -0.5)
  return Math.max(0, Math.min(100, Math.round(r * 100)))
}

export function getCardKnowledge(
  card: Card,
  now = Date.now(),
): CardKnowledge {
  const retrievabilityPct = computeRetrievability(card, now)
  const stabilityLabel =
    card.reps > 0 && card.stability > 0
      ? formatInterval(card.stability * 86_400_000)
      : null

  let level: KnowledgeLevel
  let label: CardKnowledge['label']
  let segmentClass: string
  let labelClass: string

  if (card.reps === 0 && card.fsrsState === 'new') {
    level = 0
    label = 'Unseen'
    segmentClass = 'bg-muted-foreground/40'
    labelClass = 'text-muted-foreground'
  } else if (
    card.fsrsState === 'learning' ||
    card.fsrsState === 'relearning' ||
    card.stability < 3
  ) {
    level = 1
    label = 'Learning'
    segmentClass = 'bg-amber-500'
    labelClass = 'text-amber-600 dark:text-amber-400'
  } else if (card.stability < 14) {
    level = 2
    label = 'Familiar'
    segmentClass = 'bg-sky-500'
    labelClass = 'text-sky-600 dark:text-sky-400'
  } else if (card.stability < 45) {
    level = 3
    label = 'Strong'
    segmentClass = 'bg-emerald-500'
    labelClass = 'text-emerald-600 dark:text-emerald-400'
  } else {
    level = 4
    label = 'Mastered'
    segmentClass = 'bg-emerald-500'
    labelClass = 'text-emerald-600 dark:text-emerald-400'
  }

  const tooltip =
    level === 0
      ? 'Unseen · Not reviewed yet'
      : [
          label,
          retrievabilityPct !== null ? `${retrievabilityPct}% recall` : null,
          stabilityLabel ? `${stabilityLabel} stability` : null,
          `${card.reps} ${card.reps === 1 ? 'review' : 'reviews'}`,
          card.lapses > 0
            ? `${card.lapses} ${card.lapses === 1 ? 'lapse' : 'lapses'}`
            : null,
        ]
          .filter(Boolean)
          .join(' · ')

  return {
    level,
    label,
    retrievabilityPct,
    stabilityLabel,
    segmentClass,
    labelClass,
    tooltip,
  }
}
