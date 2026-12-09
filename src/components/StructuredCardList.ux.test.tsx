// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StructuredCardList } from '@/components/StructuredCardList'
import type { StructuredCardItem } from '@/types/domain'

const SAMPLE_ITEMS: StructuredCardItem[] = [
  { remId: 'i1', text: 'Vitamin A', depth: 0 },
  { remId: 'i2', text: 'Vision (retinal)', depth: 1 },
  { remId: 'i3', text: 'Vitamin D', depth: 0 },
  { remId: 'i4', text: 'Calcium absorption', depth: 1 },
  { remId: 'i5', text: 'Vitamin E', depth: 0 },
  { remId: 'i6', text: 'Antioxidant protection', depth: 1 },
  { remId: 'i7', text: 'Vitamin K', depth: 0 },
]

describe('StructuredCardList enhanced UX (#42)', () => {
  let container: HTMLDivElement | null = null

  afterEach(() => {
    container?.remove()
    container = null
  })

  it('renders capped hidden preview skeletons, indent guides, and overflow indicator when unrevealed', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    act(() => {
      root.render(
        <StructuredCardList
          items={SAMPLE_ITEMS}
          fallbackText=""
          variant="multiline"
          hiddenPreview
        />,
      )
    })

    expect(container.querySelectorAll('[data-hidden-item]')).toHaveLength(6)
    expect(container.querySelectorAll('[data-indent-guide]').length).toBeGreaterThan(0)
    expect(container.textContent).toContain('+1 more point')
    expect(container.textContent).not.toContain('Vitamin A')

    act(() => {
      root.unmount()
    })
  })

  it('supports checkable unordered list items across hidden preview and revealed state', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    act(() => {
      root.render(
        <StructuredCardList
          items={SAMPLE_ITEMS.slice(0, 4)}
          fallbackText=""
          variant="list"
          hiddenPreview
          checkable
        />,
      )
    })

    const statusBefore = container.querySelector('[data-testid="list-selfcheck-status"]')
    expect(statusBefore?.textContent).toContain('0 / 4 recalled')

    const firstCheck = container.querySelector('[data-check-item="i1"]') as HTMLButtonElement
    act(() => {
      firstCheck.click()
    })
    expect(firstCheck.getAttribute('aria-pressed')).toBe('true')
    expect(
      container.querySelector('[data-testid="list-selfcheck-status"]')?.textContent,
    ).toContain('1 / 4 recalled')

    act(() => {
      root.render(
        <StructuredCardList
          items={SAMPLE_ITEMS.slice(0, 4)}
          fallbackText=""
          variant="list"
          checkable
        />,
      )
    })
    expect(container.querySelectorAll('[data-revealed-item]')).toHaveLength(4)
    const revCheck = container.querySelector('[data-check-item="i1"]') as HTMLButtonElement
    act(() => {
      revCheck.click()
    })
    expect(
      container.querySelector('[data-testid="list-selfcheck-status"]')?.textContent,
    ).toContain('1 / 4 checked')

    act(() => {
      root.unmount()
    })
  })

  it('supports progressive group reveal via revealedGroupCount and onRevealNextGroup', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const onRevealNextGroup = vi.fn()

    act(() => {
      root.render(
        <StructuredCardList
          items={SAMPLE_ITEMS}
          fallbackText=""
          variant="multiline"
          hiddenPreview
          revealedGroupCount={1}
          onRevealNextGroup={onRevealNextGroup}
        />,
      )
    })

    expect(container.querySelector('[data-revealed-item="i1"]')).not.toBeNull()
    expect(container.querySelector('[data-revealed-item="i2"]')).not.toBeNull()
    expect(container.querySelector('[data-hidden-item="i3"]')).not.toBeNull()

    const hiddenBtn = container.querySelector(
      '[data-hidden-item="i3"] button',
    ) as HTMLButtonElement
    act(() => {
      hiddenBtn.click()
    })
    expect(onRevealNextGroup).toHaveBeenCalledTimes(1)

    act(() => {
      root.unmount()
    })
  })

  it('syncs ordered step badge, top-level bullet dot, and self-check state to accentColor', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    act(() => {
      root.render(
        <StructuredCardList
          items={SAMPLE_ITEMS.slice(0, 4)}
          fallbackText=""
          variant="ordered_list"
          revealedStepCount={1}
          accentColor="purple"
        />,
      )
    })

    const stepBadge = container.querySelector('[data-revealed-step="1"] span')
    expect(stepBadge?.className).toContain('bg-purple-500/12')
    expect(stepBadge?.className).toContain('text-purple-700')

    act(() => {
      root.render(
        <StructuredCardList
          items={SAMPLE_ITEMS.slice(0, 4)}
          fallbackText=""
          variant="multiline"
          accentColor="purple"
        />,
      )
    })

    const topBullet = container.querySelector('[data-bullet-depth="0"]')
    expect(topBullet?.className).toContain('bg-purple-500')

    act(() => {
      root.render(
        <StructuredCardList
          items={SAMPLE_ITEMS.slice(0, 4)}
          fallbackText=""
          variant="list"
          hiddenPreview
          checkable
          accentColor="sky"
        />,
      )
    })

    const checkBtn = container.querySelector('[data-check-item="i1"]') as HTMLButtonElement
    act(() => {
      checkBtn.click()
    })
    expect(checkBtn.className).toContain('bg-sky-500/10')
    expect(checkBtn.className).toContain('text-sky-700')

    act(() => {
      root.unmount()
    })
  })
})
