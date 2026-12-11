// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import * as exportWorkspaceModule from '@/lib/exportWorkspace'

;(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

function Bomb({
  shouldThrow,
  message = 'Boom during render',
  label = 'Healthy content',
}: {
  shouldThrow: boolean
  message?: string
  label?: string
}) {
  if (shouldThrow) {
    throw new Error(message)
  }
  return <div data-testid="healthy-child">{label}</div>
}

describe('ErrorBoundary', () => {
  let container: HTMLDivElement
  let root: Root
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    consoleErrorSpy.mockRestore()
    vi.restoreAllMocks()
  })

  it('catches top-level render errors and wires recovery actions', async () => {
    const onReload = vi.fn()
    const onOpenSafeMode = vi.fn()
    const onExportBackup = vi.fn(async () => ({
      filename: 'opencard-emergency-backup.json',
      remCount: 4,
      cardCount: 2,
      mediaCount: 1,
    }))
    const copySpy = vi
      .spyOn(exportWorkspaceModule, 'copyTextToClipboard')
      .mockResolvedValue(true)

    await act(async () => {
      root.render(
        <ErrorBoundary
          variant="app"
          onReload={onReload}
          onOpenSafeMode={onOpenSafeMode}
          onExportBackup={onExportBackup}
        >
          <Bomb shouldThrow={true} message="Unhandled tree failure" />
        </ErrorBoundary>,
      )
    })

    const fallback = container.querySelector('[data-testid="app-error-fallback"]')
    expect(fallback).not.toBeNull()
    expect(fallback?.getAttribute('role')).toBe('alert')
    expect(fallback?.textContent).toContain('Something went wrong')
    expect(fallback?.textContent).toContain('Unhandled tree failure')

    const reportLink = fallback?.querySelector('a')
    expect(reportLink?.getAttribute('href')).toContain(
      'https://github.com/michall646/opencard/issues/new',
    )
    expect(reportLink?.getAttribute('href')).toContain('Unhandled+tree+failure')

    const buttons = Array.from(fallback?.querySelectorAll('button') ?? [])
    const findButton = (text: string) =>
      buttons.find((b) => b.textContent?.includes(text))

    expect(fallback?.textContent).not.toContain('Component Stack:')
    await act(async () => {
      findButton('Technical details')?.click()
    })
    expect(findButton('Technical details')?.getAttribute('aria-expanded')).toBe(
      'true',
    )
    expect(fallback?.textContent).toContain('Error: Unhandled tree failure')

    await act(async () => {
      findButton('Copy details')?.click()
      await Promise.resolve()
    })
    expect(copySpy).toHaveBeenCalledWith(
      expect.stringContaining('Error: Unhandled tree failure'),
    )
    expect(fallback?.textContent).toContain('Copied')

    await act(async () => {
      findButton('Reload app')?.click()
      findButton('Open in Safe Mode')?.click()
    })
    expect(onReload).toHaveBeenCalledTimes(1)
    expect(onOpenSafeMode).toHaveBeenCalledTimes(1)

    await act(async () => {
      findButton('Export Emergency JSON Backup')?.click()
      await Promise.resolve()
    })
    expect(onExportBackup).toHaveBeenCalledTimes(1)
    expect(fallback?.textContent).toContain(
      'Downloaded opencard-emergency-backup.json (4 notes, 2 cards, 1 images).',
    )
  })

  it('shows export failure message cleanly when emergency export rejects', async () => {
    const onExportBackup = vi.fn(async () => {
      throw new Error('IndexedDB handle closed')
    })

    await act(async () => {
      root.render(
        <ErrorBoundary variant="app" onExportBackup={onExportBackup}>
          <Bomb shouldThrow={true} />
        </ErrorBoundary>,
      )
    })

    const exportBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Export Emergency JSON Backup'),
    )
    await act(async () => {
      exportBtn?.click()
      await Promise.resolve()
    })

    expect(container.textContent).toContain(
      'Backup export failed: IndexedDB handle closed',
    )
  })

  it('supports panel variant recovery via Try Again, onExitPanel, and resetKey', async () => {
    const onExitPanel = vi.fn()
    let throwFlag = true

    function DynamicChild() {
      return <Bomb shouldThrow={throwFlag} message="Panel crash" label="Recovered panel" />
    }

    await act(async () => {
      root.render(
        <ErrorBoundary
          variant="panel"
          panelName="Flashcards"
          resetKey="k1"
          exitLabel="Back to Notes"
          onExitPanel={onExitPanel}
        >
          <DynamicChild />
        </ErrorBoundary>,
      )
    })

    const panelFallback = container.querySelector(
      '[data-testid="panel-error-fallback"]',
    )
    expect(panelFallback).not.toBeNull()
    expect(panelFallback?.textContent).toContain('Flashcards ran into an error')
    expect(panelFallback?.textContent).toContain('Panel crash')

    throwFlag = false
    const tryAgainBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Try Again'),
    )
    await act(async () => {
      tryAgainBtn?.click()
    })

    expect(
      container.querySelector('[data-testid="panel-error-fallback"]'),
    ).toBeNull()
    expect(
      container.querySelector('[data-testid="healthy-child"]')?.textContent,
    ).toBe('Recovered panel')

    // Throw again, then exit via Back to Notes
    throwFlag = true
    await act(async () => {
      root.render(
        <ErrorBoundary
          variant="panel"
          panelName="Flashcards"
          resetKey="k2"
          exitLabel="Back to Notes"
          onExitPanel={onExitPanel}
        >
          <DynamicChild />
        </ErrorBoundary>,
      )
    })
    expect(
      container.querySelector('[data-testid="panel-error-fallback"]'),
    ).not.toBeNull()

    const backBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Back to Notes'),
    )
    throwFlag = false
    await act(async () => {
      backBtn?.click()
    })
    expect(onExitPanel).toHaveBeenCalledTimes(1)

    // Throw again, then recover automatically when resetKey changes
    throwFlag = true
    await act(async () => {
      root.render(
        <ErrorBoundary
          variant="panel"
          panelName="Flashcards"
          resetKey="k3"
          onExitPanel={onExitPanel}
        >
          <DynamicChild />
        </ErrorBoundary>,
      )
    })
    expect(
      container.querySelector('[data-testid="panel-error-fallback"]'),
    ).not.toBeNull()

    throwFlag = false
    await act(async () => {
      root.render(
        <ErrorBoundary
          variant="panel"
          panelName="Flashcards"
          resetKey="k4"
          onExitPanel={onExitPanel}
        >
          <DynamicChild />
        </ErrorBoundary>,
      )
    })
    expect(
      container.querySelector('[data-testid="panel-error-fallback"]'),
    ).toBeNull()
    expect(
      container.querySelector('[data-testid="healthy-child"]')?.textContent,
    ).toBe('Recovered panel')
  })
})
