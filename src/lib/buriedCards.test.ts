import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  BURIED_CARDS_STORAGE_KEY,
  loadBuriedCardIds,
  saveBuriedCardIds,
} from '@/lib/buriedCards'

describe('buriedCards storage', () => {
  const originalStorage = (globalThis as { localStorage?: Storage })
    .localStorage
  const store = new Map<string, string>()

  beforeEach(() => {
    store.clear()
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
  })

  afterEach(() => {
    if (originalStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalStorage,
        configurable: true,
      })
    }
  })

  it('persists and loads buried card IDs for the matching logical day', () => {
    const dayStart = 1_700_000_000_000
    expect(loadBuriedCardIds(dayStart).size).toBe(0)

    saveBuriedCardIds(dayStart, new Set(['c1', 'c2']))
    expect([...loadBuriedCardIds(dayStart)]).toEqual(['c1', 'c2'])
  })

  it('expires buried cards on a new logical day', () => {
    const day1 = 1_700_000_000_000
    const day2 = day1 + 86_400_000

    saveBuriedCardIds(day1, new Set(['c1', 'c2']))
    expect(loadBuriedCardIds(day2).size).toBe(0)
  })

  it('removes storage entry when saving an empty set', () => {
    const dayStart = 1_700_000_000_000
    saveBuriedCardIds(dayStart, new Set(['c1']))
    expect(store.has(BURIED_CARDS_STORAGE_KEY)).toBe(true)

    saveBuriedCardIds(dayStart, new Set())
    expect(store.has(BURIED_CARDS_STORAGE_KEY)).toBe(false)
    expect(loadBuriedCardIds(dayStart).size).toBe(0)
  })

  it('returns an empty set when stored JSON is corrupt or malformed', () => {
    const dayStart = 1_700_000_000_000
    store.set(BURIED_CARDS_STORAGE_KEY, '{not-valid-json')
    expect(loadBuriedCardIds(dayStart).size).toBe(0)

    store.set(
      BURIED_CARDS_STORAGE_KEY,
      JSON.stringify({ dayStartMs: dayStart, cardIds: ['', 123, 'valid-id'] }),
    )
    expect([...loadBuriedCardIds(dayStart)]).toEqual(['valid-id'])
  })
})
