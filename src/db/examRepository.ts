import { recordCardReview } from '@/db/cardRepository'
import { db } from '@/db/database'
import {
  buildExamItems,
  type ExamCardFilter,
  type ExamModeOption,
} from '@/lib/examEngine'
import { newId } from '@/lib/tree'
import type { Card, Exam, ExamItem, Rem } from '@/types/domain'

export async function createAndStartExam(params: {
  title: string
  allRems: Rem[]
  allCards: Card[]
  scopeRemIds: string[]
  filter: ExamCardFilter
  mode: ExamModeOption
  questionLimit: number
  timeLimitSec: number | null
  explicitCardIds?: string[]
}): Promise<{ exam: Exam; items: ExamItem[] } | null> {
  const examId = newId()
  const rawItems = buildExamItems({
    examId,
    allRems: params.allRems,
    allCards: params.allCards,
    scopeRemIds: params.scopeRemIds,
    filter: params.filter,
    mode: params.mode,
    questionLimit: params.questionLimit,
    explicitCardIds: params.explicitCardIds,
  })

  if (rawItems.length === 0) return null

  const exam: Exam = {
    id: examId,
    title: params.title,
    scopeRemIds: params.scopeRemIds,
    questionLimit: rawItems.length,
    timeLimitSec: params.timeLimitSec,
    score: null,
    startedAt: Date.now(),
    completedAt: null,
  }

  const items: ExamItem[] = rawItems.map((item) => ({
    ...item,
    id: newId(),
  }))

  await db.transaction('rw', db.exams, db.examItems, async () => {
    await db.exams.add(exam)
    await db.examItems.bulkAdd(items)
  })

  return { exam, items }
}

export async function updateExamItem(
  itemId: string,
  patch: Partial<
    Pick<
      ExamItem,
      | 'userAnswer'
      | 'isCorrect'
      | 'flagged'
      | 'timeMs'
      | 'choices'
      | 'prompt'
      | 'mode'
    >
  >,
): Promise<void> {
  await db.examItems.update(itemId, patch)
}

export async function finishExam(
  examId: string,
  items: ExamItem[],
): Promise<Exam | undefined> {
  const correctCount = items.filter((item) => item.isCorrect === true).length
  const score =
    items.length > 0 ? Math.round((correctCount / items.length) * 100) : 0

  await db.exams.update(examId, {
    score,
    completedAt: Date.now(),
  })
  return db.exams.get(examId)
}

export async function markMissedCardsAsForgot(
  items: ExamItem[],
  allCards: Card[],
): Promise<number> {
  const cardById = new Map(allCards.map((c) => [c.id, c]))
  const missedCardIds = new Set(
    items.filter((i) => i.isCorrect !== true).map((i) => i.cardId),
  )

  let updated = 0
  for (const cardId of missedCardIds) {
    const card = cardById.get(cardId)
    if (!card || card.deletedAt !== null) continue
    await recordCardReview(card, 1, 0)
    updated += 1
  }
  return updated
}
