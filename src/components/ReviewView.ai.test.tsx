// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReviewView } from '@/components/ReviewView'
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
})
