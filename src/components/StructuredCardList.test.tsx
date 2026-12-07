// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { StructuredCardList } from '@/components/StructuredCardList'
import type { StructuredCardItem } from '@/types/domain'

describe('StructuredCardList', () => {
  it('renders nested unordered multiline bullets preserving depth', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const items: StructuredCardItem[] = [
      { remId: 'a', text: 'Autonomic', depth: 0 },
      { remId: 'a1', text: 'Sympathetic', depth: 1 },
      { remId: 'b', text: 'Somatic', depth: 0 },
    ]

    await act(async () => {
      root.render(
        <StructuredCardList
          items={items}
          fallbackText="Autonomic\n  Sympathetic\nSomatic"
          variant="multiline"
        />,
      )
    })

    const ul = container.querySelector('ul[data-structured-list="multiline"]')
    expect(ul).toBeTruthy()
    const lis = Array.from(container.querySelectorAll('li'))
    expect(lis).toHaveLength(3)
    expect(lis[1].style.paddingLeft).toBe('1.25rem')
    expect(container.textContent).toContain('Sympathetic')

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it('supports step-by-step partial reveal for ordered_list cards', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const items: StructuredCardItem[] = [
      { remId: 's1', text: 'Denaturation', depth: 0 },
      { remId: 's1a', text: 'Melt DNA', depth: 1 },
      { remId: 's2', text: 'Annealing', depth: 0 },
      { remId: 's3', text: 'Elongation', depth: 0 },
    ]

    await act(async () => {
      root.render(
        <StructuredCardList
          items={items}
          fallbackText="Denaturation\n  Melt DNA\nAnnealing\nElongation"
          variant="ordered_list"
          revealedStepCount={1}
        />,
      )
    })

    expect(container.querySelectorAll('[data-revealed-step]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-hidden-step]')).toHaveLength(2)
    expect(container.textContent).toContain('Denaturation')
    expect(container.textContent).toContain('Melt DNA')
    expect(container.textContent).not.toContain('Annealing')
    expect(container.textContent).not.toContain('Elongation')

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })
})
