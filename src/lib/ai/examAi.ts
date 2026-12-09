import { completeJsonWithFallback, extractJsonPayload } from '@/lib/ai/cardGen'
import { filterPublicRems, sanitizeTextForPrompt } from '@/lib/ai/contextBuilder'
import { isAbortError } from '@/lib/ai/errors'
import {
  buildSemanticGradeSystemPrompt,
  buildSmartDistractorsSystemPrompt,
} from '@/lib/ai/prompts'
import type { AiProviderConfig } from '@/lib/ai/types'
import {
  countSameDocumentDistractors,
  isTypeInAnswerCorrect,
  mergeAndDeduplicateChoices,
  normalizeAnswer,
  type ExamModeOption,
} from '@/lib/examEngine'
import type { SupportedLocale } from '@/lib/settingsStore'
import type { Card, ExamItem, Rem } from '@/types/domain'

export type SemanticGradeVerdict = 'correct' | 'partial' | 'incorrect'

export function suggestedRatingForSemanticVerdict(
  verdict: SemanticGradeVerdict,
): 1 | 2 | 3 {
  if (verdict === 'correct') return 3
  if (verdict === 'partial') return 2
  return 1
}

export interface SemanticGradeResult {
  verdict: SemanticGradeVerdict
  explanation: string
  missedNuance?: string
  usedFallback: boolean
  fallbackReason?: 'offline' | 'private' | 'error'
}

export interface SmartDistractorSuggestion {
  cardId: string
  distractors: string[]
  scenarioPrompt?: string
}

export interface EnrichExamItemsResult {
  items: ExamItem[]
  enrichedCount: number
  skippedPrivateCount: number
  usedFallback: boolean
  fallbackReason?: 'offline' | 'error'
}

function normalizeVerdict(raw: unknown): SemanticGradeVerdict | null {
  if (typeof raw !== 'string') return null
  const cleaned = raw.trim().toLowerCase().replace(/[\s-]+/g, '_')
  if (cleaned === 'correct' || cleaned === 'pass' || cleaned === 'right') {
    return 'correct'
  }
  if (
    cleaned === 'partial' ||
    cleaned === 'partially_correct' ||
    cleaned === 'almost'
  ) {
    return 'partial'
  }
  if (cleaned === 'incorrect' || cleaned === 'wrong' || cleaned === 'fail') {
    return 'incorrect'
  }
  return null
}

function defaultExplanationForVerdict(verdict: SemanticGradeVerdict): string {
  if (verdict === 'correct') return 'Captures the expected concept accurately.'
  if (verdict === 'partial') {
    return 'Partially right, though an important detail or qualifier was missed.'
  }
  return 'Does not match the expected concept.'
}

export function parseSemanticGradeResponse(
  rawText: string,
): Omit<SemanticGradeResult, 'usedFallback' | 'fallbackReason'> | null {
  const payload = extractJsonPayload(rawText)
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const obj = payload as Record<string, unknown>
    const verdict = normalizeVerdict(obj.verdict ?? obj.grade ?? obj.result)
    if (verdict) {
      const explanation =
        typeof obj.explanation === 'string' && obj.explanation.trim()
          ? obj.explanation.trim()
          : typeof obj.feedback === 'string' && obj.feedback.trim()
            ? obj.feedback.trim()
            : defaultExplanationForVerdict(verdict)
      const missedRaw =
        typeof obj.missedNuance === 'string'
          ? obj.missedNuance.trim()
          : typeof obj.missed_nuance === 'string'
            ? obj.missed_nuance.trim()
            : ''
      return {
        verdict,
        explanation,
        ...(missedRaw && verdict !== 'correct' ? { missedNuance: missedRaw } : {}),
      }
    }
  }

  // Fallback for non-JSON plain text lines such as `verdict: partial`
  const verdictMatch = rawText.match(
    /(?:^|\n)\s*(?:verdict|grade)\s*:\s*(correct|partially_correct|partial|incorrect)/i,
  )
  if (!verdictMatch) return null
  const verdict = normalizeVerdict(verdictMatch[1])
  if (!verdict) return null

  const explanationMatch = rawText.match(
    /(?:^|\n)\s*(?:explanation|feedback)\s*:\s*(.+)/i,
  )
  const missedMatch = rawText.match(
    /(?:^|\n)\s*(?:missed\s*nuance|missedNuance|missed)\s*:\s*(.+)/i,
  )

  return {
    verdict,
    explanation: explanationMatch?.[1]?.trim() || defaultExplanationForVerdict(verdict),
    ...(missedMatch?.[1]?.trim() && verdict !== 'correct'
      ? { missedNuance: missedMatch[1].trim() }
      : {}),
  }
}

function buildLocalTypeInFallback(
  userAnswer: string,
  expectedAnswer: string,
  reason: 'offline' | 'private' | 'error',
): SemanticGradeResult {
  const isLocalCorrect = isTypeInAnswerCorrect(userAnswer, expectedAnswer)
  return {
    verdict: isLocalCorrect ? 'correct' : 'incorrect',
    explanation: isLocalCorrect
      ? 'Matched expected answer using local text check.'
      : 'Did not match the expected answer under local text check.',
    usedFallback: true,
    fallbackReason: reason,
  }
}

export async function gradeTypeInAnswerWithAi(
  params: {
    prompt: string
    expectedAnswer: string
    userAnswer: string
    card?: Card | null
    allRems?: Rem[]
    config: AiProviderConfig
    appLanguage: SupportedLocale
  },
  signal?: AbortSignal,
): Promise<SemanticGradeResult> {
  const trimmedUser = params.userAnswer.trim()
  if (!trimmedUser) {
    return {
      verdict: 'incorrect',
      explanation: 'No answer entered.',
      usedFallback: false,
    }
  }

  if (normalizeAnswer(trimmedUser) === normalizeAnswer(params.expectedAnswer)) {
    return {
      verdict: 'correct',
      explanation: 'Exact match.',
      usedFallback: false,
    }
  }

  if (params.card && params.allRems) {
    const { privateIds } = filterPublicRems(params.allRems)
    if (privateIds.has(params.card.remId)) {
      return buildLocalTypeInFallback(
        trimmedUser,
        params.expectedAnswer,
        'private',
      )
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return buildLocalTypeInFallback(
      trimmedUser,
      params.expectedAnswer,
      'offline',
    )
  }

  const systemPrompt = buildSemanticGradeSystemPrompt({
    config: params.config,
    appLanguage: params.appLanguage,
  })
  const userPrompt = [
    `Question prompt: ${sanitizeTextForPrompt(params.prompt)}`,
    `Reference answer: ${sanitizeTextForPrompt(params.expectedAnswer)}`,
    `Student answer: ${sanitizeTextForPrompt(trimmedUser)}`,
  ].join('\n')

  try {
    const rawText = await completeJsonWithFallback(
      {
        systemPrompt,
        userPrompt,
        config: params.config,
        temperature: 0.1,
        anthropicMaxTokens: 2048,
      },
      signal,
    )
    const parsed = parseSemanticGradeResponse(rawText)
    if (!parsed) {
      return buildLocalTypeInFallback(
        trimmedUser,
        params.expectedAnswer,
        'error',
      )
    }
    return {
      ...parsed,
      usedFallback: false,
    }
  } catch (err) {
    if (isAbortError(err)) throw err
    return buildLocalTypeInFallback(
      trimmedUser,
      params.expectedAnswer,
      'error',
    )
  }
}

export function parseSmartDistractorsResponse(
  rawText: string,
): SmartDistractorSuggestion[] {
  const payload = extractJsonPayload(rawText)
  if (!payload) return []

  const rawArray = Array.isArray(payload)
    ? payload
    : typeof payload === 'object'
      ? (payload as Record<string, unknown>).items ??
        (payload as Record<string, unknown>).questions ??
        (payload as Record<string, unknown>).distractors
      : null

  if (!Array.isArray(rawArray)) return []

  const results: SmartDistractorSuggestion[] = []
  for (const entry of rawArray) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const obj = entry as Record<string, unknown>
    const cardId =
      typeof obj.cardId === 'string'
        ? obj.cardId.trim()
        : typeof obj.id === 'string'
          ? obj.id.trim()
          : ''
    if (!cardId) continue

    const distractors = Array.isArray(obj.distractors)
      ? obj.distractors
          .filter((d): d is string => typeof d === 'string')
          .map((d) => d.trim())
          .filter(Boolean)
      : []

    const scenarioPrompt =
      typeof obj.scenarioPrompt === 'string' && obj.scenarioPrompt.trim()
        ? obj.scenarioPrompt.trim()
        : typeof obj.scenario === 'string' && obj.scenario.trim()
          ? obj.scenario.trim()
          : undefined

    results.push({
      cardId,
      distractors,
      ...(scenarioPrompt ? { scenarioPrompt } : {}),
    })
  }

  return results
}

const DISTRACTOR_BATCH_SIZE = 8

export async function enrichExamItemsWithAiDistractors(
  params: {
    items: ExamItem[]
    allCards: Card[]
    allRems: Rem[]
    quizMode: ExamModeOption
    includeScenarios: boolean
    config: AiProviderConfig
    appLanguage: SupportedLocale
    rng?: () => number
  },
  signal?: AbortSignal,
): Promise<EnrichExamItemsResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      items: params.items,
      enrichedCount: 0,
      skippedPrivateCount: 0,
      usedFallback: true,
      fallbackReason: 'offline',
    }
  }

  if (params.quizMode !== 'multiple_choice' && params.quizMode !== 'mixed') {
    return {
      items: params.items,
      enrichedCount: 0,
      skippedPrivateCount: 0,
      usedFallback: false,
    }
  }

  const { privateIds } = filterPublicRems(params.allRems)
  const activeCards = params.allCards.filter(
    (c) => c.deletedAt === null && !c.suspended,
  )
  const cardById = new Map(activeCards.map((c) => [c.id, c]))

  let skippedPrivateCount = 0
  const eligible: Array<{ item: ExamItem; card: Card }> = []

  for (const item of params.items) {
    const card = cardById.get(item.cardId)
    if (!card) continue
    if (
      card.cardType === 'image_occlusion' ||
      card.cardType === 'list' ||
      card.cardType === 'ordered_list' ||
      card.cardType === 'multiline'
    ) {
      continue
    }

    const modeMatches =
      item.mode === 'multiple_choice' ||
      (params.quizMode === 'multiple_choice' && item.mode === 'recall')
    if (!modeMatches) continue

    if (privateIds.has(card.remId)) {
      skippedPrivateCount += 1
      continue
    }

    const sameDocDistractors = countSameDocumentDistractors(
      card,
      activeCards,
      params.allRems,
    )
    const needsEnrichment =
      params.includeScenarios ||
      sameDocDistractors < 3 ||
      (item.choices?.length ?? 0) < 4
    if (needsEnrichment) {
      eligible.push({ item, card })
    }
  }

  if (eligible.length === 0) {
    return {
      items: params.items,
      enrichedCount: 0,
      skippedPrivateCount,
      usedFallback: false,
    }
  }

  const systemPrompt = buildSmartDistractorsSystemPrompt({
    config: params.config,
    appLanguage: params.appLanguage,
    includeScenarios: params.includeScenarios,
  })

  const suggestionByCardId = new Map<string, SmartDistractorSuggestion>()
  let hadProviderFailure = false

  for (let i = 0; i < eligible.length; i += DISTRACTOR_BATCH_SIZE) {
    const batch = eligible.slice(i, i + DISTRACTOR_BATCH_SIZE)
    const requestPayload = batch.map(({ item, card }) => ({
      cardId: card.id,
      prompt: sanitizeTextForPrompt(item.prompt),
      expectedAnswer: sanitizeTextForPrompt(item.expectedAnswer),
      existingChoices: (item.choices ?? []).map((c) => sanitizeTextForPrompt(c)),
    }))

    try {
      const rawText = await completeJsonWithFallback(
        {
          systemPrompt,
          userPrompt: JSON.stringify({ items: requestPayload }),
          config: params.config,
          temperature: 0.3,
        },
        signal,
      )
      const parsed = parseSmartDistractorsResponse(rawText)
      if (parsed.length === 0) {
        hadProviderFailure = true
        continue
      }
      for (const suggestion of parsed) {
        suggestionByCardId.set(suggestion.cardId, suggestion)
      }
    } catch (err) {
      if (isAbortError(err)) throw err
      hadProviderFailure = true
    }
  }

  let enrichedCount = 0
  const nextItems = params.items.map((item) => {
    const suggestion = suggestionByCardId.get(item.cardId)
    if (!suggestion) return item

    const merged = mergeAndDeduplicateChoices({
      expectedAnswer: item.expectedAnswer,
      existingChoices: item.choices ?? [],
      aiDistractors: suggestion.distractors,
      totalChoices: 4,
      preferAiDistractors: true,
      rng: params.rng,
    })

    const nextPrompt =
      params.includeScenarios && suggestion.scenarioPrompt
        ? suggestion.scenarioPrompt
        : item.prompt

    const hasChoiceUpdate = merged.length >= 2
    if (!hasChoiceUpdate && nextPrompt === item.prompt) {
      return item
    }

    enrichedCount += 1
    return {
      ...item,
      mode: hasChoiceUpdate ? ('multiple_choice' as const) : item.mode,
      choices: hasChoiceUpdate ? merged : item.choices,
      prompt: nextPrompt,
    }
  })

  return {
    items: nextItems,
    enrichedCount,
    skippedPrivateCount,
    usedFallback: hadProviderFailure && enrichedCount === 0,
    ...(hadProviderFailure && enrichedCount === 0
      ? { fallbackReason: 'error' as const }
      : {}),
  }
}
