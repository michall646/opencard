import { runStreamConnectionTest } from '@/lib/ai/adapters/testHelper'
import { validateAiConfig } from '@/lib/ai/config'
import {
  AiProviderError,
  createHttpAiError,
  normalizeBaseUrl,
  normalizeFetchError,
} from '@/lib/ai/errors'
import { parseSseStream } from '@/lib/ai/sse'
import type {
  AiChatRequest,
  AiConnectionTestResult,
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
  }

  return adapter
}
