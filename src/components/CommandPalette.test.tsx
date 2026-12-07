// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
import { CommandPalette } from '@/components/CommandPalette'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import type { Card, Rem } from '@/types/domain'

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

describe('CommandPalette', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = vi.fn()
    }
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    }
  })

  afterEach(() => {
    container.remove()
  })

  it('searches across all bullets even when workspace has more than 40 bullets', async () => {
    const allRems: Rem[] = [
      makeRem({ id: 'doc1', parentId: null, type: 'document', content: 'Notes' }),
      ...Array.from({ length: 65 }, (_, idx) =>
        makeRem({
          id: `b${idx + 1}`,
          orderKey: `a${idx}`,
          content:
            idx === 59
              ? 'Unique Quantum Entanglement Note'
              : `Filler bullet ${idx + 1}`,
        }),
      ),
    ]

    const onSelectRem = vi.fn()
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <CommandPalette
          open={true}
          onOpenChange={vi.fn()}
          allRems={allRems}
          dark={true}
          onToggleTheme={vi.fn()}
          onSelectRem={onSelectRem}
        />,
      )
    })

    const input = container.querySelector('input') as HTMLInputElement
    expect(input).toBeTruthy()

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )?.set
      setter?.call(input, 'Quantum Entanglement')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })

    const matchEl = Array.from(container.querySelectorAll('[cmdk-item]')).find(
      (el) => el.textContent?.includes('Unique Quantum Entanglement Note'),
    ) as HTMLElement | undefined
    expect(matchEl).toBeTruthy()

    await act(async () => {
      matchEl!.click()
    })
    expect(onSelectRem).toHaveBeenCalledWith('b60')

    await act(async () => {
      root.unmount()
    })
  })

  it('filters by #tag and exposes Study #tag action when matching cards exist', async () => {
    const allRems: Rem[] = [
      makeRem({
        id: 'doc1',
        parentId: null,
        type: 'document',
        content: 'Cell Biology',
        tags: ['biology'],
      }),
      makeRem({
        id: 'b1',
        parentId: 'doc1',
        content: 'ATP Synthase :: Proton gradient #biology',
        tags: ['biology'],
      }),
      makeRem({
        id: 'b2',
        parentId: 'doc1',
        content: 'Kinematics :: Velocity',
        tags: ['physics'],
      }),
    ]
    const allCards: Card[] = [
      {
        id: 'c1',
        remId: 'b1',
        cardType: 'basic',
        direction: 'forward',
        clozeIndex: null,
        prompt: 'ATP Synthase',
        answer: 'Proton gradient',
        ...createInitialCardSchedule(1000),
        suspended: false,
        updatedHlc: '0',
        deletedAt: null,
      },
    ]

    const onStudyTag = vi.fn()
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <CommandPalette
          open={true}
          onOpenChange={vi.fn()}
          allRems={allRems}
          allCards={allCards}
          initialQuery="#biology"
          dark={true}
          onToggleTheme={vi.fn()}
          onSelectRem={vi.fn()}
          onStudyTag={onStudyTag}
        />,
      )
    })

    expect(container.textContent).toContain(
      'ATP Synthase :: Proton gradient #biology',
    )
    expect(container.textContent).not.toContain('Kinematics :: Velocity')

    const studyItem = Array.from(container.querySelectorAll('[cmdk-item]')).find(
      (el) => el.textContent?.includes('Study #biology'),
    ) as HTMLElement | undefined
    expect(studyItem).toBeTruthy()

    await act(async () => {
      studyItem!.click()
    })
    expect(onStudyTag).toHaveBeenCalledWith('biology')

    await act(async () => {
      root.unmount()
    })
  })
})
