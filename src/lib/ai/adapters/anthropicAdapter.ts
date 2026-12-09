import { runStreamConnectionTest } from '@/lib/ai/adapters/testHelper'
import { validateAiConfig } from '@/lib/ai/config'
import {
  AiProviderError,
  createHttpAiError,
  normalizeBaseUrl,
  normalizeFetchError,
} from '@/lib/ai/errors'
import {
  mergeAndSortFetchedModels,
  type FetchedModelEntry,
} from '@/lib/ai/models'
import { parseSseStream } from '@/lib/ai/sse'
import type {
  AiChatRequest,
  AiConnectionTestResult,
  AiModelOption,
  AiProviderAdapter,
  AiProviderConfig,
} from '@/lib/ai/types'

export const DEFAULT_ANTHROPIC_BASE_URL = 'https://api.anthropic.com/v1'
export const ANTHROPIC_API_VERSION = '2023-06-01'
const DEFAULT_ANTHROPIC_MAX_TOKENS = 2048

function buildAnthropicMessagesUrl(baseUrl: string): string {
  const normalized = normalizeBaseUrl(baseUrl)
  if (/\/messages$/i.test(normalized)) {
    return normalized
  }
  return `${normalized}/messages`
}

export function buildAnthropicRequest(req: AiChatRequest): {
  url: string
  headers: Record<string, string>
  body: Record<string, unknown>
} {
  const { config } = req
  const baseUrl = config.baseUrl.trim() || DEFAULT_ANTHROPIC_BASE_URL
  const url = buildAnthropicMessagesUrl(baseUrl)

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-api-key': config.apiKey.trim(),
    'anthropic-version': ANTHROPIC_API_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true',
  }

  const systemParts: string[] = []
  const messages: Array<{ role: 'user' | 'assistant'; content: string }> = []

  for (const msg of req.messages) {
    if (msg.role === 'system') {
      if (msg.content.trim()) {
        systemParts.push(msg.content)
      }
      continue
    }
    messages.push({
      role: msg.role,
      content: msg.content,
    })
  }

  const body: Record<string, unknown> = {
    model: config.model.trim(),
    max_tokens: req.maxTokens ?? DEFAULT_ANTHROPIC_MAX_TOKENS,
    stream: true,
    messages,
  }

  if (systemParts.length > 0) {
    body.system = systemParts.join('\n\n')
  }

  if (req.temperature !== undefined) {
    body.temperature = req.temperature
  }

  return { url, headers, body }
}

export function createAnthropicAdapter(): AiProviderAdapter {
  const adapter: AiProviderAdapter = {
    id: 'anthropic',
    name: 'Anthropic Claude',
    description:
      'Direct browser streaming adapter for the Anthropic Claude Messages API.',

    async *streamChat(
      req: AiChatRequest,
      signal?: AbortSignal,
    ): AsyncGenerator<string, void, unknown> {
      const validationError = validateAiConfig({
        ...req.config,
        providerId: 'anthropic',
        presetId: 'anthropic',
      })
      if (validationError) {
        throw new AiProviderError(validationError, 'config')
      }

      const { url, headers, body } = buildAnthropicRequest(req)

      let response: Response
      try {
        response = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal,
        })
      } catch (err) {
        throw normalizeFetchError(err, req.config, 'Anthropic Claude')
      }

      if (!response.ok) {
        throw await createHttpAiError(response, 'Anthropic Claude')
      }

      if (!response.body) {
        throw new AiProviderError(
          'Anthropic Claude returned an empty response body.',
          'stream',
        )
      }

      for await (const event of parseSseStream(response.body, signal)) {
        const data = event.data.trim()
        if (!data) continue

        let parsed: {
          type?: string
          delta?: { type?: string; text?: string }
          error?: { message?: string }
        }
        try {
          parsed = JSON.parse(data)
        } catch {
          continue
        }

        if (event.event === 'error' || parsed.type === 'error') {
          throw new AiProviderError(
            parsed.error?.message || 'Anthropic streaming error.',
            'stream',
          )
        }

        if (event.event === 'message_stop' || parsed.type === 'message_stop') {
          break
        }

        if (
          parsed.type === 'content_block_delta' &&
          parsed.delta?.type === 'text_delta' &&
          typeof parsed.delta.text === 'string' &&
          parsed.delta.text.length > 0
        ) {
          yield parsed.delta.text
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
      const apiKey = config.apiKey.trim()
      if (!apiKey) {
        throw new AiProviderError(
          'Enter your Anthropic Claude API key to fetch available models.',
          'config',
        )
      }

      const rawBaseUrl = normalizeBaseUrl(
        config.baseUrl.trim() || DEFAULT_ANTHROPIC_BASE_URL,
      ).replace(/\/messages$/i, '')
      const url = `${rawBaseUrl}/models?limit=100`

      let response: Response
      try {
        response = await fetch(url, {
          method: 'GET',
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': ANTHROPIC_API_VERSION,
            'anthropic-dangerous-direct-browser-access': 'true',
          },
          signal,
        })
      } catch (err) {
        throw normalizeFetchError(err, config, 'Anthropic Claude')
      }

      if (!response.ok) {
        throw await createHttpAiError(response, 'Anthropic Claude')
      }

      const json = (await response.json()) as {
        data?: Array<{
          id?: unknown
          display_name?: unknown
          created_at?: unknown
        }>
      }
      const items = Array.isArray(json?.data) ? json.data : []

      const entries: FetchedModelEntry[] = []
      for (const item of items) {
        const id = typeof item?.id === 'string' ? item.id.trim() : ''
        if (!id) continue
        const parsedDate =
          typeof item.created_at === 'string'
            ? Date.parse(item.created_at)
            : NaN
        entries.push({
          id,
          label:
            typeof item.display_name === 'string' && item.display_name.trim()
              ? item.display_name.trim()
              : undefined,
          sortDate: Number.isFinite(parsedDate) ? parsedDate : undefined,
          source: 'fetched',
        })
      }

      return mergeAndSortFetchedModels(entries, config.presetId)
    },
  }

  return adapter
}
