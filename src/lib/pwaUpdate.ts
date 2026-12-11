import { useSyncExternalStore } from 'react'
import { registerSW, type RegisterSWOptions } from 'virtual:pwa-register'
import { flushAllPendingLocalWrites } from '@/lib/unsavedChangesRegistry'

export interface PwaUpdateSnapshot {
  needRefresh: boolean
  offlineReady: boolean
  updating: boolean
}

const DEFAULT_CHECK_INTERVAL_MS = 60 * 60 * 1000
const DEFAULT_VISIBILITY_MIN_INTERVAL_MS = 5 * 60 * 1000

let snapshot: PwaUpdateSnapshot = {
  needRefresh: false,
  offlineReady: false,
  updating: false,
}

const listeners = new Set<() => void>()
let initialized = false
let cleanupFn: (() => void) | null = null
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null
let lastCheckAt = 0

function updateSnapshot(patch: Partial<PwaUpdateSnapshot>): void {
  const nextNeedRefresh = patch.needRefresh ?? snapshot.needRefresh
  const nextOfflineReady = patch.offlineReady ?? snapshot.offlineReady
  const nextUpdating = patch.updating ?? snapshot.updating
  if (
    nextNeedRefresh === snapshot.needRefresh &&
    nextOfflineReady === snapshot.offlineReady &&
    nextUpdating === snapshot.updating
  ) {
    return
  }
  snapshot = {
    needRefresh: nextNeedRefresh,
    offlineReady: nextOfflineReady,
    updating: nextUpdating,
  }
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): PwaUpdateSnapshot {
  return snapshot
}

export interface InitPwaUpdatesOptions {
  registerSWImpl?: (
    options?: RegisterSWOptions,
  ) => (reloadPage?: boolean) => Promise<void>
  checkIntervalMs?: number
  visibilityMinIntervalMs?: number
}

export function initPwaUpdates(
  options: InitPwaUpdatesOptions = {},
): () => void {
  if (initialized && cleanupFn) {
    return cleanupFn
  }

  if (
    !options.registerSWImpl &&
    (typeof window === 'undefined' ||
      typeof navigator === 'undefined' ||
      !('serviceWorker' in navigator))
  ) {
    return () => {}
  }

  const registerImpl = options.registerSWImpl ?? registerSW
  const checkIntervalMs = options.checkIntervalMs ?? DEFAULT_CHECK_INTERVAL_MS
  const visibilityMinIntervalMs =
    options.visibilityMinIntervalMs ?? DEFAULT_VISIBILITY_MIN_INTERVAL_MS

  let disposed = false
  let intervalId: number | null = null
  let onVisibilityChange: (() => void) | null = null

  initialized = true

  updateSWFn = registerImpl({
    immediate: true,
    onNeedRefresh() {
      if (disposed) return
      updateSnapshot({ needRefresh: true, updating: false })
    },
    onOfflineReady() {
      if (disposed) return
      updateSnapshot({ offlineReady: true })
    },
    onRegisteredSW(_swUrl, registration) {
      if (disposed || !registration) return
      lastCheckAt = Date.now()

      const checkForUpdate = () => {
        if (disposed) return
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          return
        }
        lastCheckAt = Date.now()
        void Promise.resolve(registration.update()).catch(() => {})
      }

      if (typeof window !== 'undefined' && checkIntervalMs > 0) {
        intervalId = window.setInterval(checkForUpdate, checkIntervalMs)
      }

      if (typeof document !== 'undefined') {
        onVisibilityChange = () => {
          if (document.visibilityState !== 'visible') return
          if (Date.now() - lastCheckAt < visibilityMinIntervalMs) return
          checkForUpdate()
        }
        document.addEventListener('visibilitychange', onVisibilityChange)
      }
    },
    onRegisterError(error) {
      console.error('PWA service worker registration failed:', error)
    },
  })

  cleanupFn = () => {
    disposed = true
    if (intervalId !== null && typeof window !== 'undefined') {
      window.clearInterval(intervalId)
      intervalId = null
    }
    if (onVisibilityChange && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      onVisibilityChange = null
    }
  }

  return cleanupFn
}

export async function applyPwaUpdate(): Promise<void> {
  if (!updateSWFn || snapshot.updating) return
  updateSnapshot({ updating: true })
  try {
    flushAllPendingLocalWrites()
    await updateSWFn(true)
  } catch (err) {
    console.error('Failed to apply PWA update:', err)
    updateSnapshot({ updating: false })
  }
}

export function dismissPwaUpdate(): void {
  updateSnapshot({ needRefresh: false, updating: false })
}

export function usePwaUpdate() {
  const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  return {
    ...current,
    applyUpdate: applyPwaUpdate,
    dismissUpdate: dismissPwaUpdate,
  }
}

export function resetPwaUpdateStateForTests(): void {
  cleanupFn?.()
  cleanupFn = null
  initialized = false
  updateSWFn = null
  lastCheckAt = 0
  snapshot = {
    needRefresh: false,
    offlineReady: false,
    updating: false,
  }
  listeners.clear()
}
