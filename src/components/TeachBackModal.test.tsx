// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TeachBackModal } from '@/components/TeachBackModal'
import { clearAiConfig, DEFAULT_AI_CONFIG, saveAiConfig } from '@/lib/ai/config'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import type { Card, ExamPlan, Rem } from '@/types/domain'

const insertGeneratedCardRemsMock = vi.fn().mockResolvedValue([
  {
    id: 'inserted-1',
    parentId: 'doc1',
    orderKey: 'a1',
    type: 'bullet',
    content: 'Potent allosteric activator of PFK-1 :: Fructose-2,6-bisphosphate',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '0',
    deletedAt: null,
  },
])

vi.mock('@/db/remRepository', () => ({
  insertGeneratedCardRems: (...args: unknown[]) =>
    insertGeneratedCardRemsMock(...args),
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

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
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
    content: 'Metabolism',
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
    content: 'PFK-1 :: Rate-limiting enzyme of glycolysis',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '0',
    deletedAt: null,
  },
  {
    id: 'b-priv',
    parentId: 'doc1',
    orderKey: 'a1',
    type: 'bullet',
    content: 'Private journal note #private',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: ['private'],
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
    prompt: 'PFK-1',
    answer: 'Rate-limiting enzyme of glycolysis',
    ...createInitialCardSchedule(1_700_000_000_000),
    lapses: 3,
    stability: 1.1,
    reps: 4,
    fsrsState: 'relearning',
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
  },
]

const samplePlans: ExamPlan[] = [
  {
    id: 'plan1',
    title: 'Biochem Final',
    examDate: Date.now() + 3 * 86_400_000,
    scopeRemIds: ['doc1'],
    intensity: 'cram',
    isActive: true,
    createdAt: Date.now(),
  },
]

describe('TeachBackModal', () => {
  let container: HTMLDivElement
  const fetchMock = vi.fn()

  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    saveAiConfig({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      apiKey: 'sk-test-tb',
    })
    fetchMock.mockReset()
    insertGeneratedCardRemsMock.mockClear()
    vi.stubGlobal('fetch', fetchMock)
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
    clearAiConfig()
    vi.unstubAllGlobals()
  })

  it('shows weak-card context, coaches explain-back dialogue, and converts gaps into approved cards', async () => {
    const root = createRoot(container)
    act(() => {
      root.render(
        <TeachBackModal
          open
          initialScope={{ kind: 'document', remId: 'doc1' }}
          allRems={sampleRems}
          allCards={sampleCards}
          examPlans={samplePlans}
          appLanguage="en"
          onClose={vi.fn()}
        />,
      )
    })

    const modal = document.body.querySelector('[data-testid="teach-back-modal"]')!
    expect(modal).not.toBeNull()
    expect(modal.textContent).toContain('1 weak card targeted')
    expect(modal.textContent).toContain('1 #private excluded')

    // Expand context preview
    const ctxToggle = modal.querySelector(
      '[data-teachback-context-toggle]',
    ) as HTMLButtonElement
    act(() => {
      ctxToggle.click()
    })
    const preview = modal.querySelector('[data-teachback-context-preview]')
    expect(preview?.textContent).toContain('PFK-1')
    expect(preview?.textContent).not.toContain('Private journal note')

    // Send user explanation
    fetchMock.mockResolvedValueOnce(
      sseResponse(
        'Nice summary! One gap: what allosteric activator overrides high ATP on PFK-1?',
      ),
    )

    const textarea = modal.querySelector('textarea') as HTMLTextAreaElement
    act(() => {
      setTextareaValue(textarea, 'PFK-1 converts F6P into F1,6BP.')
    })

    const sendBtn = modal.querySelector(
      'button[aria-label="Send explanation"]',
    ) as HTMLButtonElement
    await act(async () => {
      sendBtn.click()
      await Promise.resolve()
    })

    expect(modal.textContent).toContain('allosteric activator overrides high ATP')

    // Extract gap cards and insert into doc1
    fetchMock.mockResolvedValueOnce(
      sseResponse(
        JSON.stringify({
          cards: [
            {
              content: 'Potent allosteric activator of PFK-1 :: Fructose-2,6-bisphosphate',
              children: [],
              rationale: 'Patches missed regulator',
            },
          ],
        }),
      ),
    )

    const extractBtn = modal.querySelector(
      '[data-testid="teachback-extract-cards-btn"]',
    ) as HTMLButtonElement
    await act(async () => {
      extractBtn.click()
      await Promise.resolve()
    })

    expect(modal.textContent).toContain('Fructose-2,6-bisphosphate')

    const insertBtn = Array.from(modal.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Insert 1 Bullet'),
    )!
    await act(async () => {
      insertBtn.click()
      await Promise.resolve()
    })

    expect(insertGeneratedCardRemsMock).toHaveBeenCalledWith({
      parentId: 'doc1',
      cards: [
        {
          content:
            'Potent allosteric activator of PFK-1 :: Fructose-2,6-bisphosphate',
          children: [],
        },
      ],
    })
    expect(modal.textContent).toContain('Added 1 outline bullet')

    act(() => {
      root.unmount()
    })
  })

  it('blocks requests cleanly when the Teach-Back scope is tagged #private', () => {
    const privateDoc: Rem = {
      id: 'doc-priv',
      parentId: null,
      orderKey: 'a0',
      type: 'document',
      content: 'Private Diary #private',
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: ['private'],
      createdAt: 0,
      updatedHlc: '0',
      deletedAt: null,
    }

    const root = createRoot(container)
    act(() => {
      root.render(
        <TeachBackModal
          open
          initialScope={{ kind: 'document', remId: 'doc-priv' }}
          allRems={[privateDoc]}
          allCards={[]}
          examPlans={[]}
          appLanguage="en"
          onClose={vi.fn()}
        />,
      )
    })

    const modal = document.body.querySelector('[data-testid="teach-back-modal"]')!
    expect(modal.textContent).toContain('#private content excluded')
    expect(modal.querySelector('textarea')).toBeNull()

    act(() => {
      root.unmount()
    })
  })
})
