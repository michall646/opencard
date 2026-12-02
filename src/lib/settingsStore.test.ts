import { describe, expect, it } from 'vitest'
import { LOCALE_OPTIONS, t } from '@/lib/i18n'
import { previewCardRatings } from '@/lib/fsrsEngine'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import { DEFAULT_SETTINGS } from '@/lib/settingsStore'
import type { Card } from '@/types/domain'

describe('settings & i18n', () => {
  it('translates UI keys across all supported locales', () => {
    for (const loc of LOCALE_OPTIONS) {
      expect(t(loc.code, 'nav.settings').length).toBeGreaterThan(0)
      expect(t(loc.code, 'review.forgot').length).toBeGreaterThan(0)
    }
    expect(t('pl', 'nav.flashcards')).toBe('Fiszki')
  })

  it('applies scheduler target retention preferences to FSRS previews', () => {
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
  })
})
