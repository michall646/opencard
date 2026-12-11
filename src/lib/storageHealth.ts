export type StorageErrorContext = 'image' | 'import' | 'sync' | 'storage'

export type StartupErrorKind =
  | 'security'
  | 'version'
  | 'quota'
  | 'open_failed'
  | 'unknown'

export interface StartupErrorInfo {
  kind: StartupErrorKind
  title: string
  summary: string
  steps: string[]
  technicalDetails: string
  canTryExport: boolean
  canResetDatabase: boolean
}

export interface StorageStatusSnapshot {
  supported: boolean
  persistSupported: boolean
  estimateSupported: boolean
  persisted: boolean | null
  usageBytes: number | null
  quotaBytes: number | null
  usageRatio: number | null
  mediaBytes: number | null
  mediaCount: number | null
}

export interface StorageErrorEvent {
  message: string
  kind: 'quota' | 'storage'
}

const GLOBAL_STORAGE_ERROR_LISTENERS_KEY =
  '__opencard_storage_error_listeners__'
const GLOBAL_LAST_STORAGE_ERROR_KEY = '__opencard_last_storage_error__'
const STORAGE_ERROR_DEDUPE_MS = 1500

const QUOTA_ERROR_NAMES = new Set([
  'QuotaExceededError',
  'NS_ERROR_DOM_QUOTA_REACHED',
  'QUOTA_EXCEEDED_ERR',
])

const QUOTA_MESSAGE_REGEX =
  /quota|storage.*(full|limit|exceeded)|disk.*full|not enough space/i
const SECURITY_MESSAGE_REGEX =
  /indexeddb.*(denied|disabled|unavailable|blocked)|private.*brows|security|backing store.*permission/i
const VERSION_MESSAGE_REGEX =
  /versionerror|upgradeerror|requested version.*less than|existing version|version\s*mismatch/i
const OPEN_FAILED_MESSAGE_REGEX =
  /openfailed|blockederror|corrupt|internal error|backing store|indexeddb/i

function collectErrorChain(err: unknown): unknown[] {
  const chain: unknown[] = []
  const seen = new WeakSet<object>()
  const queue: Array<{ value: unknown; depth: number }> = [
    { value: err, depth: 0 },
  ]

  while (queue.length > 0) {
    const { value, depth } = queue.shift()!
    if (value === undefined || value === null) continue
    if (typeof value === 'object') {
      if (seen.has(value)) continue
      seen.add(value)
    }
    chain.push(value)

    if (depth >= 8 || typeof value !== 'object') continue

    const record = value as {
      inner?: unknown
      cause?: unknown
      failures?: unknown
    }
    if (record.inner !== undefined) {
      queue.push({ value: record.inner, depth: depth + 1 })
    }
    if (record.cause !== undefined) {
      queue.push({ value: record.cause, depth: depth + 1 })
    }
    if (Array.isArray(record.failures)) {
      for (const failure of record.failures) {
        queue.push({ value: failure, depth: depth + 1 })
      }
    }
  }

  return chain
}

function getErrorName(item: unknown): string {
  if (typeof item === 'object' && item !== null && 'name' in item) {
    const name = (item as { name?: unknown }).name
    if (typeof name === 'string') return name
  }
  return ''
}

function getErrorCode(item: unknown): number | null {
  if (typeof item === 'object' && item !== null && 'code' in item) {
    const code = (item as { code?: unknown }).code
    if (typeof code === 'number') return code
  }
  return null
}

function getErrorMessage(item: unknown): string {
  if (typeof item === 'string') return item
  if (typeof item === 'object' && item !== null && 'message' in item) {
    const msg = (item as { message?: unknown }).message
    if (typeof msg === 'string') return msg
  }
  return ''
}

function formatErrorChainDetails(err: unknown): string {
  const chain = collectErrorChain(err)
  const parts: string[] = []
  const seenStacks = new Set<string>()

  for (let i = 0; i < chain.length; i++) {
    const item = chain[i]
    const prefix = i === 0 ? '' : 'Caused by: '
    if (typeof item === 'object' && item !== null) {
      const name = getErrorName(item) || 'Error'
      const msg = getErrorMessage(item)
      const stack =
        'stack' in item && typeof (item as { stack?: unknown }).stack === 'string'
          ? ((item as { stack: string }).stack ?? '')
          : ''
      parts.push(`${prefix}${name}${msg ? `: ${msg}` : ''}`)
      if (stack && !seenStacks.has(stack)) {
        seenStacks.add(stack)
        parts.push(stack)
      }
    } else {
      parts.push(`${prefix}${String(item)}`)
    }
  }

  return parts.join('\n').trim() || 'Unknown error'
}

export function isQuotaExceededError(err: unknown): boolean {
  for (const item of collectErrorChain(err)) {
    const name = getErrorName(item)
    const code = getErrorCode(item)
    const message = getErrorMessage(item)

    if (QUOTA_ERROR_NAMES.has(name)) {
      return true
    }
    if (code === 22 || code === 1014) {
      return true
    }
    if (message && QUOTA_MESSAGE_REGEX.test(message)) {
      return true
    }
  }
  return false
}

export function formatQuotaExceededMessage(
  context: StorageErrorContext = 'storage',
): string {
  switch (context) {
    case 'image':
      return 'Could not save image because browser storage is full. Export a JSON backup, empty Trash to remove unused images, or use a smaller image.'
    case 'import':
      return 'Import stopped because browser storage is full. Export a backup, empty Trash to free unused media, or import a smaller dataset.'
    case 'sync':
      return 'Could not save synced data because browser storage is full. Export a backup and empty Trash to free space.'
    case 'storage':
    default:
      return 'Browser storage is full and changes could not be saved. Export a JSON backup, empty Trash to free unused images, or clear space in your browser.'
  }
}

export function toUserFriendlyStorageError(
  err: unknown,
  context: StorageErrorContext = 'storage',
): Error {
  if (isQuotaExceededError(err)) {
    const wrapped = new Error(formatQuotaExceededMessage(context), {
      cause: err,
    })
    wrapped.name = 'QuotaExceededError'
    return wrapped
  }
  return err instanceof Error ? err : new Error(String(err))
}

function hasErrorNameInChain(chain: unknown[], names: string[]): boolean {
  return chain.some((item) => names.includes(getErrorName(item)))
}

function matchesMessageInChain(chain: unknown[], regex: RegExp): boolean {
  return chain.some((item) => {
    const msg = getErrorMessage(item)
    return msg ? regex.test(msg) : false
  })
}

export function classifyIndexedDbError(err: unknown): StartupErrorInfo {
  const chain = collectErrorChain(err)
  const technicalDetails = formatErrorChainDetails(err)

  if (isQuotaExceededError(err)) {
    return {
      kind: 'quota',
      title: 'Local storage quota exceeded',
      summary:
        "Your browser does not have enough free storage to initialize openCard's local database.",
      steps: [
        'Free up browser site storage or disk space on your device.',
        'If your workspace is still readable, export an emergency JSON backup first.',
        'Click Retry once storage space is available.',
      ],
      technicalDetails,
      canTryExport: true,
      canResetDatabase: true,
    }
  }

  if (
    hasErrorNameInChain(chain, ['SecurityError', 'MissingAPIError']) ||
    matchesMessageInChain(chain, SECURITY_MESSAGE_REGEX)
  ) {
    return {
      kind: 'security',
      title: 'Browser storage is unavailable',
      summary:
        'openCard stores your notes locally in IndexedDB, which is currently blocked or unavailable in this browser session (common in strict Private/Incognito mode or when site data is disabled).',
      steps: [
        'Open openCard in a regular (non-private) browser window.',
        'Allow cookies and site storage for this site in your browser settings.',
        'Disable strict storage-blocking extensions for this origin, then click Retry.',
      ],
      technicalDetails,
      canTryExport: false,
      canResetDatabase: false,
    }
  }

  if (
    hasErrorNameInChain(chain, ['VersionError', 'UpgradeError']) ||
    matchesMessageInChain(chain, VERSION_MESSAGE_REGEX)
  ) {
    return {
      kind: 'version',
      title: 'Database version mismatch',
      summary:
        'Your local openCard database uses a newer schema version than this loaded tab expects.',
      steps: [
        'Close any other openCard tabs that may be running an older or newer version.',
        'Reload the page to make sure the latest app version is loaded.',
        'Only reset the local database if reloading fails and you already have a backup or sync.',
      ],
      technicalDetails,
      canTryExport: false,
      canResetDatabase: true,
    }
  }

  if (
    hasErrorNameInChain(chain, [
      'OpenFailedError',
      'DatabaseClosedError',
      'UnknownError',
      'AbortError',
      'BlockedError',
      'InvalidStateError',
      'DataError',
    ]) ||
    matchesMessageInChain(chain, OPEN_FAILED_MESSAGE_REGEX)
  ) {
    return {
      kind: 'open_failed',
      title: 'Could not open local database',
      summary:
        'openCard could not open or read your local IndexedDB workspace. This can happen if another tab holds a lock, an upgrade was interrupted, or browser storage became corrupted.',
      steps: [
        'Close other openCard tabs and click Retry.',
        'Restart your browser if a background database lock persists.',
        'If needed, try exporting an emergency backup before resetting the local database.',
      ],
      technicalDetails,
      canTryExport: true,
      canResetDatabase: true,
    }
  }

  if (typeof indexedDB === 'undefined') {
    return {
      kind: 'security',
      title: 'Browser storage is unavailable',
      summary:
        'openCard stores your notes locally in IndexedDB, which is not available in this browser environment or session.',
      steps: [
        'Open openCard in a regular (non-private) browser window.',
        'Allow site storage and IndexedDB in your browser settings.',
        'Disable strict storage-blocking extensions for this origin, then click Retry.',
      ],
      technicalDetails,
      canTryExport: false,
      canResetDatabase: false,
    }
  }

  return {
    kind: 'unknown',
    title: 'Workspace failed to initialize',
    summary:
      'An unexpected error prevented openCard from reading your local workspace.',
    steps: [
      'Click Retry to re-attempt opening your local database.',
      'Reload the page or restart your browser if the error persists.',
      'Try exporting an emergency backup if readable and report the issue on GitHub.',
    ],
    technicalDetails,
    canTryExport: true,
    canResetDatabase: true,
  }
}

export async function requestPersistentStorage(): Promise<boolean | null> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return null
  }
  try {
    if (typeof navigator.storage.persisted === 'function') {
      const alreadyPersisted = await navigator.storage.persisted()
      if (alreadyPersisted) return true
    }
    if (typeof navigator.storage.persist !== 'function') {
      return null
    }
    return Boolean(await navigator.storage.persist())
  } catch {
    return null
  }
}

export async function getStorageStatus(
  options: { includeMediaBreakdown?: boolean } = {},
): Promise<StorageStatusSnapshot> {
  const storageApi =
    typeof navigator !== 'undefined' ? navigator.storage : undefined
  const supported = Boolean(storageApi)
  const persistSupported = Boolean(
    storageApi &&
      (typeof storageApi.persisted === 'function' ||
        typeof storageApi.persist === 'function'),
  )
  const estimateSupported = Boolean(
    storageApi && typeof storageApi.estimate === 'function',
  )

  let persisted: boolean | null = null
  if (storageApi && typeof storageApi.persisted === 'function') {
    try {
      persisted = Boolean(await storageApi.persisted())
    } catch {
      persisted = null
    }
  }

  let usageBytes: number | null = null
  let quotaBytes: number | null = null
  if (storageApi && typeof storageApi.estimate === 'function') {
    try {
      const est = await storageApi.estimate()
      if (typeof est.usage === 'number' && Number.isFinite(est.usage)) {
        usageBytes = Math.max(0, est.usage)
      }
      if (typeof est.quota === 'number' && Number.isFinite(est.quota)) {
        quotaBytes = Math.max(0, est.quota)
      }
    } catch {
      usageBytes = null
      quotaBytes = null
    }
  }

  let mediaBytes: number | null = null
  let mediaCount: number | null = null
  if (options.includeMediaBreakdown) {
    try {
      const { db } = await import('@/db/database')
      if (typeof db?.mediaAssets?.toArray === 'function') {
        const assets = await db.mediaAssets.toArray()
        mediaCount = assets.length
        mediaBytes = assets.reduce(
          (sum, asset) => sum + (Number.isFinite(asset.size) ? asset.size : 0),
          0,
        )
      }
    } catch {
      mediaBytes = null
      mediaCount = null
    }
  }

  const usageRatio =
    usageBytes !== null && quotaBytes !== null && quotaBytes > 0
      ? Math.min(1, usageBytes / quotaBytes)
      : null

  return {
    supported,
    persistSupported,
    estimateSupported,
    persisted,
    usageBytes,
    quotaBytes,
    usageRatio,
    mediaBytes,
    mediaCount,
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unitIdx = 0
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024
    unitIdx += 1
  }
  const decimals = unitIdx === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2
  return `${Number(value.toFixed(decimals))} ${units[unitIdx]}`
}

function getStorageSafe(): Storage | null {
  if (typeof globalThis === 'undefined') return null
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null
  } catch {
    return null
  }
}

function getStorageErrorListeners(): Set<(event: StorageErrorEvent) => void> {
  const host = globalThis as Record<string, unknown>
  let set = host[GLOBAL_STORAGE_ERROR_LISTENERS_KEY] as
    | Set<(event: StorageErrorEvent) => void>
    | undefined
  if (!(set instanceof Set)) {
    set = new Set<(event: StorageErrorEvent) => void>()
    host[GLOBAL_STORAGE_ERROR_LISTENERS_KEY] = set
  }
  return set
}

export function reportStorageError(
  message: string,
  kind: 'quota' | 'storage' = 'storage',
): void {
  const host = globalThis as Record<string, unknown>
  const now = Date.now()
  const key = `${kind}:${message}`
  const prev = host[GLOBAL_LAST_STORAGE_ERROR_KEY] as
    | { key: string; at: number }
    | undefined
  if (prev && prev.key === key && now - prev.at < STORAGE_ERROR_DEDUPE_MS) {
    return
  }
  host[GLOBAL_LAST_STORAGE_ERROR_KEY] = { key, at: now }

  const event: StorageErrorEvent = { message, kind }
  for (const listener of getStorageErrorListeners()) {
    try {
      listener(event)
    } catch {
      // Ignore failing subscribers
    }
  }
}

export function subscribeStorageErrors(
  listener: (event: StorageErrorEvent) => void,
): () => void {
  const listeners = getStorageErrorListeners()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function safeLocalStorageGet(key: string): string | null {
  const storage = getStorageSafe()
  if (!storage) return null
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}

export function safeLocalStorageSet(
  key: string,
  value: string,
  options: { reportQuota?: boolean; context?: StorageErrorContext } = {},
): { ok: boolean; quotaExceeded: boolean; error?: unknown } {
  const storage = getStorageSafe()
  if (!storage) return { ok: false, quotaExceeded: false }
  try {
    storage.setItem(key, value)
    return { ok: true, quotaExceeded: false }
  } catch (err) {
    const quotaExceeded = isQuotaExceededError(err)
    if (quotaExceeded && options.reportQuota !== false) {
      reportStorageError(
        formatQuotaExceededMessage(options.context ?? 'storage'),
        'quota',
      )
    }
    return { ok: false, quotaExceeded, error: err }
  }
}

export function safeLocalStorageRemove(key: string): void {
  const storage = getStorageSafe()
  if (!storage) return
  try {
    storage.removeItem(key)
  } catch {
    // Ignore storage access errors
  }
}
