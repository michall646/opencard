import { describe, expect, it } from 'vitest'
import {
  deriveSyncStatus,
  getAutoSyncDebounceMs,
  GITHUB_AUTO_SYNC_DEBOUNCE_MS,
  LOCAL_FILE_AUTO_SYNC_DEBOUNCE_MS,
  shouldScheduleAutoSync,
  type SyncStatusInput,
} from '@/lib/sync/syncStatus'

function baseInput(overrides: Partial<SyncStatusInput> = {}): SyncStatusInput {
  return {
    providerId: 'github',
    isConfigured: true,
    isOnline: true,
    syncing: false,
    syncError: null,
    lastSyncedAt: 1_700_000_000_000,
    lastSyncedHash: 'abcd1234abcd1234',
    currentHash: 'abcd1234abcd1234',
    ...overrides,
  }
}

describe('deriveSyncStatus', () => {
  it('returns local when no sync provider is selected', () => {
    const res = deriveSyncStatus(baseInput({ providerId: null, isConfigured: false }))
    expect(res).toEqual({
      kind: 'local',
      hasPendingChanges: false,
      requiresNetwork: false,
    })
  })

  it('returns unlinked when provider is selected but missing configuration/handle', () => {
    const res = deriveSyncStatus(
      baseInput({ providerId: 'local-file', isConfigured: false }),
    )
    expect(res.kind).toBe('unlinked')
    expect(res.hasPendingChanges).toBe(false)
  })

  it('prioritizes syncing and error over pending/offline', () => {
    expect(
      deriveSyncStatus(
        baseInput({
          syncing: true,
          currentHash: 'different0000000',
        }),
      ),
    ).toMatchObject({ kind: 'syncing', hasPendingChanges: true })

    expect(
      deriveSyncStatus(
        baseInput({
          syncError: 'HTTP 401',
          currentHash: 'different0000000',
        }),
      ),
    ).toMatchObject({ kind: 'error', hasPendingChanges: true })
  })

  it('treats offline as blocking only for network providers', () => {
    expect(
      deriveSyncStatus(
        baseInput({
          providerId: 'github',
          isOnline: false,
          currentHash: 'different0000000',
        }),
      ),
    ).toEqual({
      kind: 'offline',
      hasPendingChanges: true,
      requiresNetwork: true,
    })

    expect(
      deriveSyncStatus(
        baseInput({
          providerId: 'local-file',
          isOnline: false,
          currentHash: 'different0000000',
        }),
      ),
    ).toEqual({
      kind: 'pending',
      hasPendingChanges: true,
      requiresNetwork: false,
    })
  })

  it('reports pending when local hash differs or lastSyncedAt is null, else synced', () => {
    expect(
      deriveSyncStatus(baseInput({ currentHash: 'changed000000000' })),
    ).toMatchObject({ kind: 'pending', hasPendingChanges: true })

    expect(
      deriveSyncStatus(baseInput({ lastSyncedAt: null, lastSyncedHash: null })),
    ).toMatchObject({ kind: 'pending', hasPendingChanges: true })

    expect(deriveSyncStatus(baseInput())).toEqual({
      kind: 'synced',
      hasPendingChanges: false,
      requiresNetwork: true,
    })
  })
})

describe('shouldScheduleAutoSync', () => {
  const baseSchedule = {
    workspaceReady: true,
    dataLoaded: true,
    providerId: 'github' as const,
    isConfigured: true,
    isOnline: true,
    syncing: false,
    syncError: null,
    hasPendingChanges: true,
    currentHash: '1111222233334444',
    failedHash: null,
  }

  it('schedules only when ready, configured, reachable, dirty, and not idle/errored', () => {
    expect(shouldScheduleAutoSync(baseSchedule)).toBe(true)
    expect(shouldScheduleAutoSync({ ...baseSchedule, workspaceReady: false })).toBe(false)
    expect(shouldScheduleAutoSync({ ...baseSchedule, dataLoaded: false })).toBe(false)
    expect(shouldScheduleAutoSync({ ...baseSchedule, providerId: null })).toBe(false)
    expect(shouldScheduleAutoSync({ ...baseSchedule, isConfigured: false })).toBe(false)
    expect(shouldScheduleAutoSync({ ...baseSchedule, isOnline: false })).toBe(false)
    expect(
      shouldScheduleAutoSync({
        ...baseSchedule,
        providerId: 'local-file',
        isOnline: false,
      }),
    ).toBe(true)
    expect(shouldScheduleAutoSync({ ...baseSchedule, syncing: true })).toBe(false)
    expect(shouldScheduleAutoSync({ ...baseSchedule, hasPendingChanges: false })).toBe(false)
  })

  it('prevents infinite retry loop on the same failed hash until state changes', () => {
    expect(
      shouldScheduleAutoSync({
        ...baseSchedule,
        syncError: 'Network error',
        failedHash: '1111222233334444',
      }),
    ).toBe(false)

    expect(
      shouldScheduleAutoSync({
        ...baseSchedule,
        syncError: 'Network error',
        failedHash: '0000000000000000',
      }),
    ).toBe(true)
  })

  it('uses a longer debounce for GitHub than for local-file sync', () => {
    expect(getAutoSyncDebounceMs('github')).toBe(GITHUB_AUTO_SYNC_DEBOUNCE_MS)
    expect(getAutoSyncDebounceMs('local-file')).toBe(LOCAL_FILE_AUTO_SYNC_DEBOUNCE_MS)
    expect(GITHUB_AUTO_SYNC_DEBOUNCE_MS).toBeGreaterThan(
      LOCAL_FILE_AUTO_SYNC_DEBOUNCE_MS,
    )
  })
})
