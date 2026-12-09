import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_AI_CONFIG } from '@/lib/ai/config'
import {
  buildTeachBackContext,
  requestTeachBackGapCards,
  selectWeakCardsForTeachBack,
} from '@/lib/ai/teachBack'
import type { AiProviderConfig } from '@/lib/ai/types'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import type { Card, ExamPlan, Rem } from '@/types/domain'

const TEST_CONFIG: AiProviderConfig = {
  ...DEFAULT_AI_CONFIG,
  enabled: true,
  apiKey: 'sk-test-tb',
}

function makeRem(
  id: string,
  parentId: string | null,
  type: Rem['type'],
  content: string,
  tags: string[] = [],
): Rem {
  return {
    id,
    parentId,
    orderKey: 'a0',
    type,
    content,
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
  overrides: Partial<Card> = {},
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
    ...overrides,
  }
}

function sseResponse(text: string): Response {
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

describe('teachBack', () => {
  const fetchMock = vi.fn()
  const now = 1_700_000_000_000

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('ranks weakest cards first by lapses, stability < 3, and low retrievability while excluding #private notes', () => {
    const folder = makeRem('f1', null, 'folder', 'Biology')
    const doc = makeRem('d1', 'f1', 'document', 'Cellular Respiration')
    const bWeak = makeRem('b1', 'd1', 'bullet', 'ATP synthase :: Chemiosmosis')
    const bStrong = makeRem('b2', 'd1', 'bullet', 'Glycolysis location :: Cytosol')
    const bLowStab = makeRem('b3', 'd1', 'bullet', 'Complex IV :: Cytochrome c oxidase')
    const bPriv = makeRem('b4', 'd1', 'bullet', 'Secret #private :: Hidden', ['private'])

    const strongCard = makeCard('c-strong', 'b2', 'Glycolysis location', 'Cytosol', {
      fsrsState: 'review',
      reps: 8,
      lapses: 0,
      stability: 30,
      lastReviewedAt: now - 86_400_000,
      dueAt: now + 20 * 86_400_000,
    })
    const lowStabCard = makeCard('c-lowstab', 'b3', 'Complex IV', 'Cytochrome c oxidase', {
      fsrsState: 'review',
      reps: 3,
      lapses: 0,
      stability: 1.5,
      lastReviewedAt: now - 5 * 86_400_000,
      dueAt: now - 86_400_000,
    })
    const leechCard = makeCard('c-leech', 'b1', 'ATP synthase', 'Chemiosmosis', {
      fsrsState: 'relearning',
      reps: 6,
      lapses: 4,
      stability: 0.9,
      lastReviewedAt: now - 2 * 86_400_000,
      dueAt: now - 86_400_000,
    })
    const privCard = makeCard('c-priv', 'b4', 'Secret', 'Hidden', {
      lapses: 10,
      fsrsState: 'relearning',
    })

    const selection = selectWeakCardsForTeachBack({
      scope: { kind: 'folder', remId: 'f1' },
      allRems: [folder, doc, bWeak, bStrong, bLowStab, bPriv],
      allCards: [strongCard, lowStabCard, leechCard, privCard],
      now,
      limit: 5,
    })

    expect(selection.targetIsPrivate).toBe(false)
    expect(selection.excludedPrivateCount).toBe(1)
    expect(selection.totalCardsInScope).toBe(3)
    expect(selection.weakCards.map((w) => w.card.id)).toEqual([
      'c-leech',
      'c-lowstab',
      'c-strong',
    ])
    expect(selection.weakCards[0].reasons.join(' ')).toContain('4 lapses')
    expect(selection.weakCards[1].reasons.join(' ')).toContain('Low stability')
  })

  it('includes exam countdown days remaining and candidate documents in Teach-Back context', () => {
    const doc = makeRem('d1', null, 'document', 'Neuroscience')
    const b1 = makeRem('b1', 'd1', 'bullet', 'Myelin :: Insulates axons')
    const c1 = makeCard('c1', 'b1', 'Myelin', 'Insulates axons', {
      lapses: 2,
      stability: 1.2,
      reps: 2,
      lastReviewedAt: now - 2 * 86_400_000,
    })
    const plan: ExamPlan = {
      id: 'ex1',
      title: 'Neuro Midterm',
      examDate: now + 4 * 86_400_000,
      scopeRemIds: ['d1'],
      intensity: 'intensive',
      isActive: true,
      createdAt: now - 86_400_000,
    }

    const ctx = buildTeachBackContext({
      scope: { kind: 'exam_plan', examPlan: plan },
      allRems: [doc, b1],
      allCards: [c1],
      examPlans: [plan],
      now,
    })

    expect(ctx.examCountdown).toEqual({
      title: 'Neuro Midterm',
      daysLeft: 4,
      intensity: 'intensive',
    })
    expect(ctx.candidateDocuments).toEqual([{ id: 'd1', title: 'Neuroscience' }])
    expect(ctx.text).toContain('Neuro Midterm: 4d remaining')
    expect(ctx.text).toContain('Insulates axons')
  })

  it('extracts and validates gap-patching flashcards from the coaching transcript', async () => {
    const doc = makeRem('d1', null, 'document', 'Biochem')
    const b1 = makeRem('b1', 'd1', 'bullet', 'Notes')
    const ctx = buildTeachBackContext({
      scope: { kind: 'document', remId: 'd1' },
      allRems: [doc, b1],
      allCards: [],
      examPlans: [],
      now,
    })

    fetchMock.mockResolvedValueOnce(
      sseResponse(
        JSON.stringify({
          cards: [
            {
              content: 'Proton gradient drives ATP synthase :: True via chemiosmosis',
              children: [],
              rationale: 'Patches missed coupling step',
            },
          ],
        }),
      ),
    )

    const result = await requestTeachBackGapCards({
      messages: [
        {
          id: 'm1',
          role: 'user',
          content: 'ATP synthase makes ATP directly from glucose.',
          createdAt: now,
        },
        {
          id: 'm2',
          role: 'assistant',
          content: 'Good start — what actually spins the F0/F1 rotor?',
          createdAt: now + 1,
        },
      ],
      context: ctx,
      config: TEST_CONFIG,
      appLanguage: 'en',
    })

    expect(result.proposals).toHaveLength(1)
    expect(result.proposals[0].isValid).toBe(true)
    expect(result.proposals[0].parsedSpecs[0]?.answer).toBe(
      'True via chemiosmosis',
    )
  })
})
