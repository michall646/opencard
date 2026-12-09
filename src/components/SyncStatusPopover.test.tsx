// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SyncStatusPopover } from '@/components/SyncStatusPopover'

describe('SyncStatusPopover', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
  })

  it('toggles popover with stats, runs sync, and opens sync settings', async () => {
    const onRunSync = vi.fn().mockResolvedValue(undefined)
    const onOpenSyncSettings = vi.fn()

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <SyncStatusPopover
          status="synced"
          hasPendingChanges={false}
          lastSyncedAt={Date.now() - 5 * 60_000}
          syncError={null}
          providerId="github"
          syncing={false}
          pendingCount={2}
          stats={{ notes: 14, cards: 42, reviews: 128 }}
          language="en"
          onRunSync={onRunSync}
          onOpenSyncSettings={onOpenSyncSettings}
        />,
      )
    })

    // Popover initially closed
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    // Click badge to open popover
    const badgeBtn = container.querySelector(
      '[data-sync-status="synced"]',
    ) as HTMLButtonElement | null
    expect(badgeBtn).not.toBeNull()

    await act(async () => {
      badgeBtn!.click()
    })

    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog!.textContent).toContain('Synced')
    expect(dialog!.textContent).toContain('GitHub')
    expect(dialog!.textContent).toContain('Last synced: 5m ago')
    expect(dialog!.textContent).toContain('14')
    expect(dialog!.textContent).toContain('42')
    expect(dialog!.textContent).toContain('128')
    expect(dialog!.textContent).toContain('2')

    // Click Sync Now
    const buttons = Array.from(dialog!.querySelectorAll('button'))
    const syncNowBtn = buttons.find((b) =>
      b.textContent?.includes('Sync Now'),
    )
    expect(syncNowBtn).toBeDefined()
    await act(async () => {
      syncNowBtn!.click()
    })
    expect(onRunSync).toHaveBeenCalledTimes(1)

    // Click Sync Settings -> calls callback and closes popover
    const settingsBtn = buttons.find((b) =>
      b.textContent?.includes('Sync Settings'),
    )
    expect(settingsBtn).toBeDefined()
    await act(async () => {
      settingsBtn!.click()
    })
    expect(onOpenSyncSettings).toHaveBeenCalledTimes(1)
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    await act(async () => {
      root.unmount()
    })
  })
})
