// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as exportWorkspaceModule from '@/lib/exportWorkspace'
import { classifyIndexedDbError } from '@/lib/storageHealth'
import { resetUnsavedChangesRegistryForTests } from '@/lib/unsavedChangesRegistry'

;(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

const ensureDatabaseOpenMock = vi.fn()
const resetLocalDatabaseMock = vi.fn()
const ensureWorkspaceSeedMock = vi.fn()

vi.mock('@/db/database', () => {
  const emptyTable = (rows: unknown[] = []) => ({
    toArray: vi.fn(async () => rows),
    count: vi.fn(async () => rows.length),
    filter: vi.fn((predicate?: (item: unknown) => boolean) => {
      const filtered = predicate ? rows.filter(predicate) : rows
      return {
        toArray: vi.fn(async () => filtered),
        count: vi.fn(async () => filtered.length),
        first: vi.fn(async () => filtered[0]),
      }
    }),
  })

  return {
    db: {
      rems: emptyTable([
        {
          id: 'doc-1',
          parentId: null,
          type: 'document',
          content: 'Recovered Workspace',
          sortOrder: 0,
          createdAt: 1,
          updatedAt: 1,
          deletedAt: null,
        },
      ]),
      cards: emptyTable([]),
      examPlans: emptyTable([]),
      reviewLogs: emptyTable([]),
      pomoLogs: emptyTable([]),
      exams: emptyTable([]),
      mediaAssets: emptyTable([]),
      syncOutbox: emptyTable([]),
      settings: emptyTable([]),
    },
    ensureDatabaseOpen: (...args: unknown[]) => ensureDatabaseOpenMock(...args),
    resetLocalDatabase: (...args: unknown[]) => resetLocalDatabaseMock(...args),
  }
})

vi.mock('@/db/remRepository', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/db/remRepository')>()
  return {
    ...actual,
    ensureWorkspaceSeed: (...args: unknown[]) =>
      ensureWorkspaceSeedMock(...args),
    createRem: vi.fn(async () => 'new-rem-1'),
    restoreRemSubtree: vi.fn(async () => {}),
    seedOnboardingWorkspace: vi.fn(async () => ({
      folderId: 'folder-1',
      docId: 'doc-1',
      cardCount: 0,
    })),
  }
})

const { StartupErrorScreen } = await import('@/components/StartupErrorScreen')
const { App } = await import('@/App')

describe('classifyIndexedDbError', () => {
  it('classifies SecurityError and MissingAPIError as security', () => {
    const secErr = new DOMException('Blocked in private mode', 'SecurityError')
    const secInfo = classifyIndexedDbError(secErr)
    expect(secInfo.kind).toBe('security')
    expect(secInfo.canTryExport).toBe(false)
    expect(secInfo.canResetDatabase).toBe(false)
    expect(secInfo.title.toLowerCase()).toContain('unavailable')

    const missingErr = new Error('IndexedDB API missing')
    missingErr.name = 'MissingAPIError'
    const missingInfo = classifyIndexedDbError(missingErr)
    expect(missingInfo.kind).toBe('security')
  })

  it('classifies VersionError as version conflict', () => {
    const err = new DOMException('Newer database version exists', 'VersionError')
    const info = classifyIndexedDbError(err)
    expect(info.kind).toBe('version')
    expect(info.canResetDatabase).toBe(true)
    expect(info.steps.some((s) => s.toLowerCase().includes('reload'))).toBe(
      true,
    )
  })

  it('classifies QuotaExceededError as quota failure', () => {
    const err = new DOMException('Storage quota exceeded', 'QuotaExceededError')
    const info = classifyIndexedDbError(err)
    expect(info.kind).toBe('quota')
    expect(info.canTryExport).toBe(true)
    expect(info.canResetDatabase).toBe(true)
  })

  it('classifies OpenFailedError as open_failed corruption', () => {
    const err = new Error('Backing store cannot be opened')
    err.name = 'OpenFailedError'
    const info = classifyIndexedDbError(err)
    expect(info.kind).toBe('open_failed')
    expect(info.canResetDatabase).toBe(true)
  })
})

describe('StartupErrorScreen', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    ensureDatabaseOpenMock.mockReset()
    resetLocalDatabaseMock.mockReset()
    ensureWorkspaceSeedMock.mockReset()
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    resetUnsavedChangesRegistryForTests()
    vi.restoreAllMocks()
  })

  it('wires Retry, Export Emergency Backup, two-step Reset Local Database, and technical details', async () => {
    const onRetry = vi.fn()
    const onResetDatabase = vi.fn(async () => {})
    const onExportBackup = vi.fn(async () => ({
      filename: 'emergency-backup.json',
      remCount: 12,
      cardCount: 5,
      mediaCount: 2,
    }))
    const copySpy = vi
      .spyOn(exportWorkspaceModule, 'copyTextToClipboard')
      .mockResolvedValue(true)

    const errorInfo = classifyIndexedDbError(
      Object.assign(new Error('Database corrupt'), { name: 'OpenFailedError' }),
    )

    await act(async () => {
      root.render(
        <StartupErrorScreen
          error={errorInfo}
          retrying={false}
          onRetry={onRetry}
          onExportBackup={onExportBackup}
          onResetDatabase={onResetDatabase}
        />,
      )
    })

    const screen = container.querySelector('[data-testid="startup-error-screen"]')
    expect(screen).not.toBeNull()
    expect(screen?.getAttribute('data-error-kind')).toBe('open_failed')

    const findBtn = (text: string) =>
      Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(text),
      )

    await act(async () => {
      findBtn('Retry')?.click()
    })
    expect(onRetry).toHaveBeenCalledTimes(1)

    await act(async () => {
      findBtn('Export Emergency Backup')?.click()
      await Promise.resolve()
    })
    expect(onExportBackup).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain(
      'Downloaded emergency-backup.json (12 notes, 5 cards, 2 images).',
    )

    // Two-step Reset Local Database confirmation
    await act(async () => {
      findBtn('Reset Local Database')?.click()
    })
    expect(findBtn('Confirm Reset Local Database')).toBeDefined()
    await act(async () => {
      findBtn('Cancel')?.click()
    })
    expect(onResetDatabase).not.toHaveBeenCalled()

    await act(async () => {
      findBtn('Reset Local Database')?.click()
    })
    await act(async () => {
      findBtn('Confirm Reset Local Database')?.click()
      await Promise.resolve()
    })
    expect(onResetDatabase).toHaveBeenCalledTimes(1)

    // Details toggle + Copy
    await act(async () => {
      findBtn('Technical details')?.click()
      findBtn('Copy details')?.click()
      await Promise.resolve()
    })
    expect(copySpy).toHaveBeenCalledWith(errorInfo.technicalDetails)
    expect(container.textContent).toContain('OpenFailedError')
  })

  it('shows retrying state while Retry is in flight', async () => {
    const errorInfo = classifyIndexedDbError(new Error('Transient lock'))
    await act(async () => {
      root.render(
        <StartupErrorScreen
          error={errorInfo}
          retrying={true}
          onRetry={vi.fn()}
        />,
      )
    })

    const retryBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Retrying...'),
    )
    expect(retryBtn).toBeDefined()
    expect(retryBtn?.disabled).toBe(true)
  })
})

describe('App startup recovery integration', () => {
  let container: HTMLDivElement
  let root: Root
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    ensureDatabaseOpenMock.mockReset()
    resetLocalDatabaseMock.mockReset()
    ensureWorkspaceSeedMock.mockReset()
    localStorage.clear()
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    consoleErrorSpy.mockRestore()
    resetUnsavedChangesRegistryForTests()
    vi.restoreAllMocks()
  })

  it('renders StartupErrorScreen when bootstrap fails and recovers cleanly on Retry', async () => {
    const openErr = new Error('Backing store failed')
    openErr.name = 'OpenFailedError'
    ensureDatabaseOpenMock
      .mockRejectedValueOnce(openErr)
      .mockResolvedValueOnce(undefined)
    ensureWorkspaceSeedMock.mockResolvedValue('doc-1')

    await act(async () => {
      root.render(<App />)
    })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    const startupScreen = container.querySelector(
      '[data-testid="startup-error-screen"]',
    )
    expect(startupScreen).not.toBeNull()
    expect(startupScreen?.getAttribute('data-error-kind')).toBe('open_failed')

    const retryBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Retry'),
    )
    expect(retryBtn).toBeDefined()

    await act(async () => {
      retryBtn?.click()
    })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(
      container.querySelector('[data-testid="startup-error-screen"]'),
    ).toBeNull()
    expect(ensureDatabaseOpenMock).toHaveBeenCalledTimes(2)
  })
})
