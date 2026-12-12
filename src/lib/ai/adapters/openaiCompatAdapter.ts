import { runStreamConnectionTest } from '@/lib/ai/adapters/testHelper'
import { validateAiConfig } from '@/lib/ai/config'
import {
  AiProviderError,
  createHttpAiError,
  normalizeBaseUrl,
  normalizeFetchError,
} from '@/lib/ai/errors'
import {
  isLikelyChatModel,
  mergeAndSortFetchedModels,
  type FetchedModelEntry,
} from '@/lib/ai/models'
import { getAiProviderPreset } from '@/lib/ai/presets'
import { parseSseStream } from '@/lib/ai/sse'
import type {
  AiChatRequest,
  AiConnectionTestResult,
  AiModelOption,
  AiProviderAdapter,
  AiProviderConfig,
} from '@/lib/ai/types'

let openCodeSessionId: string | null = null

function getOpenCodeSessionId(): string {
  if (!openCodeSessionId) {
    openCodeSessionId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `opencard-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  }
  return openCodeSessionId
}

function isOpenCodeProvider(
  presetId: AiProviderConfig['presetId'],
  baseUrl: string,
): boolean {
  return (
    presetId === 'opencode-go' ||
    presetId === 'opencode' ||
    /opencode\.ai/i.test(baseUrl)
  )
}

function buildChatCompletionsUrl(baseUrl: string): string {
  const normalized = normalizeBaseUrl(baseUrl)
  if (/\/chat\/completions$/i.test(normalized)) {
    return normalized
  }
  return `${normalized}/chat/completions`
}

export function buildOpenAiCompatModelsUrl(baseUrl: string): string {
  const normalized = normalizeBaseUrl(baseUrl)
  if (/\/chat\/completions$/i.test(normalized)) {
    return normalized.replace(/\/chat\/completions$/i, '/models')
  }
  if (/\/models$/i.test(normalized)) {
    return normalized
  }
  return `${normalized}/models`
}

function isMissingOpenCodeProxyResponse(response: Response): boolean {
  if (response.headers.get('x-opencode-log-id')) {
    return false
  }
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  if (response.ok && contentType.includes('text/html')) {
    return true
  }
  if (response.status === 404 || response.status === 405) {
    return !(
      contentType.includes('application/json') ||
      contentType.includes('text/event-stream')
    )
  }
  return false
}

export function resolveOpenCodeProxyUrl(
  url: string,
  proxyBaseOverride?: string,
): string | null {
  if (typeof window === 'undefined') return null
  const protocol = window.location?.protocol ?? ''
  if (!/^https?:$/i.test(protocol)) return null

  try {
    const parsed = new URL(url)
    if (parsed.origin !== 'https://opencode.ai') {
      return null
    }
    const rawProxyBase =
      proxyBaseOverride ??
      (typeof import.meta.env?.VITE_OPENCODE_PROXY_URL === 'string'
        ? import.meta.env.VITE_OPENCODE_PROXY_URL
        : '')
    const configuredProxy = rawProxyBase.trim().replace(/\/+$/, '')
    if (configuredProxy) {
      return `${configuredProxy}${parsed.pathname}${parsed.search}`
    }
    const basePrefix = (import.meta.env?.BASE_URL ?? '/').replace(/\/+$/, '')
    return `${basePrefix}/api/opencode${parsed.pathname}${parsed.search}`
  } catch {
    return null
  }
}

function isReasoningModel(model: string): boolean {
  const bare = model.includes('/') ? model.slice(model.lastIndexOf('/') + 1) : model
  return /^(o[134]|gpt-[56])($|[-.])/i.test(bare.trim())
}

export function buildOpenAiCompatRequest(req: AiChatRequest): {
  url: string
  headers: Record<string, string>
  body: Record<string, unknown>
} {
  const { config } = req
  const preset = getAiProviderPreset(config.presetId)
  const baseUrl = config.baseUrl.trim() || preset.defaultBaseUrl
  const url = buildChatCompletionsUrl(baseUrl)

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }

  const trimmedKey = config.apiKey.trim()
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`
  }

  if (
    config.presetId === 'openrouter' ||
    /openrouter\.ai/i.test(baseUrl)
  ) {
    if (typeof window !== 'undefined' && window.location?.origin) {
      headers['HTTP-Referer'] = window.location.origin
    }
    headers['X-Title'] = 'openCard'
  }

  if (isOpenCodeProvider(config.presetId, baseUrl)) {
    headers['x-opencode-session'] = req.sessionId || getOpenCodeSessionId()
  }

  const reasoning = isReasoningModel(config.model)
  const body: Record<string, unknown> = {
    model: config.model.trim(),
    messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
    stream: true,
  }

  if (req.temperature !== undefined && !reasoning) {
    body.temperature = req.temperature
  }

  if (req.maxTokens !== undefined) {
    if (reasoning) {
      body.max_completion_tokens = req.maxTokens
    } else {
      body.max_tokens = req.maxTokens
    }
  }

  if (req.jsonMode) {
    body.response_format = { type: 'json_object' }
  }

  return { url, headers, body }
}

export function createOpenAiCompatAdapter(): AiProviderAdapter {
  const adapter: AiProviderAdapter = {
    id: 'openai-compat',
    name: 'OpenAI-Compatible',
    description:
      'Works with OpenAI, OpenRouter, Groq, Mistral, DeepSeek, Ollama, LM Studio, and custom OpenAI-compatible endpoints.',

    async *streamChat(
      req: AiChatRequest,
      signal?: AbortSignal,
    ): AsyncGenerator<string, void, unknown> {
      const validationError = validateAiConfig(req.config)
      if (validationError) {
        throw new AiProviderError(validationError, 'config')
      }

      const preset = getAiProviderPreset(req.config.presetId)
      const providerLabel = preset.name
      const { url, headers, body } = buildOpenAiCompatRequest(req)

      const proxyUrl = resolveOpenCodeProxyUrl(url)
      const requestInit: RequestInit = {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
      }

      let response: Response
      try {
        if (proxyUrl) {
          response = await fetch(proxyUrl, requestInit)
          // If hosted on a static server without /api/opencode proxy, fall back to direct upstream URL.
          if (isMissingOpenCodeProxyResponse(response)) {
            response = await fetch(url, requestInit)
          }
        } else {
          response = await fetch(url, requestInit)
          if (
            /(?:^|\/)api\/opencode\//i.test(url) &&
            isMissingOpenCodeProxyResponse(response)
          ) {
            const directUrl = url.replace(
              /^.*?\/api\/opencode(?=\/)/i,
              'https://opencode.ai',
            )
            response = await fetch(directUrl, requestInit)
          }
        }
      } catch (err) {
        throw normalizeFetchError(err, req.config, providerLabel)
      }

      if (!response.ok) {
        throw await createHttpAiError(response, providerLabel)
      }

      const contentType = response.headers.get('content-type') ?? ''
      if (
        contentType.includes('application/json') &&
        !contentType.includes('text/event-stream')
      ) {
        const json = (await response.json()) as {
          error?: { message?: string }
          choices?: Array<{ message?: { content?: string } }>
        }
        if (json.error?.message) {
          throw new AiProviderError(json.error.message, 'stream')
        }
        const content = json.choices?.[0]?.message?.content
        if (typeof content === 'string' && content.length > 0) {
          yield content
        }
        return
      }

      if (!response.body) {
        throw new AiProviderError(
          `${providerLabel} returned an empty response body.`,
          'stream',
        )
      }

      for await (const event of parseSseStream(response.body, signal)) {
        const data = event.data.trim()
        if (!data) continue
        if (data === '[DONE]') break

        let parsed: {
          error?: { message?: string }
          choices?: Array<{
            delta?: { content?: string | null }
            message?: { content?: string | null }
          }>
        }
        try {
          parsed = JSON.parse(data)
        } catch {
          continue
        }

        if (parsed.error?.message) {
          throw new AiProviderError(parsed.error.message, 'stream')
        }

        const delta =
          parsed.choices?.[0]?.delta?.content ??
          parsed.choices?.[0]?.message?.content
        if (typeof delta === 'string' && delta.length > 0) {
          yield delta
        }
      }
    },

    testConnection(
      config: AiProviderConfig,
      signal?: AbortSignal,
    ): Promise<AiConnectionTestResult> {
      return runStreamConnectionTest(adapter, config, signal)
    },

    async listModels(
      config: AiProviderConfig,
      signal?: AbortSignal,
    ): Promise<AiModelOption[]> {
      const preset = getAiProviderPreset(config.presetId)
      const providerLabel = preset.name
      const baseUrl = config.baseUrl.trim() || preset.defaultBaseUrl

      if (!baseUrl) {
        throw new AiProviderError(
          'Please enter a Base URL to fetch models.',
          'config',
        )
      }
      if (!/^(https?:\/\/.+|\/.+)/i.test(baseUrl)) {
        throw new AiProviderError(
          'Base URL must start with http://, https://, or /.',
          'config',
        )
      }

      const trimmedKey = config.apiKey.trim()
      if (
        preset.requiresApiKey &&
        !preset.publicModelsCatalog &&
        !trimmedKey
      ) {
        throw new AiProviderError(
          `Enter your ${providerLabel} API key to fetch available models.`,
          'config',
        )
      }

      const url = buildOpenAiCompatModelsUrl(baseUrl)
      const headers: Record<string, string> = {}
      if (trimmedKey) {
        headers.Authorization = `Bearer ${trimmedKey}`
      }
      if (
        config.presetId === 'openrouter' ||
        /openrouter\.ai/i.test(baseUrl)
      ) {
        if (typeof window !== 'undefined' && window.location?.origin) {
          headers['HTTP-Referer'] = window.location.origin
        }
        headers['X-Title'] = 'openCard'
      }

      let response: Response
      try {
        response = await fetch(url, {
          method: 'GET',
          headers,
          signal,
        })
      } catch (err) {
        throw normalizeFetchError(err, config, providerLabel)
      }

      if (!response.ok) {
        throw await createHttpAiError(response, providerLabel)
      }

      const json = (await response.json()) as
        | RawOpenAiModelItem[]
        | { data?: RawOpenAiModelItem[]; models?: RawOpenAiModelItem[] }
      const rawItems = Array.isArray(json)
        ? json
        : Array.isArray(json?.data)
          ? json.data
          : Array.isArray(json?.models)
            ? json.models
            : []

      const entries: FetchedModelEntry[] = []
      for (const item of rawItems) {
        const id = typeof item?.id === 'string' ? item.id.trim() : ''
        if (!id) continue
        const outputModalities = Array.isArray(item.modalities?.output)
          ? item.modalities.output
          : undefined
        if (
          !isLikelyChatModel(id, {
            type: typeof item.type === 'string' ? item.type : undefined,
            outputModalities,
          })
        ) {
          continue
        }

        const label =
          typeof item.name === 'string' && item.name.trim()
            ? item.name.trim()
            : typeof item.display_name === 'string' && item.display_name.trim()
              ? item.display_name.trim()
              : undefined
        const description =
          typeof item.description === 'string' && item.description.trim()
            ? item.description.trim()
            : undefined
        const contextLength =
          typeof item.context_length === 'number'
            ? item.context_length
            : typeof item.context_window === 'number'
              ? item.context_window
              : typeof item.max_context_length === 'number'
                ? item.max_context_length
                : typeof item.limit?.context === 'number'
                  ? item.limit.context
                  : undefined

        let sortDate: number | undefined
        if (typeof item.release_date === 'string' && item.release_date) {
          const parsedDate = Date.parse(item.release_date)
          if (Number.isFinite(parsedDate)) {
            sortDate = parsedDate
          }
        } else if (typeof item.created === 'number' && item.created > 0) {
          sortDate =
            item.created < 1e12 ? item.created * 1000 : item.created
        }

        entries.push({
          id,
          label,
          description,
          contextLength,
          sortDate,
          source: 'fetched',
        })
      }

      return mergeAndSortFetchedModels(entries, config.presetId)
    },
  }

  return adapter
}

interface RawOpenAiModelItem {
  id?: unknown
  name?: unknown
  display_name?: unknown
  description?: unknown
  type?: unknown
  created?: unknown
  release_date?: unknown
  context_length?: unknown
  context_window?: unknown
  max_context_length?: unknown
  limit?: { context?: unknown }
  modalities?: { output?: string[] }
}
