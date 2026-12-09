// @vitest-environment happy-dom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TutorDrawer, type TutorWriteBackHandlers } from '@/components/TutorDrawer'
import { DEFAULT_AI_CONFIG, saveAiConfig } from '@/lib/ai/config'
import { buildCardContext } from '@/lib/ai/contextBuilder'
import {
  getPostRevealQuickActions,
  type TutorMessage,
  type TutorQuickActionChip,
} from '@/lib/ai/prompts'
import type { Card, Rem } from '@/types/domain'

function sseResponse(events: string[], status = 200): Response {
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
    status,
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

function makeTestContext(privateCard = false) {
  const doc: Rem = {
    id: 'd1',
    parentId: null,
    orderKey: 'a0',
    type: 'document',
    content: 'Cell Biology',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '000000010-t',
    deletedAt: null,
  }
  const rem: Rem = {
    ...doc,
    id: 'b1',
    parentId: 'd1',
    type: 'bullet',
    content: privateCard
      ? 'Personal note :: Secret #private'
      : 'Cell powerhouse :: Mitochondria',
    tags: privateCard ? ['private'] : [],
  }
  const privSib: Rem = {
    ...doc,
    id: 'b-priv',
    parentId: 'd1',
    type: 'bullet',
    orderKey: 'a1',
    content: 'Secret sibling #private',
    tags: ['private'],
  }
  const card: Card = {
    id: 'c1',
    remId: 'b1',
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: privateCard ? 'Personal note' : 'Cell powerhouse',
    answer: privateCard ? 'Secret' : 'Mitochondria',
    fsrsState: 'review',
    stability: 4,
    difficulty: 5,
    elapsedDays: 1,
    scheduledDays: 4,
    reps: 3,
    lapses: 1,
    dueAt: 10_000,
    lastReviewedAt: 1000,
    suspended: false,
    updatedHlc: '000000010-t',
    deletedAt: null,
  }

  return buildCardContext({
    card,
    allRems: [doc, rem, privSib],
    hideAnswerInPreview: true,
  })
}

function DrawerHarness({
  context,
  quickActions = getPostRevealQuickActions(),
  writeBack,
  pendingAction = null,
  variant = 'drawer',
  scopeOptions,
  onClose = () => {},
}: {
  context: ReturnType<typeof makeTestContext>
  quickActions?: TutorQuickActionChip[]
  writeBack?: TutorWriteBackHandlers
  pendingAction?: { id: number; action: TutorQuickActionChip } | null
  variant?: 'drawer' | 'sidebar'
  scopeOptions?: Array<{
    id: string
    label: string
    active: boolean
    onSelect: () => void
  }>
  onClose?: () => void
}) {
  const [messages, setMessages] = useState<TutorMessage[]>([])
  const [pending, setPending] = useState(pendingAction)
  return (
    <TutorDrawer
      open
      variant={variant}
      onClose={onClose}
      context={context}
      scopeOptions={scopeOptions}
      systemPrompt="System prompt"
      quickActions={quickActions}
      messages={messages}
      onMessagesChange={setMessages}
      pendingAction={pending}
      onPendingActionHandled={() => setPending(null)}
      writeBack={writeBack}
    />
  )
}

describe('TutorDrawer', () => {
  let container: HTMLDivElement
  const fetchMock = vi.fn()

  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)

    saveAiConfig({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      presetId: 'openai',
      providerId: 'openai-compat',
      apiKey: 'sk-test',
      model: 'gpt-4o-mini',
    })

    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
    vi.unstubAllGlobals()
  })

  it('toggles collapsible Context sent preview and displays #private exclusion badge', async () => {
    const context = makeTestContext(false)
    const root = createRoot(container)

    await act(async () => {
      root.render(<DrawerHarness context={context} />)
    })

    const toggleBtn = container.querySelector(
      '[data-tutor-context-toggle]',
    ) as HTMLButtonElement
    expect(toggleBtn.textContent).toContain('Context sent (~')
    expect(toggleBtn.textContent).toContain('1 #private excluded')
    expect(container.querySelector('[data-tutor-context-preview]')).toBeNull()

    await act(async () => {
      toggleBtn.click()
    })

    const preview = container.querySelector('[data-tutor-context-preview]')
    expect(preview).not.toBeNull()
    expect(preview!.textContent).toContain('[Hidden until card is revealed]')
    expect(preview!.textContent).not.toContain('Secret sibling')

    await act(async () => {
      root.unmount()
    })
  })

  it('streams quick-action response, supports regenerate, and executes bullet + card write-backs', async () => {
    const onAppendChildBullet = vi.fn().mockResolvedValue(undefined)
    const onUpdateCardText = vi.fn().mockResolvedValue(undefined)
    const context = makeTestContext(false)

    fetchMock
      .mockResolvedValueOnce(
        sseResponse([
          'data: {"choices":[{"delta":{"content":"**Mighty** Mitochondria makes ATP.\\n```opencard-card\\nPrimary site of ATP synthesis :: Mitochondria\\n```"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      )
      .mockResolvedValueOnce(
        sseResponse([
          'data: {"choices":[{"delta":{"content":"Regenerated mnemonic hook"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      )

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <DrawerHarness
          context={context}
          writeBack={{
            currentCardContent: 'Cell powerhouse :: Mitochondria',
            onAppendChildBullet,
            onUpdateCardText,
          }}
        />,
      )
    })

    // Click Mnemonic quick-action chip
    const mnemonicBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Mnemonic',
    )
    expect(mnemonicBtn).toBeDefined()
    await act(async () => {
      mnemonicBtn!.click()
    })

    expect(container.textContent).toContain('Mighty Mitochondria makes ATP.')
    expect(container.textContent).toContain(
      'Primary site of ATP synthesis :: Mitochondria',
    )

    // One-click Update card text from suggested card block
    const updateCardBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Update card text'),
    )
    expect(updateCardBtn).toBeDefined()
    await act(async () => {
      updateCardBtn!.click()
    })
    expect(onUpdateCardText).toHaveBeenCalledWith(
      'Primary site of ATP synthesis :: Mitochondria',
    )

    // One-click Append mnemonic as child bullet
    const appendBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Append mnemonic as child bullet'),
    )
    expect(appendBtn).toBeDefined()
    await act(async () => {
      appendBtn!.click()
    })
    expect(onAppendChildBullet).toHaveBeenCalledWith(
      'Mnemonic: **Mighty** Mitochondria makes ATP.',
    )

    // Regenerate last assistant response
    const regenBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Regenerate'),
    )
    expect(regenBtn).toBeDefined()
    await act(async () => {
      regenBtn!.click()
    })
    expect(container.textContent).toContain('Regenerated mnemonic hook')

    await act(async () => {
      root.unmount()
    })
  })

  it('supports stopping an active stream via AbortController', async () => {
    const context = makeTestContext(false)
    let seenSignal: AbortSignal | undefined

    fetchMock.mockImplementationOnce(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          seenSignal = init?.signal ?? undefined
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'))
          })
        }),
    )

    const root = createRoot(container)
    await act(async () => {
      root.render(<DrawerHarness context={context} />)
    })

    const explainBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Explain simply',
    )
    await act(async () => {
      explainBtn!.click()
    })

    const stopBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Stop'),
    )
    expect(stopBtn).toBeDefined()
    await act(async () => {
      stopBtn!.click()
    })

    expect(seenSignal?.aborted).toBe(true)

    await act(async () => {
      root.unmount()
    })
  })

  it('blocks requests and disables composer when target card is #private', async () => {
    const privateContext = makeTestContext(true)
    const root = createRoot(container)

    await act(async () => {
      root.render(<DrawerHarness context={privateContext} />)
    })

    expect(container.textContent).toContain('#private bullet protected')
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea.disabled).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()

    await act(async () => {
      root.unmount()
    })
  })

  it('renders docked sidebar without modal dialog, supports scope switching, copy response, and scoped Escape', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    const context = makeTestContext(false)
    const onClose = vi.fn()
    const onSelectDoc = vi.fn()

    fetchMock.mockResolvedValueOnce(
      sseResponse([
        'data: {"choices":[{"delta":{"content":"Side-by-side explanation"}}]}\n\n',
        'data: [DONE]\n\n',
      ]),
    )

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <DrawerHarness
          variant="sidebar"
          onClose={onClose}
          context={context}
          scopeOptions={[
            {
              id: 'selection',
              label: 'Selected (2)',
              active: true,
              onSelect: () => {},
            },
            {
              id: 'document',
              label: 'Entire document',
              active: false,
              onSelect: onSelectDoc,
            },
          ]}
        />,
      )
    })

    const sidebar = container.querySelector(
      '[data-tutor-sidebar="open"]',
    ) as HTMLElement
    expect(sidebar).not.toBeNull()
    expect(sidebar.getAttribute('role')).toBe('complementary')
    expect(sidebar.getAttribute('aria-modal')).toBeNull()

    // Switch scope option
    const docScopeBtn = container.querySelector(
      '[data-tutor-scope-option="document"]',
    ) as HTMLButtonElement
    await act(async () => {
      docScopeBtn.click()
    })
    expect(onSelectDoc).toHaveBeenCalledTimes(1)

    // Trigger response and copy it
    const explainBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Explain simply',
    )
    await act(async () => {
      explainBtn!.click()
    })

    const copyResponseBtn = container.querySelector(
      'button[aria-label="Copy response"]',
    ) as HTMLButtonElement
    expect(copyResponseBtn).not.toBeNull()
    await act(async () => {
      copyResponseBtn.click()
    })
    expect(writeText).toHaveBeenCalledWith('Side-by-side explanation')

    // Escape outside sidebar (e.g. while typing in notes) does NOT close sidebar
    const outsideInput = document.createElement('input')
    document.body.appendChild(outsideInput)
    outsideInput.focus()
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(onClose).not.toHaveBeenCalled()

    // Escape when focus is inside sidebar DOES close sidebar
    const textarea = sidebar.querySelector('textarea') as HTMLTextAreaElement
    textarea.focus()
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)

    outsideInput.remove()
    await act(async () => {
      root.unmount()
    })
  })

  it('does not duplicate quick-action chips in empty state and supports resizing/resetting sidebar width', async () => {
    const context = makeTestContext(false)
    const root = createRoot(container)

    // With quickActions, each label appears exactly once in empty state (no duplicate footer strip)
    await act(async () => {
      root.render(
        <DrawerHarness
          variant="sidebar"
          context={context}
          quickActions={[
            {
              id: 'explain',
              label: 'Explain simply',
              kind: 'explain',
              prompt: 'Explain simply',
            },
          ]}
        />,
      )
    })

    const explainMatches = Array.from(container.querySelectorAll('button')).filter(
      (b) => b.textContent?.trim() === 'Explain simply',
    )
    expect(explainMatches).toHaveLength(1)

    // With empty quickActions, zero chip buttons render
    await act(async () => {
      root.render(
        <DrawerHarness variant="sidebar" context={context} quickActions={[]} />,
      )
    })
    expect(
      Array.from(container.querySelectorAll('button')).filter(
        (b) => b.textContent?.trim() === 'Explain simply',
      ),
    ).toHaveLength(0)

    const resizeHandle = container.querySelector(
      '[data-tutor-resize-handle]',
    ) as HTMLElement
    const sidebar = container.querySelector(
      '[data-tutor-sidebar="open"]',
    ) as HTMLElement
    expect(resizeHandle).not.toBeNull()
    expect(sidebar.style.getPropertyValue('--ai-sidebar-width')).toBe('400px')

    // Drag left by 120px -> width becomes 520px
    await act(async () => {
      resizeHandle.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, clientX: 600 }),
      )
    })
    await act(async () => {
      window.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, clientX: 480 }),
      )
    })
    await act(async () => {
      window.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, clientX: 480 }),
      )
    })

    expect(sidebar.style.getPropertyValue('--ai-sidebar-width')).toBe('520px')
    expect(localStorage.getItem('opencard-ai-sidebar-width')).toBe('520')

    // Double-click resets back to 400px
    await act(async () => {
      resizeHandle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    expect(sidebar.style.getPropertyValue('--ai-sidebar-width')).toBe('400px')
    expect(localStorage.getItem('opencard-ai-sidebar-width')).toBe('400')

    await act(async () => {
      root.unmount()
    })
  })
})
