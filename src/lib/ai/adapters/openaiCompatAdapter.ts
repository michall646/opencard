import { runStreamConnectionTest } from '@/lib/ai/adapters/testHelper'
import { validateAiConfig } from '@/lib/ai/config'
import {
  AiProviderError,
  createHttpAiError,
  normalizeBaseUrl,
  normalizeFetchError,
} from '@/lib/ai/errors'
import { getAiProviderPreset } from '@/lib/ai/presets'
import { parseSseStream } from '@/lib/ai/sse'
import type {
  AiChatRequest,
  AiConnectionTestResult,
  AiProviderAdapter,
  AiProviderConfig,
} from '@/lib/ai/types'

function buildChatCompletionsUrl(baseUrl: string): string {
  const normalized = normalizeBaseUrl(baseUrl)
  if (/\/chat\/completions$/i.test(normalized)) {
    return normalized
  }
  return `${normalized}/chat/completions`
}

function isReasoningModel(model: string): boolean {
  const bare = model.includes('/') ? model.slice(model.lastIndexOf('/') + 1) : model
  return /^o[134]($|-)/i.test(bare.trim())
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

      let response: Response
      try {
        response = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal,
        })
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
  }

  return adapter
}
