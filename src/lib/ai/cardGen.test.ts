import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  isLeechCard,
  parseCardDoctorResponse,
  parseCardGenResponse,
  requestAiCardDoctor,
  requestAiCardGeneration,
  validateProposedCard,
} from '@/lib/ai/cardGen'
import { DEFAULT_AI_CONFIG } from '@/lib/ai/config'
import { buildCardContext, buildDocumentContext } from '@/lib/ai/contextBuilder'
import type { Card, Rem } from '@/types/domain'

function sseResponse(text: string): Response {
  const encoder = new TextEncoder()
  const payload = `data: ${JSON.stringify({
    choices: [{ delta: { content: text } }],
  })}\n\ndata: [DONE]\n\n`
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload))
      controller.close()
    },
  })
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

function makeRem(id: string, content: string, parentId: string | null = 'd1'): Rem {
  return {
    id,
    parentId,
    orderKey: 'a0',
    type: parentId === null ? 'document' : 'bullet',
    content,
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '000000010-test',
    deletedAt: null,
  }
}

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: 'c1',
    remId: 'b1',
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: 'Action potential threshold',
    answer: '-55 mV',
    fsrsState: 'relearning',
    stability: 0.8,
    difficulty: 8,
    elapsedDays: 0,
    scheduledDays: 1,
    reps: 10,
    lapses: 6,
    dueAt: 1000,
    lastReviewedAt: 500,
    suspended: false,
    updatedHlc: '000000010-test',
    deletedAt: null,
    ...overrides,
  }
}

describe('cardGen validation and parsing', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('validates all native openCard flashcard syntaxes through cardParser', () => {
    expect(validateProposedCard('Resting potential :: -70 mV').isValid).toBe(true)
    expect(validateProposedCard('ATP <> Adenosine triphosphate')).toMatchObject({
      isValid: true,
      parsedSpecs: expect.arrayContaining([
        expect.objectContaining({ direction: 'forward' }),
        expect.objectContaining({ direction: 'reverse' }),
      ]),
    })
    expect(validateProposedCard('Na+ enters << Depolarization').isValid).toBe(true)
    expect(
      validateProposedCard('{{c1::Sodium}} channels open first.').isValid,
    ).toBe(true)

    const multi = validateProposedCard('Phases of mitosis ::1', [
      'Prophase',
      'Metaphase',
      'Anaphase',
      'Telophase',
    ])
    expect(multi.isValid).toBe(true)
    expect(multi.parsedSpecs[0].cardType).toBe('ordered_list')

    const missingChildren = validateProposedCard('Three meninges ::*', [])
    expect(missingChildren.isValid).toBe(false)
    expect(missingChildren.validationError).toContain('child bullet')

    const plainText = validateProposedCard('Just a regular note', [])
    expect(plainText.isValid).toBe(false)
  })

  it('parses structured JSON with trailing commas, front/back objects, deduplication, and invalid filtering', () => {
    const raw = [
      '```json',
      '{',
      '  "cards": [',
      '    {"content": "Depolarization ion :: Na+ influx", "children": [], "rationale": "Core mechanism"},',
      '    {"content": "depolarization ion :: Na+ influx", "children": []},',
      '    {"front": "Repolarization", "back": "K+ efflux", "direction": "bidirectional"},',
      '    {"content": "Phases of AP :::", "children": ["- Depolarization", "- Repolarization"]},',
      '    {"content": "Invalid plain line without delimiter", "children": []},',
      '    {"content": "Empty multiline ::*", "children": []},',
      '  ]',
      '}',
      '```',
    ].join('\n')

    const result = parseCardGenResponse(raw)
    expect(result.usedFallbackParser).toBe(false)
    expect(result.discardedInvalidCount).toBe(2)
    expect(result.proposals).toHaveLength(3)
    expect(result.proposals[0].content).toBe('Depolarization ion :: Na+ influx')
    expect(result.proposals[1].content).toBe('Repolarization <> K+ efflux')
    expect(result.proposals[2].content).toBe('Phases of AP :::')
    expect(result.proposals[2].children).toEqual([
      'Depolarization',
      'Repolarization',
    ])
  })

  it('falls back gracefully on malformed non-JSON text and extracts valid single-line and multiline cards', () => {
    const malformed = [
      'Here are some flashcards for your notes:',
      '- Resting membrane potential :: -70 mV',
      '- The {{c1::Na+/K+ ATPase}} pumps 3 Na+ out and 2 K+ in.',
      'Ion channels involved ::*',
      '  - Voltage-gated Na+ channel',
      '  - Voltage-gated K+ channel',
      '- Invalid bullet without card syntax',
    ].join('\n')

    const result = parseCardGenResponse(malformed)
    expect(result.usedFallbackParser).toBe(true)
    expect(result.proposals).toHaveLength(3)
    expect(result.proposals[0].content).toBe('Resting membrane potential :: -70 mV')
    expect(result.proposals[1].parsedSpecs[0].cardType).toBe('cloze')
    expect(result.proposals[2].content).toBe('Ion channels involved ::*')
    expect(result.proposals[2].children).toEqual([
      'Voltage-gated Na+ channel',
      'Voltage-gated K+ channel',
    ])
  })

  it('parses Card Doctor diagnosis, issues, strategy, and fallback prose', () => {
    const jsonRaw = JSON.stringify({
      diagnosis: 'The prompt asks for two distinct phases without a clear cue.',
      issues: ['Overloaded prompt', 'Missing context', 'Overloaded prompt'],
      strategy: 'split',
      cards: [
        {
          content: 'Which ion influx drives rapid depolarization? :: Na+',
          children: [],
          rationale: 'Atomic single-fact recall',
        },
        {
          content: 'Which ion efflux drives repolarization? :: K+',
          children: [],
        },
      ],
    })

    const diag = parseCardDoctorResponse(jsonRaw)
    expect(diag.usedFallbackParser).toBe(false)
    expect(diag.strategy).toBe('split')
    expect(diag.issues).toEqual(['Overloaded prompt', 'Missing context'])
    expect(diag.proposals).toHaveLength(2)

    const fallbackRaw = [
      'This card combines two unrelated numbers in one question.',
      '```opencard-card',
      'Resting potential in neurons :: -70 mV',
      '```',
    ].join('\n')

    const fallbackDiag = parseCardDoctorResponse(fallbackRaw)
    expect(fallbackDiag.usedFallbackParser).toBe(true)
    expect(fallbackDiag.strategy).toBe('rewrite')
    expect(fallbackDiag.diagnosis).toContain('combines two unrelated numbers')
    expect(fallbackDiag.proposals).toHaveLength(1)
  })

  it('detects leech cards accurately against leechThreshold', () => {
    expect(isLeechCard(makeCard({ lapses: 6 }), 6)).toBe(true)
    expect(isLeechCard(makeCard({ lapses: 5 }), 6)).toBe(false)
    expect(isLeechCard(makeCard({ lapses: 10 }), 0)).toBe(false)
  })

  it('retries without jsonMode if provider returns 400 bad_request', async () => {
    const doc = makeRem('d1', 'Neuroscience', null)
    const b1 = makeRem('b1', 'Neurons fire action potentials at -55 mV')
    const docCtx = buildDocumentContext({ rootRem: doc, allRems: [doc, b1] })

    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { message: 'response_format unsupported' } }),
          { status: 400 },
        ),
      )
      .mockResolvedValueOnce(
        sseResponse(
          JSON.stringify({
            cards: [
              {
                content: 'Action potential threshold in neurons :: -55 mV',
                children: [],
              },
            ],
          }),
        ),
      )

    const res = await requestAiCardGeneration({
      config: { ...DEFAULT_AI_CONFIG, enabled: true, apiKey: 'sk-test' },
      appLanguage: 'en',
      context: docCtx,
      style: 'basic',
      count: 3,
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    const firstBody = JSON.parse(fetchMock.mock.calls[0][1].body as string)
    const secondBody = JSON.parse(fetchMock.mock.calls[1][1].body as string)
    expect(firstBody.response_format).toEqual({ type: 'json_object' })
    expect(secondBody.response_format).toBeUndefined()
    expect(res.proposals).toHaveLength(1)

    const card = makeCard()
    const cardCtx = buildCardContext({
      card,
      allRems: [doc, b1],
      leechThreshold: 5,
    })
    fetchMock.mockResolvedValueOnce(
      sseResponse(
        JSON.stringify({
          diagnosis: 'Too vague',
          issues: ['Ambiguous'],
          strategy: 'rewrite',
          cards: [{ content: 'Threshold voltage for AP :: -55 mV' }],
        }),
      ),
    )

    const docRes = await requestAiCardDoctor({
      config: { ...DEFAULT_AI_CONFIG, enabled: true, apiKey: 'sk-test' },
      appLanguage: 'en',
      context: cardCtx,
      card,
    })
    expect(docRes.diagnosis).toBe('Too vague')
    expect(docRes.proposals).toHaveLength(1)
  })

  it('omits max_tokens/maxOutputTokens for OpenAI-compat and Gemini, and uses 8192 for Anthropic', async () => {
    const doc = makeRem('d1', 'Biology', null)
    const b1 = makeRem('b1', 'Mitochondria produce ATP')
    const docCtx = buildDocumentContext({ rootRem: doc, allRems: [doc, b1] })

    // OpenAI-compat (including reasoning models like gpt-6.2-sol)
    fetchMock.mockResolvedValueOnce(
      sseResponse(JSON.stringify({ cards: [{ content: 'ATP site :: Mitochondria' }] })),
    )
    await requestAiCardGeneration({
      config: { ...DEFAULT_AI_CONFIG, enabled: true, apiKey: 'sk-test' },
      appLanguage: 'en',
      context: docCtx,
      style: 'basic',
      count: 3,
    })
    const openaiBody = JSON.parse(fetchMock.mock.calls[0][1].body as string)
    expect(openaiBody.max_tokens).toBeUndefined()
    expect(openaiBody.max_completion_tokens).toBeUndefined()

    // Gemini
    const encoder = new TextEncoder()
    const geminiStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          cards: [{ content: 'ATP site :: Mitochondria' }],
                        }),
                      },
                    ],
                  },
                },
              ],
            })}\n\n`,
          ),
        )
        controller.close()
      },
    })
    fetchMock.mockResolvedValueOnce(
      new Response(geminiStream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    )
    await requestAiCardGeneration({
      config: {
        ...DEFAULT_AI_CONFIG,
        enabled: true,
        providerId: 'gemini',
        presetId: 'gemini',
        model: 'gemini-4-hydrogen',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKey: 'AIza-test',
      },
      appLanguage: 'en',
      context: docCtx,
      style: 'basic',
      count: 3,
    })
    const geminiBody = JSON.parse(fetchMock.mock.calls[1][1].body as string)
    expect(geminiBody.generationConfig?.maxOutputTokens).toBeUndefined()

    // Anthropic
    const anthropicStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            `event: content_block_delta\ndata: ${JSON.stringify({
              type: 'content_block_delta',
              delta: {
                type: 'text_delta',
                text: JSON.stringify({
                  cards: [{ content: 'ATP site :: Mitochondria' }],
                }),
              },
            })}\n\nevent: message_stop\ndata: {"type":"message_stop"}\n\n`,
          ),
        )
        controller.close()
      },
    })
    fetchMock.mockResolvedValueOnce(
      new Response(anthropicStream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    )
    await requestAiCardGeneration({
      config: {
        ...DEFAULT_AI_CONFIG,
        enabled: true,
        providerId: 'anthropic',
        presetId: 'anthropic',
        model: 'claude-sonnet-5-5',
        baseUrl: 'https://api.anthropic.com/v1',
        apiKey: 'sk-ant-test',
      },
      appLanguage: 'en',
      context: docCtx,
      style: 'basic',
      count: 3,
    })
    const anthropicBody = JSON.parse(fetchMock.mock.calls[2][1].body as string)
    expect(anthropicBody.max_tokens).toBe(8192)
  })

  it('recovers complete cards from truncated minified and fenced JSON without leaking JSON syntax', () => {
    const truncatedMinified =
      '{"cards":[{"content":"Resting membrane potential :: -70 mV","children":[],"rationale":"Baseline"},{"content":"Depolarization driver :: Na+ influx","children":[]},{"content":"Repolarization'
    const res1 = parseCardGenResponse(truncatedMinified)
    expect(res1.wasTruncated).toBe(true)
    expect(res1.proposals).toHaveLength(2)
    expect(res1.proposals[0].content).toBe('Resting membrane potential :: -70 mV')
    expect(res1.proposals[1].content).toBe('Depolarization driver :: Na+ influx')

    const truncatedFenced = [
      '```json',
      '{',
      '  "cards": [',
      '    {',
      '      "content": "Phases of AP :::",',
      '      "children": ["Depolarization", "Repolarization"],',
      '      "rationale": "Sequence"',
      '    },',
      '    {',
      '      "content": "Hyperpolarization ion :: K+ efflux',
    ].join('\n')
    const res2 = parseCardGenResponse(truncatedFenced)
    expect(res2.wasTruncated).toBe(true)
    expect(res2.proposals).toHaveLength(1)
    expect(res2.proposals[0].content).toBe('Phases of AP :::')
    expect(res2.proposals[0].children).toEqual([
      'Depolarization',
      'Repolarization',
    ])

    // Completely cut off before any complete card -> 0 proposals, never mangled JSON
    const cutBeforeFirstCard = '{"cards":[{"content":"Sodium channel :: Voltag'
    const res3 = parseCardGenResponse(cutBeforeFirstCard)
    expect(res3.wasTruncated).toBe(true)
    expect(res3.proposals).toHaveLength(0)
  })

  it('recovers diagnosis, issues, and complete cards from truncated Card Doctor JSON', () => {
    const truncatedDoctor =
      '{"diagnosis":"Tests too many facts at once.","issues":["Too broad","Overloaded"],"strategy":"split","cards":[{"content":"NKCC2 transporter target :: Loop diuretics","children":[]},{"content":"Loop diuretic adverse'
    const diag = parseCardDoctorResponse(truncatedDoctor)
    expect(diag.wasTruncated).toBe(true)
    expect(diag.diagnosis).toBe('Tests too many facts at once.')
    expect(diag.issues).toEqual(['Too broad', 'Overloaded'])
    expect(diag.proposals).toHaveLength(1)
    expect(diag.proposals[0].content).toBe(
      'NKCC2 transporter target :: Loop diuretics',
    )
  })
})
