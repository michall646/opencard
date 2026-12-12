// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReviewView } from '@/components/ReviewView'
import * as cardRepository from '@/db/cardRepository'
import { BURIED_CARDS_STORAGE_KEY } from '@/lib/buriedCards'
import { createInitialCardSchedule, scheduleCardReview } from '@/lib/fsrsEngine'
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
    vi.useRealTimers()
    vi.restoreAllMocks()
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

    // Session complete screen shows Undo toast, hidden pill, and Unhide button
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

  it('respects dueAt, goes to Session complete instead of auto-learning-ahead, and lets user Study waiting explicitly', async () => {
    const baseNow = new Date(2026, 6, 1, 12, 0, 0).getTime()
    vi.useFakeTimers()
    vi.setSystemTime(baseNow)

    const rems: Rem[] = [makeRem({ id: 'doc-1', type: 'document', content: 'Deck' })]
    let cards: Card[] = []
    for (let i = 0; i < 6; i++) {
      const remId = `b-${i}`
      rems.push(
        makeRem({
          id: remId,
          parentId: 'doc-1',
          orderKey: `a${i}`,
          content: `Prompt-${i} >> Answer-${i}`,
        }),
      )
      cards.push({
        id: `c-${i}`,
        remId,
        cardType: 'basic',
        direction: 'forward',
        clozeIndex: null,
        prompt: `Prompt-${i}`,
        answer: `Answer-${i}`,
        ...createInitialCardSchedule(baseNow),
        suspended: false,
        updatedHlc: '000000001-t',
        deletedAt: null,
      })
    }

    const root = createRoot(container)
    const renderView = () => {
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
    }

    const recordSpy = vi
      .spyOn(cardRepository, 'recordCardReview')
      .mockImplementation(async (card, rating, _elapsedMs, examConstraint, prefs) => {
        const now = Date.now()
        const { updatedFields } = scheduleCardReview(
          card,
          rating,
          now,
          examConstraint,
          prefs,
        )
        const updatedCard: Card = { ...card, ...updatedFields }
        cards = cards.map((c) => (c.id === card.id ? updatedCard : c))
        return {
          updatedCard,
          reviewLogId: `log-${card.id}-${now}`,
          becameLeech: false,
        }
      })

    act(() => {
      renderView()
    })

    const getVisiblePrompt = (): string => {
      const match = container.textContent?.match(/Prompt-(\d+)/)
      if (!match) {
        throw new Error(`Expected visible Prompt-N in: ${container.textContent}`)
      }
      return `Prompt-${match[1]}`
    }

    const rateCurrentCard = async (label: 'Forgot' | 'Hard' | 'Good' | 'Easy') => {
      const showBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Show Answer'),
      )
      expect(showBtn).toBeDefined()
      act(() => {
        showBtn!.click()
      })

      const rateBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(label),
      )
      expect(rateBtn).toBeDefined()
      await act(async () => {
        rateBtn!.click()
        await Promise.resolve()
      })
      act(() => {
        renderView()
      })
    }

    // 1. Card 1 rated Good (10m) in Random queue
    const firstCard = getVisiblePrompt()
    await rateCurrentCard('Good')

    // 2. Card 2 rated Forgot (1m) at +4s
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000)
    })
    const secondCard = getVisiblePrompt()
    expect(secondCard).not.toBe(firstCard)
    await rateCurrentCard('Forgot')

    // 3. Card 3 rated Good (10m) at +8s: neither Card 1 (10m) nor Card 2 (1m) is due yet
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000)
    })
    const thirdCard = getVisiblePrompt()
    expect([firstCard, secondCard]).not.toContain(thirdCard)
    await rateCurrentCard('Good')

    // 4. Card 4 rated Good (10m) at +12s: Card 1 still must NOT return after 3 other cards!
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000)
    })
    const fourthCard = getVisiblePrompt()
    expect([firstCard, secondCard, thirdCard]).not.toContain(fourthCard)
    await rateCurrentCard('Good')

    // 5. Card 5 rated Good (10m) at +16s: Card 1 STILL must NOT return; Card 6 (last unseen) appears
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000)
    })
    const fifthCard = getVisiblePrompt()
    expect([firstCard, secondCard, thirdCard, fourthCard]).not.toContain(fifthCard)
    await rateCurrentCard('Good')

    const sixthCard = getVisiblePrompt()
    expect([firstCard, secondCard, thirdCard, fourthCard, fifthCard]).not.toContain(
      sixthCard,
    )

    // 6. Advance past 1 minute (while 10m Good cards are still waiting) and rate Card 6 Good.
    //    Card 2 (Forgot 1m) is now due and must appear ahead of the waiting 10m cards.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(65_000)
    })
    await rateCurrentCard('Good')

    expect(getVisiblePrompt()).toBe(secondCard)
    expect(container.textContent).toContain('Learning')
    expect(container.textContent).not.toContain('Re-learning')

    // 7. Rate Card 2 Good (10m) -> now main queue is empty and all 6 cards are still waiting.
    //    ReviewView must go to Session complete (NO automatic learn-ahead) and offer "Study waiting (6)".
    await rateCurrentCard('Good')
    expect(container.textContent).toContain('Session complete')
    const waitingNotice = container.querySelector(
      '[data-testid="review-waiting-notice"]',
    )
    expect(waitingNotice?.textContent).toContain('6 learning cards')
    expect(waitingNotice?.textContent).toContain('next ready in')

    const studyWaitingBtn = container.querySelector(
      '[data-testid="review-study-waiting-btn"]',
    ) as HTMLButtonElement
    expect(studyWaitingBtn).not.toBeNull()
    expect(studyWaitingBtn.textContent).toContain('Study waiting (6)')

    // Clicking "Study waiting" opens the earliest waiting card (firstCard) with Learning badge
    act(() => {
      studyWaitingBtn.click()
    })
    expect(getVisiblePrompt()).toBe(firstCard)
    expect(container.textContent).toContain('Learning')
    expect(container.textContent).not.toContain('Re-learning')

    recordSpy.mockRestore()
    act(() => {
      root.unmount()
    })
  })

  it('on a 1-card document, goes to Session complete with countdown after Good (10m), wakes up when due, and supports Study waiting', async () => {
    const baseNow = new Date(2026, 6, 1, 12, 0, 0).getTime()
    vi.useFakeTimers()
    vi.setSystemTime(baseNow)

    const rems: Rem[] = [
      makeRem({ id: 'doc-1', type: 'document', content: 'Single' }),
      makeRem({ id: 'b-1', parentId: 'doc-1', orderKey: 'a0', content: 'SoloQ >> SoloA' }),
    ]
    let cards: Card[] = [
      {
        id: 'c-1',
        remId: 'b-1',
        cardType: 'basic',
        direction: 'forward',
        clozeIndex: null,
        prompt: 'SoloQ',
        answer: 'SoloA',
        ...createInitialCardSchedule(baseNow),
        suspended: false,
        updatedHlc: '000000001-t',
        deletedAt: null,
      },
    ]

    const root = createRoot(container)
    const renderView = () => {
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
    }

    const recordSpy = vi
      .spyOn(cardRepository, 'recordCardReview')
      .mockImplementation(async (card, rating, _elapsedMs, examConstraint, prefs) => {
        const now = Date.now()
        const { updatedFields } = scheduleCardReview(
          card,
          rating,
          now,
          examConstraint,
          prefs,
        )
        const updatedCard: Card = { ...card, ...updatedFields }
        cards = cards.map((c) => (c.id === card.id ? updatedCard : c))
        return {
          updatedCard,
          reviewLogId: `log-${card.id}-${now}`,
          becameLeech: false,
        }
      })

    act(() => {
      renderView()
    })
    expect(container.textContent).toContain('SoloQ')

    const rateSolo = async (label: 'Forgot' | 'Hard' | 'Good' | 'Easy') => {
      const showBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Show Answer'),
      )
      act(() => {
        showBtn!.click()
      })
      const rateBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(label),
      )
      await act(async () => {
        rateBtn!.click()
        await Promise.resolve()
      })
      act(() => {
        renderView()
      })
    }

    // Rate Good (10m): goes to Session complete with 0 left · 1 done and countdown notice
    await rateSolo('Good')
    expect(container.textContent).toContain('Session complete')
    expect(container.textContent).toContain('0 left · 1 done')
    expect(
      container.querySelector('[data-testid="review-waiting-notice"]')?.textContent,
    ).toContain('1 learning card ready in 10m')
    expect(
      container.querySelector('[data-testid="review-study-waiting-btn"]')?.textContent,
    ).toContain('Study waiting (1)')

    // Staying on Session complete until 10m elapses automatically wakes up the card
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60_000 + 100)
    })
    expect(container.textContent).toContain('SoloQ')
    expect(container.textContent).not.toContain('Session complete')

    // Rate Forgot (1m) -> returns to Session complete with 1m wait, then Study waiting pulls it early and Good graduates it
    await rateSolo('Forgot')
    expect(container.textContent).toContain('Session complete')
    const studyWaitingBtn = container.querySelector(
      '[data-testid="review-study-waiting-btn"]',
    ) as HTMLButtonElement
    expect(studyWaitingBtn.textContent).toContain('Study waiting (1)')

    act(() => {
      studyWaitingBtn.click()
    })
    expect(container.textContent).toContain('SoloQ')
    await rateSolo('Good')

    // Second Good graduates card -> wait 10m? Wait: Forgot reset learningSteps to 0, so Good schedules 10m again;
    // clicking Study waiting + Good once more graduates to multi-day review (no waiting notice left!)
    const btn2 = container.querySelector(
      '[data-testid="review-study-waiting-btn"]',
    ) as HTMLButtonElement
    expect(btn2).not.toBeNull()
    act(() => {
      btn2.click()
    })
    await rateSolo('Good')

    expect(container.textContent).toContain('Session complete')
    expect(
      container.querySelector('[data-testid="review-waiting-notice"]'),
    ).toBeNull()
    expect(
      container.querySelector('[data-testid="review-study-waiting-btn"]'),
    ).toBeNull()

    recordSpy.mockRestore()
    act(() => {
      root.unmount()
    })
  })

  it('pins the exiting card during the exit animation even when allCards updates mid-transition', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockReturnValue({
        matches: false,
        media: '(prefers-reduced-motion: reduce)',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    )

    const rems: Rem[] = [
      makeRem({ id: 'doc-1', type: 'document', content: 'Deck' }),
      makeRem({ id: 'b-1', parentId: 'doc-1', orderKey: 'a0', content: 'Q1 :: A1' }),
      makeRem({ id: 'b-2', parentId: 'doc-1', orderKey: 'a1', content: 'Q2 :: A2' }),
    ]
    let cards: Card[] = [
      makeBasicCard('c-1', 'b-1', 'Question One', 'Answer One', {
        ...createInitialCardSchedule(0),
        dueAt: 0,
      }),
      makeBasicCard('c-2', 'b-2', 'Question Two', 'Answer Two', {
        ...createInitialCardSchedule(0),
        dueAt: 0,
      }),
    ]

    const root = createRoot(container)
    const renderView = () => {
      root.render(
        <ReviewView
          allRems={rems}
          allCards={cards}
          reviewLogs={[]}
          activeExamPlans={[]}
          settings={{
            ...DEFAULT_SETTINGS,
            scheduler: { ...DEFAULT_SETTINGS.scheduler, reviewOrder: 'document_order' },
          }}
          scopeRemId="doc-1"
          onExit={vi.fn()}
        />,
      )
    }

    const recordSpy = vi
      .spyOn(cardRepository, 'recordCardReview')
      .mockImplementation(async (card, rating, _elapsedMs, examConstraint, prefs) => {
        const now = Date.now()
        const { updatedFields } = scheduleCardReview(
          card,
          rating,
          now,
          examConstraint,
          prefs,
        )
        const updatedCard: Card = { ...card, ...updatedFields }
        cards = cards.map((c) => (c.id === card.id ? updatedCard : c))
        // Simulate Dexie liveQuery re-rendering parent immediately before the 110ms exit delay finishes
        renderView()
        return {
          updatedCard,
          reviewLogId: `log-${card.id}`,
          becameLeech: false,
        }
      })

    act(() => {
      renderView()
    })

    // Initial mount (cardStepKey === 0) must not nest .study-card-enter inside .study-view-enter
    expect(container.textContent).toContain('Question One')
    expect(container.querySelector('.study-card-enter')).toBeNull()

    const showBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Show Answer'),
    )
    act(() => {
      showBtn!.click()
    })

    const easyBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Easy'),
    )
    act(() => {
      easyBtn!.click()
    })

    // Flush recordCardReview microtask (liveQuery updates cards) while 110ms exit timer is still pending
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    // Exiting card stays pinned with study-card-exit; Question Two must NOT mount prematurely with study-card-exit
    expect(container.textContent).toContain('Question One')
    expect(container.textContent).not.toContain('Question Two')
    expect(container.querySelector('.study-card-exit')).not.toBeNull()

    // Complete the 110ms exit delay
    await act(async () => {
      await vi.advanceTimersByTimeAsync(110)
    })

    expect(container.textContent).toContain('Question Two')
    expect(container.querySelector('.study-card-exit')).toBeNull()
    expect(container.querySelector('.study-card-enter')).not.toBeNull()

    recordSpy.mockRestore()
    act(() => {
      root.unmount()
    })
  })

  it('recovers cleanly from a failed recordCardReview without leaving the card stuck exiting', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const rems: Rem[] = [
      makeRem({ id: 'doc-1', type: 'document', content: 'Deck' }),
      makeRem({ id: 'b-1', parentId: 'doc-1', orderKey: 'a0', content: 'Q1 :: A1' }),
    ]
    const cards: Card[] = [
      makeBasicCard('c-1', 'b-1', 'Resilient Question', 'Resilient Answer', {
        ...createInitialCardSchedule(0),
        dueAt: 0,
      }),
    ]

    const recordSpy = vi
      .spyOn(cardRepository, 'recordCardReview')
      .mockRejectedValueOnce(new Error('IndexedDB write failed'))
      .mockResolvedValueOnce({
        updatedCard: { ...cards[0], reps: 1, fsrsState: 'review', dueAt: Date.now() + 86_400_000 },
        reviewLogId: 'log-ok',
        becameLeech: false,
      })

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

    const showBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Show Answer'),
    )
    act(() => {
      showBtn!.click()
    })

    const goodBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Good'),
    )
    await act(async () => {
      goodBtn!.click()
      await Promise.resolve()
      await Promise.resolve()
    })

    // Card must not be stuck in exiting state and must show recovery toast
    expect(container.querySelector('.study-card-exit')).toBeNull()
    expect(container.textContent).toContain('Resilient Question')
    expect(container.textContent).toContain('Could not save review')

    // Subsequent rating attempt still works
    await act(async () => {
      goodBtn!.click()
      await Promise.resolve()
    })
    expect(recordSpy).toHaveBeenCalledTimes(2)

    consoleErrorSpy.mockRestore()
    recordSpy.mockRestore()
    act(() => {
      root.unmount()
    })
  })
})
