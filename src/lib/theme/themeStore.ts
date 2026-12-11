import {
  formatQuotaExceededMessage,
  isQuotaExceededError,
  reportStorageError,
} from '@/lib/storageHealth'
import { enqueueOutboxChange } from '@/lib/sync/outbox'
import type {
  CssSnippetRecord,
  CustomThemeRecord,
  ThemeBootCache,
  ThemeDefinition,
} from '@/lib/theme/types'
import { newId, nextHlc } from '@/lib/tree'

export const CUSTOM_THEMES_KEY = 'opencard-custom-themes-v1'
export const CSS_SNIPPETS_KEY = 'opencard-css-snippets-v1'
export const THEME_BOOT_CACHE_KEY = 'opencard-theme-boot-v1'

const GLOBAL_LISTENERS_KEY = '__opencard_theme_store_listeners__'
const GLOBAL_STORAGE_LISTENER_KEY = '__opencard_theme_store_storage_listener__'

function getListeners(): Set<() => void> {
  const host = globalThis as Record<string, unknown>
  let set = host[GLOBAL_LISTENERS_KEY] as Set<() => void> | undefined
  if (!(set instanceof Set)) {
    set = new Set<() => void>()
    host[GLOBAL_LISTENERS_KEY] = set
  }
  return set
}

function syncStorageListener(listeners: Set<() => void>): void {
  if (typeof window === 'undefined') return
  const host = globalThis as Record<string, unknown>
  const existing = host[GLOBAL_STORAGE_LISTENER_KEY] as
    | ((event: StorageEvent) => void)
    | undefined

  if (listeners.size > 0 && !existing) {
    const handler = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === CUSTOM_THEMES_KEY ||
        event.key === CSS_SNIPPETS_KEY
      ) {
        notifyThemeStoreChange()
      }
    }
    window.addEventListener('storage', handler)
    host[GLOBAL_STORAGE_LISTENER_KEY] = handler
  } else if (listeners.size === 0 && existing) {
    window.removeEventListener('storage', existing)
    delete host[GLOBAL_STORAGE_LISTENER_KEY]
  }
}

function getStorage(): Storage | null {
  if (typeof globalThis === 'undefined') return null
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null
  } catch {
    return null
  }
}

export function subscribeThemeStoreChange(listener: () => void): () => void {
  const listeners = getListeners()
  listeners.add(listener)
  syncStorageListener(listeners)
  return () => {
    listeners.delete(listener)
    syncStorageListener(listeners)
  }
}

export function notifyThemeStoreChange(): void {
  for (const listener of getListeners()) {
    listener()
  }
}

export function cloneThemeDefinition<T extends ThemeDefinition>(theme: T): T {
  return {
    ...theme,
    colors: { ...theme.colors },
    study: { ...theme.study },
    highlights: {
      yellow: { ...theme.highlights.yellow },
      red: { ...theme.highlights.red },
      green: { ...theme.highlights.green },
      blue: { ...theme.highlights.blue },
      purple: { ...theme.highlights.purple },
      orange: { ...theme.highlights.orange },
    },
    charts: { ...theme.charts },
    ...(theme.layout ? { layout: { ...theme.layout } } : {}),
  }
}

export function loadAllCustomThemeRecords(): CustomThemeRecord[] {
  const storage = getStorage()
  if (!storage) return []
  try {
    const raw = storage.getItem(CUSTOM_THEMES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is CustomThemeRecord =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        typeof item.colors === 'object',
    )
  } catch {
    return []
  }
}

export function loadActiveCustomThemes(): CustomThemeRecord[] {
  return loadAllCustomThemeRecords()
    .filter((t) => t.deletedAt === null)
    .sort((a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name))
}

export function writeCustomThemeRecordsRaw(records: CustomThemeRecord[]): void {
  const storage = getStorage()
  if (!storage) return
  try {
    storage.setItem(CUSTOM_THEMES_KEY, JSON.stringify(records))
  } catch (err) {
    if (isQuotaExceededError(err)) {
      reportStorageError(formatQuotaExceededMessage('storage'), 'quota')
    }
  }
}

export function upsertCustomTheme(
  theme: CustomThemeRecord,
): CustomThemeRecord {
  const records = loadAllCustomThemeRecords()
  const nowHlc = nextHlc()
  const nextRecord: CustomThemeRecord = {
    ...cloneThemeDefinition(theme),
    builtIn: false,
    updatedHlc: nowHlc,
    deletedAt: theme.deletedAt ?? null,
  }
  const idx = records.findIndex((r) => r.id === nextRecord.id)
  if (idx >= 0) {
    records[idx] = nextRecord
  } else {
    records.push(nextRecord)
  }
  writeCustomThemeRecordsRaw(records)
  enqueueOutboxChange('custom_themes', nextRecord.id, 'upsert')
  notifyThemeStoreChange()
  return nextRecord
}

export function forkThemeToCustom(
  source: ThemeDefinition,
  customName?: string,
): CustomThemeRecord {
  const now = Date.now()
  const record: CustomThemeRecord = {
    ...cloneThemeDefinition(source),
    id: newId(),
    name: customName?.trim() || `${source.name} Copy`,
    builtIn: false,
    basedOn: source.builtIn ? source.id : (source.basedOn ?? source.id),
    createdAt: now,
    updatedHlc: nextHlc(),
    deletedAt: null,
  }
  return upsertCustomTheme(record)
}

export function softDeleteCustomTheme(id: string): void {
  const records = loadAllCustomThemeRecords()
  const idx = records.findIndex((r) => r.id === id)
  if (idx < 0) return
  records[idx] = {
    ...records[idx],
    deletedAt: Date.now(),
    updatedHlc: nextHlc(),
  }
  writeCustomThemeRecordsRaw(records)
  enqueueOutboxChange('custom_themes', id, 'upsert')
  notifyThemeStoreChange()
}

export function loadAllCssSnippetRecords(): CssSnippetRecord[] {
  const storage = getStorage()
  if (!storage) return []
  try {
    const raw = storage.getItem(CSS_SNIPPETS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is CssSnippetRecord =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        typeof item.css === 'string',
    )
  } catch {
    return []
  }
}

export function loadActiveCssSnippets(): CssSnippetRecord[] {
  return loadAllCssSnippetRecords()
    .filter((s) => s.deletedAt === null)
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
}

export function writeCssSnippetRecordsRaw(records: CssSnippetRecord[]): void {
  const storage = getStorage()
  if (!storage) return
  try {
    storage.setItem(CSS_SNIPPETS_KEY, JSON.stringify(records))
  } catch (err) {
    if (isQuotaExceededError(err)) {
      reportStorageError(formatQuotaExceededMessage('storage'), 'quota')
    }
  }
}

export function upsertCssSnippet(snippet: CssSnippetRecord): CssSnippetRecord {
  const records = loadAllCssSnippetRecords()
  const nextRecord: CssSnippetRecord = {
    ...snippet,
    updatedHlc: nextHlc(),
    deletedAt: snippet.deletedAt ?? null,
  }
  const idx = records.findIndex((s) => s.id === nextRecord.id)
  if (idx >= 0) {
    records[idx] = nextRecord
  } else {
    records.push(nextRecord)
  }
  writeCssSnippetRecordsRaw(records)
  enqueueOutboxChange('css_snippets', nextRecord.id, 'upsert')
  notifyThemeStoreChange()
  return nextRecord
}

export function createCssSnippet(name: string, css = ''): CssSnippetRecord {
  const active = loadActiveCssSnippets()
  const maxOrder = active.reduce((max, s) => Math.max(max, s.order), -1)
  const now = Date.now()
  return upsertCssSnippet({
    id: newId(),
    name: name.trim() || 'Custom Snippet',
    css,
    enabled: true,
    order: maxOrder + 1,
    createdAt: now,
    updatedHlc: nextHlc(),
    deletedAt: null,
  })
}

export function softDeleteCssSnippet(id: string): void {
  const records = loadAllCssSnippetRecords()
  const idx = records.findIndex((s) => s.id === id)
  if (idx < 0) return
  records[idx] = {
    ...records[idx],
    deletedAt: Date.now(),
    updatedHlc: nextHlc(),
  }
  writeCssSnippetRecordsRaw(records)
  enqueueOutboxChange('css_snippets', id, 'upsert')
  notifyThemeStoreChange()
}

export function writeThemeBootCache(cache: ThemeBootCache): void {
  const storage = getStorage()
  if (!storage) return
  try {
    storage.setItem(THEME_BOOT_CACHE_KEY, JSON.stringify(cache))
  } catch {
    // Ignore storage quota errors for boot cache
  }
}

export function readThemeBootCache(): ThemeBootCache | null {
  const storage = getStorage()
  if (!storage) return null
  try {
    const raw = storage.getItem(THEME_BOOT_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<ThemeBootCache>
    if (
      parsed.version !== 1 ||
      !parsed.light ||
      !parsed.dark ||
      typeof parsed.light.vars !== 'object' ||
      typeof parsed.dark.vars !== 'object'
    ) {
      return null
    }
    return parsed as ThemeBootCache
  } catch {
    return null
  }
}
