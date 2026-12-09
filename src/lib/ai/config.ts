import { useSyncExternalStore } from 'react'
import {
  getAiProviderPreset,
  isValidAiAdapterId,
  isValidAiPresetId,
} from '@/lib/ai/presets'
import type {
  AiProviderConfig,
  AiProviderPresetId,
  AiResponseLanguage,
  AiTutorStyle,
} from '@/lib/ai/types'
import type { SupportedLocale } from '@/lib/settingsStore'

export const AI_CONFIG_STORAGE_KEY = 'opencard-ai-config-v1'

export const DEFAULT_AI_CONFIG: AiProviderConfig = {
  enabled: false,
  providerId: 'openai-compat',
  presetId: 'openai',
  apiKey: '',
  apiKeys: {},
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-6.2-sol',
  sessionOnly: false,
  tutorStyle: 'socratic',
  responseLanguage: 'auto',
}

const VALID_TUTOR_STYLES = new Set<AiTutorStyle>([
  'socratic',
  'concise',
  'detailed',
])

const VALID_RESPONSE_LANGUAGES = new Set<AiResponseLanguage>([
  'auto',
  'en',
  'pl',
  'de',
  'es',
  'fr',
])

const configListeners = new Set<() => void>()

export function subscribeAiConfigChange(listener: () => void): () => void {
  configListeners.add(listener)
  return () => {
    configListeners.delete(listener)
  }
}

export function notifyAiConfigChange(): void {
  for (const listener of configListeners) {
    listener()
  }
}

function getStorageSafe(kind: 'local' | 'session'): Storage | null {
  try {
    if (typeof window === 'undefined') return null
    return kind === 'session' ? window.sessionStorage : window.localStorage
  } catch {
    return null
  }
}

export function normalizeApiKeys(
  rawApiKeys: unknown,
): Partial<Record<AiProviderPresetId, string>> {
  const result: Partial<Record<AiProviderPresetId, string>> = {}
  if (!rawApiKeys || typeof rawApiKeys !== 'object' || Array.isArray(rawApiKeys)) {
    return result
  }
  for (const [key, value] of Object.entries(rawApiKeys)) {
    if (!isValidAiPresetId(key)) continue
    if (typeof value !== 'string') continue
    const trimmed = value.trim()
    if (trimmed) {
      result[key] = trimmed
    }
  }
  return result
}

export function getSavedApiKey(
  config: AiProviderConfig,
  presetId: AiProviderPresetId,
): string {
  const fromMap = config.apiKeys?.[presetId]?.trim()
  if (fromMap) return fromMap
  if (config.presetId === presetId) {
    return config.apiKey.trim()
  }
  return ''
}

export function areApiKeysEqual(
  a: Partial<Record<AiProviderPresetId, string>> | undefined,
  b: Partial<Record<AiProviderPresetId, string>> | undefined,
): boolean {
  const normA = normalizeApiKeys(a)
  const normB = normalizeApiKeys(b)
  const keysA = Object.keys(normA) as AiProviderPresetId[]
  const keysB = Object.keys(normB) as AiProviderPresetId[]
  if (keysA.length !== keysB.length) return false
  return keysA.every((k) => normA[k] === normB[k])
}

export function normalizeAiConfig(
  raw: Partial<AiProviderConfig> | null | undefined,
): AiProviderConfig {
  const presetId = isValidAiPresetId(raw?.presetId)
    ? raw.presetId
    : DEFAULT_AI_CONFIG.presetId
  const preset = getAiProviderPreset(presetId)

  const providerId = isValidAiAdapterId(raw?.providerId)
    ? raw.providerId
    : preset.adapterId

  const tutorStyle: AiTutorStyle =
    typeof raw?.tutorStyle === 'string' &&
    VALID_TUTOR_STYLES.has(raw.tutorStyle as AiTutorStyle)
      ? (raw.tutorStyle as AiTutorStyle)
      : DEFAULT_AI_CONFIG.tutorStyle

  const responseLanguage: AiResponseLanguage =
    typeof raw?.responseLanguage === 'string' &&
    VALID_RESPONSE_LANGUAGES.has(raw.responseLanguage as AiResponseLanguage)
      ? (raw.responseLanguage as AiResponseLanguage)
      : DEFAULT_AI_CONFIG.responseLanguage

  const rawBaseUrl =
    typeof raw?.baseUrl === 'string' ? raw.baseUrl.trim() : undefined
  const rawModel = typeof raw?.model === 'string' ? raw.model.trim() : undefined

  const apiKeys = normalizeApiKeys(raw?.apiKeys)
  let apiKey: string
  if (typeof raw?.apiKey === 'string') {
    const trimmed = raw.apiKey.trim()
    if (trimmed) {
      apiKeys[presetId] = trimmed
      apiKey = trimmed
    } else {
      delete apiKeys[presetId]
      apiKey = ''
    }
  } else {
    apiKey = apiKeys[presetId] ?? ''
  }

  return {
    enabled: Boolean(raw?.enabled),
    providerId,
    presetId,
    apiKey,
    apiKeys,
    baseUrl:
      rawBaseUrl !== undefined
        ? rawBaseUrl || (presetId === 'custom' ? '' : preset.defaultBaseUrl)
        : preset.defaultBaseUrl,
    model:
      rawModel !== undefined
        ? rawModel || (presetId === 'custom' ? '' : preset.defaultModel)
        : preset.defaultModel,
    sessionOnly: Boolean(raw?.sessionOnly),
    tutorStyle,
    responseLanguage,
  }
}

function readRawStoredConfig(): { raw: string | null; fromSession: boolean } {
  const session = getStorageSafe('session')
  try {
    const sessionRaw = session?.getItem(AI_CONFIG_STORAGE_KEY) ?? null
    if (sessionRaw) {
      return { raw: sessionRaw, fromSession: true }
    }
  } catch {
    // Ignore storage read errors
  }

  const local = getStorageSafe('local')
  try {
    const localRaw = local?.getItem(AI_CONFIG_STORAGE_KEY) ?? null
    return { raw: localRaw, fromSession: false }
  } catch {
    return { raw: null, fromSession: false }
  }
}

export function loadAiConfig(): AiProviderConfig {
  const { raw, fromSession } = readRawStoredConfig()
  if (!raw) {
    return { ...DEFAULT_AI_CONFIG }
  }
  try {
    const parsed = JSON.parse(raw) as Partial<AiProviderConfig>
    return normalizeAiConfig({
      ...parsed,
      sessionOnly: fromSession ? true : Boolean(parsed.sessionOnly),
    })
  } catch {
    return { ...DEFAULT_AI_CONFIG }
  }
}

export function saveAiConfig(config: AiProviderConfig): AiProviderConfig {
  const normalized = normalizeAiConfig(config)
  const serialized = JSON.stringify(normalized)
  const local = getStorageSafe('local')
  const session = getStorageSafe('session')

  if (normalized.sessionOnly) {
    try {
      session?.setItem(AI_CONFIG_STORAGE_KEY, serialized)
    } catch {
      // Ignore quota / privacy errors
    }
    try {
      local?.removeItem(AI_CONFIG_STORAGE_KEY)
    } catch {
      // Ignore errors
    }
  } else {
    try {
      local?.setItem(AI_CONFIG_STORAGE_KEY, serialized)
    } catch {
      // Ignore quota / privacy errors
    }
    try {
      session?.removeItem(AI_CONFIG_STORAGE_KEY)
    } catch {
      // Ignore errors
    }
  }

  notifyAiConfigChange()
  return normalized
}

export function clearAiConfig(): void {
  const local = getStorageSafe('local')
  const session = getStorageSafe('session')
  try {
    local?.removeItem(AI_CONFIG_STORAGE_KEY)
  } catch {
    // Ignore errors
  }
  try {
    session?.removeItem(AI_CONFIG_STORAGE_KEY)
  } catch {
    // Ignore errors
  }
  notifyAiConfigChange()
}

export function validateAiConfig(config: AiProviderConfig): string | null {
  const preset = getAiProviderPreset(config.presetId)

  if (!config.model.trim()) {
    return 'Please specify a model name.'
  }

  if (config.providerId === 'openai-compat' && !config.baseUrl.trim()) {
    return 'Please enter a Base URL for your OpenAI-compatible endpoint.'
  }

  if (
    config.baseUrl.trim() &&
    !/^(https?:\/\/.+|\/.+)/i.test(config.baseUrl.trim())
  ) {
    return 'Base URL must start with http://, https://, or /.'
  }

  if (preset.requiresApiKey && !config.apiKey.trim()) {
    return `An API key is required for ${preset.name}.`
  }

  return null
}

/**
 * Returns true only when an AI provider is explicitly enabled and has all required settings.
 * All AI UI entry points across the app should gate on this helper so nothing is shown until configured.
 */
export function isAiConfigured(
  config: AiProviderConfig = loadAiConfig(),
): boolean {
  if (!config.enabled) return false
  return validateAiConfig(config) === null
}

export function resolveAiResponseLanguage(
  config: AiProviderConfig,
  appLanguage: SupportedLocale,
): SupportedLocale {
  return config.responseLanguage === 'auto'
    ? appLanguage
    : config.responseLanguage
}

let cachedStorageKey: string | null = null
let cachedSnapshot: AiProviderConfig = DEFAULT_AI_CONFIG

function getCachedAiConfigSnapshot(): AiProviderConfig {
  const { raw, fromSession } = readRawStoredConfig()
  const cacheKey = `${fromSession ? 's' : 'l'}:${raw ?? ''}`
  if (cacheKey === cachedStorageKey) {
    return cachedSnapshot
  }
  cachedStorageKey = cacheKey
  cachedSnapshot = loadAiConfig()
  return cachedSnapshot
}

function subscribeWithWindowStorage(listener: () => void): () => void {
  const unsubInternal = subscribeAiConfigChange(listener)
  if (typeof window === 'undefined') {
    return unsubInternal
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === AI_CONFIG_STORAGE_KEY) {
      listener()
    }
  }
  window.addEventListener('storage', onStorage)
  return () => {
    unsubInternal()
    window.removeEventListener('storage', onStorage)
  }
}

export function useAiConfig(): AiProviderConfig {
  return useSyncExternalStore(
    subscribeWithWindowStorage,
    getCachedAiConfigSnapshot,
    () => DEFAULT_AI_CONFIG,
  )
}

export function useIsAiConfigured(): boolean {
  const config = useAiConfig()
  return isAiConfigured(config)
}
