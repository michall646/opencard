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
  const originalScreenHeightDescriptor = Object.getOwnPropertyDescriptor(
    window.screen,
    'height',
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
      value: 850,
      configurable: true,
    })
    Object.defineProperty(window.screen, 'height', {
      value: 950,
      configurable: true,
    })
    mockVv = new MockVisualViewport(390, 850, 0)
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
    if (originalScreenHeightDescriptor) {
      Object.defineProperty(
        window.screen,
        'height',
        originalScreenHeightDescriptor,
      )
    }
    vi.restoreAllMocks()
  })

  it('lifts mobile toolbar above small and full resizes-visual keyboard overlaps and marks keyboard open without inline safe-area classes', async () => {
    const portalBottom = 850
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
    const getRestore = () =>
      portalHost.querySelector('.bottom-toolbar-restore') as HTMLElement | null

    expect(getMount()?.style.bottom).toBe('')
    expect(getMount()?.getAttribute('data-keyboard-open')).toBe('false')
    expect(getMobileBar()?.className).toContain('bottom-toolbar-mobile-bar')
    expect(getMobileBar()?.className).not.toContain('env(safe-area-inset-bottom)')
    expect(getRestore()?.className).toContain('bottom-toolbar-restore')
    expect(getRestore()?.className).not.toContain('env(safe-area-inset-bottom)')

    // Small 32px overlap (visualViewport shrinks while layout viewport stays 850)
    mockVv.height = 818
    mockVv.offsetTop = 0
    await act(async () => {
      mockVv.dispatchEvent(new Event('resize'))
    })

    expect(getMount()?.style.bottom).toBe('32px')
    expect(getMount()?.getAttribute('data-keyboard-open')).toBe('true')
    expect(getMobileBar()?.className).toContain('bottom-toolbar-mobile-bar')
    expect(getMobileBar()?.className).not.toContain('env(safe-area-inset-bottom)')

    // Full soft keyboard overlap (330px)
    mockVv.height = 520
    mockVv.offsetTop = 0
    await act(async () => {
      mockVv.dispatchEvent(new Event('resize'))
    })

    expect(getMount()?.style.bottom).toBe('330px')
    expect(getMount()?.getAttribute('data-keyboard-open')).toBe('true')
    expect(getMobileBar()?.className).toContain('bottom-toolbar-mobile-bar')
    expect(getMobileBar()?.className).not.toContain('env(safe-area-inset-bottom)')
  })

  it('does not double-lift under interactive-widget=resizes-content while toggling data-keyboard-open when focused viewport shrinks and restores', async () => {
    let currentHeight = 850
    let editorFocused = true
    Object.defineProperty(editor, 'isFocused', {
      get: () => editorFocused,
      configurable: true,
    })

    vi.spyOn(portalHost, 'getBoundingClientRect').mockImplementation(
      () =>
        ({
          top: currentHeight,
          left: 0,
          right: 390,
          bottom: currentHeight,
          width: 390,
          height: 0,
          x: 0,
          y: currentHeight,
          toJSON: () => ({}),
        }) as DOMRect,
    )

    Object.defineProperty(window, 'innerHeight', {
      get: () => currentHeight,
      configurable: true,
    })
    mockVv.height = currentHeight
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
    expect(mount?.getAttribute('data-keyboard-open')).toBe('false')
    expect(mobileBar?.className).toContain('bottom-toolbar-mobile-bar')
    expect(mobileBar?.className).not.toContain('env(safe-area-inset-bottom)')

    // Shrink both layout viewport and visualViewport together from 850 -> 520 (resizes-content IME open)
    currentHeight = 520
    mockVv.height = 520
    await act(async () => {
      mockVv.dispatchEvent(new Event('resize'))
      window.dispatchEvent(new Event('resize'))
    })

    expect(mount?.style.bottom).toBe('')
    expect(mount?.getAttribute('data-keyboard-open')).toBe('true')

    // Restore viewport back to 850 when keyboard dismisses
    currentHeight = 850
    mockVv.height = 850
    await act(async () => {
      mockVv.dispatchEvent(new Event('resize'))
      window.dispatchEvent(new Event('resize'))
    })

    expect(mount?.style.bottom).toBe('')
    expect(mount?.getAttribute('data-keyboard-open')).toBe('false')

    // Keep editorFocused used meaningfully across focus loss check
    editorFocused = false
    await act(async () => {
      window.dispatchEvent(new Event('focusout'))
    })
    expect(mount?.getAttribute('data-keyboard-open')).toBe('false')
  })

  it('ignores small 56px browser omnibox resizes when determining data-keyboard-open', async () => {
    let currentHeight = 906
    Object.defineProperty(editor, 'isFocused', {
      get: () => true,
      configurable: true,
    })

    vi.spyOn(portalHost, 'getBoundingClientRect').mockImplementation(
      () =>
        ({
          top: currentHeight,
          left: 0,
          right: 390,
          bottom: currentHeight,
          width: 390,
          height: 0,
          x: 0,
          y: currentHeight,
          toJSON: () => ({}),
        }) as DOMRect,
    )

    Object.defineProperty(window, 'innerHeight', {
      get: () => currentHeight,
      configurable: true,
    })
    mockVv.height = currentHeight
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

    expect(mount?.getAttribute('data-keyboard-open')).toBe('false')

    // Omnibox expands/collapses by 56px (906 -> 850)
    currentHeight = 850
    mockVv.height = 850
    await act(async () => {
      mockVv.dispatchEvent(new Event('resize'))
      window.dispatchEvent(new Event('resize'))
    })

    expect(mount?.style.bottom).toBe('')
    expect(mount?.getAttribute('data-keyboard-open')).toBe('false')
  })

  it('renders the collapsed restore pill without inline env(safe-area-inset-bottom) classes', async () => {
    localStorage.setItem('opencard-bottom-toolbar-collapsed', '1')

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

    const restore = portalHost.querySelector(
      '.bottom-toolbar-restore',
    ) as HTMLElement | null
    expect(restore?.getAttribute('data-state')).toBe('open')
    expect(restore?.className).toContain('bottom-toolbar-restore')
    expect(restore?.className).not.toContain('env(safe-area-inset-bottom)')
  })
})
