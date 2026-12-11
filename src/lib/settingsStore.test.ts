import { describe, expect, it } from 'vitest'
import { buildStudyQueue, getLogicalDayStartMs } from '@/db/cardRepository'
import {
  createInitialCardSchedule,
  previewCardRatings,
  simulateSampleProgression,
  simulateSchedulerPreview,
} from '@/lib/fsrsEngine'
import { LOCALE_OPTIONS, t } from '@/lib/i18n'
import {
  applyOutlinerIndentCssVars,
  DEFAULT_SETTINGS,
  formatStepsSummary,
  inspectCustomWeights,
  loadAppSettings,
  OUTLINER_INDENT_VARS,
  parseCustomWeights,
  parseStepUnits,
  saveAppSettings,
} from '@/lib/settingsStore'
import type { Card, Rem, ReviewLog } from '@/types/domain'

describe('settings, i18n & precision scheduler', () => {
  it('translates UI keys across all supported locales', () => {
    for (const loc of LOCALE_OPTIONS) {
      expect(t(loc.code, 'nav.settings').length).toBeGreaterThan(0)
      expect(t(loc.code, 'review.forgot').length).toBeGreaterThan(0)
    }
    expect(t('pl', 'nav.flashcards')).toBe('Fiszki')
  })

  it('parses learning steps, custom weights, and human summaries cleanly', () => {
    expect(parseStepUnits('1m, 10m, 2h, bad, 0m, 1d')).toEqual([
      '1m',
      '10m',
      '2h',
      '1d',
    ])
    expect(parseCustomWeights('1, 2, 3')).toBeNull()
    const valid17 = Array.from({ length: 17 }, (_, i) => String(i + 0.5)).join(', ')
    expect(parseCustomWeights(valid17)).toHaveLength(17)
    expect(inspectCustomWeights(valid17).valid).toBe(true)
    expect(inspectCustomWeights('1,2').valid).toBe(false)
    expect(formatStepsSummary('1m, 10m', false)).toContain('disabled')
    expect(formatStepsSummary('1m, 10m', true)).toContain('1m → 10m')
    const singleStepSummary = formatStepsSummary('10m', true)
    expect(singleStepSummary).toContain('Forgot repeats in 10m')
    expect(singleStepSummary).toContain('first Good graduates')
  })

  it('computes logical day rollover boundary across midnight', () => {
    const twoAm = new Date(2026, 11, 2, 2, 0, 0).getTime()
    const fiveAm = new Date(2026, 11, 2, 5, 0, 0).getTime()

    const prevDay4am = new Date(2026, 11, 1, 4, 0, 0, 0).getTime()
    const sameDay4am = new Date(2026, 11, 2, 4, 0, 0, 0).getTime()

    expect(getLogicalDayStartMs(twoAm, 4)).toBe(prevDay4am)
    expect(getLogicalDayStartMs(fiveAm, 4)).toBe(sameDay4am)
  })

  it('applies scheduler target retention and short-term steps to FSRS previews', () => {
    const now = 1_700_000_000_000
    const card: Card = {
      id: 'c1',
      remId: 'r1',
      cardType: 'basic',
      direction: 'forward',
      clozeIndex: null,
      prompt: 'Q',
      answer: 'A',
      ...createInitialCardSchedule(now),
      fsrsState: 'review',
      stability: 20,
      difficulty: 4,
      reps: 4,
      scheduledDays: 14,
      lastReviewedAt: now - 14 * 86_400_000,
      dueAt: now,
      suspended: false,
      updatedHlc: '0',
      deletedAt: null,
    }

    const lowRetention = previewCardRatings(card, now, null, {
      ...DEFAULT_SETTINGS.scheduler,
      requestRetention: 0.82,
    })
    const highRetention = previewCardRatings(card, now, null, {
      ...DEFAULT_SETTINGS.scheduler,
      requestRetention: 0.96,
    })

    const lowGood = lowRetention.find((o) => o.rating === 3)!
    const highGood = highRetention.find((o) => o.rating === 3)!
    expect(highGood.nextDueAt).toBeLessThan(lowGood.nextDueAt)

    const progression = simulateSampleProgression({
      ...DEFAULT_SETTINGS.scheduler,
      learningSteps: '2m, 15m',
    })
    expect(progression).toHaveLength(4)
    expect(progression[0]).toBe('15m')

    const noShortTerm = simulateSchedulerPreview({
      ...DEFAULT_SETTINGS.scheduler,
      enableShortTerm: false,
    })
    expect(noShortTerm.firstReview).toHaveLength(4)
    expect(noShortTerm.goodPath.every((s) => s.phase === 'review')).toBe(true)
  })

  it('enforces dailyNewLimit and newReviewMix in buildStudyQueue', () => {
    const now = new Date(2026, 11, 2, 12, 0, 0).getTime()
    const rems: Rem[] = [
      {
        id: 'd1',
        parentId: null,
        orderKey: 'a0',
        type: 'document',
        content: 'Doc',
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        createdAt: 0,
        updatedHlc: '0',
        deletedAt: null,
      },
    ]

    const cards: Card[] = []
    for (let i = 0; i < 6; i++) {
      const remId = `r${i}`
      rems.push({
        id: remId,
        parentId: 'd1',
        orderKey: `a${i}`,
        type: 'bullet',
        content: `Q${i} :: A${i}`,
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        createdAt: 0,
        updatedHlc: '0',
        deletedAt: null,
      })
      cards.push({
        id: `c${i}`,
        remId,
        cardType: 'basic',
        direction: 'forward',
        clozeIndex: null,
        prompt: `Q${i}`,
        answer: `A${i}`,
        ...createInitialCardSchedule(now),
        reps: i < 2 ? 2 : 0,
        dueAt: now - 1000 - i,
        suspended: false,
        updatedHlc: '0',
        deletedAt: null,
      })
    }

    const todayLogs: ReviewLog[] = [
      {
        id: 'l1',
        cardId: 'already-seen',
        rating: 3,
        elapsedMs: 500,
        reviewedAt: now - 1000,
        stateBefore: 'new',
        stateAfter: 'learning',
      },
    ]

    // 2 reviews + max 2 remaining new (limit 3 - 1 seen = 2) = 4 cards
    const reviewsFirst = buildStudyQueue({
      allRems: rems,
      allCards: cards,
      dailyNewLimit: 3,
      newReviewMix: 'reviews_first',
      todayReviewLogs: todayLogs,
      now,
    })
    expect(reviewsFirst).toHaveLength(4)
    expect(reviewsFirst.slice(0, 2).every((c) => c.reps > 0)).toBe(true)

    const newFirst = buildStudyQueue({
      allRems: rems,
      allCards: cards,
      dailyNewLimit: 3,
      newReviewMix: 'new_first',
      todayReviewLogs: todayLogs,
      now,
    })
    expect(newFirst).toHaveLength(4)
    expect(newFirst.slice(0, 2).every((c) => c.reps === 0)).toBe(true)
  })

  it('merges StatsSettings defaults cleanly in loadAppSettings for backwards compatibility', () => {
    const originalStorage = (globalThis as { localStorage?: Storage })
      .localStorage
    const store = new Map<string, string>()
    const mockStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
      clear: () => {
        store.clear()
      },
      key: () => null,
      length: 0,
    } as Storage

    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      configurable: true,
    })

    try {
      // Legacy settings without `stats`
      store.set(
        'opencard-settings-v1',
        JSON.stringify({
          profile: { displayName: 'Alex' },
        }),
      )
      const legacyLoaded = loadAppSettings()
      expect(legacyLoaded.profile.displayName).toBe('Alex')
      expect(legacyLoaded.stats).toEqual(DEFAULT_SETTINGS.stats)

      // Partial `stats` overrides
      store.set(
        'opencard-settings-v1',
        JSON.stringify({
          stats: { trackingEnabled: false, dailyMinutesGoal: 45 },
        }),
      )
      const partialLoaded = loadAppSettings()
      expect(partialLoaded.stats.trackingEnabled).toBe(false)
      expect(partialLoaded.stats.dailyMinutesGoal).toBe(45)
      expect(partialLoaded.stats.idleCapSeconds).toBe(
        DEFAULT_SETTINGS.stats.idleCapSeconds,
      )
      expect(partialLoaded.stats.showStreaksAndGoals).toBe(true)
    } finally {
      if (originalStorage === undefined) {
        delete (globalThis as { localStorage?: Storage }).localStorage
      } else {
        Object.defineProperty(globalThis, 'localStorage', {
          value: originalStorage,
          configurable: true,
        })
      }
    }
  })

  it('counts unlogged reviewed cards today without double-counting logged cards in buildStudyQueue', () => {
    const now = new Date(2026, 11, 2, 12, 0, 0).getTime()
    const rems: Rem[] = [
      {
        id: 'd1',
        parentId: null,
        orderKey: 'a0',
        type: 'document',
        content: 'Doc',
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        createdAt: 0,
        updatedHlc: '0',
        deletedAt: null,
      },
    ]

    const makeCard = (
      id: string,
      remId: string,
      overrides: Partial<Card>,
    ): Card => ({
      id,
      remId,
      cardType: 'basic',
      direction: 'forward',
      clozeIndex: null,
      prompt: `Q-${id}`,
      answer: `A-${id}`,
      ...createInitialCardSchedule(now),
      dueAt: now - 1000,
      suspended: false,
      updatedHlc: '0',
      deletedAt: null,
      ...overrides,
    })

    for (let i = 0; i < 6; i++) {
      rems.push({
        id: `r${i}`,
        parentId: 'd1',
        orderKey: `a${i}`,
        type: 'bullet',
        content: `Q${i} :: A${i}`,
        portalTargetId: null,
        isPinned: false,
        collapsed: false,
        tags: [],
        createdAt: 0,
        updatedHlc: '0',
        deletedAt: null,
      })
    }

    const cards: Card[] = [
      // Logged today as new -> already scheduled tomorrow, should NOT be double-counted
      makeCard('c-logged-new', 'r0', {
        reps: 1,
        fsrsState: 'learning',
        lastReviewedAt: now - 60_000,
        dueAt: now + 86_400_000,
      }),
      // Unlogged today (tracking paused), first review today -> counts as 1 new + 1 review
      makeCard('c-paused-new', 'r1', {
        reps: 1,
        fsrsState: 'learning',
        lastReviewedAt: now - 30_000,
        dueAt: now + 86_400_000,
      }),
      // Unlogged today (tracking paused), existing review card -> counts as 1 review only
      makeCard('c-paused-review', 'r2', {
        reps: 4,
        elapsedDays: 5,
        fsrsState: 'review',
        lastReviewedAt: now - 20_000,
        dueAt: now + 86_400_000,
      }),
      // Two remaining new cards due now
      makeCard('c-due-new-1', 'r3', { reps: 0 }),
      makeCard('c-due-new-2', 'r4', { reps: 0 }),
      // One remaining due review card (more overdue than new cards)
      makeCard('c-due-review', 'r5', {
        reps: 3,
        fsrsState: 'review',
        dueAt: now - 5000,
      }),
    ]

    const todayLogs: ReviewLog[] = [
      {
        id: 'log-1',
        cardId: 'c-logged-new',
        rating: 3,
        elapsedMs: 1200,
        reviewedAt: now - 60_000,
        stateBefore: 'new',
        stateAfter: 'learning',
      },
    ]

    // dailyNewLimit = 3: 1 logged new + 1 paused new = 2 seen -> 1 new slot left
    // dailyReviewLimit = 4: 1 logged + 2 paused unlogged = 3 done -> 1 review slot left
    const queue = buildStudyQueue({
      allRems: rems,
      allCards: cards,
      dailyNewLimit: 3,
      dailyReviewLimit: 4,
      newReviewMix: 'reviews_first',
      todayReviewLogs: todayLogs,
      now,
    })

    expect(queue.map((c) => c.id)).toEqual(['c-due-review'])

    // With higher review limit (5), 1 review + 1 remaining new (out of dailyNewLimit 3) = 2 cards
    const queue2 = buildStudyQueue({
      allRems: rems,
      allCards: cards,
      dailyNewLimit: 3,
      dailyReviewLimit: 5,
      reviewOrder: 'due_oldest',
      newReviewMix: 'reviews_first',
      todayReviewLogs: todayLogs,
      now,
    })

    expect(queue2.map((c) => c.id)).toEqual(['c-due-review', 'c-due-new-1'])
  })

  it('loads, saves, and applies outliner indentation width with backward-compatible defaults', () => {
    const originalStorage = (globalThis as { localStorage?: Storage })
      .localStorage
    const store = new Map<string, string>()
    const mockStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
      clear: () => {
        store.clear()
      },
      key: () => null,
      length: 0,
    } as Storage

    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      configurable: true,
    })

    try {
      // Legacy appearance settings without indentWidth -> defaults to 'standard'
      store.set(
        'opencard-settings-v1',
        JSON.stringify({
          appearance: { theme: 'light', font: 'serif', density: 'compact' },
        }),
      )
      const legacy = loadAppSettings()
      expect(legacy.appearance.indentWidth).toBe('standard')
      expect(legacy.appearance.font).toBe('serif')

      // Invalid stored indentWidth -> falls back safely to 'standard'
      store.set(
        'opencard-settings-v1',
        JSON.stringify({
          appearance: { indentWidth: 'huge' },
        }),
      )
      expect(loadAppSettings().appearance.indentWidth).toBe('standard')

      // Save & reload 'compact' and 'wide'
      saveAppSettings({
        ...DEFAULT_SETTINGS,
        appearance: { ...DEFAULT_SETTINGS.appearance, indentWidth: 'compact' },
      })
      expect(loadAppSettings().appearance.indentWidth).toBe('compact')

      saveAppSettings({
        ...DEFAULT_SETTINGS,
        appearance: { ...DEFAULT_SETTINGS.appearance, indentWidth: 'wide' },
      })
      expect(loadAppSettings().appearance.indentWidth).toBe('wide')

      // Applying CSS custom properties writes expected tokens
      const props = new Map<string, string>()
      const fakeRoot = {
        style: {
          setProperty: (name: string, val: string) => {
            props.set(name, val)
          },
        },
      } as unknown as HTMLElement

      applyOutlinerIndentCssVars('compact', fakeRoot)
      expect(props.get('--rem-indent-ml')).toBe(
        OUTLINER_INDENT_VARS.compact.remMl,
      )
      expect(props.get('--rem-indent-pl')).toBe(
        OUTLINER_INDENT_VARS.compact.remPl,
      )
      expect(props.get('--rem-portal-indent-pl')).toBe(
        OUTLINER_INDENT_VARS.compact.portalPl,
      )

      applyOutlinerIndentCssVars('wide', fakeRoot)
      expect(props.get('--rem-indent-pl')).toBe(OUTLINER_INDENT_VARS.wide.remPl)
      expect(props.get('--rem-portal-indent-pl')).toBe(
        OUTLINER_INDENT_VARS.wide.portalPl,
      )
    } finally {
      if (originalStorage === undefined) {
        delete (globalThis as { localStorage?: Storage }).localStorage
      } else {
        Object.defineProperty(globalThis, 'localStorage', {
          value: originalStorage,
          configurable: true,
        })
      }
    }
  })

  it('loads, validates, and persists bulletDots appearance mode with backward-compatible defaults', () => {
    const originalStorage = (globalThis as { localStorage?: Storage })
      .localStorage
    const store = new Map<string, string>()
    const mockStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
      clear: () => {
        store.clear()
      },
      key: () => null,
      length: 0,
    } as Storage

    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      configurable: true,
    })

    try {
      expect(DEFAULT_SETTINGS.appearance.bulletDots).toBe('nested')

      // Legacy settings omitting bulletDots -> falls back to 'nested'
      store.set(
        'opencard-settings-v1',
        JSON.stringify({
          appearance: { theme: 'dark', font: 'sans', density: 'comfortable' },
        }),
      )
      expect(loadAppSettings().appearance.bulletDots).toBe('nested')

      // Invalid bulletDots value -> falls back to 'nested'
      store.set(
        'opencard-settings-v1',
        JSON.stringify({
          appearance: { bulletDots: 'sometimes' },
        }),
      )
      expect(loadAppSettings().appearance.bulletDots).toBe('nested')

      // Save & reload each valid mode
      for (const mode of ['off', 'nested', 'always'] as const) {
        saveAppSettings({
          ...DEFAULT_SETTINGS,
          appearance: { ...DEFAULT_SETTINGS.appearance, bulletDots: mode },
        })
        expect(loadAppSettings().appearance.bulletDots).toBe(mode)
      }
    } finally {
      if (originalStorage === undefined) {
        delete (globalThis as { localStorage?: Storage }).localStorage
      } else {
        Object.defineProperty(globalThis, 'localStorage', {
          value: originalStorage,
          configurable: true,
        })
      }
    }
  })

  it('defaults reviewOrder to random and normalizes persisted vs invalid/session values in loadAppSettings', () => {
    expect(DEFAULT_SETTINGS.scheduler.reviewOrder).toBe('random')

    const originalStorage = (globalThis as { localStorage?: Storage })
      .localStorage
    const store = new Map<string, string>()
    const mockStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
      clear: () => {
        store.clear()
      },
      key: () => null,
      length: 0,
    } as Storage

    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      configurable: true,
    })

    try {
      // Legacy v1 settings with old default 'due_oldest' migrate once to 'random'
      store.set(
        'opencard-settings-v1',
        JSON.stringify({ scheduler: { reviewOrder: 'due_oldest' } }),
      )
      expect(loadAppSettings().scheduler.reviewOrder).toBe('random')
      const persistedAfterMigration = JSON.parse(
        store.get('opencard-settings-v1')!,
      ) as { _version?: number; scheduler?: { reviewOrder?: string } }
      expect(persistedAfterMigration._version).toBe(2)
      expect(persistedAfterMigration.scheduler?.reviewOrder).toBe('random')

      // Legacy v1 settings with explicit 'shortest_interval' stay unchanged
      store.set(
        'opencard-settings-v1',
        JSON.stringify({ scheduler: { reviewOrder: 'shortest_interval' } }),
      )
      expect(loadAppSettings().scheduler.reviewOrder).toBe('shortest_interval')

      // Explicit v2 user choices (including 'due_oldest') are preserved
      for (const mode of [
        'random',
        'due_oldest',
        'shortest_interval',
      ] as const) {
        saveAppSettings({
          ...DEFAULT_SETTINGS,
          scheduler: { ...DEFAULT_SETTINGS.scheduler, reviewOrder: mode },
        })
        expect(loadAppSettings().scheduler.reviewOrder).toBe(mode)
      }

      store.set(
        'opencard-settings-v1',
        JSON.stringify({ scheduler: { reviewOrder: 'document_order' } }),
      )
      expect(loadAppSettings().scheduler.reviewOrder).toBe('random')

      store.set(
        'opencard-settings-v1',
        JSON.stringify({ scheduler: { reviewOrder: 'unknown_order' } }),
      )
      expect(loadAppSettings().scheduler.reviewOrder).toBe('random')

      store.set('opencard-settings-v1', JSON.stringify({ scheduler: {} }))
      expect(loadAppSettings().scheduler.reviewOrder).toBe('random')
    } finally {
      if (originalStorage === undefined) {
        delete (globalThis as { localStorage?: Storage }).localStorage
      } else {
        Object.defineProperty(globalThis, 'localStorage', {
          value: originalStorage,
          configurable: true,
        })
      }
    }
  })

  it('defaults insertToolbarMode to focused, validates legacy/invalid values, and persists all modes', () => {
    const originalStorage = (globalThis as { localStorage?: Storage })
      .localStorage
    const store = new Map<string, string>()
    const mockStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
      clear: () => {
        store.clear()
      },
      key: () => null,
      length: 0,
    } as Storage

    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      configurable: true,
    })

    try {
      expect(DEFAULT_SETTINGS.appearance.insertToolbarMode).toBe('focused')

      store.set(
        'opencard-settings-v1',
        JSON.stringify({
          appearance: { theme: 'dark', font: 'sans', density: 'comfortable' },
        }),
      )
      expect(loadAppSettings().appearance.insertToolbarMode).toBe('focused')

      store.set(
        'opencard-settings-v1',
        JSON.stringify({
          appearance: { insertToolbarMode: 'hover_only' },
        }),
      )
      expect(loadAppSettings().appearance.insertToolbarMode).toBe('focused')

      for (const mode of ['focused', 'always', 'off'] as const) {
        saveAppSettings({
          ...DEFAULT_SETTINGS,
          appearance: {
            ...DEFAULT_SETTINGS.appearance,
            insertToolbarMode: mode,
          },
        })
        expect(loadAppSettings().appearance.insertToolbarMode).toBe(mode)
      }
    } finally {
      if (originalStorage === undefined) {
        delete (globalThis as { localStorage?: Storage }).localStorage
      } else {
        Object.defineProperty(globalThis, 'localStorage', {
          value: originalStorage,
          configurable: true,
        })
      }
    }
  })

  it('migrates legacy appearance.font and normalizes new theme/typography settings safely', () => {
    const originalStorage = (globalThis as { localStorage?: Storage })
      .localStorage
    const store = new Map<string, string>()
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, val: string) => {
          store.set(key, val)
        },
        removeItem: (key: string) => {
          store.delete(key)
        },
        clear: () => {
          store.clear()
        },
        key: () => null,
        length: 0,
      } as Storage,
      configurable: true,
    })

    try {
      store.set(
        'opencard-settings-v1',
        JSON.stringify({
          appearance: {
            theme: 'light',
            font: 'serif',
            density: 'large',
          },
        }),
      )
      const migrated = loadAppSettings()
      expect(migrated.appearance.editorFont).toBe('classic-serif')
      expect(migrated.appearance.lightThemeId).toBe('default-light')
      expect(migrated.appearance.darkThemeId).toBe('default-dark')
      expect(migrated.appearance.allowOnlineFonts).toBe(false)
      expect(migrated.appearance.editorMaxWidthPx).toBe(768)
      expect(migrated.appearance.snippetsSafeMode).toBe(false)

      // Out-of-bounds typography values are clamped safely
      store.set(
        'opencard-settings-v1',
        JSON.stringify({
          appearance: {
            baseFontSizePx: 99,
            lineHeight: 5,
            editorMaxWidthPx: 200,
          },
        }),
      )
      const clamped = loadAppSettings()
      expect(clamped.appearance.baseFontSizePx).toBe(22)
      expect(clamped.appearance.lineHeight).toBe(2.2)
      expect(clamped.appearance.editorMaxWidthPx).toBe(520)

      // Normalizes valid vs invalid themeOptionsById entries
      store.set(
        'opencard-settings-v1',
        JSON.stringify({
          appearance: {
            themeOptionsById: {
              'catppuccin-mocha': {
                accentColor: '#89b4fa',
                radius: '0.75rem',
                sidebarStyle: 'tinted',
              },
              broken: {
                accentColor: 'javascript:bad',
                radius: '99px; color: red',
                sidebarStyle: 'glass',
              },
            },
          },
        }),
      )
      const withOpts = loadAppSettings()
      expect(withOpts.appearance.themeOptionsById['catppuccin-mocha']).toEqual({
        accentColor: '#89b4fa',
        radius: '0.75rem',
        sidebarStyle: 'tinted',
      })
      expect(withOpts.appearance.themeOptionsById.broken).toBeUndefined()
    } finally {
      if (originalStorage === undefined) {
        delete (globalThis as { localStorage?: Storage }).localStorage
      } else {
        Object.defineProperty(globalThis, 'localStorage', {
          value: originalStorage,
          configurable: true,
        })
      }
    }
  })
})
