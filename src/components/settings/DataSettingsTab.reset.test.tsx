// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const mocks = vi.hoisted(() => ({
  clearedTables: [] as string[],
  ensureWorkspaceSeed: vi.fn(async (_options?: unknown) => 'starter-doc-1'),
  unlinkSyncFile: vi.fn(),
}))

vi.mock('@/db/database', () => {
  const makeClearTable = (name: string) => ({
    clear: vi.fn(async () => {
      mocks.clearedTables.push(name)
    }),
  })
  return {
    db: {
      rems: makeClearTable('rems'),
      remRefs: makeClearTable('remRefs'),
      cards: makeClearTable('cards'),
      reviewLogs: makeClearTable('reviewLogs'),
      exams: makeClearTable('exams'),
      examItems: makeClearTable('examItems'),
      examPlans: makeClearTable('examPlans'),
      pomoLogs: makeClearTable('pomoLogs'),
      syncOutbox: makeClearTable('syncOutbox'),
      mediaAssets: makeClearTable('mediaAssets'),
      transaction: async (...args: unknown[]) => {
        const fn = args[args.length - 1] as () => Promise<unknown>
        return fn()
      },
    },
  }
})

vi.mock('@/db/remRepository', () => ({
  ensureWorkspaceSeed: (options?: unknown) => mocks.ensureWorkspaceSeed(options),
}))

vi.mock('@/db/mediaRepository', () => ({
  garbageCollectOrphanedMedia: vi.fn(async () => 0),
}))

vi.mock('@/lib/storageHealth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/storageHealth')>()
  return {
    ...actual,
    getStorageStatus: vi.fn(async () => ({
      supported: true,
      persistSupported: true,
      estimateSupported: true,
      persisted: false,
      usageBytes: 0,
      quotaBytes: 100,
      usageRatio: 0,
      mediaBytes: 0,
      mediaCount: 0,
    })),
  }
})

vi.mock('@/lib/sync/adapters/localFileAdapter', () => ({
  unlinkSyncFile: () => mocks.unlinkSyncFile(),
}))

import { DataSettingsTab } from '@/components/settings/DataSettingsTab'
import {
  getActiveSyncProviderId,
  setActiveSyncProviderId,
} from '@/lib/sync/registry'

function findButtonByText(container: HTMLElement, text: string): HTMLButtonElement {
  const btn = Array.from(container.querySelectorAll('button')).find((b) =>
    b.textContent?.includes(text),
  )
  if (!btn) {
    throw new Error(`Button containing "${text}" not found`)
  }
  return btn
}

describe('DataSettingsTab Clear Local Workspace (#70)', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    localStorage.clear()
    mocks.clearedTables = []
    mocks.ensureWorkspaceSeed.mockClear()
    mocks.unlinkSyncFile.mockClear()
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
  })

  it('warns that remote sync storage is untouched and disconnects active sync on reset', async () => {
    setActiveSyncProviderId('github')
    localStorage.setItem('opencard-last-synced', '1700000000000')
    localStorage.setItem('opencard-last-synced-hash', 'abc123')
    localStorage.setItem(
      'opencard-github-delta-state-v1',
      JSON.stringify({ initialized: true }),
    )

    const onResetComplete = vi.fn()
    const onClose = vi.fn()
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <DataSettingsTab
          language="en"
          allRems={[]}
          allCards={[]}
          examPlans={[]}
          reviewLogs={[]}
          pomoLogs={[]}
          onResetComplete={onResetComplete}
          onClose={onClose}
        />,
      )
    })

    expect(container.textContent).toContain('disconnect active sync')
    expect(container.textContent).toContain('not deleted')

    await act(async () => {
      findButtonByText(container, 'Clear Local Workspace').click()
    })

    await act(async () => {
      findButtonByText(container, 'Confirm Delete All Local Data').click()
      await Promise.resolve()
    })

    expect(mocks.unlinkSyncFile).toHaveBeenCalledTimes(1)
    expect(getActiveSyncProviderId()).toBeNull()
    expect(localStorage.getItem('opencard-last-synced')).toBeNull()
    expect(localStorage.getItem('opencard-last-synced-hash')).toBeNull()
    expect(localStorage.getItem('opencard-github-delta-state-v1')).toBeNull()
    expect(mocks.clearedTables).toHaveLength(10)
    expect(mocks.ensureWorkspaceSeed).toHaveBeenCalledWith({ locale: 'en' })
    expect(onResetComplete).toHaveBeenCalledWith('starter-doc-1')
    expect(onClose).toHaveBeenCalledTimes(1)

    await act(async () => {
      root.unmount()
    })
  })
})
