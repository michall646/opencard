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
import { parseSseStream } from '@/lib/ai/sse'
import type {
  AiChatRequest,
  AiConnectionTestResult,
  AiModelOption,
  AiProviderAdapter,
  AiProviderConfig,
} from '@/lib/ai/types'

export const DEFAULT_GEMINI_BASE_URL =
  'https://generativelanguage.googleapis.com/v1beta'

export function buildGeminiRequest(req: AiChatRequest): {
  url: string
  headers: Record<string, string>
  body: Record<string, unknown>
} {
  const { config } = req
  const baseUrl = normalizeBaseUrl(
    config.baseUrl.trim() || DEFAULT_GEMINI_BASE_URL,
  )
  const model = config.model.trim().replace(/^models\//, '')
  const url = `${baseUrl}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-goog-api-key': config.apiKey.trim(),
  }

  const systemParts: string[] = []
  const contents: Array<{
    role: 'user' | 'model'
    parts: Array<{ text: string }>
  }> = []

  for (const msg of req.messages) {
    if (msg.role === 'system') {
      if (msg.content.trim()) {
        systemParts.push(msg.content)
      }
      continue
    }
    contents.push({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: msg.content }],
    })
  }

  const body: Record<string, unknown> = {
    contents,
  }

  if (systemParts.length > 0) {
    body.systemInstruction = {
      parts: [{ text: systemParts.join('\n\n') }],
    }
  }

  const generationConfig: Record<string, unknown> = {}
  if (req.temperature !== undefined) {
    generationConfig.temperature = req.temperature
  }
  if (req.maxTokens !== undefined) {
    generationConfig.maxOutputTokens = req.maxTokens
  }
  if (req.jsonMode) {
    generationConfig.responseMimeType = 'application/json'
  }
  if (Object.keys(generationConfig).length > 0) {
    body.generationConfig = generationConfig
  }

  return { url, headers, body }
}

export function createGeminiAdapter(): AiProviderAdapter {
  const adapter: AiProviderAdapter = {
    id: 'gemini',
    name: 'Google Gemini',
    description:
      'Direct browser streaming adapter for the Google Gemini REST API.',

    async *streamChat(
      req: AiChatRequest,
      signal?: AbortSignal,
    ): AsyncGenerator<string, void, unknown> {
      const validationError = validateAiConfig({
        ...req.config,
        providerId: 'gemini',
        presetId: 'gemini',
      })
      if (validationError) {
        throw new AiProviderError(validationError, 'config')
      }

      const { url, headers, body } = buildGeminiRequest(req)

      let response: Response
      try {
        response = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal,
        })
      } catch (err) {
        throw normalizeFetchError(err, req.config, 'Google Gemini')
      }

      if (!response.ok) {
        throw await createHttpAiError(response, 'Google Gemini')
      }

      if (!response.body) {
        throw new AiProviderError(
          'Google Gemini returned an empty response body.',
          'stream',
        )
      }

      for await (const event of parseSseStream(response.body, signal)) {
        const data = event.data.trim()
        if (!data || data === '[DONE]') continue

        let parsed: {
          error?: { message?: string }
          candidates?: Array<{
            content?: {
              parts?: Array<{ text?: string }>
            }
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

        const parts = parsed.candidates?.[0]?.content?.parts
        if (Array.isArray(parts)) {
          for (const part of parts) {
            if (typeof part.text === 'string' && part.text.length > 0) {
              yield part.text
            }
          }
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
          'Enter your Google Gemini API key to fetch available models.',
          'config',
        )
      }

      const baseUrl = normalizeBaseUrl(
        config.baseUrl.trim() || DEFAULT_GEMINI_BASE_URL,
      )
      const url = `${baseUrl}/models?pageSize=100`

      let response: Response
      try {
        response = await fetch(url, {
          method: 'GET',
          headers: {
            'x-goog-api-key': apiKey,
          },
          signal,
        })
      } catch (err) {
        throw normalizeFetchError(err, config, 'Google Gemini')
      }

      if (!response.ok) {
        throw await createHttpAiError(response, 'Google Gemini')
      }

      const json = (await response.json()) as {
        models?: Array<{
          name?: unknown
          displayName?: unknown
          description?: unknown
          inputTokenLimit?: unknown
          supportedGenerationMethods?: unknown
        }>
      }
      const items = Array.isArray(json?.models) ? json.models : []

      const entries: FetchedModelEntry[] = []
      for (const item of items) {
        const rawName = typeof item?.name === 'string' ? item.name.trim() : ''
        if (!rawName) continue
        const id = rawName.replace(/^models\//, '')
        if (Array.isArray(item.supportedGenerationMethods)) {
          const supportsChat = item.supportedGenerationMethods.some(
            (m) => m === 'generateContent',
          )
          if (!supportsChat) continue
        }
        if (!isLikelyChatModel(id)) continue

        entries.push({
          id,
          label:
            typeof item.displayName === 'string' && item.displayName.trim()
              ? item.displayName.trim()
              : undefined,
          description:
            typeof item.description === 'string' && item.description.trim()
              ? item.description.trim()
              : undefined,
          contextLength:
            typeof item.inputTokenLimit === 'number'
              ? item.inputTokenLimit
              : undefined,
          source: 'fetched',
        })
      }

      return mergeAndSortFetchedModels(entries, config.presetId)
    },
  }

  return adapter
}
