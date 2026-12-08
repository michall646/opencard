import type { SupportedLocale } from '@/lib/settingsStore'

export type AiAdapterId = 'openai-compat' | 'gemini' | 'anthropic'

export type AiProviderPresetId =
  | 'openai'
  | 'gemini'
  | 'anthropic'
  | 'openrouter'
  | 'groq'
  | 'mistral'
  | 'deepseek'
  | 'ollama'
  | 'lmstudio'
  | 'custom'

export type AiTutorStyle = 'socratic' | 'concise' | 'detailed'

export type AiResponseLanguage = 'auto' | SupportedLocale

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface AiProviderConfig {
  enabled: boolean
  providerId: AiAdapterId
  presetId: AiProviderPresetId
  apiKey: string
  baseUrl: string
  model: string
  /** When true, config and API key are stored only in sessionStorage and never in localStorage. */
  sessionOnly: boolean
  tutorStyle: AiTutorStyle
  /** 'auto' defaults to settings.language from settingsStore. */
  responseLanguage: AiResponseLanguage
}

export interface AiChatRequest {
  config: AiProviderConfig
  messages: AiChatMessage[]
  temperature?: number
  maxTokens?: number
  /** Optional hint requesting structured JSON output from the provider. */
  jsonMode?: boolean
}

export interface AiConnectionTestResult {
  ok: boolean
  error?: string
  latencyMs?: number
  model?: string
}

export interface AiProviderAdapter {
  readonly id: AiAdapterId
  readonly name: string
  readonly description: string
  streamChat(
    req: AiChatRequest,
    signal?: AbortSignal,
  ): AsyncGenerator<string, void, unknown>
  testConnection(
    config: AiProviderConfig,
    signal?: AbortSignal,
  ): Promise<AiConnectionTestResult>
}

export interface AiProviderPreset {
  id: AiProviderPresetId
  adapterId: AiAdapterId
  name: string
  shortLabel: string
  description: string
  defaultBaseUrl: string
  defaultModel: string
  modelPresets: string[]
  requiresApiKey: boolean
  apiKeyPlaceholder: string
  docsUrl?: string
  corsHint?: string
}
