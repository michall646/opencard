import { collectSubtreeIds } from '@/lib/tree'
import type { Card, ExamPlan, Rem } from '@/types/domain'

export interface UpcomingExamMatch {
  plan: ExamPlan
  daysLeft: number
  isWorkspaceWide: boolean
}

export function getUpcomingExamsForRem(
  remId: string,
  allRems: Rem[],
  examPlans: ExamPlan[],
  now = Date.now(),
): UpcomingExamMatch[] {
  const matches: UpcomingExamMatch[] = []

  for (const plan of examPlans) {
    if (!plan.isActive || plan.examDate <= now) continue

    const isWorkspaceWide = plan.scopeRemIds.length === 0
    const inScope =
      isWorkspaceWide ||
      plan.scopeRemIds.some((scopeId) =>
        collectSubtreeIds(allRems, scopeId).includes(remId),
      )

    if (!inScope) continue

    const daysLeft = Math.max(1, Math.ceil((plan.examDate - now) / 86_400_000))
    matches.push({ plan, daysLeft, isWorkspaceWide })
  }

  return matches.sort((a, b) => {
    if (a.plan.examDate !== b.plan.examDate) {
      return a.plan.examDate - b.plan.examDate
    }
    if (a.isWorkspaceWide !== b.isWorkspaceWide) {
      return a.isWorkspaceWide ? 1 : -1
    }
    return a.plan.createdAt - b.plan.createdAt
  })
}

export function formatRelativeTime(
  timestampMs: number | null,
  now = Date.now(),
): string {
  if (timestampMs === null) return 'Never'
  const diff = Math.max(0, now - timestampMs)
  if (diff < 45_000) return 'Just now'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

export function formatCardDueStatus(
  card: Card,
  now = Date.now(),
): { label: string; isDue: boolean; isOverdue: boolean } {
  if (card.suspended) {
    return { label: 'Suspended', isDue: false, isOverdue: false }
  }
  if (card.fsrsState === 'new' && card.reps === 0) {
    return { label: 'New · Ready', isDue: true, isOverdue: false }
  }
  if (card.dueAt <= now) {
    const overdueMs = now - card.dueAt
    if (overdueMs >= 86_400_000) {
      return {
        label: `Overdue ${Math.floor(overdueMs / 86_400_000)}d`,
        isDue: true,
        isOverdue: true,
      }
    }
    return { label: 'Due now', isDue: true, isOverdue: false }
  }

  const remainingMs = card.dueAt - now
  if (remainingMs < 3_600_000) {
    return {
      label: `In ${Math.max(1, Math.ceil(remainingMs / 60_000))}m`,
      isDue: false,
      isOverdue: false,
    }
  }
  if (remainingMs < 86_400_000) {
    return {
      label: `In ${Math.ceil(remainingMs / 3_600_000)}h`,
      isDue: false,
      isOverdue: false,
    }
  }
  return {
    label: `In ${Math.max(1, Math.round(remainingMs / 86_400_000))}d`,
    isDue: false,
    isOverdue: false,
  }
}
