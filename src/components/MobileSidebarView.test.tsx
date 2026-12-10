// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MobileSidebarView } from '@/components/MobileSidebarView'

describe('MobileSidebarView', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    vi.useRealTimers()
    container.remove()
  })

  it('renders nothing when state is closed', async () => {
    const onClosed = vi.fn()
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <MobileSidebarView state="closed" onClosed={onClosed}>
          <div>Sidebar content</div>
        </MobileSidebarView>,
      )
    })

    expect(container.querySelector('[data-testid="mobile-sidebar-view"]')).toBeNull()
    expect(container.textContent).toBe('')

    await act(async () => {
      root.unmount()
    })
  })

  it('renders a full-screen dialog without a scrim when open', async () => {
    const onClosed = vi.fn()
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <MobileSidebarView state="open" onClosed={onClosed}>
          <div>Sidebar content</div>
        </MobileSidebarView>,
      )
    })

    const view = container.querySelector(
      '[data-testid="mobile-sidebar-view"]',
    ) as HTMLElement | null
    expect(view).not.toBeNull()
    expect(view?.getAttribute('role')).toBe('dialog')
    expect(view?.getAttribute('aria-modal')).toBe('true')
    expect(view?.getAttribute('data-state')).toBe('open')
    expect(view?.className).toContain('fixed inset-0')
    expect(container.querySelector('[data-testid="mobile-sidebar-scrim"]')).toBeNull()
    expect(view?.textContent).toContain('Sidebar content')

    await act(async () => {
      root.unmount()
    })
  })

  it('calls onClosed once on animationend or fallback timer when closing', async () => {
    const onClosed = vi.fn()
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <MobileSidebarView state="open" onClosed={onClosed}>
          <div>Sidebar content</div>
        </MobileSidebarView>,
      )
    })

    await act(async () => {
      root.render(
        <MobileSidebarView state="closing" onClosed={onClosed}>
          <div>Sidebar content</div>
        </MobileSidebarView>,
      )
    })

    const view = container.querySelector(
      '[data-testid="mobile-sidebar-view"]',
    ) as HTMLElement
    expect(view.getAttribute('data-state')).toBe('closing')

    await act(async () => {
      view.dispatchEvent(new Event('animationend', { bubbles: true }))
    })
    expect(onClosed).toHaveBeenCalledTimes(1)

    await act(async () => {
      vi.advanceTimersByTime(250)
    })
    expect(onClosed).toHaveBeenCalledTimes(1)

    // Verify fallback timer when animationend does not fire (e.g. reduced motion)
    const onClosedFallback = vi.fn()
    await act(async () => {
      root.render(
        <MobileSidebarView state="open" onClosed={onClosedFallback}>
          <div>Sidebar content</div>
        </MobileSidebarView>,
      )
    })
    await act(async () => {
      root.render(
        <MobileSidebarView state="closing" onClosed={onClosedFallback}>
          <div>Sidebar content</div>
        </MobileSidebarView>,
      )
    })

    await act(async () => {
      vi.advanceTimersByTime(200)
    })
    expect(onClosedFallback).toHaveBeenCalledTimes(1)

    await act(async () => {
      root.unmount()
    })
  })
})
