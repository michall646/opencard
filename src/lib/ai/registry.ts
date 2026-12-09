import { createAnthropicAdapter } from '@/lib/ai/adapters/anthropicAdapter'
import { createGeminiAdapter } from '@/lib/ai/adapters/geminiAdapter'
import { createOpenAiCompatAdapter } from '@/lib/ai/adapters/openaiCompatAdapter'
import { isAiConfigured, loadAiConfig } from '@/lib/ai/config'
import { AiProviderError } from '@/lib/ai/errors'
import {
  clearAiModelsCache,
  getCachedModels,
  setCachedModels,
} from '@/lib/ai/models'
import type {
  AiAdapterId,
  AiChatMessage,
  AiChatRequest,
  AiConnectionTestResult,
  AiModelOption,
  AiProviderAdapter,
  AiProviderConfig,
} from '@/lib/ai/types'

export { clearAiModelsCache }

export function getAiAdapters(): AiProviderAdapter[] {
  return [
    createOpenAiCompatAdapter(),
    createGeminiAdapter(),
    createAnthropicAdapter(),
  ]
}

export function getAiAdapterById(
  id: AiAdapterId | string | null | undefined,
): AiProviderAdapter | null {
  if (!id) return null
  return getAiAdapters().find((a) => a.id === id) ?? null
}

export function getActiveAiAdapter(
  config: AiProviderConfig = loadAiConfig(),
): AiProviderAdapter | null {
  if (!isAiConfigured(config)) return null
  return getAiAdapterById(config.providerId)
}

export async function* streamAiChat(
  params: {
    messages: AiChatMessage[]
    temperature?: number
    maxTokens?: number
    jsonMode?: boolean
    config?: AiProviderConfig
  },
  signal?: AbortSignal,
): AsyncGenerator<string, void, unknown> {
  const config = params.config ?? loadAiConfig()
  const adapter = getAiAdapterById(config.providerId)
  if (!adapter) {
    throw new AiProviderError(
      `Unsupported AI provider adapter: ${config.providerId}`,
      'config',
    )
  }

  const req: AiChatRequest = {
    config,
    messages: params.messages,
    temperature: params.temperature,
    maxTokens: params.maxTokens,
    jsonMode: params.jsonMode,
  }

  yield* adapter.streamChat(req, signal)
}

export async function completeAiChat(
  params: {
    messages: AiChatMessage[]
    temperature?: number
    maxTokens?: number
    jsonMode?: boolean
    config?: AiProviderConfig
  },
  signal?: AbortSignal,
): Promise<string> {
  let output = ''
  for await (const chunk of streamAiChat(params, signal)) {
    output += chunk
  }
  return output
}

export async function testAiProviderConnection(
  config: AiProviderConfig,
  signal?: AbortSignal,
): Promise<AiConnectionTestResult> {
  const adapter = getAiAdapterById(config.providerId)
  if (!adapter) {
    return {
      ok: false,
      error: `Unsupported AI provider adapter: ${config.providerId}`,
    }
  }
  return adapter.testConnection(config, signal)
}

export async function fetchAiProviderModels(
  config: AiProviderConfig,
  options?: { signal?: AbortSignal; forceRefresh?: boolean },
): Promise<AiModelOption[]> {
  if (!options?.forceRefresh) {
    const cached = getCachedModels(config)
    if (cached) {
      return cached
    }
  }

  const adapter = getAiAdapterById(config.providerId)
  if (!adapter) {
    throw new AiProviderError(
      `Unsupported AI provider adapter: ${config.providerId}`,
      'config',
    )
  }

  const models = await adapter.listModels(config, options?.signal)
  if (models.length > 0) {
    setCachedModels(config, models)
  }
  return models
}
