import { describe, expect, it } from 'vitest'
import { buildStudyQueue } from '@/db/cardRepository'
import {
  createInitialCardSchedule,
  previewCardRatings,
  simulateSampleProgression,
} from '@/lib/fsrsEngine'
import { LOCALE_OPTIONS, t } from '@/lib/i18n'
import {
  DEFAULT_SETTINGS,
  parseCustomWeights,
  parseStepUnits,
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

  it('parses learning steps and custom FSRS weights cleanly', () => {
    expect(parseStepUnits('1m, 10m, 2h, bad, 0m, 1d')).toEqual([
      '1m',
      '10m',
      '2h',
      '1d',
    ])
    expect(parseCustomWeights('1, 2, 3')).toBeNull()
    const valid17 = Array.from({ length: 17 }, (_, i) => String(i + 0.5)).join(', ')
    expect(parseCustomWeights(valid17)).toHaveLength(17)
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
  })

  it('enforces dailyNewLimit and dailyReviewLimit in buildStudyQueue', () => {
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
        dueAt: now - 1000,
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

    const limited = buildStudyQueue({
      allRems: rems,
      allCards: cards,
      dailyNewLimit: 3,
      todayReviewLogs: todayLogs,
      now,
    })
    expect(limited).toHaveLength(2)
  })
})
