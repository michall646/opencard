import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_AI_CONFIG } from '@/lib/ai/config'
import {
  enrichExamItemsWithAiDistractors,
  gradeTypeInAnswerWithAi,
  parseSemanticGradeResponse,
  parseSmartDistractorsResponse,
  suggestedRatingForSemanticVerdict,
} from '@/lib/ai/examAi'
import type { AiProviderConfig } from '@/lib/ai/types'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import type { Card, ExamItem, Rem } from '@/types/domain'

const TEST_CONFIG: AiProviderConfig = {
  ...DEFAULT_AI_CONFIG,
  enabled: true,
  apiKey: 'sk-test-exam',
}

function jsonStreamResponse(text: string): Response {
  const encoder = new TextEncoder()
  const payload = `data: ${JSON.stringify({
    choices: [{ delta: { content: text } }],
  })}\n\ndata: [DONE]\n\n`
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(payload))
        controller.close()
      },
    }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
  )
}

function makeRem(
  id: string,
  parentId: string | null,
  type: Rem['type'],
  tags: string[] = [],
): Rem {
  return {
    id,
    parentId,
    orderKey: 'a0',
    type,
    content: id,
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags,
    createdAt: 0,
    updatedHlc: '0',
    deletedAt: null,
  }
}

function makeCard(
  id: string,
  remId: string,
  prompt: string,
  answer: string,
): Card {
  return {
    id,
    remId,
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt,
    answer,
    ...createInitialCardSchedule(1_700_000_000_000),
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
  }
}

describe('examAi', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('parses fenced and plain semantic grading responses', () => {
    const parsedJson = parseSemanticGradeResponse(
      '```json\n{"verdict":"partial","explanation":"Good start.","missedNuance":"Omitted oxygen."}\n```',
    )
    expect(parsedJson).toEqual({
      verdict: 'partial',
      explanation: 'Good start.',
      missedNuance: 'Omitted oxygen.',
    })

    const parsedPlain = parseSemanticGradeResponse(
      'verdict: correct\nexplanation: Equivalent formulation.',
    )
    expect(parsedPlain).toEqual({
      verdict: 'correct',
      explanation: 'Equivalent formulation.',
    })

    expect(suggestedRatingForSemanticVerdict('correct')).toBe(3)
    expect(suggestedRatingForSemanticVerdict('partial')).toBe(2)
    expect(suggestedRatingForSemanticVerdict('incorrect')).toBe(1)
  })

  it('grades paraphrases and partial answers via AI and skips network on exact matches or #private cards', async () => {
    const exact = await gradeTypeInAnswerWithAi({
      prompt: 'Powerhouse of the cell?',
      expectedAnswer: 'Mitochondria',
      userAnswer: '  mitochondria! ',
      config: TEST_CONFIG,
      appLanguage: 'en',
    })
    expect(exact).toMatchObject({ verdict: 'correct', usedFallback: false })
    expect(fetchMock).not.toHaveBeenCalled()

    fetchMock.mockResolvedValueOnce(
      jsonStreamResponse(
        JSON.stringify({
          verdict: 'partial',
          explanation: 'Mentions phosphorylation, misses substrate-level vs oxidative detail.',
          missedNuance: 'Role of oxygen as final electron acceptor',
        }),
      ),
    )

    const partial = await gradeTypeInAnswerWithAi({
      prompt: 'Why does aerobic respiration yield more ATP?',
      expectedAnswer: 'Oxygen acts as the final electron acceptor in oxidative phosphorylation.',
      userAnswer: 'It uses the electron transport chain to make more ATP.',
      config: TEST_CONFIG,
      appLanguage: 'en',
    })
    expect(partial).toEqual({
      verdict: 'partial',
      explanation:
        'Mentions phosphorylation, misses substrate-level vs oxidative detail.',
      missedNuance: 'Role of oxygen as final electron acceptor',
      usedFallback: false,
    })

    // #private card must not send any fetch request
    const doc = makeRem('doc1', null, 'document')
    const privBullet = makeRem('b-priv', 'doc1', 'bullet', ['private'])
    const privCard = makeCard('c-priv', 'b-priv', 'Secret?', 'Mitochondria')
    const privGrade = await gradeTypeInAnswerWithAi({
      prompt: privCard.prompt,
      expectedAnswer: privCard.answer,
      userAnswer: 'Mitochondra',
      card: privCard,
      allRems: [doc, privBullet],
      config: TEST_CONFIG,
      appLanguage: 'en',
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(privGrade).toMatchObject({
      verdict: 'correct',
      usedFallback: true,
      fallbackReason: 'private',
    })
  })

  it('falls back to Levenshtein grading on provider failure or offline state', async () => {
    fetchMock.mockRejectedValueOnce(new Error('Network down'))
    const errFallback = await gradeTypeInAnswerWithAi({
      prompt: 'Organelle?',
      expectedAnswer: 'Mitochondria',
      userAnswer: 'Mitochondra',
      config: TEST_CONFIG,
      appLanguage: 'en',
    })
    expect(errFallback).toMatchObject({
      verdict: 'correct',
      usedFallback: true,
      fallbackReason: 'error',
    })

    vi.stubGlobal('navigator', { onLine: false })
    const offlineFallback = await gradeTypeInAnswerWithAi({
      prompt: 'Organelle?',
      expectedAnswer: 'Mitochondria',
      userAnswer: 'Ribosome',
      config: TEST_CONFIG,
      appLanguage: 'en',
    })
    expect(offlineFallback).toMatchObject({
      verdict: 'incorrect',
      usedFallback: true,
      fallbackReason: 'offline',
    })
  })

  it('enriches sparse multiple-choice pools, deduplicates against expectedAnswer, rewrites scenarios, and skips #private cards', async () => {
    const doc = makeRem('doc1', null, 'document')
    const b1 = makeRem('b1', 'doc1', 'bullet')
    const bPriv = makeRem('b2', 'doc1', 'bullet', ['private'])
    const c1 = makeCard('c1', 'b1', 'What stores genetic info?', 'Nucleus')
    const cPriv = makeCard('c2', 'b2', 'Private Q?', 'Secret Answer')

    const items: ExamItem[] = [
      {
        id: 'i1',
        examId: 'ex1',
        cardId: 'c1',
        mode: 'recall',
        prompt: c1.prompt,
        expectedAnswer: c1.answer,
        choices: null,
        userAnswer: null,
        isCorrect: null,
        flagged: false,
        timeMs: 0,
      },
      {
        id: 'i2',
        examId: 'ex1',
        cardId: 'c2',
        mode: 'multiple_choice',
        prompt: cPriv.prompt,
        expectedAnswer: cPriv.answer,
        choices: ['Secret Answer', 'Other'],
        userAnswer: null,
        isCorrect: null,
        flagged: false,
        timeMs: 0,
      },
    ]

    fetchMock.mockResolvedValueOnce(
      jsonStreamResponse(
        JSON.stringify({
          items: [
            {
              cardId: 'c1',
              distractors: ['nucleus', 'Ribosome', 'Golgi body', 'Lysosome'],
              scenarioPrompt:
                'A microscope mutant lacks nuclear DNA packaging; which organelle is defective?',
            },
          ],
        }),
      ),
    )

    const result = await enrichExamItemsWithAiDistractors({
      items,
      allCards: [c1, cPriv],
      allRems: [doc, b1, bPriv],
      quizMode: 'multiple_choice',
      includeScenarios: true,
      config: TEST_CONFIG,
      appLanguage: 'en',
      rng: () => 0.4,
    })

    expect(result.enrichedCount).toBe(1)
    expect(result.skippedPrivateCount).toBe(1)
    expect(result.usedFallback).toBe(false)

    const enrichedItem = result.items[0]
    expect(enrichedItem.mode).toBe('multiple_choice')
    expect(enrichedItem.prompt).toContain('microscope mutant')
    expect(enrichedItem.choices).toHaveLength(4)
    expect(enrichedItem.choices).toContain('Nucleus')
    expect(
      new Set(enrichedItem.choices!.map((c) => c.toLowerCase())).size,
    ).toBe(4)

    // Private item stayed untouched
    expect(result.items[1].choices).toEqual(['Secret Answer', 'Other'])

    // Verify parseSmartDistractorsResponse handles array payloads cleanly too
    expect(
      parseSmartDistractorsResponse('[{"cardId":"x","distractors":["A","B"]}]'),
    ).toEqual([{ cardId: 'x', distractors: ['A', 'B'] }])
  })
})
