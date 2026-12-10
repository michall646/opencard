// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DecksTab } from '@/components/stats/DecksTab'
import type { DeckKnowledgeStat } from '@/lib/detailedStats'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function makeDeck(
  overrides: Partial<DeckKnowledgeStat> & { remId: string; title: string },
): DeckKnowledgeStat {
  return {
    folderPath: [],
    folderRemId: null,
    folderSelfDisabled: false,
    folderInheritedDisabledFromTitle: null,
    totalCards: 10,
    activeCards: 10,
    newCount: 2,
    learningCount: 2,
    youngCount: 2,
    matureCount: 4,
    suspendedCount: 0,
    dueCount: 3,
    deferredByExamCount: 0,
    deferredByDailyLimitCount: 0,
    deferralReason: 'caught_up',
    isDisabled: false,
    selfDisabled: false,
    disabledByFolderId: null,
    disabledByFolderTitle: null,
    masteryPercent: 40,
    avgRetrievabilityPercent: 80,
    knowledgeScorePercent: 65,
    retentionPercent: 85,
    avgStabilityDays: 12,
    avgDifficulty: 5,
    totalTimeMinutes: 10,
    avgResponseSeconds: 4,
    hardestCards: [],
    ...overrides,
  }
}

describe('DecksTab', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
  })

  it('toggles individual decks and folders, shows inherited disabled state, and filters by status', async () => {
    const onToggleDeckDisabled = vi.fn()
    const decks: DeckKnowledgeStat[] = [
      makeDeck({
        remId: 'doc-active',
        title: 'Cardiology',
        folderPath: ['Medicine'],
        folderRemId: 'folder-med',
        dueCount: 4,
      }),
      makeDeck({
        remId: 'doc-self-off',
        title: 'Neurology',
        folderPath: ['Medicine'],
        folderRemId: 'folder-med',
        activeCards: 0,
        dueCount: 0,
        isDisabled: true,
        selfDisabled: true,
        deferralReason: 'deck_disabled',
      }),
      makeDeck({
        remId: 'doc-folder-off',
        title: 'French',
        folderPath: ['Languages'],
        folderRemId: 'folder-lang',
        folderSelfDisabled: true,
        activeCards: 0,
        dueCount: 0,
        isDisabled: true,
        selfDisabled: false,
        disabledByFolderId: 'folder-lang',
        disabledByFolderTitle: 'Languages',
        deferralReason: 'deck_disabled',
      }),
    ]

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <DecksTab
          decks={decks}
          onStartStudy={vi.fn()}
          onViewDeckStats={vi.fn()}
          onToggleDeckDisabled={onToggleDeckDisabled}
        />,
      )
    })

    // No always-visible switch toggles cluttering deck rows or folder headers
    expect(container.querySelectorAll('[role="switch"]')).toHaveLength(0)

    // Inherited deck displays "Via folder"
    expect(container.textContent).toContain('Via folder')
    expect(container.textContent).toContain('of 3 active')

    // Active deck overflow menu -> Disable deck
    const activeMoreBtn = container.querySelector(
      '[data-testid="deck-more-doc-active"]',
    ) as HTMLButtonElement
    await act(async () => {
      activeMoreBtn.click()
    })
    const menu1 = document.body.querySelector(
      '[data-testid="decks-overflow-menu"]',
    ) as HTMLElement
    expect(menu1).not.toBeNull()
    expect(menu1.textContent).toContain('Disable deck')
    await act(async () => {
      ;(menu1.querySelector('[role="menuitem"]') as HTMLButtonElement).click()
    })
    expect(onToggleDeckDisabled).toHaveBeenCalledWith('doc-active', true)
    expect(
      document.body.querySelector('[data-testid="decks-overflow-menu"]'),
    ).toBeNull()

    // Self-disabled deck inline Enable button
    const inlineEnableBtn = container.querySelector(
      '[data-testid="deck-enable-doc-self-off"]',
    ) as HTMLButtonElement
    await act(async () => {
      inlineEnableBtn.click()
    })
    expect(onToggleDeckDisabled).toHaveBeenCalledWith('doc-self-off', false)

    // Inherited deck overflow menu -> Enable parent folder
    const inheritedMoreBtn = container.querySelector(
      '[data-testid="deck-more-doc-folder-off"]',
    ) as HTMLButtonElement
    await act(async () => {
      inheritedMoreBtn.click()
    })
    const menu2 = document.body.querySelector(
      '[data-testid="decks-overflow-menu"]',
    ) as HTMLElement
    expect(menu2.textContent).toContain('Enable folder')
    expect(menu2.textContent).toContain('Languages')
    await act(async () => {
      ;(menu2.querySelector('[role="menuitem"]') as HTMLButtonElement).click()
    })
    expect(onToggleDeckDisabled).toHaveBeenCalledWith('folder-lang', false)

    // Folder header overflow menu -> Enable folder
    const folderMoreBtn = container.querySelector(
      '[data-testid="folder-more-folder-lang"]',
    ) as HTMLButtonElement
    await act(async () => {
      folderMoreBtn.click()
    })
    const menu3 = document.body.querySelector(
      '[data-testid="decks-overflow-menu"]',
    ) as HTMLElement
    expect(menu3.textContent).toContain('Enable folder')
    await act(async () => {
      ;(menu3.querySelector('[role="menuitem"]') as HTMLButtonElement).click()
    })
    expect(onToggleDeckDisabled).toHaveBeenCalledWith('folder-lang', false)

    // Filter pills: Disabled
    const disabledFilterBtn = Array.from(
      container.querySelectorAll('button'),
    ).find((b) => b.textContent === 'Disabled2')!
    await act(async () => {
      disabledFilterBtn.click()
    })
    expect(container.textContent).toContain('Neurology')
    expect(container.textContent).toContain('French')
    expect(container.textContent).not.toContain('Cardiology')

    await act(async () => {
      root.unmount()
    })
  })
})
