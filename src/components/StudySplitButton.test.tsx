// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StudySplitButton } from '@/components/StudySplitButton'

describe('StudySplitButton', () => {
  let container: HTMLDivElement | null = null

  afterEach(() => {
    container?.remove()
    container = null
    document.body.innerHTML = ''
  })

  it('triggers default due study on primary click and supports due/practice order options from dropdown menu', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const onStudy = vi.fn()

    act(() => {
      root.render(
        <StudySplitButton
          dueCount={3}
          totalCards={7}
          onStudy={onStudy}
          showCounts
        />,
      )
    })

    const primary = container.querySelector(
      '[data-testid="study-primary-btn"]',
    ) as HTMLButtonElement
    expect(primary.textContent).toContain('Study')
    expect(primary.textContent).toContain('3 due · 7')

    act(() => {
      primary.click()
    })
    expect(onStudy).toHaveBeenLastCalledWith(false, undefined)

    const trigger = container.querySelector(
      '[data-testid="study-options-trigger"]',
    ) as HTMLButtonElement
    act(() => {
      trigger.click()
    })

    const menu = document.body.querySelector(
      '[data-testid="study-options-menu"]',
    ) as HTMLElement
    expect(menu).not.toBeNull()

    const inOrderDue = menu.querySelector(
      '[data-study-option="due-document-order"]',
    ) as HTMLButtonElement
    act(() => {
      inOrderDue.click()
    })
    expect(onStudy).toHaveBeenLastCalledWith(false, 'document_order')
    expect(
      document.body.querySelector('[data-testid="study-options-menu"]'),
    ).toBeNull()

    act(() => {
      trigger.click()
    })
    const inOrderAll = document.body.querySelector(
      '[data-study-option="all-document-order"]',
    ) as HTMLButtonElement
    expect(inOrderAll).not.toBeNull()
    act(() => {
      inOrderAll.click()
    })
    expect(onStudy).toHaveBeenLastCalledWith(true, 'document_order')

    act(() => {
      root.unmount()
    })
  })

  it('shows practice options when dueCount is 0 and totalCards > 0', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const onStudy = vi.fn()

    act(() => {
      root.render(
        <StudySplitButton
          dueCount={0}
          totalCards={4}
          onStudy={onStudy}
          practiceLabel="Practice"
        />,
      )
    })

    const primary = container.querySelector(
      '[data-testid="study-primary-btn"]',
    ) as HTMLButtonElement
    expect(primary.textContent).toContain('Practice')

    act(() => {
      primary.click()
    })
    expect(onStudy).toHaveBeenLastCalledWith(true, undefined)

    const trigger = container.querySelector(
      '[data-testid="study-options-trigger"]',
    ) as HTMLButtonElement
    act(() => {
      trigger.click()
    })

    const menu = document.body.querySelector(
      '[data-testid="study-options-menu"]',
    ) as HTMLElement
    expect(menu.querySelector('[data-study-option="due-random"]')).toBeNull()

    const practiceInOrder = menu.querySelector(
      '[data-study-option="all-document-order"]',
    ) as HTMLButtonElement
    act(() => {
      practiceInOrder.click()
    })
    expect(onStudy).toHaveBeenLastCalledWith(true, 'document_order')

    act(() => {
      root.unmount()
    })
  })
})
