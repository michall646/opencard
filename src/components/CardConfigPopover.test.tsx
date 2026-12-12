// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const {
  mockResetCardsProgress,
  mockSetCardsSuspendedByIds,
  mockSetRemCardsSuspended,
  mockUpdateRemContent,
} = vi.hoisted(() => ({
  mockResetCardsProgress: vi.fn().mockResolvedValue(undefined),
  mockSetCardsSuspendedByIds: vi.fn().mockResolvedValue(undefined),
  mockSetRemCardsSuspended: vi.fn().mockResolvedValue(undefined),
  mockUpdateRemContent: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/db/cardRepository', () => ({
  resetCardsProgress: mockResetCardsProgress,
  setCardsSuspendedByIds: mockSetCardsSuspendedByIds,
  setRemCardsSuspended: mockSetRemCardsSuspended,
}))

vi.mock('@/db/remRepository', () => ({
  updateRemContent: mockUpdateRemContent,
}))

import { CardConfigPopover } from '@/components/CardConfigPopover'
import { getCardKnowledge } from '@/lib/cardKnowledge'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import type { Card, Rem } from '@/types/domain'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const DAY_MS = 86_400_000

function makeRem(overrides: Partial<Rem> & { id: string }): Rem {
  return {
    parentId: 'doc1',
    orderKey: 'a0',
    type: 'bullet',
    content: 'Term :: Definition',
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

function makeCard(overrides: Partial<Card> & { id: string }): Card {
  const now = Date.now()
  return {
    remId: 'r1',
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: 'Term',
    answer: 'Definition',
    ...createInitialCardSchedule(now),
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
    ...overrides,
  }
}

describe('CardConfigPopover', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    vi.clearAllMocks()
  })

  afterEach(() => {
    container.remove()
  })

  it('shows Unseen knowledge meter, Ready to study, Not reviewed yet, and hides reset for unseen single card', async () => {
    const rem = makeRem({ id: 'r1', content: 'Term :: Definition' })
    const card = makeCard({ id: 'c1', remId: 'r1' })

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <CardConfigPopover
          rem={rem}
          cards={[card]}
          onClose={vi.fn()}
          onStudyThisRem={vi.fn()}
        />,
      )
    })

    const meter = container.querySelector('[data-knowledge-meter]')
    expect(meter).toBeTruthy()
    expect(meter?.getAttribute('data-knowledge-level')).toBe('0')
    expect(meter?.textContent).toContain('Unseen')
    expect(
      meter?.querySelectorAll('[data-knowledge-segment="filled"]').length,
    ).toBe(0)
    expect(
      meter?.querySelectorAll('[data-knowledge-segment="empty"]').length,
    ).toBe(4)

    expect(container.textContent).toContain('Ready to study')
    expect(container.textContent).toContain('Not reviewed yet')
    expect(container.textContent).not.toContain('New · Ready')
    expect(container.textContent).not.toContain('0 rev · 0 lapses')
    expect(
      container.querySelector('button[aria-label="Reset card progress"]'),
    ).toBeNull()

    await act(async () => {
      root.unmount()
    })
  })

  it('shows Strong knowledge meter, retrievability %, review count & stability, and confirms progress reset', async () => {
    const now = Date.now()
    const rem = makeRem({ id: 'r1', content: 'Term :: Definition' })
    const card = makeCard({
      id: 'c1',
      remId: 'r1',
      fsrsState: 'review',
      reps: 5,
      lapses: 1,
      stability: 20,
      lastReviewedAt: now - 5 * DAY_MS,
      dueAt: now + 15 * DAY_MS,
    })
    const expectedKnowledge = getCardKnowledge(card, now)

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <CardConfigPopover
          rem={rem}
          cards={[card]}
          onClose={vi.fn()}
          onStudyThisRem={vi.fn()}
        />,
      )
    })

    const meter = container.querySelector('[data-knowledge-meter]')
    expect(meter?.getAttribute('data-knowledge-level')).toBe('3')
    expect(meter?.textContent).toContain('Strong')
    expect(meter?.textContent).toContain(`${expectedKnowledge.retrievabilityPct}%`)
    expect(
      meter?.querySelectorAll('[data-knowledge-segment="filled"]').length,
    ).toBe(3)

    expect(container.textContent).toContain('5 reviews')
    expect(container.textContent).toContain('1 lapse')
    expect(container.textContent).toContain('stability')

    const resetBtn = container.querySelector(
      'button[aria-label="Reset card progress"]',
    ) as HTMLButtonElement
    expect(resetBtn).toBeTruthy()

    await act(async () => {
      resetBtn.click()
    })

    expect(container.textContent).toContain('Reset card progress?')
    const confirmBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Confirm',
    ) as HTMLButtonElement
    expect(confirmBtn).toBeTruthy()

    await act(async () => {
      confirmBtn.click()
    })

    expect(mockResetCardsProgress).toHaveBeenCalledWith(['c1'])

    await act(async () => {
      root.unmount()
    })
  })

  it('shows a single Suspended badge, disables Practice, offers Enable, and calls setRemCardsSuspended', async () => {
    const rem = makeRem({ id: 'r1', content: 'Term :: Definition' })
    const card = makeCard({ id: 'c1', remId: 'r1', suspended: true })

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <CardConfigPopover
          rem={rem}
          cards={[card]}
          onClose={vi.fn()}
          onStudyThisRem={vi.fn()}
        />,
      )
    })

    const suspendedMatches = container.textContent?.match(/Suspended/g) ?? []
    expect(suspendedMatches).toHaveLength(1)

    const buttons = Array.from(container.querySelectorAll('button'))
    const practiceBtn = buttons.find((b) =>
      b.textContent?.includes('Practice'),
    ) as HTMLButtonElement
    expect(practiceBtn).toBeTruthy()
    expect(practiceBtn.disabled).toBe(true)

    const enableBtn = buttons.find(
      (b) => b.textContent?.trim() === 'Enable',
    ) as HTMLButtonElement
    expect(enableBtn).toBeTruthy()

    await act(async () => {
      enableBtn.click()
    })

    expect(mockSetRemCardsSuspended).toHaveBeenCalledWith('r1', false)

    await act(async () => {
      root.unmount()
    })
  })

  it('renders separate knowledge meters and per-card toggles for multi-card rem and updates direction', async () => {
    const rem = makeRem({ id: 'r1', content: 'Term <> Definition' })
    const fwd = makeCard({ id: 'c-fwd', remId: 'r1', direction: 'forward' })
    const rev = makeCard({
      id: 'c-rev',
      remId: 'r1',
      direction: 'reverse',
      fsrsState: 'learning',
      reps: 1,
      stability: 1,
      lastReviewedAt: Date.now() - 3_600_000,
    })

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <CardConfigPopover
          rem={rem}
          cards={[fwd, rev]}
          onClose={vi.fn()}
          onStudyThisRem={vi.fn()}
        />,
      )
    })

    expect(container.textContent).toContain('2 cards')
    expect(container.querySelectorAll('[data-knowledge-meter]')).toHaveLength(2)

    const toggleFwd = container.querySelector(
      '[data-card-toggle-suspend="c-fwd"]',
    ) as HTMLButtonElement
    const toggleRev = container.querySelector(
      '[data-card-toggle-suspend="c-rev"]',
    ) as HTMLButtonElement
    expect(toggleFwd).toBeTruthy()
    expect(toggleRev).toBeTruthy()

    const directionGroup = container.querySelector(
      '[role="group"][aria-label="Card direction"]',
    )
    expect(directionGroup).toBeTruthy()
    const reverseDirBtn = Array.from(
      directionGroup!.querySelectorAll('button'),
    ).find((b) => b.textContent?.includes('Reverse')) as HTMLButtonElement
    expect(reverseDirBtn).toBeTruthy()

    await act(async () => {
      reverseDirBtn.click()
    })

    expect(mockUpdateRemContent).toHaveBeenCalledWith('r1', 'Term << Definition')

    await act(async () => {
      root.unmount()
    })
  })

  it('disables Practice when there are 0 cards for the rem', async () => {
    const rem = makeRem({ id: 'r-empty', content: 'Example: Question :: Answer' })

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <CardConfigPopover
          rem={rem}
          cards={[]}
          onClose={vi.fn()}
          onStudyThisRem={vi.fn()}
        />,
      )
    })

    const practiceBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Practice'),
    ) as HTMLButtonElement | undefined
    expect(practiceBtn).toBeTruthy()
    expect(practiceBtn!.disabled).toBe(true)

    await act(async () => {
      root.unmount()
    })
  })
})
