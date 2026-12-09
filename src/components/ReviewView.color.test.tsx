// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReviewView } from '@/components/ReviewView'
import { DEFAULT_SETTINGS } from '@/lib/settingsStore'
import type { Card, Rem } from '@/types/domain'

vi.mock('@/db/remRepository', () => ({
  createRem: vi.fn(),
  updateRemContent: vi.fn().mockResolvedValue(undefined),
  updateTableCellValue: vi.fn().mockResolvedValue(undefined),
  applyCardDoctorProposal: vi
    .fn()
    .mockResolvedValue({ createdRems: [], updatedRemId: null }),
}))

vi.mock('@/db/useLiveQuery', () => ({
  useLiveQuery: (_querier: unknown, _deps: unknown[], initial: unknown) =>
    initial,
}))

function makeClozeCard(id: string, remId: string): Card {
  return {
    id,
    remId,
    cardType: 'cloze',
    direction: 'forward',
    clozeIndex: 1,
    prompt: 'PyTorch builds its computation graph [...]',
    answer: 'on the fly during each forward pass',
    fsrsState: 'new',
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    dueAt: 0,
    lastReviewedAt: null,
    suspended: false,
    updatedHlc: '000000001-t',
    deletedAt: null,
  }
}

describe('ReviewView note color synchronization', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    container = document.createElement('div')
    document.body.appendChild(container)
    Element.prototype.scrollIntoView = vi.fn()
  })

  afterEach(() => {
    container.remove()
  })

  it('syncs cloze pill, card-type badge, and progress bar to the owning document color', () => {
    const rems: Rem[] = [
      {
        id: 'd-purple',
        parentId: null,
        orderKey: 'a0',
        type: 'document',
        content: 'PyTorch',
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        iconColor: 'purple',
        createdAt: 0,
        updatedHlc: '000000001-t',
        deletedAt: null,
      },
      {
        id: 'b-cloze',
        parentId: 'd-purple',
        orderKey: 'a0',
        type: 'bullet',
        content:
          'PyTorch builds its computation graph {{c1::on the fly during each forward pass}}',
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        createdAt: 0,
        updatedHlc: '000000001-t',
        deletedAt: null,
      },
    ]
    const cards: Card[] = [makeClozeCard('c-purple', 'b-cloze')]

    const root = createRoot(container)
    act(() => {
      root.render(
        <ReviewView
          allRems={rems}
          allCards={cards}
          reviewLogs={[]}
          activeExamPlans={[]}
          settings={DEFAULT_SETTINGS}
          scopeRemId="d-purple"
          onExit={vi.fn()}
        />,
      )
    })

    const hiddenSlot = container.querySelector('[data-cloze-slot="hidden"]')
    expect(hiddenSlot?.getAttribute('data-accent-color')).toBe('purple')
    expect(hiddenSlot?.className).toContain('border-purple-500/45')

    const badge = container.querySelector('[data-testid="review-card-type-badge"]')
    expect(badge?.className).toContain('border-purple-500/30')

    const progressFill = container.querySelector('[data-testid="review-progress-fill"]')
    expect(progressFill?.className).toContain('bg-purple-500')

    const showAnswerBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Show Answer'),
    )
    expect(showAnswerBtn).toBeTruthy()
    act(() => {
      showAnswerBtn!.click()
    })

    const revealedSlot = container.querySelector('[data-cloze-slot="revealed"]')
    expect(revealedSlot?.getAttribute('data-accent-color')).toBe('purple')
    expect(revealedSlot?.className).toContain('border-purple-500/30')
    expect(revealedSlot?.className).toContain('text-purple-700')

    act(() => {
      root.unmount()
    })
  })

  it('inherits parent folder color when the document has no color set', () => {
    const rems: Rem[] = [
      {
        id: 'f-blue',
        parentId: null,
        orderKey: 'a0',
        type: 'folder',
        content: 'Deep Learning',
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        iconColor: 'blue',
        createdAt: 0,
        updatedHlc: '000000001-t',
        deletedAt: null,
      },
      {
        id: 'd-plain',
        parentId: 'f-blue',
        orderKey: 'a0',
        type: 'document',
        content: 'Autograd',
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        iconColor: null,
        createdAt: 0,
        updatedHlc: '000000001-t',
        deletedAt: null,
      },
      {
        id: 'b-cloze',
        parentId: 'd-plain',
        orderKey: 'a0',
        type: 'bullet',
        content:
          'PyTorch builds its computation graph {{c1::on the fly during each forward pass}}',
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        createdAt: 0,
        updatedHlc: '000000001-t',
        deletedAt: null,
      },
    ]
    const cards: Card[] = [makeClozeCard('c-blue', 'b-cloze')]

    const root = createRoot(container)
    act(() => {
      root.render(
        <ReviewView
          allRems={rems}
          allCards={cards}
          reviewLogs={[]}
          activeExamPlans={[]}
          settings={DEFAULT_SETTINGS}
          scopeRemId={null}
          onExit={vi.fn()}
        />,
      )
    })

    const hiddenSlot = container.querySelector('[data-cloze-slot="hidden"]')
    expect(hiddenSlot?.getAttribute('data-accent-color')).toBe('blue')
    expect(hiddenSlot?.className).toContain('border-blue-500/45')

    const progressFill = container.querySelector('[data-testid="review-progress-fill"]')
    expect(progressFill?.className).toContain('bg-blue-500')

    act(() => {
      root.unmount()
    })
  })
})
