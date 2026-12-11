// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StorageStatusSnapshot } from '@/lib/storageHealth'

;(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

const getStorageStatusMock = vi.fn<
  (options?: { includeMediaBreakdown?: boolean }) => Promise<StorageStatusSnapshot>
>()
const requestPersistentStorageMock = vi.fn<() => Promise<boolean | null>>()
const garbageCollectOrphanedMediaMock = vi.fn<() => Promise<number>>()
const importJsonBackupMock = vi.fn()
const importMarkdownFileMock = vi.fn()
const parseAnkiFileMock = vi.fn()
const commitAnkiImportMock = vi.fn()

vi.mock('@/lib/storageHealth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/storageHealth')>()
  return {
    ...actual,
    getStorageStatus: (...args: [options?: { includeMediaBreakdown?: boolean }]) =>
      getStorageStatusMock(...args),
    requestPersistentStorage: () => requestPersistentStorageMock(),
  }
})

vi.mock('@/db/mediaRepository', () => ({
  garbageCollectOrphanedMedia: () => garbageCollectOrphanedMediaMock(),
}))

vi.mock('@/lib/importWorkspace', () => ({
  importJsonBackup: (...args: unknown[]) => importJsonBackupMock(...args),
  importMarkdownFile: (...args: unknown[]) => importMarkdownFileMock(...args),
  parseAnkiFile: (...args: unknown[]) => parseAnkiFileMock(...args),
  commitAnkiImport: (...args: unknown[]) => commitAnkiImportMock(...args),
}))

const { DataSettingsTab } = await import(
  '@/components/settings/DataSettingsTab'
)

function renderTab(root: Root) {
  return root.render(
    <DataSettingsTab
      language="en"
      allRems={[]}
      allCards={[]}
      examPlans={[]}
      reviewLogs={[]}
      pomoLogs={[]}
      onResetComplete={vi.fn()}
      onClose={vi.fn()}
    />,
  )
}

describe('DataSettingsTab local storage and quota handling', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    getStorageStatusMock.mockReset()
    requestPersistentStorageMock.mockReset()
    garbageCollectOrphanedMediaMock.mockReset()
    importJsonBackupMock.mockReset()
    importMarkdownFileMock.mockReset()
    parseAnkiFileMock.mockReset()
    commitAnkiImportMock.mockReset()
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    vi.restoreAllMocks()
  })

  it('displays storage usage, embedded media breakdown, and transitions Best-effort -> Protected on Request Persistence', async () => {
    const bestEffortSnapshot: StorageStatusSnapshot = {
      supported: true,
      persistSupported: true,
      estimateSupported: true,
      persisted: false,
      usageBytes: 10 * 1024 * 1024,
      quotaBytes: 100 * 1024 * 1024,
      usageRatio: 0.1,
      mediaBytes: 4 * 1024 * 1024,
      mediaCount: 3,
    }
    const protectedSnapshot: StorageStatusSnapshot = {
      ...bestEffortSnapshot,
      persisted: true,
    }

    getStorageStatusMock
      .mockResolvedValueOnce(bestEffortSnapshot)
      .mockResolvedValueOnce(protectedSnapshot)
    requestPersistentStorageMock.mockResolvedValueOnce(true)

    await act(async () => {
      renderTab(root)
    })
    await act(async () => {
      await Promise.resolve()
    })

    const localStorageGroup = container.querySelector(
      '[data-setting-id="local-storage"]',
    )
    expect(localStorageGroup).not.toBeNull()
    expect(localStorageGroup?.textContent).toContain('10 MB used of 100 MB (10%)')
    expect(localStorageGroup?.textContent).toContain(
      'Includes 3 embedded images (4 MB)',
    )

    const badgeBefore = container.querySelector(
      '[data-testid="storage-persistence-status"]',
    )
    expect(badgeBefore?.textContent).toBe('Best-effort')

    const reqBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Request Persistence'),
    )
    expect(reqBtn).toBeDefined()

    await act(async () => {
      reqBtn?.click()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(requestPersistentStorageMock).toHaveBeenCalledTimes(1)
    expect(
      container.querySelector('[data-testid="storage-persistence-status"]')
        ?.textContent,
    ).toBe('Protected')
    expect(
      Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Request Persistence'),
      ),
    ).toBeUndefined()
  })

  it('shows Unsupported persistence badge when StorageManager is unavailable', async () => {
    getStorageStatusMock.mockResolvedValueOnce({
      supported: false,
      persistSupported: false,
      estimateSupported: false,
      persisted: null,
      usageBytes: null,
      quotaBytes: null,
      usageRatio: null,
      mediaBytes: 0,
      mediaCount: 0,
    })

    await act(async () => {
      renderTab(root)
    })
    await act(async () => {
      await Promise.resolve()
    })

    expect(
      container.querySelector('[data-testid="storage-persistence-status"]')
        ?.textContent,
    ).toBe('Unsupported')
    expect(container.textContent).toContain(
      'Usage estimate unavailable in this browser.',
    )
  })

  it('cleans up unused media and refreshes storage status', async () => {
    getStorageStatusMock
      .mockResolvedValueOnce({
        supported: true,
        persistSupported: true,
        estimateSupported: true,
        persisted: true,
        usageBytes: 8 * 1024 * 1024,
        quotaBytes: 100 * 1024 * 1024,
        usageRatio: 0.08,
        mediaBytes: 4 * 1024 * 1024,
        mediaCount: 2,
      })
      .mockResolvedValueOnce({
        supported: true,
        persistSupported: true,
        estimateSupported: true,
        persisted: true,
        usageBytes: 4 * 1024 * 1024,
        quotaBytes: 100 * 1024 * 1024,
        usageRatio: 0.04,
        mediaBytes: 0,
        mediaCount: 0,
      })
    garbageCollectOrphanedMediaMock.mockResolvedValueOnce(2)

    await act(async () => {
      renderTab(root)
    })
    await act(async () => {
      await Promise.resolve()
    })

    const cleanupBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Clean Up Unused Media'),
    )
    expect(cleanupBtn).toBeDefined()

    await act(async () => {
      cleanupBtn?.click()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(garbageCollectOrphanedMediaMock).toHaveBeenCalledTimes(1)
    expect(getStorageStatusMock).toHaveBeenCalledTimes(2)
    expect(container.textContent).toContain(
      'Removed 2 unused images from local storage.',
    )
  })

  it('renders an alert banner when JSON import fails with a quota error', async () => {
    getStorageStatusMock.mockResolvedValueOnce({
      supported: true,
      persistSupported: true,
      estimateSupported: true,
      persisted: false,
      usageBytes: 95 * 1024 * 1024,
      quotaBytes: 100 * 1024 * 1024,
      usageRatio: 0.95,
      mediaBytes: 10 * 1024 * 1024,
      mediaCount: 4,
    })

    const quotaErr = new Error(
      'Import stopped because browser storage is full. Export a backup, empty Trash to free unused media, or import a smaller dataset.',
    )
    quotaErr.name = 'QuotaExceededError'
    importJsonBackupMock.mockRejectedValueOnce(quotaErr)

    await act(async () => {
      renderTab(root)
    })
    await act(async () => {
      await Promise.resolve()
    })

    const jsonInput = container.querySelector(
      'input[type="file"][accept=".json,application/json"]',
    ) as HTMLInputElement | null
    expect(jsonInput).not.toBeNull()

    const file = new File(['{"rems":[]}'], 'backup.json', {
      type: 'application/json',
    })
    Object.defineProperty(jsonInput!, 'files', {
      value: [file],
      configurable: true,
    })

    await act(async () => {
      jsonInput!.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })

    const alertEl = container.querySelector('[role="alert"]')
    expect(alertEl).not.toBeNull()
    expect(alertEl?.textContent).toContain(
      'Import stopped because browser storage is full',
    )
  })
})
