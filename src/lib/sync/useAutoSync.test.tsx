// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SyncStatusBadge } from '@/components/SyncStatusBadge'
import { hashSnapshot } from '@/lib/sync/syncMerge'
import type { SyncAdapter } from '@/lib/sync/types'
import { clearStoredSyncMetadata, useAutoSync } from '@/lib/sync/useAutoSync'
import { resetUnsavedChangesRegistryForTests } from '@/lib/unsavedChangesRegistry'
import type { Rem } from '@/types/domain'

const mocks = vi.hoisted(() => ({
  activeProvider: 'github' as 'github' | 'local-file' | null,
  adapterConfigured: true,
  runSyncWithAdapter: vi.fn(),
}))

vi.mock('@/lib/sync/registry', () => ({
  getActiveSyncProviderId: () => mocks.activeProvider,
  getSyncAdapterById: (id: string | null): SyncAdapter | null =>
    id
      ? {
          id,
          name: id,
          description: '',
          isConfigured: () => mocks.adapterConfigured,
          pull: vi.fn(),
          push: vi.fn(),
        }
      : null,
}))

vi.mock('@/lib/sync/syncEngine', () => ({
  runSyncWithAdapter: (...args: unknown[]) => mocks.runSyncWithAdapter(...args),
}))

import { notifySyncConfigChange } from '@/lib/sync/syncEvents'

function makeRem(id: string, content: string): Rem {
  return {
    id,
    parentId: null,
    orderKey: 'a0',
    type: 'bullet',
    content,
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '000000001-aaaa',
    deletedAt: null,
  }
}

function Harness({
  rems,
  workspaceReady = true,
  dataLoaded = true,
  debounceMs = 2500,
}: {
  rems: Rem[]
  workspaceReady?: boolean
  dataLoaded?: boolean
  debounceMs?: number
}) {
  const sync = useAutoSync({
    workspaceReady,
    dataLoaded,
    rems,
    cards: [],
    examPlans: [],
    reviewLogs: [],
    pomoLogs: [],
    debounceMs,
  })

  return (
    <SyncStatusBadge
      status={sync.syncStatus}
      hasPendingChanges={sync.hasPendingChanges}
      lastSyncedAt={sync.lastSyncedAt}
      syncError={sync.syncError}
      providerId={sync.providerId}
      language="en"
      onClick={() => {
        void sync.runSync({ manual: true })
      }}
    />
  )
}

describe('useAutoSync & SyncStatusBadge', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    mocks.activeProvider = 'github'
    mocks.adapterConfigured = true
    mocks.runSyncWithAdapter.mockReset()
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    })

    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    vi.useRealTimers()
    resetUnsavedChangesRegistryForTests()
    container.remove()
  })

  it('shows accurate badge transitions and debounces rapid edits into one sync', async () => {
    const initialRems = [makeRem('r1', 'Initial')]
    const initialHash = hashSnapshot({
      rems: initialRems,
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
    })

    localStorage.setItem('opencard-last-synced', '1700000000000')
    localStorage.setItem('opencard-last-synced-hash', initialHash)

    mocks.runSyncWithAdapter.mockImplementation(async () => ({
      pulled: false,
      pushed: false,
      mergedCounts: {
        rems: 1,
        cards: 0,
        reviewLogs: 0,
        examPlans: 0,
        pomoLogs: 0,
      },
      syncedAt: 1_700_000_001_000,
      syncedHash: initialHash,
    }))

    const root = createRoot(container)
    await act(async () => {
      root.render(<Harness rems={initialRems} />)
    })

    // Startup sync ran once for GitHub
    expect(mocks.runSyncWithAdapter).toHaveBeenCalledTimes(1)
    expect(
      container.querySelector('[data-sync-status]')?.getAttribute('data-sync-status'),
    ).toBe('synced')

    // Rapid edits should immediately mark badge as pending and reset the debounce timer
    const edit1 = [makeRem('r1', 'Edit 1')]
    await act(async () => {
      root.render(<Harness rems={edit1} />)
    })
    expect(
      container.querySelector('[data-sync-status]')?.getAttribute('data-sync-status'),
    ).toBe('pending')

    await act(async () => {
      vi.advanceTimersByTime(1500)
    })
    expect(mocks.runSyncWithAdapter).toHaveBeenCalledTimes(1)

    const edit2 = [makeRem('r1', 'Edit 2')]
    const edit2Hash = hashSnapshot({
      rems: edit2,
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
    })
    mocks.runSyncWithAdapter.mockResolvedValueOnce({
      pulled: false,
      pushed: true,
      mergedCounts: {
        rems: 1,
        cards: 0,
        reviewLogs: 0,
        examPlans: 0,
        pomoLogs: 0,
      },
      syncedAt: 1_700_000_005_000,
      syncedHash: edit2Hash,
    })

    await act(async () => {
      root.render(<Harness rems={edit2} />)
    })

    // 1500ms after edit2 is still < 2500ms debounce
    await act(async () => {
      vi.advanceTimersByTime(1500)
    })
    expect(mocks.runSyncWithAdapter).toHaveBeenCalledTimes(1)

    // Remaining 1000ms fires the single debounced sync
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(mocks.runSyncWithAdapter).toHaveBeenCalledTimes(2)
    expect(
      container.querySelector('[data-sync-status]')?.getAttribute('data-sync-status'),
    ).toBe('synced')

    await act(async () => {
      root.unmount()
    })
  })

  it('shows offline when network drops and auto-syncs once back online', async () => {
    const initialRems = [makeRem('r1', 'Start')]
    const initialHash = hashSnapshot({
      rems: initialRems,
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
    })
    localStorage.setItem('opencard-last-synced', '1700000000000')
    localStorage.setItem('opencard-last-synced-hash', initialHash)

    mocks.runSyncWithAdapter.mockResolvedValue({
      pulled: false,
      pushed: true,
      mergedCounts: {
        rems: 1,
        cards: 0,
        reviewLogs: 0,
        examPlans: 0,
        pomoLogs: 0,
      },
      syncedAt: 1_700_000_010_000,
      syncedHash: initialHash,
    })

    const root = createRoot(container)
    await act(async () => {
      root.render(<Harness rems={initialRems} />)
    })
    expect(mocks.runSyncWithAdapter).toHaveBeenCalledTimes(1)

    // Go offline and edit
    await act(async () => {
      window.dispatchEvent(new Event('offline'))
    })

    const offlineRems = [makeRem('r1', 'Edited offline')]
    const offlineHash = hashSnapshot({
      rems: offlineRems,
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
    })
    mocks.runSyncWithAdapter.mockResolvedValueOnce({
      pulled: false,
      pushed: true,
      mergedCounts: {
        rems: 1,
        cards: 0,
        reviewLogs: 0,
        examPlans: 0,
        pomoLogs: 0,
      },
      syncedAt: 1_700_000_020_000,
      syncedHash: offlineHash,
    })

    await act(async () => {
      root.render(<Harness rems={offlineRems} />)
    })

    expect(
      container.querySelector('[data-sync-status]')?.getAttribute('data-sync-status'),
    ).toBe('offline')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(mocks.runSyncWithAdapter).toHaveBeenCalledTimes(1)

    // Come back online -> badge shows pending, then debounced sync fires
    await act(async () => {
      window.dispatchEvent(new Event('online'))
    })
    expect(
      container.querySelector('[data-sync-status]')?.getAttribute('data-sync-status'),
    ).toBe('pending')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500)
    })
    expect(mocks.runSyncWithAdapter).toHaveBeenCalledTimes(2)
    expect(
      container.querySelector('[data-sync-status]')?.getAttribute('data-sync-status'),
    ).toBe('synced')

    await act(async () => {
      root.unmount()
    })
  })

  it('shows unlinked when local-file provider lacks an active handle and updates on config change', async () => {
    mocks.activeProvider = 'local-file'
    mocks.adapterConfigured = false

    const root = createRoot(container)
    await act(async () => {
      root.render(<Harness rems={[makeRem('r1', 'Note')]} />)
    })

    expect(mocks.runSyncWithAdapter).not.toHaveBeenCalled()
    expect(
      container.querySelector('[data-sync-status]')?.getAttribute('data-sync-status'),
    ).toBe('unlinked')
    expect(container.textContent).toContain('Relink')

    // Disconnecting switches badge immediately to Local
    mocks.activeProvider = null
    await act(async () => {
      notifySyncConfigChange()
    })
    expect(
      container.querySelector('[data-sync-status]')?.getAttribute('data-sync-status'),
    ).toBe('local')

    await act(async () => {
      root.unmount()
    })
  })

  it('transitions immediately to local, clears lastSyncedAt, and cancels pending autosync when metadata is cleared and provider disconnected', async () => {
    const initialRems = [makeRem('r1', 'Note')]
    localStorage.setItem('opencard-last-synced', '1700000000000')
    localStorage.setItem('opencard-last-synced-hash', 'stale-hash')

    mocks.runSyncWithAdapter.mockResolvedValue({
      pulled: false,
      pushed: false,
      mergedCounts: {
        rems: 1,
        cards: 0,
        reviewLogs: 0,
        examPlans: 0,
        pomoLogs: 0,
      },
      syncedAt: 1_700_000_001_000,
      syncedHash: 'stale-hash',
    })

    const root = createRoot(container)
    await act(async () => {
      root.render(<Harness rems={initialRems} />)
    })
    expect(mocks.runSyncWithAdapter).toHaveBeenCalledTimes(1)

    // Schedule a debounced autosync from a pending local edit
    await act(async () => {
      root.render(<Harness rems={[makeRem('r1', 'Edited before reset')]} />)
    })
    expect(
      container.querySelector('[data-sync-status]')?.getAttribute('data-sync-status'),
    ).toBe('pending')

    // Simulate Clear Local Workspace disconnecting sync & clearing stored metadata
    mocks.activeProvider = null
    clearStoredSyncMetadata()
    await act(async () => {
      notifySyncConfigChange()
    })

    expect(
      container.querySelector('[data-sync-status]')?.getAttribute('data-sync-status'),
    ).toBe('local')
    expect(localStorage.getItem('opencard-last-synced')).toBeNull()
    expect(localStorage.getItem('opencard-last-synced-hash')).toBeNull()

    // Advance past debounce interval — cancelled autosync must NOT fire
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(mocks.runSyncWithAdapter).toHaveBeenCalledTimes(1)

    await act(async () => {
      root.unmount()
    })
  })

  it('flushes queued debounced sync on pagehide and guards beforeunload only while pending or syncing', async () => {
    const initialRems = [makeRem('r1', 'Initial Note')]
    const initialHash = hashSnapshot({
      rems: initialRems,
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
    })
    const updatedRems = [makeRem('r1', 'Edited Note')]
    const updatedHash = hashSnapshot({
      rems: updatedRems,
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
    })

    let resolveSecondSync!: (value: {
      pulled: boolean
      pushed: boolean
      mergedCounts: {
        rems: number
        cards: number
        reviewLogs: number
        examPlans: number
        pomoLogs: number
      }
      syncedAt: number
      syncedHash: string
    }) => void

    mocks.runSyncWithAdapter
      .mockResolvedValueOnce({
        pulled: false,
        pushed: true,
        mergedCounts: {
          rems: 1,
          cards: 0,
          reviewLogs: 0,
          examPlans: 0,
          pomoLogs: 0,
        },
        syncedAt: 1_700_000_000_000,
        syncedHash: initialHash,
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecondSync = resolve
          }),
      )

    const root = createRoot(container)
    await act(async () => {
      root.render(<Harness rems={initialRems} />)
    })
    await act(async () => {
      await Promise.resolve()
    })

    expect(mocks.runSyncWithAdapter).toHaveBeenCalledTimes(1)
    const syncedEv = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(syncedEv)
    expect(syncedEv.defaultPrevented).toBe(false)

    // Edit puts hook in pending state (inside 2500ms debounce window)
    await act(async () => {
      root.render(<Harness rems={updatedRems} />)
    })

    expect(
      container.querySelector('[data-sync-status]')?.getAttribute('data-sync-status'),
    ).toBe('pending')
    expect(mocks.runSyncWithAdapter).toHaveBeenCalledTimes(1)

    const pendingEv = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(pendingEv)
    expect(pendingEv.defaultPrevented).toBe(true)

    // pagehide flushes immediately without waiting 2500ms
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'))
    })
    expect(mocks.runSyncWithAdapter).toHaveBeenCalledTimes(2)

    // While syncing is active, beforeunload still protects against unload
    const syncingEv = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(syncingEv)
    expect(syncingEv.defaultPrevented).toBe(true)

    await act(async () => {
      resolveSecondSync({
        pulled: false,
        pushed: true,
        mergedCounts: {
          rems: 1,
          cards: 0,
          reviewLogs: 0,
          examPlans: 0,
          pomoLogs: 0,
        },
        syncedAt: 1_700_000_010_000,
        syncedHash: updatedHash,
      })
      await Promise.resolve()
    })

    expect(
      container.querySelector('[data-sync-status]')?.getAttribute('data-sync-status'),
    ).toBe('synced')

    const cleanAfterSyncEv = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(cleanAfterSyncEv)
    expect(cleanAfterSyncEv.defaultPrevented).toBe(false)

    await act(async () => {
      root.unmount()
    })
  })

  it('never enables sync beforeunload guard in local-only mode', async () => {
    mocks.activeProvider = null
    mocks.adapterConfigured = false

    const root = createRoot(container)
    await act(async () => {
      root.render(<Harness rems={[makeRem('r1', 'Local Only')]} />)
    })
    await act(async () => {
      root.render(<Harness rems={[makeRem('r1', 'Local Only Edited')]} />)
    })

    expect(
      container.querySelector('[data-sync-status]')?.getAttribute('data-sync-status'),
    ).toBe('local')

    const localEv = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(localEv)
    expect(localEv.defaultPrevented).toBe(false)
    await act(async () => {
      root.unmount()
    })
  })
})

