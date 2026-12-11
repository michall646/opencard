// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadAppSettings } from '@/lib/settingsStore'
import { resetUnsavedChangesRegistryForTests } from '@/lib/unsavedChangesRegistry'
import type { Rem } from '@/types/domain'

;(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

const updateRemContentMock = vi.fn()

vi.mock('@/db/remRepository', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/db/remRepository')>()
  return {
    ...actual,
    updateRemContent: (...args: unknown[]) => updateRemContentMock(...args),
  }
})

vi.mock('@/components/editor/NotionDocumentEditor', () => ({
  NotionDocumentEditor: () => <div data-testid="mock-notion-editor" />,
}))

const { DocumentEditor } = await import('@/components/DocumentEditor')

function setTextareaValue(textarea: HTMLTextAreaElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    'value',
  )?.set
  nativeSetter?.call(textarea, value)
  textarea.dispatchEvent(new Event('input', { bubbles: true }))
}

function makeDoc(id: string, content: string): Rem {
  return {
    id,
    parentId: null,
    orderKey: 'a0',
    type: 'document',
    content,
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 1000,
    updatedHlc: '1000-0000-node',
    deletedAt: null,
  }
}

describe('DocumentEditor DocumentTitleInput unload flush', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    updateRemContentMock.mockReset()
    Object.defineProperty(document, 'visibilityState', {
      value: 'visible',
      configurable: true,
    })
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    resetUnsavedChangesRegistryForTests()
    vi.useRealTimers()
    Object.defineProperty(document, 'visibilityState', {
      value: 'visible',
      configurable: true,
    })
    vi.restoreAllMocks()
  })

  it('flushes pending debounced title write on pagehide and keeps beforeunload guard until resolved', async () => {
    let resolveWrite!: () => void
    updateRemContentMock.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveWrite = resolve
        }),
    )

    await act(async () => {
      root.render(
        <DocumentEditor
          allRems={[makeDoc('doc-1', 'Initial Title')]}
          allCards={[]}
          examPlans={[]}
          reviewLogs={[]}
          settings={loadAppSettings()}
          activeRemId="doc-1"
          onSelectRem={vi.fn()}
          onStudyScope={vi.fn()}
          onStudyExamPlan={vi.fn()}
          onOpenExam={vi.fn()}
        />,
      )
    })

    const textarea = container.querySelector(
      'textarea[placeholder="Untitled Document"]',
    ) as HTMLTextAreaElement | null
    expect(textarea).not.toBeNull()

    const cleanEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(cleanEvent)
    expect(cleanEvent.defaultPrevented).toBe(false)

    await act(async () => {
      setTextareaValue(textarea!, 'Updated Title')
    })

    // Still inside 160ms debounce window
    expect(updateRemContentMock).not.toHaveBeenCalled()
    const pendingEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(pendingEvent)
    expect(pendingEvent.defaultPrevented).toBe(true)

    await act(async () => {
      window.dispatchEvent(new Event('pagehide'))
    })

    expect(updateRemContentMock).toHaveBeenCalledTimes(1)
    expect(updateRemContentMock).toHaveBeenCalledWith('doc-1', 'Updated Title')

    // Write is currently in flight -> beforeunload must still guard
    const inFlightEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(inFlightEvent)
    expect(inFlightEvent.defaultPrevented).toBe(true)

    await act(async () => {
      resolveWrite()
      await Promise.resolve()
    })

    const savedEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(savedEvent)
    expect(savedEvent.defaultPrevented).toBe(false)
  })

  it('flushes pending title write immediately when visibilitychange enters hidden state', async () => {
    updateRemContentMock.mockResolvedValue(undefined)

    await act(async () => {
      root.render(
        <DocumentEditor
          allRems={[makeDoc('doc-2', 'Original')]}
          allCards={[]}
          examPlans={[]}
          reviewLogs={[]}
          settings={loadAppSettings()}
          activeRemId="doc-2"
          onSelectRem={vi.fn()}
          onStudyScope={vi.fn()}
          onStudyExamPlan={vi.fn()}
          onOpenExam={vi.fn()}
        />,
      )
    })

    const textarea = container.querySelector(
      'textarea[placeholder="Untitled Document"]',
    ) as HTMLTextAreaElement
    await act(async () => {
      setTextareaValue(textarea, 'Hidden Tab Flush')
    })

    expect(updateRemContentMock).not.toHaveBeenCalled()

    await act(async () => {
      Object.defineProperty(document, 'visibilityState', {
        value: 'hidden',
        configurable: true,
      })
      document.dispatchEvent(new Event('visibilitychange'))
      await Promise.resolve()
    })

    expect(updateRemContentMock).toHaveBeenCalledTimes(1)
    expect(updateRemContentMock).toHaveBeenCalledWith(
      'doc-2',
      'Hidden Tab Flush',
    )

    const cleanAfterHiddenFlush = new Event('beforeunload', {
      cancelable: true,
    })
    window.dispatchEvent(cleanAfterHiddenFlush)
    expect(cleanAfterHiddenFlush.defaultPrevented).toBe(false)
  })
})
