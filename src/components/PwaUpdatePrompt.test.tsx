// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PwaUpdatePrompt } from '@/components/PwaUpdatePrompt'

;(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

describe('PwaUpdatePrompt', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    vi.restoreAllMocks()
  })

  it('renders nothing when visible is false', async () => {
    await act(async () => {
      root.render(
        <PwaUpdatePrompt
          visible={false}
          updating={false}
          onReload={vi.fn()}
          onDismiss={vi.fn()}
        />,
      )
    })

    expect(container.querySelector('[data-testid="pwa-update-toast"]')).toBeNull()
  })

  it('renders unobtrusive status prompt and handles Reload, updating, and Dismiss states', async () => {
    const onReload = vi.fn()
    const onDismiss = vi.fn()

    await act(async () => {
      root.render(
        <PwaUpdatePrompt
          visible
          updating={false}
          onReload={onReload}
          onDismiss={onDismiss}
        />,
      )
    })

    const toast = container.querySelector('[data-testid="pwa-update-toast"]')
    expect(toast).not.toBeNull()
    expect(toast?.getAttribute('role')).toBe('status')
    expect(toast?.textContent).toContain('Update available')

    const reloadBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Reload',
    ) as HTMLButtonElement | undefined
    const dismissBtn = container.querySelector(
      'button[aria-label="Dismiss update notice"]',
    ) as HTMLButtonElement | null
    expect(reloadBtn).toBeDefined()
    expect(dismissBtn).not.toBeNull()

    await act(async () => {
      reloadBtn?.click()
      dismissBtn?.click()
    })
    expect(onReload).toHaveBeenCalledTimes(1)
    expect(onDismiss).toHaveBeenCalledTimes(1)

    await act(async () => {
      root.render(
        <PwaUpdatePrompt
          visible
          updating
          hasToastBelow
          onReload={onReload}
          onDismiss={onDismiss}
        />,
      )
    })

    const reloadingBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Reloading...',
    ) as HTMLButtonElement | undefined
    expect(reloadingBtn?.disabled).toBe(true)
    expect(
      (
        container.querySelector(
          'button[aria-label="Dismiss update notice"]',
        ) as HTMLButtonElement | null
      )?.disabled,
    ).toBe(true)
    expect(
      container
        .querySelector('[data-testid="pwa-update-toast"]')
        ?.className.includes('sm:bottom-16'),
    ).toBe(true)
  })
})
