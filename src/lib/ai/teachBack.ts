import {
  completeJsonWithFallback,
  parseCardGenResponse,
  type AiCardGenParseResult,
} from '@/lib/ai/cardGen'
import {
  DEFAULT_MAX_CONTEXT_CHARS,
  estimateTokens,
  filterPublicRems,
  sanitizeTextForPrompt,
} from '@/lib/ai/contextBuilder'
import {
  buildTeachBackGapCardsSystemPrompt,
  type TutorMessage,
} from '@/lib/ai/prompts'
import type { AiProviderConfig } from '@/lib/ai/types'
import { computeRetrievability, getCardKnowledge, type CardKnowledge } from '@/lib/cardKnowledge'
import { getUpcomingExamsForRem } from '@/lib/docContext'
import { exportRemTreeToMarkdown } from '@/lib/exportWorkspace'
import type { SupportedLocale } from '@/lib/settingsStore'
import { collectSubtreeIds } from '@/lib/tree'
import type { Card, ExamPlan, Rem } from '@/types/domain'

export type TeachBackScope =
  | { kind: 'document'; remId: string }
  | { kind: 'folder'; remId: string }
  | { kind: 'exam_plan'; examPlan: ExamPlan }
  | { kind: 'workspace' }

export interface WeakCardSummary {
  card: Card
  remTitle: string
  stability: number
  lapses: number
  retrievability: number | null
  knowledgeLabel: CardKnowledge['label']
  weaknessScore: number
  reasons: string[]
}

export interface TeachBackCountdown {
  title: string
  daysLeft: number
  intensity: ExamPlan['intensity']
}

export interface BuiltTeachBackContext {
  title: string
  scopeLabel: string
  text: string
  estimatedTokens: number
  truncated: boolean
  excludedPrivateCount: number
  targetIsPrivate: boolean
  weakCards: WeakCardSummary[]
  totalCardsInScope: number
  examCountdown: TeachBackCountdown | null
  candidateDocuments: Array<{ id: string; title: string }>
}

const PRIVATE_SCOPE_MESSAGE =
  'This Teach-Back scope is marked #private and excluded from AI context.'

function resolveScopeRoots(
  scope: TeachBackScope,
  allRems: Rem[],
): { rootIds: string[]; title: string; scopeLabel: string } {
  const byId = new Map(allRems.map((r) => [r.id, r]))
  if (scope.kind === 'document' || scope.kind === 'folder') {
    const rem = byId.get(scope.remId)
    return {
      rootIds: rem && rem.deletedAt === null ? [rem.id] : [],
      title: rem?.content.trim() || (scope.kind === 'folder' ? 'Untitled Folder' : 'Untitled Document'),
      scopeLabel: scope.kind === 'folder' ? 'Folder' : 'Document',
    }
  }
  if (scope.kind === 'exam_plan') {
    return {
      rootIds: scope.examPlan.scopeRemIds.filter((id) => {
        const rem = byId.get(id)
        return rem && rem.deletedAt === null
      }),
      title: scope.examPlan.title || 'Scheduled Exam',
      scopeLabel: 'Exam Plan',
    }
  }
  return {
    rootIds: [],
    title: 'Workspace Review',
    scopeLabel: 'Workspace',
  }
}

function getParentDocumentTitle(remById: Map<string, Rem>, remId: string): string {
  let curr = remById.get(remId)
  const seen = new Set<string>()
  while (curr && !seen.has(curr.id)) {
    seen.add(curr.id)
    if (curr.type === 'document' || curr.type === 'folder') {
      return curr.content.trim() || 'Untitled'
    }
    curr = curr.parentId ? remById.get(curr.parentId) : undefined
  }
  return 'Workspace'
}

export function selectWeakCardsForTeachBack(params: {
  scope: TeachBackScope
  allRems: Rem[]
  allCards: Card[]
  now?: number
  limit?: number
}): {
  weakCards: WeakCardSummary[]
  totalCardsInScope: number
  excludedPrivateCount: number
  targetIsPrivate: boolean
} {
  const now = params.now ?? Date.now()
  const limit = Math.max(1, params.limit ?? 8)
  const { publicRems, excludedPrivateCount, privateIds } = filterPublicRems(
    params.allRems,
  )
  const publicRemById = new Map(publicRems.map((r) => [r.id, r]))
  const { rootIds } = resolveScopeRoots(params.scope, params.allRems)

  let targetIsPrivate = false
  if (params.scope.kind === 'document' || params.scope.kind === 'folder') {
    targetIsPrivate = privateIds.has(params.scope.remId)
  } else if (params.scope.kind === 'exam_plan' && rootIds.length > 0) {
    targetIsPrivate = rootIds.every((id) => privateIds.has(id))
  }

  if (targetIsPrivate) {
    return {
      weakCards: [],
      totalCardsInScope: 0,
      excludedPrivateCount,
      targetIsPrivate: true,
    }
  }

  let scopedPublicRemIds: Set<string> | null = null
  if (params.scope.kind !== 'workspace') {
    scopedPublicRemIds = new Set<string>()
    for (const rootId of rootIds) {
      for (const subId of collectSubtreeIds(publicRems, rootId)) {
        scopedPublicRemIds.add(subId)
      }
    }
  }

  const eligibleCards = params.allCards.filter((c) => {
    if (c.deletedAt !== null || c.suspended) return false
    if (!publicRemById.has(c.remId)) return false
    if (scopedPublicRemIds && !scopedPublicRemIds.has(c.remId)) return false
    return true
  })

  const scored: WeakCardSummary[] = eligibleCards.map((card) => {
    const retrievability = computeRetrievability(card, now)
    const knowledge = getCardKnowledge(card, now)
    const reasons: string[] = []
    let weaknessScore = 0

    if (card.lapses > 0) {
      weaknessScore += card.lapses * 35
      reasons.push(`${card.lapses} lapse${card.lapses === 1 ? '' : 's'}`)
    }
    if (card.fsrsState === 'relearning') {
      weaknessScore += 40
      reasons.push('Relearning')
    }
    if (card.reps > 0 && card.stability < 3) {
      weaknessScore += (3 - card.stability) * 20
      reasons.push(`Low stability (${card.stability.toFixed(1)}d)`)
    }
    if (retrievability !== null && retrievability < 0.85) {
      weaknessScore += (0.85 - retrievability) * 100
      reasons.push(`${Math.round(retrievability * 100)}% retrievability`)
    }
    if (card.reps === 0) {
      weaknessScore += 15
      reasons.push('Unseen')
    }

    if (reasons.length === 0) {
      reasons.push(knowledge.label)
    }

    return {
      card,
      remTitle: getParentDocumentTitle(publicRemById, card.remId),
      stability: card.stability,
      lapses: card.lapses,
      retrievability,
      knowledgeLabel: knowledge.label,
      weaknessScore,
      reasons,
    }
  })

  scored.sort((a, b) => {
    if (b.weaknessScore !== a.weaknessScore) {
      return b.weaknessScore - a.weaknessScore
    }
    if (b.lapses !== a.lapses) return b.lapses - a.lapses
    const aRet = a.retrievability ?? 1
    const bRet = b.retrievability ?? 1
    if (aRet !== bRet) return aRet - bRet
    if (a.stability !== b.stability) return a.stability - b.stability
    return a.card.dueAt - b.card.dueAt
  })

  return {
    weakCards: scored.slice(0, limit),
    totalCardsInScope: eligibleCards.length,
    excludedPrivateCount,
    targetIsPrivate: false,
  }
}

export function buildTeachBackContext(params: {
  scope: TeachBackScope
  allRems: Rem[]
  allCards: Card[]
  examPlans: ExamPlan[]
  now?: number
  maxChars?: number
}): BuiltTeachBackContext {
  const now = params.now ?? Date.now()
  const maxChars = Math.max(800, params.maxChars ?? DEFAULT_MAX_CONTEXT_CHARS)
  const { publicRems, excludedPrivateCount } = filterPublicRems(params.allRems)
  const { rootIds, title, scopeLabel } = resolveScopeRoots(
    params.scope,
    params.allRems,
  )

  const weakSelection = selectWeakCardsForTeachBack({
    scope: params.scope,
    allRems: params.allRems,
    allCards: params.allCards,
    now,
    limit: 8,
  })

  let examCountdown: TeachBackCountdown | null = null
  if (params.scope.kind === 'exam_plan') {
    const plan = params.scope.examPlan
    examCountdown = {
      title: plan.title,
      daysLeft: Math.max(0, Math.ceil((plan.examDate - now) / 86_400_000)),
      intensity: plan.intensity,
    }
  } else if (params.scope.kind === 'document' || params.scope.kind === 'folder') {
    const matches = getUpcomingExamsForRem(
      params.scope.remId,
      params.allRems,
      params.examPlans,
      now,
    )
    if (matches[0]) {
      examCountdown = {
        title: matches[0].plan.title,
        daysLeft: matches[0].daysLeft,
        intensity: matches[0].plan.intensity,
      }
    }
  } else {
    const soonest = [...params.examPlans]
      .filter((p) => p.isActive && p.examDate > now)
      .sort((a, b) => a.examDate - b.examDate)[0]
    if (soonest) {
      examCountdown = {
        title: soonest.title,
        daysLeft: Math.max(1, Math.ceil((soonest.examDate - now) / 86_400_000)),
        intensity: soonest.intensity,
      }
    }
  }

  // Candidate document targets for inserting gap-patching flashcards
  const scopedIdsSet = new Set<string>()
  for (const rootId of rootIds) {
    for (const id of collectSubtreeIds(publicRems, rootId)) {
      scopedIdsSet.add(id)
    }
  }
  const scopedDocs = publicRems
    .filter(
      (r) =>
        r.type === 'document' &&
        (params.scope.kind === 'workspace' || scopedIdsSet.has(r.id)),
    )
    .map((r) => ({ id: r.id, title: r.content.trim() || 'Untitled Document' }))

  const fallbackDocs =
    scopedDocs.length > 0
      ? scopedDocs
      : publicRems
          .filter((r) => r.type === 'document')
          .map((r) => ({ id: r.id, title: r.content.trim() || 'Untitled Document' }))

  if (weakSelection.targetIsPrivate) {
    return {
      title,
      scopeLabel,
      text: PRIVATE_SCOPE_MESSAGE,
      estimatedTokens: estimateTokens(PRIVATE_SCOPE_MESSAGE),
      truncated: false,
      excludedPrivateCount: weakSelection.excludedPrivateCount,
      targetIsPrivate: true,
      weakCards: [],
      totalCardsInScope: 0,
      examCountdown,
      candidateDocuments: fallbackDocs,
    }
  }

  const sections: string[] = [
    `## Teach-Back Scope\n${title} (${scopeLabel})`,
  ]

  if (examCountdown) {
    sections.push(
      `## Upcoming Exam\n${examCountdown.title}: ${examCountdown.daysLeft}d remaining (${examCountdown.intensity} intensity)`,
    )
  }

  if (weakSelection.weakCards.length > 0) {
    const cardLines = weakSelection.weakCards.map((wc, idx) => {
      const prompt = sanitizeTextForPrompt(wc.card.prompt).replace(/\s+/g, ' ').trim()
      const answer = sanitizeTextForPrompt(wc.card.answer).replace(/\s+/g, ' ').trim()
      const meta = wc.reasons.join(', ')
      return `${idx + 1}. [${wc.remTitle}] Q: ${prompt} | A: ${answer} (${meta})`
    })
    sections.push(
      ['## Weak & High-Priority FSRS Cards', ...cardLines].join('\n'),
    )
  }

  const docRoots = publicRems.filter(
    (r) =>
      r.type === 'document' &&
      (params.scope.kind === 'workspace' || scopedIdsSet.has(r.id)),
  )
  const outlineBlocks: string[] = []
  for (const doc of docRoots.slice(0, 6)) {
    const md = sanitizeTextForPrompt(
      exportRemTreeToMarkdown(publicRems, doc),
    ).trim()
    if (md) outlineBlocks.push(md)
  }
  if (outlineBlocks.length > 0) {
    sections.push(`## Study Notes Excerpt\n${outlineBlocks.join('\n\n')}`)
  }

  let joined = sections.join('\n\n')
  let truncated = false
  if (joined.length > maxChars) {
    joined = `${joined.slice(0, maxChars - 36).trimEnd()}\n... [truncated to fit context budget]`
    truncated = true
  }

  return {
    title,
    scopeLabel,
    text: joined,
    estimatedTokens: estimateTokens(joined),
    truncated,
    excludedPrivateCount,
    targetIsPrivate: false,
    weakCards: weakSelection.weakCards,
    totalCardsInScope: weakSelection.totalCardsInScope,
    examCountdown,
    candidateDocuments: fallbackDocs,
  }
}

export async function requestTeachBackGapCards(
  params: {
    messages: TutorMessage[]
    context: BuiltTeachBackContext
    config: AiProviderConfig
    appLanguage: SupportedLocale
  },
  signal?: AbortSignal,
): Promise<AiCardGenParseResult> {
  const systemPrompt = buildTeachBackGapCardsSystemPrompt({
    config: params.config,
    appLanguage: params.appLanguage,
  })

  const transcript = params.messages
    .filter((m) => m.content.trim().length > 0)
    .slice(-12)
    .map(
      (m) =>
        `${m.role === 'user' ? 'Student' : 'Coach'}: ${sanitizeTextForPrompt(m.content)}`,
    )
    .join('\n\n')

  const userPrompt = [
    '=== TEACH-BACK CONTEXT ===',
    params.context.text,
    '',
    '=== COACHING CONVERSATION ===',
    transcript || 'Generate targeted cards for the weakest concepts above.',
    '',
    'Extract 2 to 6 atomic openCard flashcards patching ONLY the conceptual gaps and misconceptions uncovered above.',
  ].join('\n')

  const rawText = await completeJsonWithFallback(
    {
      systemPrompt,
      userPrompt,
      config: params.config,
      temperature: 0.3,
    },
    signal,
  )

  return parseCardGenResponse(rawText)
}
