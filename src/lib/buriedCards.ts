import { useCallback, useEffect, useState } from 'react'
import { getLogicalDayStartMs } from '@/db/cardRepository'

export const BURIED_CARDS_STORAGE_KEY = 'opencard-buried-cards-v1'
export const BURIED_CARDS_CHANGED_EVENT = 'opencard-buried-cards-changed'

interface StoredBuriedCards {
  dayStartMs: number
  cardIds: string[]
}

function getStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage ?? null
    }
    return null
  } catch {
    return null
  }
}

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false
  for (const item of a) {
    if (!b.has(item)) return false
  }
  return true
}

export function loadBuriedCardIds(dayStartMs: number): Set<string> {
  const storage = getStorage()
  if (!storage) return new Set()
  try {
    const raw = storage.getItem(BURIED_CARDS_STORAGE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as Partial<StoredBuriedCards> | null
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.dayStartMs !== dayStartMs ||
      !Array.isArray(parsed.cardIds)
    ) {
      return new Set()
    }
    return new Set(
      parsed.cardIds.filter(
        (id): id is string => typeof id === 'string' && id.length > 0,
      ),
    )
  } catch {
    return new Set()
  }
}

export function saveBuriedCardIds(
  dayStartMs: number,
  ids: Set<string>,
): void {
  const storage = getStorage()
  try {
    if (storage) {
      if (ids.size === 0) {
        storage.removeItem(BURIED_CARDS_STORAGE_KEY)
      } else {
        const payload: StoredBuriedCards = {
          dayStartMs,
          cardIds: [...ids],
        }
        storage.setItem(BURIED_CARDS_STORAGE_KEY, JSON.stringify(payload))
      }
    }
  } catch {
    // Ignore storage quota or access errors
  }

  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(BURIED_CARDS_CHANGED_EVENT))
  }
}

export function useBuriedCardIds(dayStartHour: number) {
  const [buriedIds, setBuriedIds] = useState<Set<string>>(() =>
    loadBuriedCardIds(getLogicalDayStartMs(Date.now(), dayStartHour)),
  )

  const syncFromStorage = useCallback(() => {
    const dayStartMs = getLogicalDayStartMs(Date.now(), dayStartHour)
    const next = loadBuriedCardIds(dayStartMs)
    setBuriedIds((prev) => (setsEqual(prev, next) ? prev : next))
  }, [dayStartHour])

  useEffect(() => {
    if (typeof window === 'undefined') return

    const timerId = window.setTimeout(syncFromStorage, 0)
    const onChanged = () => syncFromStorage()
    const onStorage = (e: StorageEvent) => {
      if (e.key === BURIED_CARDS_STORAGE_KEY || e.key === null) {
        syncFromStorage()
      }
    }
    const onVisibility = () => {
      if (
        typeof document === 'undefined' ||
        document.visibilityState === 'visible'
      ) {
        syncFromStorage()
      }
    }

    window.addEventListener(BURIED_CARDS_CHANGED_EVENT, onChanged)
    window.addEventListener('storage', onStorage)
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility)
    }

    return () => {
      window.clearTimeout(timerId)
      window.removeEventListener(BURIED_CARDS_CHANGED_EVENT, onChanged)
      window.removeEventListener('storage', onStorage)
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility)
      }
    }
  }, [syncFromStorage])

  const buryCard = useCallback(
    (cardId: string) => {
      const dayStartMs = getLogicalDayStartMs(Date.now(), dayStartHour)
      const next = loadBuriedCardIds(dayStartMs)
      next.add(cardId)
      saveBuriedCardIds(dayStartMs, next)
      setBuriedIds(next)
    },
    [dayStartHour],
  )

  const unburyCard = useCallback(
    (cardId: string) => {
      const dayStartMs = getLogicalDayStartMs(Date.now(), dayStartHour)
      const next = loadBuriedCardIds(dayStartMs)
      if (!next.delete(cardId)) return
      saveBuriedCardIds(dayStartMs, next)
      setBuriedIds(next)
    },
    [dayStartHour],
  )

  const unburyCards = useCallback(
    (cardIds: Iterable<string>) => {
      const dayStartMs = getLogicalDayStartMs(Date.now(), dayStartHour)
      const next = loadBuriedCardIds(dayStartMs)
      let changed = false
      for (const id of cardIds) {
        if (next.delete(id)) changed = true
      }
      if (!changed) return
      saveBuriedCardIds(dayStartMs, next)
      setBuriedIds(next)
    },
    [dayStartHour],
  )

  const clearBuried = useCallback(() => {
    const dayStartMs = getLogicalDayStartMs(Date.now(), dayStartHour)
    const empty = new Set<string>()
    saveBuriedCardIds(dayStartMs, empty)
    setBuriedIds(empty)
  }, [dayStartHour])

  return {
    buriedIds,
    buryCard,
    unburyCard,
    unburyCards,
    clearBuried,
  }
}
