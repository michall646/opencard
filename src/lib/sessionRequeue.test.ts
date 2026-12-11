import { describe, expect, it } from 'vitest'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import {
  collectWaitingLearningEntries,
  countDueRequeueCards,
  findNextDueRequeueCard,
  findNextUnlockedWaitingCard,
  formatWaitingCountdown,
  shouldTrackInSession,
  upsertSessionRequeue,
  type RequeueEntry,
} from '@/lib/sessionRequeue'
import type { Card } from '@/types/domain'

function makeCard(id: string, overrides: Partial<Card> = {}): Card {
  const now = 1_700_000_000_000
  return {
    id,
    remId: `rem-${id}`,
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: `Q-${id}`,
    answer: `A-${id}`,
    ...createInitialCardSchedule(now),
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
    ...overrides,
  }
}

describe('sessionRequeue', () => {
  const now = 1_700_000_000_000
  const sameDayEndMs = now + 12 * 3_600_000

  it('tracks same-day learning and relearning cards, excluding review/suspended/cram/next-day cards', () => {
    expect(
      shouldTrackInSession({
        updatedCard: makeCard('c1', {
          fsrsState: 'learning',
          dueAt: now + 10 * 60_000,
        }),
        cramMode: false,
        sameDayEndMs,
      }),
    ).toBe(true)

    expect(
      shouldTrackInSession({
        updatedCard: makeCard('c2', {
          fsrsState: 'relearning',
          dueAt: now + 20 * 60_000,
        }),
        cramMode: false,
        sameDayEndMs,
      }),
    ).toBe(true)

    // Multi-day step (e.g. 1d learning step) is not same-day
    expect(
      shouldTrackInSession({
        updatedCard: makeCard('c3', {
          fsrsState: 'learning',
          dueAt: sameDayEndMs + 60_000,
        }),
        cramMode: false,
        sameDayEndMs,
      }),
    ).toBe(false)

    // Review state is never tracked in intra-day requeue
    expect(
      shouldTrackInSession({
        updatedCard: makeCard('c4', {
          fsrsState: 'review',
          dueAt: now + 5 * 60_000,
        }),
        cramMode: false,
        sameDayEndMs,
      }),
    ).toBe(false)

    expect(
      shouldTrackInSession({
        updatedCard: makeCard('c5', {
          fsrsState: 'learning',
          suspended: true,
          dueAt: now + 60_000,
        }),
        cramMode: false,
        sameDayEndMs,
      }),
    ).toBe(false)

    expect(
      shouldTrackInSession({
        updatedCard: makeCard('c6', {
          fsrsState: 'learning',
          dueAt: now + 60_000,
        }),
        cramMode: true,
        sameDayEndMs,
      }),
    ).toBe(false)
  })

  it('upserts entries sorted by dueAt ascending and removes on null', () => {
    let entries: RequeueEntry[] = []
    entries = upsertSessionRequeue(entries, 'c-10m', now + 10 * 60_000)
    entries = upsertSessionRequeue(entries, 'c-1m', now + 60_000)
    entries = upsertSessionRequeue(entries, 'c-5m', now + 5 * 60_000)

    expect(entries.map((e) => e.cardId)).toEqual(['c-1m', 'c-5m', 'c-10m'])

    entries = upsertSessionRequeue(entries, 'c-1m', now + 15 * 60_000)
    expect(entries.map((e) => e.cardId)).toEqual(['c-5m', 'c-10m', 'c-1m'])

    entries = upsertSessionRequeue(entries, 'c-5m', null)
    expect(entries.map((e) => e.cardId)).toEqual(['c-10m', 'c-1m'])
  })

  it('findNextDueRequeueCard & countDueRequeueCards respect dueAt and guard against stale card.dueAt', () => {
    const c1 = makeCard('c1', { fsrsState: 'learning', dueAt: now + 10 * 60_000 })
    // Simulate stale IndexedDB snapshot where card.dueAt is still <= now, while entry.dueAt is +10m
    const cStale = makeCard('cStale', { fsrsState: 'new', dueAt: now - 5_000 })
    const cDueEarlier = makeCard('cDueEarlier', {
      fsrsState: 'learning',
      dueAt: now - 20_000,
    })
    const cDueLater = makeCard('cDueLater', {
      fsrsState: 'relearning',
      dueAt: now - 5_000,
    })

    const cardById = new Map([
      [c1.id, c1],
      [cStale.id, cStale],
      [cDueEarlier.id, cDueEarlier],
      [cDueLater.id, cDueLater],
    ])
    const disabledRemIds = new Set<string>()

    const waitingEntries: RequeueEntry[] = [
      { cardId: c1.id, dueAt: now + 10 * 60_000 },
      { cardId: cStale.id, dueAt: now + 10 * 60_000 },
    ]
    expect(
      findNextDueRequeueCard({
        entries: waitingEntries,
        cardById,
        disabledRemIds,
        now,
      }),
    ).toBeNull()
    expect(
      countDueRequeueCards({
        entries: waitingEntries,
        cardById,
        disabledRemIds,
        now,
      }),
    ).toBe(0)

    const dueEntries: RequeueEntry[] = [
      { cardId: cDueLater.id, dueAt: now - 5_000 },
      { cardId: cDueEarlier.id, dueAt: now - 20_000 },
    ]
    expect(
      findNextDueRequeueCard({
        entries: dueEntries,
        cardById,
        disabledRemIds,
        now,
      })?.id,
    ).toBe(cDueEarlier.id)
    expect(
      countDueRequeueCards({
        entries: dueEntries,
        cardById,
        disabledRemIds,
        now,
      }),
    ).toBe(2)
  })

  it('collectWaitingLearningEntries merges sessionRequeue and scopeCards, excludes buried/disabled/next-day, and sorts ascending', () => {
    const cStaleWaiting = makeCard('c-stale', {
      fsrsState: 'new',
      dueAt: now - 1_000,
    })
    const cFromScope = makeCard('c-scope', {
      fsrsState: 'learning',
      dueAt: now + 4 * 60_000,
    })
    const cBuried = makeCard('c-buried', {
      fsrsState: 'learning',
      dueAt: now + 2 * 60_000,
    })
    const cNextDay = makeCard('c-next-day', {
      fsrsState: 'learning',
      dueAt: sameDayEndMs + 60_000,
    })
    const cReview = makeCard('c-review', {
      fsrsState: 'review',
      dueAt: now + 3 * 60_000,
    })

    const scopeCards = [cStaleWaiting, cFromScope, cBuried, cNextDay, cReview]
    const cardById = new Map(scopeCards.map((c) => [c.id, c]))

    const waiting = collectWaitingLearningEntries({
      sessionRequeue: [{ cardId: cStaleWaiting.id, dueAt: now + 10 * 60_000 }],
      scopeCards,
      buriedIds: new Set([cBuried.id]),
      disabledRemIds: new Set(),
      cardById,
      now,
      sameDayEndMs,
    })

    expect(waiting).toEqual([
      { cardId: cFromScope.id, dueAt: now + 4 * 60_000 },
      { cardId: cStaleWaiting.id, dueAt: now + 10 * 60_000 },
    ])

    expect(
      findNextUnlockedWaitingCard({
        entries: waiting,
        unlockedIds: new Set([cStaleWaiting.id]),
        cardById,
        disabledRemIds: new Set(),
      })?.id,
    ).toBe(cStaleWaiting.id)
  })

  it('formats waiting countdowns cleanly', () => {
    expect(formatWaitingCountdown(30_000)).toBe('<1m')
    expect(formatWaitingCountdown(60_000)).toBe('<1m')
    expect(formatWaitingCountdown(9 * 60_000 + 10_000)).toBe('10m')
    expect(formatWaitingCountdown(60 * 60_000)).toBe('1h')
    expect(formatWaitingCountdown(75 * 60_000)).toBe('1h 15m')
  })
})
