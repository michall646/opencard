// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CardsTab } from '@/components/stats/CardsTab'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import { DEFAULT_SETTINGS } from '@/lib/settingsStore'
import type { Card, Rem } from '@/types/domain'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const DAY_MS = 86_400_000

function makeRem(overrides: Partial<Rem> & { id: string }): Rem {
  return {
    parentId: null,
    orderKey: 'a0',
    type: 'document',
    content: 'BU1',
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
  const now = 1_700_000_000_000
  return {
    remId: 'b1',
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: 'conciliate',
    answer: 'to do sth so as to make conflicting parts agree',
    ...createInitialCardSchedule(now),
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
    ...overrides,
  }
}

describe('CardsTab', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
  })

  it('uses custom Checkbox with indeterminate state, deduplicates Suspended, and shows knowledge meter', async () => {
    const now = 1_700_000_000_000
    const allRems: Rem[] = [
      makeRem({ id: 'doc1', content: 'BU1' }),
      makeRem({ id: 'b1', parentId: 'doc1', type: 'bullet', content: 'conciliate :: agree' }),
      makeRem({ id: 'b2', parentId: 'doc1', type: 'bullet', content: 'mitigate :: lessen' }),
    ]
    const allCards: Card[] = [
      makeCard({
        id: 'c1',
        remId: 'b1',
        prompt: 'conciliate',
        suspended: true,
      }),
      makeCard({
        id: 'c2',
        remId: 'b2',
        prompt: 'mitigate',
        fsrsState: 'review',
        reps: 5,
        stability: 20,
        lastReviewedAt: now - 5 * DAY_MS,
        dueAt: now + 15 * DAY_MS,
      }),
    ]

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <CardsTab
          allRems={allRems}
          allCards={allCards}
          settings={DEFAULT_SETTINGS}
          now={now}
          onOpenRem={vi.fn()}
        />,
      )
    })

    // Uses custom shadcn Checkbox buttons rather than native checkbox inputs
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(0)
    const checkboxes = container.querySelectorAll('[role="checkbox"]')
    expect(checkboxes).toHaveLength(3)

    // Suspended appears only once on the first card (no duplicate Suspended · Suspended)
    const text = container.textContent ?? ''
    expect(text.match(/Suspended/g)?.length).toBe(2) // filter pill + single row pill
    expect(text).toContain('Strong')
    expect(text).toContain('97%')
    expect(text).toContain('Unseen')

    // Selecting one card makes header checkbox indeterminate and reveals bulk bar
    const conciliateBox = container.querySelector(
      '[aria-label="Select card conciliate"]',
    ) as HTMLButtonElement
    await act(async () => {
      conciliateBox.click()
    })

    const selectAllBox = container.querySelector(
      '[aria-label="Select all matching cards"]',
    ) as HTMLButtonElement
    expect(conciliateBox.getAttribute('aria-checked')).toBe('true')
    expect(conciliateBox.getAttribute('data-state')).toBe('checked')
    expect(conciliateBox.className).toContain('bg-primary')
    expect(conciliateBox.className).not.toContain('dark:bg-input/30')
    expect(conciliateBox.className).not.toContain('bg-background/60')
    expect(selectAllBox.getAttribute('aria-checked')).toBe('mixed')
    expect(container.textContent).toContain('1 selected')

    // Clicking the header Select all label selects all visible without double-toggling
    const selectAllLabel = container.querySelector(
      'label[for="cards-select-all"]',
    ) as HTMLLabelElement
    await act(async () => {
      selectAllLabel.click()
    })
    expect(selectAllBox.getAttribute('aria-checked')).toBe('true')
    expect(container.textContent).toContain('2 selected')

    await act(async () => {
      root.unmount()
    })
  })

  it('selects all matching cards across pagination pages instead of only the first 50', async () => {
    const now = 1_700_000_000_000
    const allRems: Rem[] = [
      makeRem({ id: 'doc1', content: 'BU1' }),
      makeRem({ id: 'b1', parentId: 'doc1', type: 'bullet', content: 'cards' }),
    ]
    const allCards: Card[] = Array.from({ length: 60 }, (_, idx) =>
      makeCard({
        id: `c${idx + 1}`,
        remId: 'b1',
        prompt: `Word ${idx + 1}`,
        answer: `Meaning ${idx + 1}`,
      }),
    )

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <CardsTab
          allRems={allRems}
          allCards={allCards}
          settings={DEFAULT_SETTINGS}
          now={now}
          onOpenRem={vi.fn()}
        />,
      )
    })

    expect(container.textContent).toContain('Showing 50 of 60 cards')

    const selectAllBox = container.querySelector(
      '[aria-label="Select all matching cards"]',
    ) as HTMLButtonElement
    await act(async () => {
      selectAllBox.click()
    })

    expect(selectAllBox.getAttribute('aria-checked')).toBe('true')
    expect(container.textContent).toContain('60 selected')

    await act(async () => {
      selectAllBox.click()
    })
    expect(selectAllBox.getAttribute('aria-checked')).toBe('false')
    expect(container.textContent).not.toContain('selected')

    await act(async () => {
      root.unmount()
    })
  })

  it('excludes disabled-deck cards from Due/New, labels them Deck disabled, and filters via Disabled Deck pill', async () => {
    const now = 1_700_000_000_000
    const allRems: Rem[] = [
      makeRem({ id: 'doc-off', content: 'Disabled Doc', deckDisabled: true }),
      makeRem({ id: 'b-off', parentId: 'doc-off', type: 'bullet', content: 'dormant :: asleep' }),
      makeRem({ id: 'doc-on', content: 'Active Doc' }),
      makeRem({ id: 'b-on', parentId: 'doc-on', type: 'bullet', content: 'vigorous :: strong' }),
    ]
    const allCards: Card[] = [
      makeCard({
        id: 'c-off',
        remId: 'b-off',
        prompt: 'dormant',
        answer: 'asleep',
        fsrsState: 'new',
        reps: 0,
        dueAt: now - 1000,
      }),
      makeCard({
        id: 'c-on',
        remId: 'b-on',
        prompt: 'vigorous',
        answer: 'strong',
        fsrsState: 'new',
        reps: 0,
        dueAt: now - 1000,
      }),
    ]

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <CardsTab
          allRems={allRems}
          allCards={allCards}
          settings={DEFAULT_SETTINGS}
          now={now}
          onOpenRem={vi.fn()}
        />,
      )
    })

    expect(container.textContent).toContain('Deck disabled')
    const dueBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.startsWith('Due'),
    )!
    expect(dueBtn.textContent).toBe('Due1')

    const disabledBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.startsWith('Disabled Deck'),
    )!
    expect(disabledBtn.textContent).toBe('Disabled Deck1')

    await act(async () => {
      disabledBtn.click()
    })
    expect(container.textContent).toContain('dormant')
    expect(container.textContent).not.toContain('vigorous')

    await act(async () => {
      root.unmount()
    })
  })
})
