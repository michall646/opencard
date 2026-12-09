// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReviewView } from '@/components/ReviewView'
import * as cardRepository from '@/db/cardRepository'
import { clearAiConfig, DEFAULT_AI_CONFIG, saveAiConfig } from '@/lib/ai/config'
import { DEFAULT_SETTINGS } from '@/lib/settingsStore'
import type { Card, Rem } from '@/types/domain'

const createRemMock = vi.fn().mockResolvedValue({
  id: 'new-child',
  parentId: 'b1',
  orderKey: 'a0',
  type: 'bullet',
  content: 'Mnemonic: ...',
  portalTargetId: null,
  isPinned: false,
  collapsed: false,
  tags: [],
  createdAt: 0,
  updatedHlc: '000000010-t',
  deletedAt: null,
})

const updateRemContentMock = vi.fn().mockResolvedValue(undefined)

vi.mock('@/db/remRepository', () => ({
  createRem: (...args: unknown[]) => createRemMock(...args),
  updateRemContent: (...args: unknown[]) => updateRemContentMock(...args),
  updateTableCellValue: vi.fn().mockResolvedValue(undefined),
  applyCardDoctorProposal: vi
    .fn()
    .mockResolvedValue({ createdRems: [], updatedRemId: null }),
}))

vi.mock('@/db/useLiveQuery', () => ({
  useLiveQuery: (_querier: unknown, _deps: unknown[], initial: unknown) =>
    initial,
}))

function sseResponse(events: string[]): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const ev of events) {
        controller.enqueue(encoder.encode(ev))
      }
      controller.close()
    },
  })
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

const sampleRems: Rem[] = [
  {
    id: 'd1',
    parentId: null,
    orderKey: 'a0',
    type: 'document',
    content: 'Biochemistry',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '000000001-t',
    deletedAt: null,
  },
  {
    id: 'b1',
    parentId: 'd1',
    orderKey: 'a0',
    type: 'bullet',
    content: 'Primary cellular energy currency :: ATP',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '000000001-t',
    deletedAt: null,
  },
]

const sampleCards: Card[] = [
  {
    id: 'c1',
    remId: 'b1',
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: 'Primary cellular energy currency',
    answer: 'ATP',
    fsrsState: 'new',
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    dueAt: 0,
    lastReviewedAt: null,
    suspended: false,
    updatedHlc: '000000001-t',
    deletedAt: null,
  },
]

describe('ReviewView AI Tutor integration', () => {
  let container: HTMLDivElement
  const fetchMock = vi.fn()

  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    clearAiConfig()
    createRemMock.mockClear()
    updateRemContentMock.mockClear()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)

    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
    vi.unstubAllGlobals()
  })

  it('keeps Hint and Ask Tutor buttons completely hidden when AI is not configured', async () => {
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <ReviewView
          allRems={sampleRems}
          allCards={sampleCards}
          reviewLogs={[]}
          activeExamPlans={[]}
          settings={DEFAULT_SETTINGS}
          scopeRemId={null}
          onExit={() => {}}
        />,
      )
    })

    expect(container.querySelector('[data-testid="review-hint-btn"]')).toBeNull()
    expect(
      container.querySelector('[data-testid="review-ai-judge-toggle"]'),
    ).toBeNull()

    const showAnswerBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Show Answer'),
    )
    expect(showAnswerBtn).toBeDefined()
    await act(async () => {
      showAnswerBtn!.click()
    })

    expect(
      container.querySelector('[data-testid="review-ask-tutor-btn"]'),
    ).toBeNull()

    await act(async () => {
      root.unmount()
    })
  })

  it('supports pre-reveal Hint -> spoiler-free drawer, post-reveal Ask Tutor, and Dexie write-back when configured', async () => {
    saveAiConfig({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      presetId: 'openai',
      providerId: 'openai-compat',
      apiKey: 'sk-test',
      model: 'gpt-4o-mini',
    })

    fetchMock
      .mockResolvedValueOnce(
        sseResponse([
          'data: {"choices":[{"delta":{"content":"Think of a three-letter nucleotide energy molecule."}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      )
      .mockResolvedValueOnce(
        sseResponse([
          'data: {"choices":[{"delta":{"content":"Think: Always Transfers Power!\\n```opencard-card\\nUniversal cellular energy currency :: ATP\\n```"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      )

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <ReviewView
          allRems={sampleRems}
          allCards={sampleCards}
          reviewLogs={[]}
          activeExamPlans={[]}
          settings={DEFAULT_SETTINGS}
          scopeRemId={null}
          onExit={() => {}}
        />,
      )
    })

    // 1. Pre-reveal Hint button is visible and opens spoiler-free drawer
    const hintBtn = container.querySelector(
      '[data-testid="review-hint-btn"]',
    ) as HTMLButtonElement
    expect(hintBtn).not.toBeNull()

    await act(async () => {
      hintBtn.click()
    })

    const drawer = container.querySelector('[data-tutor-drawer="open"]')
    expect(drawer).not.toBeNull()
    expect(drawer!.textContent).toContain('Spoiler-free · Hint 1/3')
    expect(drawer!.textContent).toContain(
      'Think of a three-letter nucleotide energy molecule.',
    )

    // Verify Context sent preview masks the answer pre-reveal
    const ctxToggle = drawer!.querySelector(
      '[data-tutor-context-toggle]',
    ) as HTMLButtonElement
    await act(async () => {
      ctxToggle.click()
    })
    const ctxPreview = drawer!.querySelector('[data-tutor-context-preview]')
    expect(ctxPreview!.textContent).toContain(
      'Answer: [Hidden until card is revealed]',
    )
    expect(ctxPreview!.textContent).not.toContain(':: ATP')

    // Close drawer via Close button
    const closeBtn = drawer!.querySelector(
      'button[aria-label="Close AI Tutor"]',
    ) as HTMLButtonElement
    await act(async () => {
      closeBtn.click()
    })
    expect(container.querySelector('[data-tutor-drawer="open"]')).toBeNull()

    // 2. Reveal answer -> Ask Tutor button appears -> write-back works
    const showAnswerBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Show Answer'),
    )
    await act(async () => {
      showAnswerBtn!.click()
    })

    const askTutorBtn = container.querySelector(
      '[data-testid="review-ask-tutor-btn"]',
    ) as HTMLButtonElement
    expect(askTutorBtn).not.toBeNull()

    await act(async () => {
      askTutorBtn.click()
    })

    const openDrawer = container.querySelector('[data-tutor-drawer="open"]')!
    const mnemonicChip = Array.from(
      openDrawer.querySelectorAll('button'),
    ).find((b) => b.textContent?.trim() === 'Mnemonic')
    expect(mnemonicChip).toBeDefined()

    await act(async () => {
      mnemonicChip!.click()
    })

    expect(openDrawer.textContent).toContain('Always Transfers Power!')

    const appendBtn = Array.from(openDrawer.querySelectorAll('button'))
      .filter((b) =>
        b.textContent?.includes('Append mnemonic as child bullet'),
      )
      .at(-1)
    expect(appendBtn).toBeDefined()
    await act(async () => {
      appendBtn!.click()
    })
    expect(createRemMock).toHaveBeenCalledWith({
      parentId: 'b1',
      type: 'bullet',
      content: 'Mnemonic: Think: Always Transfers Power!',
    })

    const updateBtn = Array.from(openDrawer.querySelectorAll('button'))
      .filter((b) => b.textContent?.includes('Update card text'))
      .at(-1)
    expect(updateBtn).toBeDefined()
    await act(async () => {
      updateBtn!.click()
    })
    expect(updateRemContentMock).toHaveBeenCalledWith(
      'b1',
      'Universal cellular energy currency :: ATP',
    )

    await act(async () => {
      root.unmount()
    })
  })

  it('hides Card Doctor for non-leech cards and opens CardDoctorModal on leech cards when AI is configured', async () => {
    saveAiConfig({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      apiKey: 'sk-test-123',
    })

    // First verify non-leech card does NOT show Card Doctor after reveal
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <ReviewView
          allRems={sampleRems}
          allCards={sampleCards}
          reviewLogs={[]}
          activeExamPlans={[]}
          settings={DEFAULT_SETTINGS}
          scopeRemId={null}
          onExit={() => {}}
        />,
      )
    })

    const showAnswerBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Show Answer'),
    )
    await act(async () => {
      showAnswerBtn!.click()
    })

    expect(
      container.querySelector('[data-testid="review-card-doctor-btn"]'),
    ).toBeNull()

    // Now unmount and mount a fresh ReviewView with a leech card
    await act(async () => {
      root.unmount()
    })

    const leechRoot = createRoot(container)
    const leechCard: Card = {
      ...sampleCards[0],
      fsrsState: 'relearning',
      reps: 10,
      lapses: DEFAULT_SETTINGS.scheduler.leechThreshold,
    }

    await act(async () => {
      leechRoot.render(
        <ReviewView
          allRems={sampleRems}
          allCards={[leechCard]}
          reviewLogs={[]}
          activeExamPlans={[]}
          settings={DEFAULT_SETTINGS}
          scopeRemId={null}
          onExit={() => {}}
        />,
      )
    })

    const showAnswerLeech = Array.from(
      container.querySelectorAll('button'),
    ).find((b) => b.textContent?.includes('Show Answer'))
    expect(showAnswerLeech).toBeDefined()
    await act(async () => {
      showAnswerLeech!.click()
    })

    const doctorBtn = container.querySelector(
      '[data-testid="review-card-doctor-btn"]',
    ) as HTMLButtonElement
    expect(doctorBtn).not.toBeNull()

    await act(async () => {
      doctorBtn.click()
    })

    expect(
      document.querySelector('[data-testid="card-doctor-modal"]'),
    ).not.toBeNull()

    await act(async () => {
      leechRoot.unmount()
    })
  })

  it('supports AI Judge mode below the card with rating suggestion and Discuss flow', async () => {
    saveAiConfig({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      apiKey: 'sk-test-123',
    })

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <ReviewView
          allRems={sampleRems}
          allCards={sampleCards}
          reviewLogs={[]}
          activeExamPlans={[]}
          settings={DEFAULT_SETTINGS}
          scopeRemId={null}
          onExit={() => {}}
        />,
      )
    })

    const toggleBtn = container.querySelector(
      '[data-testid="review-ai-judge-toggle"]',
    ) as HTMLButtonElement
    expect(toggleBtn).not.toBeNull()
    expect(toggleBtn.textContent).toContain('AI Judge')
    await act(async () => {
      toggleBtn.click()
    })

    const textarea = container.querySelector(
      '[data-testid="review-type-answer-input"]',
    ) as HTMLTextAreaElement
    expect(textarea).not.toBeNull()

    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )?.set
    act(() => {
      setter?.call(textarea, 'adenosine nucleotide energy molecule')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })

    fetchMock.mockResolvedValueOnce(
      sseResponse([
        `data: ${JSON.stringify({
          choices: [
            {
              delta: {
                content: JSON.stringify({
                  verdict: 'partial',
                  explanation: 'Identifies adenosine energy molecule but omits triphosphate.',
                  missedNuance: 'Specify adenosine triphosphate (ATP).',
                }),
              },
            },
          ],
        })}\n\n`,
        'data: [DONE]\n\n',
      ]),
    )

    const checkBtn = container.querySelector(
      '[data-testid="review-check-answer-btn"]',
    ) as HTMLButtonElement
    await act(async () => {
      checkBtn.click()
      await Promise.resolve()
    })

    const feedback = container.querySelector(
      '[data-testid="review-judge-feedback"]',
    )
    expect(feedback?.textContent).toContain('AI Judge')
    expect(feedback?.textContent).toContain('partial')
    expect(feedback?.textContent).toContain('adenosine nucleotide energy molecule')
    expect(feedback?.textContent).toContain('triphosphate')
    expect(container.textContent).toContain('Suggested')

    // Discuss with Tutor opens TutorDrawer and streams contextual reply
    fetchMock.mockResolvedValueOnce(
      sseResponse([
        `data: ${JSON.stringify({
          choices: [{ delta: { content: 'ATP has three phosphate groups.' } }],
        })}\n\n`,
        'data: [DONE]\n\n',
      ]),
    )

    const discussBtn = container.querySelector(
      '[data-testid="review-judge-discuss-btn"]',
    ) as HTMLButtonElement
    await act(async () => {
      discussBtn.click()
      await Promise.resolve()
    })

    const drawer = container.querySelector('[data-tutor-drawer="open"]')
    expect(drawer).not.toBeNull()
    expect(drawer?.textContent).toContain('ATP has three phosphate groups.')

    // Close drawer, then press Enter to accept the suggested rating (Hard = 2 for partial)
    const closeDrawerBtn = drawer!.querySelector(
      'button[aria-label="Close AI Tutor"]',
    ) as HTMLButtonElement
    await act(async () => {
      closeDrawerBtn.click()
    })

    const recordSpy = vi
      .spyOn(cardRepository, 'recordCardReview')
      .mockResolvedValue({
        updatedCard: { ...sampleCards[0], reps: 1, fsrsState: 'learning' },
        reviewLogId: 'log-1',
        becameLeech: false,
      })

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      )
      await new Promise((r) => setTimeout(r, 150))
    })

    expect(recordSpy).toHaveBeenCalledTimes(1)
    expect(recordSpy.mock.calls[0]?.[1]).toBe(2)
    recordSpy.mockRestore()

    await act(async () => {
      root.unmount()
    })
  })

  it('falls back to local checking in AI Judge mode when AI request fails', async () => {
    saveAiConfig({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      apiKey: 'sk-test-123',
    })

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <ReviewView
          allRems={sampleRems}
          allCards={sampleCards}
          reviewLogs={[]}
          activeExamPlans={[]}
          settings={DEFAULT_SETTINGS}
          scopeRemId={null}
          onExit={() => {}}
        />,
      )
    })

    const toggleBtn = container.querySelector(
      '[data-testid="review-ai-judge-toggle"]',
    ) as HTMLButtonElement
    await act(async () => {
      toggleBtn.click()
    })

    const textarea = container.querySelector(
      '[data-testid="review-type-answer-input"]',
    ) as HTMLTextAreaElement
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )?.set
    act(() => {
      setter?.call(textarea, 'Ribosome')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })

    fetchMock.mockRejectedValueOnce(new Error('Network offline'))
    const checkBtn = container.querySelector(
      '[data-testid="review-check-answer-btn"]',
    ) as HTMLButtonElement
    await act(async () => {
      checkBtn.click()
      await Promise.resolve()
    })

    const feedback = container.querySelector(
      '[data-testid="review-judge-feedback"]',
    )
    expect(feedback?.textContent).toContain('incorrect')
    expect(feedback?.textContent).toContain('Local check')

    await act(async () => {
      root.unmount()
    })
  })
})
