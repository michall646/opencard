import type { Card, ExamPlan, PomodoroLog, Rem, ReviewLog } from '@/types/domain'

export const ONBOARDING_STORAGE_KEY = 'opencard-onboarding-v1'

export type OnboardingPhase =
  | 'idle'
  | 'setup'
  | 'spotlight'
  | 'checklist'
  | 'completed'

export type OnboardingStartPath = 'starter' | 'blank' | 'import' | 'sync'

export interface OnboardingBaseline {
  starterRemIds: string[]
  starterCardIds: string[]
  starterCardContents: Record<string, string>
  initialDocCount: number
  initialCardCount: number
  initialReviewCount: number
}

export interface OnboardingSignals {
  usedPowerTool: boolean
}

export interface OnboardingState {
  version: 1
  phase: OnboardingPhase
  setupCompleted: boolean
  spotlightCompleted: boolean
  checklistDismissed: boolean
  checklistCollapsed: boolean
  startPath: OnboardingStartPath | null
  baseline: OnboardingBaseline
  signals: OnboardingSignals
}

export type ChecklistItemId =
  | 'create_card'
  | 'first_review'
  | 'create_note'
  | 'explore_power_tool'

export interface ChecklistItemStatus {
  id: ChecklistItemId
  done: boolean
}

export interface ChecklistEvaluation {
  items: ChecklistItemStatus[]
  completedCount: number
  totalCount: number
  allDone: boolean
}

const VALID_PHASES = new Set<OnboardingPhase>([
  'idle',
  'setup',
  'spotlight',
  'checklist',
  'completed',
])

const VALID_START_PATHS = new Set<OnboardingStartPath>([
  'starter',
  'blank',
  'import',
  'sync',
])

export function createEmptyBaseline(): OnboardingBaseline {
  return {
    starterRemIds: [],
    starterCardIds: [],
    starterCardContents: {},
    initialDocCount: 0,
    initialCardCount: 0,
    initialReviewCount: 0,
  }
}

export function createDefaultOnboardingState(
  phase: OnboardingPhase = 'setup',
): OnboardingState {
  return {
    version: 1,
    phase,
    setupCompleted: phase !== 'setup' && phase !== 'idle',
    spotlightCompleted: phase === 'checklist' || phase === 'completed',
    checklistDismissed: phase === 'completed',
    checklistCollapsed: false,
    startPath: null,
    baseline: createEmptyBaseline(),
    signals: {
      usedPowerTool: false,
    },
  }
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && item.length > 0)
}

function normalizeStringRecord(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {}
  }
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(value)) {
    if (typeof k === 'string' && typeof v === 'string') {
      out[k] = v
    }
  }
  return out
}

export function loadOnboardingState(): OnboardingState | null {
  try {
    const raw = localStorage.getItem(ONBOARDING_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<OnboardingState> | null
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) {
      return null
    }

    const phase: OnboardingPhase =
      parsed.phase && VALID_PHASES.has(parsed.phase) ? parsed.phase : 'completed'
    const startPath: OnboardingStartPath | null =
      parsed.startPath && VALID_START_PATHS.has(parsed.startPath)
        ? parsed.startPath
        : null

    const rawBaseline = parsed.baseline
    const baseline: OnboardingBaseline = {
      starterRemIds: normalizeStringArray(rawBaseline?.starterRemIds),
      starterCardIds: normalizeStringArray(rawBaseline?.starterCardIds),
      starterCardContents: normalizeStringRecord(rawBaseline?.starterCardContents),
      initialDocCount:
        typeof rawBaseline?.initialDocCount === 'number' &&
        Number.isFinite(rawBaseline.initialDocCount)
          ? Math.max(0, Math.floor(rawBaseline.initialDocCount))
          : 0,
      initialCardCount:
        typeof rawBaseline?.initialCardCount === 'number' &&
        Number.isFinite(rawBaseline.initialCardCount)
          ? Math.max(0, Math.floor(rawBaseline.initialCardCount))
          : 0,
      initialReviewCount:
        typeof rawBaseline?.initialReviewCount === 'number' &&
        Number.isFinite(rawBaseline.initialReviewCount)
          ? Math.max(0, Math.floor(rawBaseline.initialReviewCount))
          : 0,
    }

    return {
      version: 1,
      phase,
      setupCompleted: Boolean(parsed.setupCompleted),
      spotlightCompleted: Boolean(parsed.spotlightCompleted),
      checklistDismissed: Boolean(parsed.checklistDismissed),
      checklistCollapsed: Boolean(parsed.checklistCollapsed),
      startPath,
      baseline,
      signals: {
        usedPowerTool: Boolean(parsed.signals?.usedPowerTool),
      },
    }
  } catch {
    return null
  }
}

export function saveOnboardingState(state: OnboardingState): void {
  try {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Ignore storage write errors (e.g., private browsing quota)
  }
}

export function resolveInitialOnboardingState(params: {
  activeRemCount: number
  reviewLogCount: number
}): OnboardingState {
  const existing = loadOnboardingState()
  if (existing) return existing

  // Returning workspace with existing data: stay out of the user's way.
  if (params.activeRemCount > 0 || params.reviewLogCount > 0) {
    const completed: OnboardingState = {
      version: 1,
      phase: 'completed',
      setupCompleted: true,
      spotlightCompleted: true,
      checklistDismissed: true,
      checklistCollapsed: false,
      startPath: null,
      baseline: createEmptyBaseline(),
      signals: { usedPowerTool: false },
    }
    saveOnboardingState(completed)
    return completed
  }

  return createDefaultOnboardingState('setup')
}

export function buildOnboardingBaseline(params: {
  allRems: Rem[]
  allCards: Card[]
  reviewLogs: ReviewLog[]
  starterRemIds?: string[]
  starterCardIds?: string[]
}): OnboardingBaseline {
  const starterRemIds = params.starterRemIds ?? []
  const starterCardIds = params.starterCardIds ?? []
  const starterCardIdSet = new Set(starterCardIds)
  const remById = new Map(params.allRems.map((r) => [r.id, r]))

  const starterCardContents: Record<string, string> = {}
  for (const card of params.allCards) {
    if (card.deletedAt !== null) continue
    if (starterCardIdSet.has(card.id)) {
      const rem = remById.get(card.remId)
      if (rem && rem.deletedAt === null) {
        starterCardContents[rem.id] = rem.content.trim()
      }
    }
  }

  const initialDocCount = params.allRems.filter(
    (r) =>
      r.deletedAt === null &&
      (r.type === 'document' || r.type === 'folder'),
  ).length

  const initialCardCount = params.allCards.filter(
    (c) => c.deletedAt === null && !c.suspended,
  ).length

  return {
    starterRemIds,
    starterCardIds,
    starterCardContents,
    initialDocCount,
    initialCardCount,
    initialReviewCount: params.reviewLogs.length,
  }
}

export function evaluateOnboardingChecklist(params: {
  state: OnboardingState
  allRems: Rem[]
  allCards: Card[]
  reviewLogs: ReviewLog[]
  pomoLogs: PomodoroLog[]
  examPlans: ExamPlan[]
  syncProviderId: string | null
}): ChecklistEvaluation {
  const { state, allRems, allCards, reviewLogs, pomoLogs, examPlans, syncProviderId } =
    params
  const { baseline, signals } = state

  const starterRemIdSet = new Set(baseline.starterRemIds)
  const starterCardIdSet = new Set(baseline.starterCardIds)

  const activeRems = allRems.filter((r) => r.deletedAt === null)
  const activeCards = allCards.filter((c) => c.deletedAt === null && !c.suspended)
  const activeRemById = new Map(activeRems.map((r) => [r.id, r]))

  // 1. Create a flashcard (new card created OR starter card bullet edited)
  const hasNewCard =
    activeCards.length > baseline.initialCardCount ||
    activeCards.some((c) => !starterCardIdSet.has(c.id))
  const editedStarterCard = Object.entries(baseline.starterCardContents).some(
    ([remId, initialContent]) => {
      const current = activeRemById.get(remId)
      return current !== undefined && current.content.trim() !== initialContent
    },
  )
  const createCardDone = hasNewCard || editedStarterCard

  // 2. Complete at least 1 review
  const firstReviewDone = reviewLogs.length > baseline.initialReviewCount

  // 3. Create a note or folder outside the seeded starter set
  const activeDocsAndFolders = activeRems.filter(
    (r) => r.type === 'document' || r.type === 'folder',
  )
  const createNoteDone =
    activeDocsAndFolders.length > baseline.initialDocCount ||
    activeDocsAndFolders.some((r) => !starterRemIdSet.has(r.id))

  // 4. Explore a power tool (Search, Exam Mode, Pomodoro, or Sync)
  const explorePowerToolDone =
    signals.usedPowerTool ||
    examPlans.length > 0 ||
    pomoLogs.length > 0 ||
    syncProviderId !== null

  const items: ChecklistItemStatus[] = [
    { id: 'create_card', done: createCardDone },
    { id: 'first_review', done: firstReviewDone },
    { id: 'create_note', done: createNoteDone },
    { id: 'explore_power_tool', done: explorePowerToolDone },
  ]

  const completedCount = items.filter((item) => item.done).length
  return {
    items,
    completedCount,
    totalCount: items.length,
    allDone: completedCount === items.length,
  }
}
