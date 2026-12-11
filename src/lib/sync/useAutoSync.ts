import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  formatQuotaExceededMessage,
  isQuotaExceededError,
  reportStorageError,
  safeLocalStorageGet,
  safeLocalStorageRemove,
  safeLocalStorageSet,
} from '@/lib/storageHealth'
import { clearGitHubDeltaState } from '@/lib/sync/adapters/githubAdapter'
import {
  getActiveSyncProviderId,
  getSyncAdapterById,
  type SyncProviderId,
} from '@/lib/sync/registry'
import { runSyncWithAdapter } from '@/lib/sync/syncEngine'
import { subscribeSyncConfigChange } from '@/lib/sync/syncEvents'
import { hashSnapshotParts, serializeSortedById } from '@/lib/sync/syncMerge'
import {
  deriveSyncStatus,
  getAutoSyncDebounceMs,
  shouldScheduleAutoSync,
} from '@/lib/sync/syncStatus'
import type { SyncResult, SyncStatusKind } from '@/lib/sync/types'
import type { CssSnippetRecord, CustomThemeRecord } from '@/lib/theme/types'
import { setSyncUnloadGuard } from '@/lib/unsavedChangesRegistry'
import type { Card, ExamPlan, PomodoroLog, Rem, ReviewLog } from '@/types/domain'

export const LAST_SYNCED_KEY = 'opencard-last-synced'
export const LAST_SYNCED_HASH_KEY = 'opencard-last-synced-hash'
const FOCUS_PULL_COOLDOWN_MS = 15_000

export function clearStoredSyncMetadata(): void {
  safeLocalStorageRemove(LAST_SYNCED_KEY)
  safeLocalStorageRemove(LAST_SYNCED_HASH_KEY)
}

export interface UseAutoSyncParams {
  workspaceReady: boolean
  dataLoaded: boolean
  rems: Rem[]
  cards: Card[]
  examPlans: ExamPlan[]
  reviewLogs: ReviewLog[]
  pomoLogs: PomodoroLog[]
  customThemes?: CustomThemeRecord[]
  cssSnippets?: CssSnippetRecord[]
  debounceMs?: number
}

export interface UseAutoSyncReturn {
  providerId: SyncProviderId | null
  syncStatus: SyncStatusKind
  hasPendingChanges: boolean
  syncing: boolean
  syncError: string | null
  lastSyncedAt: number | null
  isOnline: boolean
  runSync: (options?: { manual?: boolean }) => Promise<SyncResult | undefined>
  clearSyncError: () => void
}

function readStoredNumber(key: string): number | null {
  const raw = safeLocalStorageGet(key)
  if (!raw) return null
  const num = Number(raw)
  return Number.isFinite(num) ? num : null
}

export function useAutoSync({
  workspaceReady,
  dataLoaded,
  rems,
  cards,
  examPlans,
  reviewLogs,
  pomoLogs,
  customThemes = [],
  cssSnippets = [],
  debounceMs,
}: UseAutoSyncParams): UseAutoSyncReturn {
  const [providerId, setProviderId] = useState<SyncProviderId | null>(
    getActiveSyncProviderId,
  )
  const [configVersion, setConfigVersion] = useState(0)
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  )
  const [syncing, setSyncing] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(() =>
    readStoredNumber(LAST_SYNCED_KEY),
  )
  const [lastSyncedHash, setLastSyncedHash] = useState<string | null>(() =>
    safeLocalStorageGet(LAST_SYNCED_HASH_KEY),
  )
  const [failedHash, setFailedHash] = useState<string | null>(null)

  const prevProviderRef = useRef<SyncProviderId | null>(providerId)
  const inFlightRef = useRef<Promise<SyncResult | undefined> | null>(null)
  const debounceTimerRef = useRef<number | null>(null)
  const startupSyncedRef = useRef(false)
  const lastAttemptAtRef = useRef<number>(0)

  const adapter = useMemo(() => {
    void configVersion
    return getSyncAdapterById(providerId)
  }, [providerId, configVersion])

  const isConfigured = Boolean(adapter?.isConfigured())
  const needsHash = dataLoaded && Boolean(providerId) && isConfigured

  const remsJson = useMemo(
    () => (needsHash ? serializeSortedById(rems) : ''),
    [needsHash, rems],
  )
  const cardsJson = useMemo(
    () => (needsHash ? serializeSortedById(cards) : ''),
    [needsHash, cards],
  )
  const reviewLogsJson = useMemo(
    () => (needsHash ? serializeSortedById(reviewLogs) : ''),
    [needsHash, reviewLogs],
  )
  const examPlansJson = useMemo(
    () => (needsHash ? serializeSortedById(examPlans) : ''),
    [needsHash, examPlans],
  )
  const pomoLogsJson = useMemo(
    () => (needsHash ? serializeSortedById(pomoLogs) : ''),
    [needsHash, pomoLogs],
  )
  const customThemesJson = useMemo(
    () =>
      needsHash && customThemes.length > 0
        ? serializeSortedById(customThemes)
        : null,
    [needsHash, customThemes],
  )
  const cssSnippetsJson = useMemo(
    () =>
      needsHash && cssSnippets.length > 0
        ? serializeSortedById(cssSnippets)
        : null,
    [needsHash, cssSnippets],
  )

  const currentHash = useMemo(() => {
    if (!needsHash) return null
    return hashSnapshotParts({
      remsJson,
      cardsJson,
      reviewLogsJson,
      examPlansJson,
      pomoLogsJson,
      customThemesJson,
      cssSnippetsJson,
    })
  }, [
    needsHash,
    remsJson,
    cardsJson,
    reviewLogsJson,
    examPlansJson,
    pomoLogsJson,
    customThemesJson,
    cssSnippetsJson,
  ])

  const currentHashRef = useRef<string | null>(null)
  useEffect(() => {
    currentHashRef.current = currentHash
  }, [currentHash])

  const clearDebounceTimer = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
  }, [])

  // React immediately when provider or adapter configuration changes
  useEffect(() => {
    return subscribeSyncConfigChange(() => {
      const nextProvider = getActiveSyncProviderId()
      setProviderId(nextProvider)
      setConfigVersion((v) => v + 1)
      setSyncError(null)
      setFailedHash(null)
      setLastSyncedAt(readStoredNumber(LAST_SYNCED_KEY))
      setLastSyncedHash(safeLocalStorageGet(LAST_SYNCED_HASH_KEY))

      if (nextProvider === null) {
        clearDebounceTimer()
      }

      if (nextProvider !== prevProviderRef.current) {
        if (prevProviderRef.current === 'github') {
          clearGitHubDeltaState()
        }
        prevProviderRef.current = nextProvider
        setLastSyncedHash(null)
        safeLocalStorageRemove(LAST_SYNCED_HASH_KEY)
      }
    })
  }, [clearDebounceTimer])

  const runSync = useCallback(
    async (options?: { manual?: boolean }): Promise<SyncResult | undefined> => {
      clearDebounceTimer()

      if (inFlightRef.current) {
        if (!options?.manual) {
          return inFlightRef.current
        }
        await inFlightRef.current.catch(() => undefined)
      }

      const activeId = getActiveSyncProviderId()
      const activeAdapter = getSyncAdapterById(activeId)
      if (!activeAdapter || !activeAdapter.isConfigured()) {
        return undefined
      }

      const task = (async () => {
        lastAttemptAtRef.current = Date.now()
        setSyncing(true)
        setSyncError(null)
        setFailedHash(null)
        try {
          const result = await runSyncWithAdapter(activeAdapter)
          setLastSyncedAt(result.syncedAt)
          setLastSyncedHash(result.syncedHash)
          safeLocalStorageSet(LAST_SYNCED_KEY, String(result.syncedAt))
          safeLocalStorageSet(LAST_SYNCED_HASH_KEY, result.syncedHash)
          return result
        } catch (err) {
          if (isQuotaExceededError(err)) {
            const quotaMsg = formatQuotaExceededMessage('sync')
            setSyncError(quotaMsg)
            reportStorageError(quotaMsg, 'quota')
          } else {
            setSyncError(err instanceof Error ? err.message : 'Sync failed.')
          }
          setFailedHash(currentHashRef.current)
          return undefined
        } finally {
          inFlightRef.current = null
          setSyncing(false)
        }
      })()

      inFlightRef.current = task
      return task
    },
    [clearDebounceTimer],
  )

  const derived = useMemo(
    () =>
      deriveSyncStatus({
        providerId,
        isConfigured,
        isOnline,
        syncing,
        syncError,
        lastSyncedAt,
        lastSyncedHash,
        currentHash,
      }),
    [
      providerId,
      isConfigured,
      isOnline,
      syncing,
      syncError,
      lastSyncedAt,
      lastSyncedHash,
      currentHash,
    ],
  )

  // One-time startup pull/sync when GitHub sync is active and online
  useEffect(() => {
    if (!workspaceReady || !dataLoaded || startupSyncedRef.current) return
    startupSyncedRef.current = true
    if (providerId === 'github' && isConfigured && isOnline) {
      void runSync()
    }
  }, [workspaceReady, dataLoaded, providerId, isConfigured, isOnline, runSync])

  // Debounced autosync after local edits/reviews settle
  const canAutoSync = shouldScheduleAutoSync({
    workspaceReady,
    dataLoaded,
    providerId,
    isConfigured,
    isOnline,
    syncing,
    syncError,
    hasPendingChanges: derived.hasPendingChanges,
    currentHash,
    failedHash,
  })

  const effectiveDebounceMs = debounceMs ?? getAutoSyncDebounceMs(providerId)

  useEffect(() => {
    clearDebounceTimer()
    if (!canAutoSync) return

    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null
      void runSync()
    }, effectiveDebounceMs)

    return clearDebounceTimer
  }, [canAutoSync, currentHash, effectiveDebounceMs, clearDebounceTimer, runSync])

  useEffect(() => {
    setSyncUnloadGuard(syncing || canAutoSync)
    return () => {
      setSyncUnloadGuard(false)
    }
  }, [syncing, canAutoSync])

  // Track online/offline state and flush pending changes on reconnect
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true)
      setFailedHash(null)
      setSyncError(null)
    }
    const handleOffline = () => {
      setIsOnline(false)
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  // Flush queued debounce timer on pagehide / hiding the tab; perform a lightweight
  // 304-cached pull when returning to an idle GitHub-synced tab.
  useEffect(() => {
    const flushPendingDebounce = () => {
      if (debounceTimerRef.current !== null && canAutoSync) {
        clearDebounceTimer()
        void runSync()
      }
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingDebounce()
        return
      }

      if (
        document.visibilityState === 'visible' &&
        workspaceReady &&
        dataLoaded &&
        providerId === 'github' &&
        isConfigured &&
        isOnline &&
        !syncing &&
        Date.now() - lastAttemptAtRef.current >= FOCUS_PULL_COOLDOWN_MS
      ) {
        void runSync()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('pagehide', flushPendingDebounce)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('pagehide', flushPendingDebounce)
    }
  }, [
    canAutoSync,
    clearDebounceTimer,
    dataLoaded,
    isConfigured,
    isOnline,
    providerId,
    runSync,
    syncing,
    workspaceReady,
  ])

  const clearSyncError = useCallback(() => {
    setSyncError(null)
    setFailedHash(null)
  }, [])

  return {
    providerId,
    syncStatus: derived.kind,
    hasPendingChanges: derived.hasPendingChanges,
    syncing,
    syncError,
    lastSyncedAt,
    isOnline,
    runSync,
    clearSyncError,
  }
}
