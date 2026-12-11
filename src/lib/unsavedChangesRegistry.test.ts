// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  flushAllPendingLocalWrites,
  hasUnsavedChanges,
  registerLocalWriteSource,
  resetUnsavedChangesRegistryForTests,
  setLocalWritePending,
  setSyncUnloadGuard,
} from '@/lib/unsavedChangesRegistry'

describe('unsavedChangesRegistry', () => {
  beforeEach(() => {
    resetUnsavedChangesRegistryForTests()
  })

  afterEach(() => {
    resetUnsavedChangesRegistryForTests()
    vi.restoreAllMocks()
  })

  it('tracks pending local writes and active sync unload guard', () => {
    expect(hasUnsavedChanges()).toBe(false)

    setLocalWritePending('editor-1', true)
    expect(hasUnsavedChanges()).toBe(true)

    setLocalWritePending('editor-1', false)
    expect(hasUnsavedChanges()).toBe(false)

    setSyncUnloadGuard(true)
    expect(hasUnsavedChanges()).toBe(true)

    setSyncUnloadGuard(false)
    expect(hasUnsavedChanges()).toBe(false)
  })

  it('prevents beforeunload default only when local writes or sync guard are active', () => {
    const cleanEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(cleanEvent)
    expect(cleanEvent.defaultPrevented).toBe(false)

    setLocalWritePending('title-1', true)
    const dirtyLocalEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(dirtyLocalEvent)
    expect(dirtyLocalEvent.defaultPrevented).toBe(true)

    setLocalWritePending('title-1', false)
    setSyncUnloadGuard(true)
    const dirtySyncEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(dirtySyncEvent)
    expect(dirtySyncEvent.defaultPrevented).toBe(true)

    setSyncUnloadGuard(false)
    const cleanAgainEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(cleanAgainEvent)
    expect(cleanAgainEvent.defaultPrevented).toBe(false)
  })

  it('flushes all registered local write sources and skips unregistered ones', () => {
    const flushA = vi.fn()
    const flushB = vi.fn()
    const unregA = registerLocalWriteSource('a', flushA)
    const unregB = registerLocalWriteSource('b', flushB)

    flushAllPendingLocalWrites()
    expect(flushA).toHaveBeenCalledTimes(1)
    expect(flushB).toHaveBeenCalledTimes(1)

    unregA()
    flushAllPendingLocalWrites()
    expect(flushA).toHaveBeenCalledTimes(1)
    expect(flushB).toHaveBeenCalledTimes(2)

    unregB()
  })
})
