// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AiCardPreviewModal } from '@/components/AiCardPreviewModal'
import { clearAiConfig, DEFAULT_AI_CONFIG, saveAiConfig } from '@/lib/ai/config'
import { buildDocumentContext } from '@/lib/ai/contextBuilder'
import type { Rem } from '@/types/domain'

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

describe('AiCardPreviewModal', () => {
  let container: HTMLDivElement
  const fetchMock = vi.fn()

  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    saveAiConfig({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      apiKey: 'sk-test-123',
    })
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

  it('generates, validates, allows editing/toggling, and inserts accepted cards', async () => {
    const doc = makeRem('d1', 'Biochemistry', null)
    const b1 = makeRem('b1', 'Hexokinase phosphorylates glucose to G6P')
    const ctx = buildDocumentContext({ rootRem: doc, allRems: [doc, b1] })

    fetchMock.mockResolvedValueOnce(
      sseResponse(
        JSON.stringify({
          cards: [
            {
              content: 'First enzyme of glycolysis :: Hexokinase',
              children: [],
              rationale: 'Key regulatory step',
            },
            {
              content: 'Invalid line without delimiter',
              children: [],
            },
          ],
        }),
      ),
    )

    const onInsert = vi.fn().mockResolvedValue(undefined)
    const onClose = vi.fn()

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <AiCardPreviewModal
          open
          onClose={onClose}
          context={ctx}
          appLanguage="en"
          onInsert={onInsert}
        />,
      )
    })

    // Toggle context preview
    const ctxToggle = document.querySelector(
      '[data-cardgen-context-toggle]',
    ) as HTMLButtonElement
    await act(async () => {
      ctxToggle.click()
    })
    expect(
      document.querySelector('[data-cardgen-context-preview]')?.textContent,
    ).toContain('Hexokinase phosphorylates glucose')

    const genBtn = document.querySelector(
      '[data-testid="ai-cardgen-generate-btn"]',
    ) as HTMLButtonElement
    await act(async () => {
      genBtn.click()
    })

    const rows = document.querySelectorAll('[data-proposed-card-row]')
    expect(rows).toHaveLength(1)
    expect(document.body.textContent).toContain(
      'Filtered out 1 malformed suggestion',
    )

    // Edit input to invalid syntax and check insert disables
    const input = document.querySelector(
      'input[aria-label="Card 1 content"]',
    ) as HTMLInputElement
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )?.set
      setter?.call(input, 'No delimiter here')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })

    const insertBtn = document.querySelector(
      '[data-testid="ai-cardgen-insert-btn"]',
    ) as HTMLButtonElement
    expect(insertBtn.disabled).toBe(true)

    // Edit back to valid cloze syntax
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )?.set
      setter?.call(input, '{{c1::Hexokinase}} catalyzes step 1 of glycolysis.')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })

    // Re-select checkbox since invalidation unchecked it
    const checkbox = document.querySelector(
      'button[aria-label="Select proposed card 1"]',
    ) as HTMLButtonElement
    if (checkbox.getAttribute('data-state') !== 'checked') {
      await act(async () => {
        checkbox.click()
      })
    }

    expect(insertBtn.disabled).toBe(false)
    await act(async () => {
      insertBtn.click()
    })

    expect(onInsert).toHaveBeenCalledWith([
      {
        content: '{{c1::Hexokinase}} catalyzes step 1 of glycolysis.',
        children: [],
      },
    ])
    expect(onClose).toHaveBeenCalled()

    await act(async () => {
      root.unmount()
    })
  })

  it('blocks generation on #private context', async () => {
    const doc = makeRem('d1', 'Secret #private', null)
    doc.tags = ['private']
    const ctx = buildDocumentContext({ rootRem: doc, allRems: [doc] })

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <AiCardPreviewModal
          open
          onClose={() => {}}
          context={ctx}
          appLanguage="en"
          onInsert={async () => {}}
        />,
      )
    })

    expect(document.body.textContent).toContain('#private notes protected')
    expect(
      document.querySelector('[data-testid="ai-cardgen-generate-btn"]'),
    ).toBeNull()
    const insertBtn = document.querySelector(
      '[data-testid="ai-cardgen-insert-btn"]',
    ) as HTMLButtonElement
    expect(insertBtn.disabled).toBe(true)

    await act(async () => {
      root.unmount()
    })
  })

  it('recovers complete cards and displays truncation warning when response ends early', async () => {
    const doc = makeRem('d1', 'Biochemistry', null)
    const b1 = makeRem('b1', 'PFK-1 is the rate-limiting enzyme of glycolysis')
    const ctx = buildDocumentContext({ rootRem: doc, allRems: [doc, b1] })

    fetchMock.mockResolvedValueOnce(
      sseResponse(
        '{"cards":[{"content":"Rate-limiting enzyme of glycolysis :: PFK-1","children":[]},{"content":"Allosteric activator of PFK-1 :: Fructose-2,6',
      ),
    )

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <AiCardPreviewModal
          open
          onClose={() => {}}
          context={ctx}
          appLanguage="en"
          onInsert={async () => {}}
        />,
      )
    })

    const genBtn = document.querySelector(
      '[data-testid="ai-cardgen-generate-btn"]',
    ) as HTMLButtonElement
    await act(async () => {
      genBtn.click()
    })

    const rows = document.querySelectorAll('[data-proposed-card-row]')
    expect(rows).toHaveLength(1)
    expect(document.body.textContent).toContain(
      'The AI response ended early and was cut off. Recovered 1 complete card',
    )

    await act(async () => {
      root.unmount()
    })
  })
})
