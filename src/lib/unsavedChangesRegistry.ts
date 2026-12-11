const flushCallbacks = new Map<string, () => void>()
const pendingLocalWriteIds = new Set<string>()
let syncGuardActive = false
let beforeUnloadAttached = false

export function hasUnsavedChanges(): boolean {
  return pendingLocalWriteIds.size > 0 || syncGuardActive
}

export function flushAllPendingLocalWrites(): void {
  for (const flush of [...flushCallbacks.values()]) {
    try {
      flush()
    } catch {
      // Ignore individual flush callback failures during unload
    }
  }
}

function handleBeforeUnload(event: BeforeUnloadEvent): void {
  if (!hasUnsavedChanges()) return
  event.preventDefault()
  try {
    event.returnValue = ''
  } catch {
    // Ignore read-only environments
  }
  flushAllPendingLocalWrites()
}

function syncBeforeUnloadListener(): void {
  if (typeof window === 'undefined') return
  const shouldAttach = hasUnsavedChanges()
  if (shouldAttach && !beforeUnloadAttached) {
    window.addEventListener('beforeunload', handleBeforeUnload)
    beforeUnloadAttached = true
  } else if (!shouldAttach && beforeUnloadAttached) {
    window.removeEventListener('beforeunload', handleBeforeUnload)
    beforeUnloadAttached = false
  }
}

export function registerLocalWriteSource(
  id: string,
  flush: () => void,
): () => void {
  flushCallbacks.set(id, flush)
  return () => {
    flushCallbacks.delete(id)
    syncBeforeUnloadListener()
  }
}

export function setLocalWritePending(id: string, pending: boolean): void {
  if (pending) {
    pendingLocalWriteIds.add(id)
  } else {
    pendingLocalWriteIds.delete(id)
  }
  syncBeforeUnloadListener()
}

export function setSyncUnloadGuard(active: boolean): void {
  syncGuardActive = active
  syncBeforeUnloadListener()
}

export function resetUnsavedChangesRegistryForTests(): void {
  flushCallbacks.clear()
  pendingLocalWriteIds.clear()
  syncGuardActive = false
  if (typeof window !== 'undefined' && beforeUnloadAttached) {
    window.removeEventListener('beforeunload', handleBeforeUnload)
  }
  beforeUnloadAttached = false
}
