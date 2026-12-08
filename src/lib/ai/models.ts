import { normalizeBaseUrl } from '@/lib/ai/errors'
import { getAiProviderPreset } from '@/lib/ai/presets'
import type {
  AiModelOption,
  AiProviderConfig,
  AiProviderPresetId,
} from '@/lib/ai/types'

const NON_CHAT_MODEL_RE =
  /(^|[-_/])(embedding|embed|whisper|tts|transcribe|dall-e|gpt-image|imagine-image|imagine-video|moderation|realtime|audio-preview|prompt-guard|safeguard|orpheus|sora|babbage|davinci|nano-banana|imagen|veo|aqa)($|[-_/.:])/i

const ALLOWED_MODEL_TYPES = new Set(['chat', 'language', 'model'])

export function isLikelyChatModel(
  id: string,
  meta?: { type?: string; outputModalities?: string[] },
): boolean {
  const trimmed = id.trim()
  if (!trimmed) return false
  if (/:batch$/i.test(trimmed)) return false

  if (meta?.type) {
    const normalizedType = meta.type.trim().toLowerCase()
    if (normalizedType && !ALLOWED_MODEL_TYPES.has(normalizedType)) {
      return false
    }
  }

  if (
    Array.isArray(meta?.outputModalities) &&
    meta.outputModalities.length > 0 &&
    !meta.outputModalities.some((m) => m.trim().toLowerCase() === 'text')
  ) {
    return false
  }

  if (NON_CHAT_MODEL_RE.test(trimmed)) {
    return false
  }

  return true
}

export interface FetchedModelEntry extends AiModelOption {
  sortDate?: number
}

export function mergeAndSortFetchedModels(
  fetched: FetchedModelEntry[],
  presetId: AiProviderPresetId,
): AiModelOption[] {
  const preset = getAiProviderPreset(presetId)
  const recommendedIndex = new Map<string, number>()
  const recommendedMeta = new Map<
    string,
    { label: string; badge?: string }
  >()
  preset.recommendedModels.forEach((m, idx) => {
    recommendedIndex.set(m.id, idx)
    recommendedMeta.set(m.id, { label: m.label, badge: m.badge })
  })

  const deduped = new Map<string, FetchedModelEntry>()
  for (const item of fetched) {
    const id = item.id.trim()
    if (!id || deduped.has(id)) continue

    const rec = recommendedMeta.get(id)
    const isFree = /(:free|-free)$/i.test(id)
    const badge = rec?.badge ?? item.badge ?? (isFree ? 'Free' : undefined)
    const label = item.label?.trim() || rec?.label

    deduped.set(id, {
      id,
      ...(label ? { label } : {}),
      ...(item.description?.trim()
        ? { description: item.description.trim() }
        : {}),
      ...(typeof item.contextLength === 'number' &&
      Number.isFinite(item.contextLength) &&
      item.contextLength > 0
        ? { contextLength: item.contextLength }
        : {}),
      ...(badge ? { badge } : {}),
      source: 'fetched',
      sortDate: item.sortDate,
    })
  }

  const sorted = Array.from(deduped.values()).sort((a, b) => {
    const aRecIdx = recommendedIndex.get(a.id)
    const bRecIdx = recommendedIndex.get(b.id)
    if (aRecIdx !== undefined && bRecIdx !== undefined) {
      return aRecIdx - bRecIdx
    }
    if (aRecIdx !== undefined) return -1
    if (bRecIdx !== undefined) return 1

    const aDate = a.sortDate ?? 0
    const bDate = b.sortDate ?? 0
    if (aDate !== bDate) {
      return bDate - aDate
    }

    return a.id.localeCompare(b.id)
  })

  return sorted.map(({ sortDate: _sortDate, ...rest }) => rest)
}

export function formatContextLength(tokens?: number): string | null {
  if (typeof tokens !== 'number' || !Number.isFinite(tokens) || tokens <= 0) {
    return null
  }
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000
    const formatted = Number.isInteger(m) ? String(m) : m.toFixed(1).replace(/\.0$/, '')
    return `${formatted}M ctx`
  }
  if (tokens >= 1_000) {
    return `${Math.round(tokens / 1_000)}K ctx`
  }
  return `${tokens} ctx`
}

const MODEL_CACHE_TTL_MS = 5 * 60 * 1000

interface CacheEntry {
  models: AiModelOption[]
  expiresAt: number
}

const modelsCache = new Map<string, CacheEntry>()

export function buildModelsCacheKey(config: AiProviderConfig): string {
  const preset = getAiProviderPreset(config.presetId)
  const baseUrl = normalizeBaseUrl(
    config.baseUrl.trim() || preset.defaultBaseUrl,
  )
  const authMode = config.apiKey.trim() ? 'auth' : 'anon'
  return `${config.presetId}|${config.providerId}|${baseUrl}|${authMode}`
}

export function getCachedModels(
  config: AiProviderConfig,
): AiModelOption[] | null {
  const key = buildModelsCacheKey(config)
  const entry = modelsCache.get(key)
  if (!entry) return null
  if (Date.now() > entry.expiresAt) {
    modelsCache.delete(key)
    return null
  }
  return entry.models
}

export function setCachedModels(
  config: AiProviderConfig,
  models: AiModelOption[],
): void {
  const key = buildModelsCacheKey(config)
  modelsCache.set(key, {
    models,
    expiresAt: Date.now() + MODEL_CACHE_TTL_MS,
  })
}

export function clearAiModelsCache(): void {
  modelsCache.clear()
}
