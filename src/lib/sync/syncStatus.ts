import type { SyncProviderId } from '@/lib/sync/registry'
import type { SyncStatusKind } from '@/lib/sync/types'

export const GITHUB_AUTO_SYNC_DEBOUNCE_MS = 20_000
export const LOCAL_FILE_AUTO_SYNC_DEBOUNCE_MS = 5_000
export const AUTO_SYNC_DEBOUNCE_MS = GITHUB_AUTO_SYNC_DEBOUNCE_MS

export function getAutoSyncDebounceMs(providerId: SyncProviderId | null): number {
  return providerId === 'local-file'
    ? LOCAL_FILE_AUTO_SYNC_DEBOUNCE_MS
    : GITHUB_AUTO_SYNC_DEBOUNCE_MS
}

export interface SyncStatusInput {
  providerId: SyncProviderId | null
  isConfigured: boolean
  isOnline: boolean
  syncing: boolean
  syncError: string | null
  lastSyncedAt: number | null
  lastSyncedHash: string | null
  currentHash: string | null
}

export interface DerivedSyncStatus {
  kind: SyncStatusKind
  hasPendingChanges: boolean
  requiresNetwork: boolean
}

export function deriveSyncStatus(input: SyncStatusInput): DerivedSyncStatus {
  const requiresNetwork = input.providerId === 'github'
  const hasPendingChanges = Boolean(
    input.providerId &&
      input.isConfigured &&
      input.currentHash !== null &&
      (input.lastSyncedHash === null || input.currentHash !== input.lastSyncedHash),
  )

  if (!input.providerId) {
    return { kind: 'local', hasPendingChanges: false, requiresNetwork: false }
  }

  if (!input.isConfigured) {
    return { kind: 'unlinked', hasPendingChanges: false, requiresNetwork }
  }

  if (input.syncing) {
    return { kind: 'syncing', hasPendingChanges, requiresNetwork }
  }

  if (input.syncError) {
    return { kind: 'error', hasPendingChanges, requiresNetwork }
  }

  if (requiresNetwork && !input.isOnline) {
    return { kind: 'offline', hasPendingChanges, requiresNetwork }
  }

  if (hasPendingChanges || input.lastSyncedAt === null) {
    return { kind: 'pending', hasPendingChanges: true, requiresNetwork }
  }

  return { kind: 'synced', hasPendingChanges: false, requiresNetwork }
}

export interface AutoSyncScheduleInput {
  workspaceReady: boolean
  dataLoaded: boolean
  providerId: SyncProviderId | null
  isConfigured: boolean
  isOnline: boolean
  syncing: boolean
  syncError: string | null
  hasPendingChanges: boolean
  currentHash: string | null
  failedHash: string | null
}

export function shouldScheduleAutoSync(input: AutoSyncScheduleInput): boolean {
  if (!input.workspaceReady || !input.dataLoaded) return false
  if (!input.providerId || !input.isConfigured) return false
  if (input.providerId === 'github' && !input.isOnline) return false
  if (input.syncing || !input.hasPendingChanges) return false
  if (
    input.syncError !== null &&
    input.currentHash !== null &&
    input.failedHash === input.currentHash
  ) {
    return false
  }
  return true
}
