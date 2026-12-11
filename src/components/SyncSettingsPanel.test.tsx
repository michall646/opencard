// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const mocks = vi.hoisted(() => ({
  exportLocalSnapshot: vi.fn(),
  mergeIncomingSnapshotJson: vi.fn(),
  triggerFileDownload: vi.fn(),
  linkExistingSyncFile: vi.fn(),
  createAndLinkSyncFile: vi.fn(),
  unlinkSyncFile: vi.fn(),
  getLinkedFileStatus: vi.fn(() => false),
  supportsFileSystemAccess: vi.fn(() => true),
  activeProvider: null as 'github' | 'local-file' | null,
  setActiveSyncProviderId: vi.fn(),
}))

vi.mock('@/lib/sync/syncEngine', () => ({
  exportLocalSnapshot: (...args: unknown[]) => mocks.exportLocalSnapshot(...args),
  mergeIncomingSnapshotJson: (...args: unknown[]) =>
    mocks.mergeIncomingSnapshotJson(...args),
}))

vi.mock('@/lib/exportWorkspace', () => ({
  triggerFileDownload: (...args: unknown[]) => mocks.triggerFileDownload(...args),
}))

vi.mock('@/lib/sync/adapters/localFileAdapter', () => ({
  linkExistingSyncFile: () => mocks.linkExistingSyncFile(),
  createAndLinkSyncFile: () => mocks.createAndLinkSyncFile(),
  unlinkSyncFile: () => mocks.unlinkSyncFile(),
  getLinkedFileStatus: () => mocks.getLinkedFileStatus(),
  supportsFileSystemAccess: () => mocks.supportsFileSystemAccess(),
}))

vi.mock('@/lib/sync/registry', () => ({
  getActiveSyncProviderId: () => mocks.activeProvider,
  setActiveSyncProviderId: (id: 'github' | 'local-file' | null) => {
    mocks.activeProvider = id
    mocks.setActiveSyncProviderId(id)
  },
  UPCOMING_SYNC_PROVIDERS: [],
}))

import { SyncSettingsPanel } from '@/components/SyncSettingsPanel'

function selectThemedOption(
  container: HTMLElement,
  ariaLabel: string,
  value: string,
) {
  const trigger = container.querySelector(
    `button[role="combobox"][aria-label="${ariaLabel}"]`,
  ) as HTMLButtonElement
  expect(trigger).not.toBeNull()
  act(() => {
    trigger.click()
  })
  const option = document.querySelector(
    `[role="option"][data-option-value="${value}"]`,
  ) as HTMLButtonElement
  expect(option).not.toBeNull()
  act(() => {
    option.click()
  })
}

function findButtonByText(container: HTMLElement, text: string): HTMLButtonElement {
  const btn = Array.from(container.querySelectorAll('button')).find((b) =>
    b.textContent?.includes(text),
  )
  if (!btn) {
    throw new Error(`Button containing "${text}" not found`)
  }
  return btn
}

describe('SyncSettingsPanel (#69, #72)', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    localStorage.clear()
    mocks.activeProvider = null
    mocks.exportLocalSnapshot.mockReset()
    mocks.mergeIncomingSnapshotJson.mockReset()
    mocks.triggerFileDownload.mockReset()
    mocks.linkExistingSyncFile.mockReset()
    mocks.createAndLinkSyncFile.mockReset()
    mocks.unlinkSyncFile.mockReset()
    mocks.setActiveSyncProviderId.mockReset()
    mocks.getLinkedFileStatus.mockReturnValue(false)
    mocks.supportsFileSystemAccess.mockReturnValue(true)

    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
  })

  it('exports manual sync snapshot with includeMedia: true and shows image count (#69)', async () => {
    const onRunSync = vi.fn(async () => undefined)
    const onClearError = vi.fn()
    mocks.exportLocalSnapshot.mockResolvedValue({
      app: 'openCard',
      version: 1,
      updatedAt: 100,
      deviceId: 'dev-a',
      rems: [],
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
      mediaAssets: [
        {
          id: 'img1',
          mimeType: 'image/png',
          dataBase64: 'AQID',
          size: 3,
          width: 10,
          height: 10,
          createdAt: 1,
        },
        {
          id: 'img2',
          mimeType: 'image/png',
          dataBase64: 'BAUG',
          size: 3,
          width: 10,
          height: 10,
          createdAt: 2,
        },
      ],
    })

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <SyncSettingsPanel
          syncing={false}
          syncStatus="local"
          hasPendingChanges={false}
          lastSyncedAt={null}
          lastError={null}
          onRunSync={onRunSync}
          onClearError={onClearError}
        />,
      )
    })

    selectThemedOption(container, 'Sync Provider', 'folder')

    const exportBtn = findButtonByText(container, 'Export Sync Snapshot')
    await act(async () => {
      exportBtn.click()
      await Promise.resolve()
    })

    expect(mocks.exportLocalSnapshot).toHaveBeenCalledWith({ includeMedia: true })
    expect(mocks.triggerFileDownload).toHaveBeenCalledTimes(1)
    expect(mocks.triggerFileDownload.mock.calls[0]?.[0]).toBe('opencard-sync.json')
    const downloadedJson = JSON.parse(
      String(mocks.triggerFileDownload.mock.calls[0]?.[1]),
    ) as { mediaAssets?: unknown[] }
    expect(downloadedJson.mediaAssets).toHaveLength(2)
    expect(container.textContent).toContain('Exported opencard-sync.json (2 images).')

    await act(async () => {
      root.unmount()
    })
  })

  it('ignores picker cancellation and surfaces unexpected picker errors cleanly (#72)', async () => {
    const onRunSync = vi.fn(async () => undefined)
    mocks.linkExistingSyncFile.mockResolvedValueOnce(false)
    mocks.createAndLinkSyncFile.mockResolvedValueOnce(false)

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <SyncSettingsPanel
          syncing={false}
          syncStatus="local"
          hasPendingChanges={false}
          lastSyncedAt={null}
          lastError={null}
          onRunSync={onRunSync}
        />,
      )
    })

    selectThemedOption(container, 'Sync Provider', 'folder')

    // Cancelled open picker
    await act(async () => {
      findButtonByText(container, 'Link Existing File').click()
      await Promise.resolve()
    })
    expect(onRunSync).not.toHaveBeenCalled()
    expect(mocks.setActiveSyncProviderId).not.toHaveBeenCalled()
    expect(container.querySelector('.text-destructive')).toBeNull()

    // Cancelled save picker
    await act(async () => {
      findButtonByText(container, 'Create New Sync File').click()
      await Promise.resolve()
    })
    expect(onRunSync).not.toHaveBeenCalled()
    expect(mocks.setActiveSyncProviderId).not.toHaveBeenCalled()
    expect(container.querySelector('.text-destructive')).toBeNull()

    // Unexpected picker error displays destructive error message
    mocks.linkExistingSyncFile.mockRejectedValueOnce(new Error('Folder read blocked'))
    await act(async () => {
      findButtonByText(container, 'Link Existing File').click()
      await Promise.resolve()
    })
    expect(onRunSync).not.toHaveBeenCalled()
    expect(container.querySelector('.text-destructive')?.textContent).toBe(
      'Folder read blocked',
    )

    await act(async () => {
      root.unmount()
    })
  })
})
