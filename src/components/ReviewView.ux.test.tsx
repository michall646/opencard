// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReviewView } from '@/components/ReviewView'
import { BURIED_CARDS_STORAGE_KEY } from '@/lib/buriedCards'
import { DEFAULT_SETTINGS, type AppSettings } from '@/lib/settingsStore'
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

function makeRem(overrides: Partial<Rem> & { id: string }): Rem {
  return {
    parentId: null,
    orderKey: 'a0',
    type: 'bullet',
    content: '',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '000000001-t',
    deletedAt: null,
    ...overrides,
  }
}

function makeBasicCard(
  id: string,
  remId: string,
  prompt: string,
  answer: string,
  overrides: Partial<Card> = {},
): Card {
  return {
    id,
    remId,
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt,
    answer,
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
    ...overrides,
  }
}

describe('ReviewView UX fixes', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    container = document.createElement('div')
    document.body.appendChild(container)
    Element.prototype.scrollIntoView = vi.fn()
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockReturnValue({
        matches: true,
        media: '(prefers-reduced-motion: reduce)',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    )
  })

  afterEach(() => {
    container.remove()
    vi.unstubAllGlobals()
  })

  it('does not render redundant AncestorContextBanner when header breadcrumbs show parent bullets', () => {
    const rems: Rem[] = [
      makeRem({ id: 'doc-1', type: 'document', content: 'Biochemistry' }),
      makeRem({
        id: 'b-parent',
        parentId: 'doc-1',
        orderKey: 'a0',
        content: 'Nierozpuszczalne w wodzie',
      }),
      makeRem({
        id: 'b-sub',
        parentId: 'b-parent',
        orderKey: 'a0',
        content: 'Witamina D',
      }),
      makeRem({
        id: 'b-card',
        parentId: 'b-sub',
        orderKey: 'a0',
        content: 'Funkcja >> mineralizacja kości',
      }),
    ]
    const cards: Card[] = [
      makeBasicCard(
        'c-1',
        'b-card',
        'Funkcja',
        'mineralizacja kości',
      ),
    ]

    const root = createRoot(container)
    act(() => {
      root.render(
        <ReviewView
          allRems={rems}
          allCards={cards}
          reviewLogs={[]}
          activeExamPlans={[]}
          settings={DEFAULT_SETTINGS}
          scopeRemId="doc-1"
          onOpenRem={vi.fn()}
          onExit={vi.fn()}
        />,
      )
    })

    expect(
      container.querySelector('[data-testid="ancestor-context-banner"]'),
    ).toBeNull()
    expect(container.textContent).toContain('Nierozpuszczalne w wodzie')
    expect(container.textContent).toContain('Witamina D')

    act(() => {
      root.unmount()
    })
  })

  it('uses non-resizing clean textarea styling and closes inline editor on Escape', () => {
    const rems: Rem[] = [
      makeRem({ id: 'doc-1', type: 'document', content: 'Bio' }),
      makeRem({
        id: 'b-card',
        parentId: 'doc-1',
        orderKey: 'a0',
        content: 'Funkcja >> mineralizacja kości',
      }),
    ]
    const cards: Card[] = [
      makeBasicCard('c-1', 'b-card', 'Funkcja', 'mineralizacja kości'),
    ]

    const root = createRoot(container)
    act(() => {
      root.render(
        <ReviewView
          allRems={rems}
          allCards={cards}
          reviewLogs={[]}
          activeExamPlans={[]}
          settings={DEFAULT_SETTINGS}
          scopeRemId="doc-1"
          onExit={vi.fn()}
        />,
      )
    })

    const editBtn = container.querySelector(
      'button[aria-label="Edit bullet (E)"]',
    ) as HTMLButtonElement
    act(() => {
      editBtn.click()
    })

    const textarea = container.querySelector(
      'textarea[aria-label="Edit flashcard source bullet"]',
    ) as HTMLTextAreaElement
    expect(textarea).not.toBeNull()
    expect(textarea.className).toContain('resize-none')
    expect(textarea.parentElement?.parentElement?.className).toContain('p-1')

    act(() => {
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      )
    })

    expect(
      container.querySelector(
        'textarea[aria-label="Edit flashcard source bullet"]',
      ),
    ).toBeNull()

    act(() => {
      root.unmount()
    })
  })

  it('renders Overdue for due_oldest, switches straight to Random, and guarantees a different card when shuffling', () => {
    const now = 2_000_000_000
    const rems: Rem[] = [makeRem({ id: 'doc-1', type: 'document', content: 'Deck' })]
    const cards: Card[] = []
    for (let i = 0; i < 6; i++) {
      const remId = `b-${i}`
      rems.push(
        makeRem({
          id: remId,
          parentId: 'doc-1',
          orderKey: `a${i}`,
          content: `Q${i} >> A${i}`,
        }),
      )
      cards.push(
        makeBasicCard(`c-${i}`, remId, `Prompt-${i}`, `Answer-${i}`, {
          dueAt: now - (6 - i) * 1000,
        }),
      )
    }

    const dueOldestSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      scheduler: {
        ...DEFAULT_SETTINGS.scheduler,
        reviewOrder: 'due_oldest',
      },
    }

    const root = createRoot(container)
    act(() => {
      root.render(
        <ReviewView
          allRems={rems}
          allCards={cards}
          reviewLogs={[]}
          activeExamPlans={[]}
          settings={dueOldestSettings}
          scopeRemId="doc-1"
          onExit={vi.fn()}
        />,
      )
    })

    const orderBtn = container.querySelector(
      '[data-testid="review-order-toggle"]',
    ) as HTMLButtonElement
    expect(orderBtn.textContent).toContain('Overdue')

    // Click Overdue -> switches to Random
    act(() => {
      orderBtn.click()
    })
    expect(orderBtn.textContent).toContain('Random')

    // Click Random -> switches to In order (first card is Prompt-0)
    act(() => {
      orderBtn.click()
    })
    expect(orderBtn.textContent).toContain('In order')
    expect(container.textContent).toContain('Prompt-0')

    // Click In order -> switches to Random and immediately switches away from Prompt-0
    act(() => {
      orderBtn.click()
    })
    expect(orderBtn.textContent).toContain('Random')
    expect(container.textContent).not.toContain('Prompt-0')

    act(() => {
      root.unmount()
    })
  })

  it('persists hidden cards, shows Undo toast on last card, displays hidden count pill, and restores on Unhide', async () => {
    const rems: Rem[] = [
      makeRem({ id: 'doc-1', type: 'document', content: 'Deck' }),
      makeRem({ id: 'b-1', parentId: 'doc-1', orderKey: 'a0', content: 'Q1 >> A1' }),
    ]
    const cards: Card[] = [makeBasicCard('c-1', 'b-1', 'Only Question', 'Only Answer')]

    const root = createRoot(container)
    act(() => {
      root.render(
        <ReviewView
          allRems={rems}
          allCards={cards}
          reviewLogs={[]}
          activeExamPlans={[]}
          settings={DEFAULT_SETTINGS}
          scopeRemId="doc-1"
          onExit={vi.fn()}
        />,
      )
    })

    expect(container.textContent).toContain('Only Question')

    const hideBtn = container.querySelector(
      'button[aria-label="Hide card until tomorrow (B)"]',
    ) as HTMLButtonElement
    expect(hideBtn).not.toBeNull()

    await act(async () => {
      hideBtn.click()
      await Promise.resolve()
    })

    // Persisted in localStorage
    const raw = localStorage.getItem(BURIED_CARDS_STORAGE_KEY)
    expect(raw).not.toBeNull()
    expect(JSON.parse(raw!).cardIds).toEqual(['c-1'])

    // Session Complete screen shows Undo toast, hidden pill, and Unhide button
    expect(container.textContent).toContain('Card hidden until tomorrow')
    expect(container.textContent).toContain('Undo')
    const hiddenPill = container.querySelector(
      '[data-testid="review-hidden-count"]',
    ) as HTMLButtonElement
    expect(hiddenPill).not.toBeNull()
    expect(hiddenPill.textContent).toContain('1 hidden')

    const unhideBtn = container.querySelector(
      '[data-testid="review-unhide-btn"]',
    ) as HTMLButtonElement
    expect(unhideBtn).not.toBeNull()
    expect(unhideBtn.textContent).toContain('Unhide (1)')

    // Click Unhide -> card returns and localStorage clears
    act(() => {
      unhideBtn.click()
    })

    expect(container.textContent).toContain('Only Question')
    expect(localStorage.getItem(BURIED_CARDS_STORAGE_KEY)).toBeNull()
    expect(
      container.querySelector('[data-testid="review-hidden-count"]'),
    ).toBeNull()

    act(() => {
      root.unmount()
    })
  })
})
