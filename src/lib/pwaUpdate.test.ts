// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { RegisterSWOptions } from 'virtual:pwa-register'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyPwaUpdate,
  dismissPwaUpdate,
  initPwaUpdates,
  resetPwaUpdateStateForTests,
  usePwaUpdate,
} from '@/lib/pwaUpdate'
import {
  registerLocalWriteSource,
  resetUnsavedChangesRegistryForTests,
} from '@/lib/unsavedChangesRegistry'

;(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

function HookHarness() {
  const { needRefresh, offlineReady, updating, applyUpdate, dismissUpdate } =
    usePwaUpdate()
  return createElement(
    'div',
    {
      'data-need-refresh': String(needRefresh),
      'data-offline-ready': String(offlineReady),
      'data-updating': String(updating),
    },
    createElement(
      'button',
      { type: 'button', onClick: () => void applyUpdate() },
      'Reload',
    ),
    createElement(
      'button',
      { type: 'button', onClick: dismissUpdate },
      'Dismiss',
    ),
  )
}

describe('pwaUpdate', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.useFakeTimers()
    resetPwaUpdateStateForTests()
    resetUnsavedChangesRegistryForTests()
    Object.defineProperty(navigator, 'onLine', {
      value: true,
      configurable: true,
    })
    Object.defineProperty(document, 'visibilityState', {
      value: 'visible',
      configurable: true,
    })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    resetPwaUpdateStateForTests()
    resetUnsavedChangesRegistryForTests()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('initializes once, tracks needRefresh/offlineReady without auto-reloading, and supports dismiss', async () => {
    let capturedOpts: RegisterSWOptions | undefined
    const updateSwMock = vi.fn(async () => {})
    const registerImpl = vi.fn((opts?: RegisterSWOptions) => {
      capturedOpts = opts
      return updateSwMock
    })

    const cleanup1 = initPwaUpdates({ registerSWImpl: registerImpl })
    const cleanup2 = initPwaUpdates({ registerSWImpl: registerImpl })
    expect(cleanup2).toBe(cleanup1)
    expect(registerImpl).toHaveBeenCalledTimes(1)
    expect(capturedOpts?.immediate).toBe(true)

    await act(async () => {
      root.render(createElement(HookHarness))
    })

    const getDiv = () => container.firstElementChild as HTMLDivElement
    expect(getDiv().getAttribute('data-need-refresh')).toBe('false')
    expect(getDiv().getAttribute('data-offline-ready')).toBe('false')

    await act(async () => {
      capturedOpts?.onOfflineReady?.()
    })
    expect(getDiv().getAttribute('data-offline-ready')).toBe('true')
    expect(getDiv().getAttribute('data-need-refresh')).toBe('false')

    await act(async () => {
      capturedOpts?.onNeedRefresh?.()
    })
    expect(getDiv().getAttribute('data-need-refresh')).toBe('true')
    expect(updateSwMock).not.toHaveBeenCalled()

    await act(async () => {
      dismissPwaUpdate()
    })
    expect(getDiv().getAttribute('data-need-refresh')).toBe('false')
    expect(updateSwMock).not.toHaveBeenCalled()
  })

  it('flushes pending local writes before calling updateSW(true) and deduplicates concurrent calls', async () => {
    let capturedOpts: RegisterSWOptions | undefined
    let resolveUpdate!: () => void

    const callOrder: string[] = []
    const unregWrite = registerLocalWriteSource('editor-test', () => {
      callOrder.push('flush')
    })

    const updateSwMock = vi
      .fn<(reloadPage?: boolean) => Promise<void>>()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            callOrder.push('updateSW')
            resolveUpdate = resolve
          }),
      )

    initPwaUpdates({
      registerSWImpl: (opts) => {
        capturedOpts = opts
        return updateSwMock
      },
    })

    await act(async () => {
      root.render(createElement(HookHarness))
    })
    await act(async () => {
      capturedOpts?.onNeedRefresh?.()
    })

    const getDiv = () => container.firstElementChild as HTMLDivElement

    let p1!: Promise<void>
    let p2!: Promise<void>
    await act(async () => {
      p1 = applyPwaUpdate()
      p2 = applyPwaUpdate()
    })

    expect(getDiv().getAttribute('data-updating')).toBe('true')
    expect(callOrder).toEqual(['flush', 'updateSW'])
    expect(updateSwMock).toHaveBeenCalledTimes(1)
    expect(updateSwMock).toHaveBeenCalledWith(true)

    await act(async () => {
      resolveUpdate()
      await Promise.all([p1, p2])
    })
    expect(getDiv().getAttribute('data-updating')).toBe('true')

    unregWrite()
  })

  it('resets updating state cleanly if updateSW rejects', async () => {
    let capturedOpts: RegisterSWOptions | undefined
    let rejectUpdate!: (err: Error) => void
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const updateSwMock = vi
      .fn<(reloadPage?: boolean) => Promise<void>>()
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectUpdate = reject
          }),
      )

    initPwaUpdates({
      registerSWImpl: (opts) => {
        capturedOpts = opts
        return updateSwMock
      },
    })

    await act(async () => {
      root.render(createElement(HookHarness))
    })
    await act(async () => {
      capturedOpts?.onNeedRefresh?.()
    })

    const getDiv = () => container.firstElementChild as HTMLDivElement

    let pErr!: Promise<void>
    await act(async () => {
      pErr = applyPwaUpdate()
    })
    expect(getDiv().getAttribute('data-updating')).toBe('true')

    await act(async () => {
      rejectUpdate(new Error('Controller change timeout'))
      await pErr
    })
    expect(getDiv().getAttribute('data-updating')).toBe('false')
    expect(errSpy).toHaveBeenCalled()
  })

  it('checks for updates on interval and throttled visibilitychange when online', async () => {
    let capturedOpts: RegisterSWOptions | undefined
    const regUpdateMock = vi.fn(async () => {})
    const fakeRegistration = {
      update: regUpdateMock,
    } as unknown as ServiceWorkerRegistration

    initPwaUpdates({
      checkIntervalMs: 60_000,
      visibilityMinIntervalMs: 30_000,
      registerSWImpl: (opts) => {
        capturedOpts = opts
        return vi.fn(async () => {})
      },
    })

    capturedOpts?.onRegisteredSW?.('/sw.js', fakeRegistration)
    expect(regUpdateMock).not.toHaveBeenCalled()

    // Interval tick while online triggers check
    await vi.advanceTimersByTimeAsync(60_000)
    expect(regUpdateMock).toHaveBeenCalledTimes(1)

    // Visibility change immediately after interval (< 30s throttle) is skipped
    document.dispatchEvent(new Event('visibilitychange'))
    expect(regUpdateMock).toHaveBeenCalledTimes(1)

    // Advance past 30s throttle and become visible -> triggers update check
    await vi.advanceTimersByTimeAsync(31_000)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(regUpdateMock).toHaveBeenCalledTimes(2)

    // Offline checks are skipped cleanly
    Object.defineProperty(navigator, 'onLine', {
      value: false,
      configurable: true,
    })
    await vi.advanceTimersByTimeAsync(60_000)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(regUpdateMock).toHaveBeenCalledTimes(2)
  })
})
