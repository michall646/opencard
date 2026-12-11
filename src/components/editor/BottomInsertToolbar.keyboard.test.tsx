// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BottomInsertToolbar } from '@/components/editor/BottomInsertToolbar'
import { createNotionExtensions } from '@/components/editor/notionExtensions'
import { buildTipTapDocFromRems } from '@/lib/tiptapCodec'
import type { Rem } from '@/types/domain'

;(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

function makeRem(overrides: Partial<Rem> & { id: string }): Rem {
  return {
    parentId: 'doc1',
    orderKey: 'a0',
    type: 'bullet',
    content: '',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '0',
    deletedAt: null,
    ...overrides,
  }
}

class MockVisualViewport extends EventTarget {
  height: number
  offsetTop: number
  width: number
  offsetLeft = 0
  scale = 1

  constructor(width: number, height: number, offsetTop = 0) {
    super()
    this.width = width
    this.height = height
    this.offsetTop = offsetTop
  }
}

describe('BottomInsertToolbar mobile keyboard offset', () => {
  const originalVvDescriptor = Object.getOwnPropertyDescriptor(
    window,
    'visualViewport',
  )
  const originalInnerWidthDescriptor = Object.getOwnPropertyDescriptor(
    window,
    'innerWidth',
  )
  const originalInnerHeightDescriptor = Object.getOwnPropertyDescriptor(
    window,
    'innerHeight',
  )

  let mountEl: HTMLDivElement
  let portalHost: HTMLDivElement
  let root: Root
  let editor: Editor
  let mockVv: MockVisualViewport

  beforeEach(() => {
    localStorage.clear()
    Object.defineProperty(window, 'innerWidth', {
      value: 390,
      configurable: true,
    })
    Object.defineProperty(window, 'innerHeight', {
      value: 844,
      configurable: true,
    })
    mockVv = new MockVisualViewport(390, 844, 0)
    Object.defineProperty(window, 'visualViewport', {
      value: mockVv,
      configurable: true,
    })

    mountEl = document.createElement('div')
    portalHost = document.createElement('div')
    document.body.appendChild(mountEl)
    document.body.appendChild(portalHost)
    root = createRoot(mountEl)

    editor = new Editor({
      extensions: createNotionExtensions(),
      content: buildTipTapDocFromRems(
        [makeRem({ id: 'b1', orderKey: 'a0', content: 'Hello mobile' })],
        'doc1',
      ),
    })
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    editor.destroy()
    mountEl.remove()
    portalHost.remove()

    if (originalVvDescriptor) {
      Object.defineProperty(window, 'visualViewport', originalVvDescriptor)
    }
    if (originalInnerWidthDescriptor) {
      Object.defineProperty(
        window,
        'innerWidth',
        originalInnerWidthDescriptor,
      )
    }
    if (originalInnerHeightDescriptor) {
      Object.defineProperty(
        window,
        'innerHeight',
        originalInnerHeightDescriptor,
      )
    }
    vi.restoreAllMocks()
  })

  it('lifts mobile toolbar above small and full keyboard overlaps relative to portalTarget and drops safe-area bottom inset while lifted', async () => {
    let portalBottom = 844
    vi.spyOn(portalHost, 'getBoundingClientRect').mockImplementation(
      () =>
        ({
          top: portalBottom,
          left: 0,
          right: 390,
          bottom: portalBottom,
          width: 390,
          height: 0,
          x: 0,
          y: portalBottom,
          toJSON: () => ({}),
        }) as DOMRect,
    )

    await act(async () => {
      root.render(
        <BottomInsertToolbar
          editor={editor}
          mode="always"
          onExecuteCommand={vi.fn()}
          portalTarget={portalHost}
        />,
      )
    })

    const getMount = () =>
      portalHost.querySelector(
        '[data-bottom-insert-toolbar]',
      ) as HTMLElement | null
    const getMobileBar = () =>
      portalHost.querySelector(
        '[aria-label="Mobile insert and outliner toolbar"]',
      ) as HTMLElement | null

    expect(getMount()?.style.bottom).toBe('')
    expect(getMobileBar()?.className).toContain(
      'pb-[calc(0.375rem+env(safe-area-inset-bottom))]',
    )

    // Small 32px overlap (previously dropped by > 40px threshold)
    mockVv.height = 812
    mockVv.offsetTop = 0
    await act(async () => {
      mockVv.dispatchEvent(new Event('resize'))
    })

    expect(getMount()?.style.bottom).toBe('32px')
    expect(getMobileBar()?.className).toContain('pb-1.5')
    expect(getMobileBar()?.className).not.toContain('env(safe-area-inset-bottom)')

    // Full soft keyboard overlap (320px)
    mockVv.height = 524
    mockVv.offsetTop = 0
    await act(async () => {
      mockVv.dispatchEvent(new Event('resize'))
    })

    expect(getMount()?.style.bottom).toBe('320px')
    expect(getMobileBar()?.className).toContain('pb-1.5')
    expect(getMobileBar()?.className).not.toContain('env(safe-area-inset-bottom)')
  })

  it('does not double-lift when interactive-widget=resizes-content resizes both portalTarget and visualViewport together', async () => {
    vi.spyOn(portalHost, 'getBoundingClientRect').mockImplementation(
      () =>
        ({
          top: 524,
          left: 0,
          right: 390,
          bottom: 524,
          width: 390,
          height: 0,
          x: 0,
          y: 524,
          toJSON: () => ({}),
        }) as DOMRect,
    )

    // Layout viewport shrunk alongside visualViewport by soft keyboard
    Object.defineProperty(window, 'innerHeight', {
      value: 524,
      configurable: true,
    })
    mockVv.height = 524
    mockVv.offsetTop = 0

    await act(async () => {
      root.render(
        <BottomInsertToolbar
          editor={editor}
          mode="always"
          onExecuteCommand={vi.fn()}
          portalTarget={portalHost}
        />,
      )
    })

    const mount = portalHost.querySelector(
      '[data-bottom-insert-toolbar]',
    ) as HTMLElement | null
    const mobileBar = portalHost.querySelector(
      '[aria-label="Mobile insert and outliner toolbar"]',
    ) as HTMLElement | null

    expect(mount?.style.bottom).toBe('')
    expect(mobileBar?.className).toContain(
      'pb-[calc(0.375rem+env(safe-area-inset-bottom))]',
    )
  })
})
