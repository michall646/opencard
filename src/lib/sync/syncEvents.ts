const configListeners = new Set<() => void>()

export function subscribeSyncConfigChange(listener: () => void): () => void {
  configListeners.add(listener)
  return () => {
    configListeners.delete(listener)
  }
}

export function notifySyncConfigChange(): void {
  for (const listener of configListeners) {
    listener()
  }
}
