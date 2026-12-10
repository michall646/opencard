import { collectSubtreeIds, getDisabledDeckRemIds } from '@/lib/tree'
import type { Card, ExamItem, ExamQuestionMode, Rem } from '@/types/domain'

export type ExamCardFilter = 'all' | 'weak' | 'new'
export type ExamModeOption = 'mixed' | ExamQuestionMode

export function normalizeAnswer(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (m === 0) return n
  if (n === 0) return m

  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    let prev = dp[0]
    dp[0] = i
    for (let j = 1; j <= n; j++) {
      const temp = dp[j]
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost)
      prev = temp
    }
  }
  return dp[n]
}

export function isTypeInAnswerCorrect(
  userInput: string,
  expectedAnswer: string,
): boolean {
  const normUser = normalizeAnswer(userInput)
  const normExpected = normalizeAnswer(expectedAnswer)
  if (!normUser || !normExpected) return false
  if (normUser === normExpected) return true

  if (normExpected.length >= 5) {
    const maxDist = Math.max(1, Math.floor(normExpected.length * 0.2))
    return levenshteinDistance(normUser, normExpected) <= maxDist
  }
  return false
}

export function shuffleArray<T>(items: T[], rng: () => number = Math.random): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function getParentDocId(allRems: Rem[], remId: string): string | null {
  const byId = new Map(allRems.map((r) => [r.id, r]))
  let current = byId.get(remId)
  const seen = new Set<string>()
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    if (current.type === 'document') return current.id
    current = current.parentId ? byId.get(current.parentId) : undefined
  }
  return null
}

export function generateMultipleChoiceOptions(
  targetCard: Card,
  poolCards: Card[],
  allRems: Rem[],
  totalChoices = 4,
  rng: () => number = Math.random,
): string[] | null {
  const targetAnswer = targetCard.answer.trim()
  const targetNorm = normalizeAnswer(targetAnswer)
  const targetDocId = getParentDocId(allRems, targetCard.remId)

  const sameColumnDistractors: string[] = []
  const sameDocDistractors: string[] = []
  const otherDistractors: string[] = []
  const seenNorm = new Set<string>([targetNorm])

  if (
    targetCard.cardType === 'table' &&
    targetCard.tableMeta?.columnDistractors?.length
  ) {
    for (const rawDist of targetCard.tableMeta.columnDistractors) {
      const ans = rawDist.trim()
      const norm = normalizeAnswer(ans)
      if (!ans || !norm || seenNorm.has(norm)) continue
      seenNorm.add(norm)
      sameColumnDistractors.push(ans)
    }
  }

  for (const candidate of poolCards) {
    if (candidate.id === targetCard.id || candidate.deletedAt !== null) continue
    const ans = candidate.answer.trim()
    const norm = normalizeAnswer(ans)
    if (!ans || !norm || seenNorm.has(norm)) continue
    seenNorm.add(norm)

    const candDocId = getParentDocId(allRems, candidate.remId)
    if (targetDocId && candDocId === targetDocId) {
      sameDocDistractors.push(ans)
    } else {
      otherDistractors.push(ans)
    }
  }

  const distractors = [
    ...shuffleArray(sameColumnDistractors, rng),
    ...shuffleArray(sameDocDistractors, rng),
    ...shuffleArray(otherDistractors, rng),
  ].slice(0, totalChoices - 1)

  if (distractors.length < 1) return null
  return shuffleArray([targetAnswer, ...distractors], rng)
}

export function countSameDocumentDistractors(
  targetCard: Card,
  poolCards: Card[],
  allRems: Rem[],
): number {
  const targetNorm = normalizeAnswer(targetCard.answer)
  const targetDocId = getParentDocId(allRems, targetCard.remId)
  const seenNorm = new Set<string>(targetNorm ? [targetNorm] : [])
  let count = 0

  if (
    targetCard.cardType === 'table' &&
    targetCard.tableMeta?.columnDistractors?.length
  ) {
    for (const rawDist of targetCard.tableMeta.columnDistractors) {
      const norm = normalizeAnswer(rawDist)
      if (!norm || seenNorm.has(norm)) continue
      seenNorm.add(norm)
      count += 1
    }
  }

  if (!targetDocId) return count

  for (const candidate of poolCards) {
    if (
      candidate.id === targetCard.id ||
      candidate.deletedAt !== null ||
      candidate.suspended
    ) {
      continue
    }
    const norm = normalizeAnswer(candidate.answer)
    if (!norm || seenNorm.has(norm)) continue
    if (getParentDocId(allRems, candidate.remId) === targetDocId) {
      seenNorm.add(norm)
      count += 1
    }
  }

  return count
}

export function mergeAndDeduplicateChoices(params: {
  expectedAnswer: string
  existingChoices?: string[]
  aiDistractors: string[]
  totalChoices?: number
  preferAiDistractors?: boolean
  rng?: () => number
}): string[] {
  const expected = params.expectedAnswer.trim()
  const expectedNorm = normalizeAnswer(expected)
  const totalChoices = Math.max(2, params.totalChoices ?? 4)
  const rng = params.rng ?? Math.random

  const seenNorm = new Set<string>(expectedNorm ? [expectedNorm] : [])
  const candidates = params.preferAiDistractors
    ? [...params.aiDistractors, ...(params.existingChoices ?? [])]
    : [...(params.existingChoices ?? []), ...params.aiDistractors]

  const distractors: string[] = []
  for (const raw of candidates) {
    const cleaned = raw.trim()
    const norm = normalizeAnswer(cleaned)
    if (!cleaned || !norm || seenNorm.has(norm)) continue
    seenNorm.add(norm)
    distractors.push(cleaned)
    if (distractors.length >= totalChoices - 1) break
  }

  if (!expected) {
    return shuffleArray(distractors, rng)
  }

  return shuffleArray([expected, ...distractors], rng)
}

export function buildExamItems(params: {
  examId: string
  allRems: Rem[]
  allCards: Card[]
  scopeRemIds: string[]
  filter: ExamCardFilter
  mode: ExamModeOption
  questionLimit: number
  explicitCardIds?: string[]
  rng?: () => number
}): Omit<ExamItem, 'id'>[] {
  const rng = params.rng ?? Math.random
  const disabledRemIds = getDisabledDeckRemIds(params.allRems)
  const activeCards = params.allCards.filter(
    (c) => c.deletedAt === null && !c.suspended && !disabledRemIds.has(c.remId),
  )

  let filtered: Card[]
  if (params.explicitCardIds && params.explicitCardIds.length > 0) {
    const idSet = new Set(params.explicitCardIds)
    filtered = activeCards.filter((c) => idSet.has(c.id))
  } else {
    let allowedRemIds: Set<string> | null = null
    if (params.scopeRemIds.length > 0) {
      allowedRemIds = new Set<string>()
      for (const scopeId of params.scopeRemIds) {
        for (const id of collectSubtreeIds(params.allRems, scopeId)) {
          allowedRemIds.add(id)
        }
      }
    }

    filtered = activeCards.filter((c) => {
      if (allowedRemIds && !allowedRemIds.has(c.remId)) return false
      if (params.filter === 'weak') {
        return c.lapses > 0 || c.fsrsState === 'relearning'
      }
      if (params.filter === 'new') {
        return c.fsrsState === 'new' || c.reps === 0
      }
      return true
    })
  }

  const selected = shuffleArray(filtered, rng).slice(
    0,
    Math.max(1, params.questionLimit),
  )

  return selected.map((card) => {
    let itemMode: ExamQuestionMode
    let choices: string[] | null = null

    if (
      card.cardType === 'image_occlusion' ||
      card.cardType === 'list' ||
      card.cardType === 'ordered_list'
    ) {
      itemMode = 'recall'
    } else if (params.mode === 'multiple_choice') {
      choices = generateMultipleChoiceOptions(
        card,
        activeCards,
        params.allRems,
        4,
        rng,
      )
      itemMode = choices ? 'multiple_choice' : 'recall'
    } else if (params.mode === 'type_in') {
      itemMode = 'type_in'
    } else if (params.mode === 'recall') {
      itemMode = 'recall'
    } else {
      // mixed mode
      if (card.cardType === 'multiline' || card.answer.includes('\n')) {
        itemMode = 'recall'
      } else {
        const mc = generateMultipleChoiceOptions(
          card,
          activeCards,
          params.allRems,
          4,
          rng,
        )
        if (mc && mc.length >= 3 && card.answer.length <= 80) {
          itemMode = 'multiple_choice'
          choices = mc
        } else if (card.cardType !== 'table' && card.answer.length <= 45) {
          itemMode = 'type_in'
        } else {
          itemMode = 'recall'
        }
      }
    }

    return {
      examId: params.examId,
      cardId: card.id,
      mode: itemMode,
      prompt: card.prompt,
      expectedAnswer: card.answer,
      choices,
      userAnswer: null,
      isCorrect: null,
      flagged: false,
      timeMs: 0,
    }
  })
}
