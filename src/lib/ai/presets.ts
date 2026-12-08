import type {
  AiAdapterId,
  AiProviderPreset,
  AiProviderPresetId,
  AiTutorStyle,
} from '@/lib/ai/types'

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'openai',
    adapterId: 'openai-compat',
    name: 'OpenAI',
    shortLabel: 'OpenAI',
    description: 'Direct OpenAI API (GPT-4o, GPT-4.1, o4-mini).',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    modelPresets: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4.1'],
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-...',
    docsUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'gemini',
    adapterId: 'gemini',
    name: 'Google Gemini',
    shortLabel: 'Gemini',
    description: 'Direct browser Google Gemini REST API.',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    modelPresets: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    requiresApiKey: true,
    apiKeyPlaceholder: 'AIza...',
    docsUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'anthropic',
    adapterId: 'anthropic',
    name: 'Anthropic Claude',
    shortLabel: 'Anthropic',
    description: 'Direct browser Claude Messages API.',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-20250514',
    modelPresets: [
      'claude-sonnet-4-20250514',
      'claude-3-5-haiku-latest',
      'claude-3-7-sonnet-latest',
    ],
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-ant-...',
    docsUrl: 'https://console.anthropic.com/settings/keys',
  },
  {
    id: 'openrouter',
    adapterId: 'openai-compat',
    name: 'OpenRouter',
    shortLabel: 'OpenRouter',
    description: 'One key for hundreds of models via OpenAI-compatible API.',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    modelPresets: [
      'openai/gpt-4o-mini',
      'anthropic/claude-3.5-haiku',
      'google/gemini-2.5-flash',
      'meta-llama/llama-3.3-70b-instruct',
    ],
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-or-v1-...',
    docsUrl: 'https://openrouter.ai/keys',
  },
  {
    id: 'groq',
    adapterId: 'openai-compat',
    name: 'Groq',
    shortLabel: 'Groq',
    description: 'Ultra-fast inference for Llama and Qwen models.',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    modelPresets: [
      'llama-3.3-70b-versatile',
      'llama-3.1-8b-instant',
      'qwen/qwen3-32b',
    ],
    requiresApiKey: true,
    apiKeyPlaceholder: 'gsk_...',
    docsUrl: 'https://console.groq.com/keys',
  },
  {
    id: 'mistral',
    adapterId: 'openai-compat',
    name: 'Mistral',
    shortLabel: 'Mistral',
    description: 'Direct Mistral AI chat completions endpoint.',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-small-latest',
    modelPresets: [
      'mistral-small-latest',
      'mistral-medium-latest',
      'mistral-large-latest',
    ],
    requiresApiKey: true,
    apiKeyPlaceholder: 'Mistral API key',
    docsUrl: 'https://console.mistral.ai/api-keys/',
  },
  {
    id: 'deepseek',
    adapterId: 'openai-compat',
    name: 'DeepSeek',
    shortLabel: 'DeepSeek',
    description: 'Direct DeepSeek OpenAI-compatible endpoint.',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    modelPresets: ['deepseek-chat', 'deepseek-reasoner'],
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-...',
    docsUrl: 'https://platform.deepseek.com/api_keys',
  },
  {
    id: 'ollama',
    adapterId: 'openai-compat',
    name: 'Ollama (Local)',
    shortLabel: 'Ollama',
    description: 'Run private local models on your own machine with no key.',
    defaultBaseUrl: 'http://localhost:11434/v1',
    defaultModel: 'llama3.2',
    modelPresets: ['llama3.2', 'qwen2.5:7b', 'gemma3:4b', 'mistral'],
    requiresApiKey: false,
    apiKeyPlaceholder: 'Optional (not required for local Ollama)',
    docsUrl: 'https://ollama.com',
    corsHint:
      'If browser requests are blocked by CORS, start Ollama with: OLLAMA_ORIGINS="*" ollama serve (or set OLLAMA_ORIGINS to your openCard URL).',
  },
  {
    id: 'lmstudio',
    adapterId: 'openai-compat',
    name: 'LM Studio (Local)',
    shortLabel: 'LM Studio',
    description: 'Connect to LM Studio Local Server with zero cloud usage.',
    defaultBaseUrl: 'http://localhost:1234/v1',
    defaultModel: 'local-model',
    modelPresets: ['local-model'],
    requiresApiKey: false,
    apiKeyPlaceholder: 'Optional (not required for LM Studio)',
    docsUrl: 'https://lmstudio.ai',
    corsHint:
      'Enable "CORS" in LM Studio → Developer → Local Server settings before connecting from the browser.',
  },
  {
    id: 'custom',
    adapterId: 'openai-compat',
    name: 'Custom OpenAI-Compatible',
    shortLabel: 'Custom',
    description:
      'Any OpenAI-compatible endpoint, self-hosted gateway, or reverse proxy.',
    defaultBaseUrl: '',
    defaultModel: '',
    modelPresets: [],
    requiresApiKey: false,
    apiKeyPlaceholder: 'Optional API key / Bearer token',
    corsHint:
      'Ensure your custom endpoint or reverse proxy returns Access-Control-Allow-Origin headers for this origin.',
  },
]

const PRESET_MAP = new Map<AiProviderPresetId, AiProviderPreset>(
  AI_PROVIDER_PRESETS.map((p) => [p.id, p]),
)

export function getAiProviderPreset(
  presetId: AiProviderPresetId,
): AiProviderPreset {
  return PRESET_MAP.get(presetId) ?? AI_PROVIDER_PRESETS[0]
}

export function isValidAiPresetId(value: unknown): value is AiProviderPresetId {
  return (
    typeof value === 'string' && PRESET_MAP.has(value as AiProviderPresetId)
  )
}

export function isValidAiAdapterId(value: unknown): value is AiAdapterId {
  return (
    value === 'openai-compat' || value === 'gemini' || value === 'anthropic'
  )
}

export const AI_TUTOR_STYLE_OPTIONS: Array<{
  id: AiTutorStyle
  label: string
  description: string
}> = [
  {
    id: 'socratic',
    label: 'Socratic',
    description: 'Guides you with progressive hints and questions first.',
  },
  {
    id: 'concise',
    label: 'Concise',
    description: 'Short, direct explanations and bullet-point takeaways.',
  },
  {
    id: 'detailed',
    label: 'Detailed',
    description: 'In-depth explanations with analogies and worked examples.',
  },
]
