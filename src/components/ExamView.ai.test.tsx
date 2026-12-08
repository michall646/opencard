// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExamView } from '@/components/ExamView'
import { clearAiConfig, DEFAULT_AI_CONFIG, saveAiConfig } from '@/lib/ai/config'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import type { Card, ExamPlan, Rem } from '@/types/domain'

vi.mock('@/db/useLiveQuery', () => ({
  useLiveQuery: (_querier: unknown, _deps: unknown[], initial: unknown) =>
    initial,
}))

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

function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )?.set
  setter?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

const sampleRems: Rem[] = [
  {
    id: 'doc1',
    parentId: null,
    orderKey: 'a0',
    type: 'document',
    content: 'Cell Biology',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '0',
    deletedAt: null,
  },
  {
    id: 'b1',
    parentId: 'doc1',
    orderKey: 'a0',
    type: 'bullet',
    content: 'Why is oxygen required in oxidative phosphorylation? :: Acts as final electron acceptor',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '0',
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
    prompt: 'Why is oxygen required in oxidative phosphorylation?',
    answer: 'Acts as final electron acceptor',
    ...createInitialCardSchedule(1_700_000_000_000),
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
  },
]

const samplePlans: ExamPlan[] = [
  {
    id: 'plan-1',
    title: 'Bio Midterm',
    examDate: Date.now() + 5 * 86_400_000,
    scopeRemIds: ['doc1'],
    intensity: 'intensive',
    isActive: true,
    createdAt: Date.now(),
  },
]

describe('ExamView AI features', () => {
  let container: HTMLDivElement
  const fetchMock = vi.fn()

  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
    clearAiConfig()
    vi.unstubAllGlobals()
  })

  it('hides AI quiz toggles and Teach-Back buttons when AI is unconfigured', () => {
    const root = createRoot(container)
    act(() => {
      root.render(
        <ExamView
          allRems={sampleRems}
          allCards={sampleCards}
          examPlans={samplePlans}
          trackingEnabled={false}
          initialTab="quiz"
          onStudyExamPlan={vi.fn()}
          onStartTeachBack={vi.fn()}
          onExit={vi.fn()}
        />,
      )
    })

    expect(
      container.querySelector('[data-testid="exam-ai-semantic-toggle"]'),
    ).toBeNull()
    expect(
      container.querySelector('[data-testid="exam-ai-distractors-toggle"]'),
    ).toBeNull()

    act(() => {
      root.unmount()
    })
  })

  it('supports opt-in AI semantic grading for type-in answers and falls back on error', async () => {
    saveAiConfig({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      apiKey: 'sk-test-exam',
    })

    const onStartTeachBack = vi.fn()
    const root = createRoot(container)
    act(() => {
      root.render(
        <ExamView
          allRems={sampleRems}
          allCards={sampleCards}
          examPlans={samplePlans}
          trackingEnabled={false}
          initialTab="scheduler"
          onStudyExamPlan={vi.fn()}
          onStartTeachBack={onStartTeachBack}
          onExit={vi.fn()}
        />,
      )
    })

    // Scheduler exposes Teach-Back on scheduled ExamPlan
    const schedulerTbBtn = container.querySelector(
      '[data-testid="exam-scheduler-teach-back-btn"]',
    ) as HTMLButtonElement | null
    expect(schedulerTbBtn).not.toBeNull()
    act(() => {
      schedulerTbBtn!.click()
    })
    expect(onStartTeachBack).toHaveBeenCalledWith({
      kind: 'exam_plan',
      examPlan: samplePlans[0],
    })

    // Switch to Practice Quiz tab
    const quizTabBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Practice Quiz'),
    )!
    act(() => {
      quizTabBtn.click()
    })

    // Select Type-in format & enable AI Semantic Grading
    const typeInModeBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Type-in',
    )!
    act(() => {
      typeInModeBtn.click()
    })

    const semanticToggle = container.querySelector(
      '[data-testid="exam-ai-semantic-toggle"]',
    ) as HTMLButtonElement | null
    expect(semanticToggle).not.toBeNull()
    act(() => {
      semanticToggle!.click()
    })

    const startBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Start Quiz'),
    )!
    act(() => {
      startBtn.click()
    })

    await act(async () => {
      await Promise.resolve()
    })

    fetchMock.mockResolvedValueOnce(
      sseResponse(
        JSON.stringify({
          verdict: 'partial',
          explanation: 'Identifies ETC role but leaves out its electron-acceptor step.',
          missedNuance: 'Accepting electrons at Complex IV',
        }),
      ),
    )

    const input = container.querySelector('input') as HTMLInputElement
    act(() => {
      setInputValue(input, 'It keeps the electron transport chain moving')
    })

    const form = container.querySelector('form')!
    await act(async () => {
      form.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      )
      await Promise.resolve()
    })

    const feedback = container.querySelector(
      '[data-testid="semantic-grade-feedback"]',
    )
    expect(feedback?.textContent).toContain('partial')
    expect(feedback?.textContent).toContain('Complex IV')

    // Re-grade with failing fetch -> local fallback notice
    fetchMock.mockRejectedValueOnce(new Error('Provider offline'))
    await act(async () => {
      form.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      )
      await Promise.resolve()
    })
    expect(
      container.querySelector('[data-testid="semantic-grade-feedback"]')
        ?.textContent,
    ).toContain('Local check')

    act(() => {
      root.unmount()
    })
  })

  it('enriches sparse multiple-choice questions with AI smart distractors', async () => {
    saveAiConfig({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      apiKey: 'sk-test-exam',
    })

    const root = createRoot(container)
    act(() => {
      root.render(
        <ExamView
          allRems={sampleRems}
          allCards={sampleCards}
          examPlans={samplePlans}
          trackingEnabled={false}
          initialTab="quiz"
          onStudyExamPlan={vi.fn()}
          onExit={vi.fn()}
        />,
      )
    })

    const mcModeBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Multiple Choice',
    )!
    act(() => {
      mcModeBtn.click()
    })

    const distractorsToggle = container.querySelector(
      '[data-testid="exam-ai-distractors-toggle"]',
    ) as HTMLButtonElement
    act(() => {
      distractorsToggle.click()
    })

    fetchMock.mockResolvedValueOnce(
      sseResponse(
        JSON.stringify({
          items: [
            {
              cardId: 'c1',
              distractors: [
                'Directly phosphorylates ADP',
                'Supplies NADH electrons',
                'Pumps protons across Complex I',
              ],
            },
          ],
        }),
      ),
    )

    const startBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Start Quiz'),
    )!
    await act(async () => {
      startBtn.click()
      await Promise.resolve()
    })

    const bodyText = container.textContent ?? ''
    expect(bodyText).toContain('Acts as final electron acceptor')
    expect(bodyText).toContain('Directly phosphorylates ADP')
    expect(bodyText).toContain('multiple choice')

    act(() => {
      root.unmount()
    })
  })
})
