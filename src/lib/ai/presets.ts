import type {
  AiAdapterId,
  AiModelOption,
  AiModelPreset,
  AiProviderPreset,
  AiProviderPresetId,
  AiTutorStyle,
} from '@/lib/ai/types'

type RawAiProviderPreset = Omit<AiProviderPreset, 'modelPresets'> & {
  recommendedModels: AiModelPreset[]
}

const RAW_AI_PROVIDER_PRESETS: RawAiProviderPreset[] = [
  {
    id: 'openai',
    adapterId: 'openai-compat',
    name: 'OpenAI',
    shortLabel: 'OpenAI',
    description:
      'Direct OpenAI API (GPT-6.2 Sol, GPT-6.2 Astra, GPT-6.1 Terra, GPT-6 Luna).',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-6.2-sol',
    recommendedModels: [
      { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', badge: 'Recommended' },
      { id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra', badge: 'Flagship' },
      { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', badge: 'Fast' },
      { id: 'gpt-6-luna', label: 'GPT-6 Luna', badge: 'Budget' },
    ],
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-...',
    docsUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'gemini',
    adapterId: 'gemini',
    name: 'Google Gemini',
    shortLabel: 'Gemini',
    description: 'Direct browser Google Gemini REST API (Gemini 4 & 3.8 Flash).',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-4-hydrogen',
    recommendedModels: [
      { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', badge: 'Recommended' },
      { id: 'gemini-4-neon', label: 'Gemini 4 Neon', badge: 'Analytical' },
      { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', badge: 'Flagship' },
      { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', badge: 'Fast' },
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite', badge: 'Budget' },
    ],
    requiresApiKey: true,
    apiKeyPlaceholder: 'AIza...',
    docsUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'anthropic',
    adapterId: 'anthropic',
    name: 'Anthropic Claude',
    shortLabel: 'Anthropic',
    description: 'Direct browser Claude Messages API (Claude 5.5 & Fable 5.2).',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-5-5',
    recommendedModels: [
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', badge: 'Recommended' },
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', badge: 'Flagship' },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', badge: 'Fast' },
      { id: 'claude-fable-5-2', label: 'Claude Fable 5.2', badge: 'Reasoning' },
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
    defaultModel: 'anthropic/claude-sonnet-5.5',
    recommendedModels: [
      { id: 'anthropic/claude-sonnet-5.5', label: 'Claude Sonnet 5.5', badge: 'Recommended' },
      { id: 'openai/gpt-6.2-sol', label: 'GPT-6.2 Sol', badge: 'Balanced' },
      { id: 'google/gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', badge: 'Fast' },
      { id: 'deepseek/deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash', badge: 'Budget' },
      { id: 'anthropic/claude-haiku-5.5', label: 'Claude Haiku 5.5', badge: 'Fast' },
      { id: 'x-ai/grok-4.7', label: 'Grok 4.7', badge: 'Reasoning' },
    ],
    publicModelsCatalog: true,
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-or-v1-...',
    docsUrl: 'https://openrouter.ai/keys',
  },
  {
    id: 'opencode-go',
    adapterId: 'openai-compat',
    name: 'OpenCode Go',
    shortLabel: 'OpenCode Go',
    description:
      'OpenCode Go subscription models (DeepSeek V4.1, GLM-5.4, MiniMax M4, Qwen4 Max, Kimi K3.1, Claude Haiku 5.5, Grok 4.7).',
    defaultBaseUrl: 'https://opencode.ai/inference/go/openai/v1',
    defaultModel: 'deepseek-v4.1-flash',
    recommendedModels: [
      { id: 'deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash', badge: 'Recommended' },
      { id: 'glm-5.4', label: 'GLM-5.4', badge: 'Balanced' },
      { id: 'minimax-m4', label: 'MiniMax M4', badge: 'New' },
      { id: 'qwen4-max', label: 'Qwen4 Max', badge: 'Flagship' },
      { id: 'kimi-k3.1-pro', label: 'Kimi K3.1 Pro', badge: 'Reasoning' },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', badge: 'Fast' },
      { id: 'gpt-6-luna', label: 'GPT-6 Luna', badge: 'Fast' },
      { id: 'grok-4.7', label: 'Grok 4.7', badge: 'Reasoning' },
    ],
    publicModelsCatalog: true,
    requiresApiKey: true,
    apiKeyPlaceholder: 'oc_sk_...',
    docsUrl: 'https://opencode.ai/docs/console/go/',
    corsHint:
      'openCard automatically routes opencode.ai chat requests through the built-in /api/opencode proxy when running via Vercel, Vite (npm run dev / npm run preview), or Docker (and includes x-opencode-session). An external CORS proxy Base URL is only needed on static-only hosting.',
  },
  {
    id: 'opencode',
    adapterId: 'openai-compat',
    name: 'OpenCode Zen',
    shortLabel: 'OpenCode',
    description:
      'OpenCode Console / Zen pay-as-you-go gateway with frontier & free models.',
    defaultBaseUrl: 'https://opencode.ai/inference/openai/v1',
    defaultModel: 'claude-sonnet-5-5',
    recommendedModels: [
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', badge: 'Recommended' },
      { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', badge: 'Balanced' },
      { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', badge: 'Fast' },
      { id: 'deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash', badge: 'Budget' },
      { id: 'deepseek-v4.1-flash-free', label: 'DeepSeek V4.1 Flash Free', badge: 'Free' },
      { id: 'grok-4.7', label: 'Grok 4.7', badge: 'Reasoning' },
    ],
    publicModelsCatalog: true,
    requiresApiKey: true,
    apiKeyPlaceholder: 'oc_sk_...',
    docsUrl: 'https://opencode.ai/docs/console/models/',
    corsHint:
      'openCard automatically routes opencode.ai chat requests through the built-in /api/opencode proxy when running via Vercel, Vite (npm run dev / npm run preview), or Docker (and includes x-opencode-session). An external CORS proxy Base URL is only needed on static-only hosting.',
  },
  {
    id: 'xai',
    adapterId: 'openai-compat',
    name: 'xAI Grok',
    shortLabel: 'xAI',
    description: 'Direct xAI Grok API (Grok 4.7, Grok 4.6, Grok 4.20 Reasoning).',
    defaultBaseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-4.7',
    recommendedModels: [
      { id: 'grok-4.7', label: 'Grok 4.7', badge: 'Recommended' },
      { id: 'grok-4.6', label: 'Grok 4.6', badge: 'Balanced' },
      { id: 'grok-4.20-0309-reasoning', label: 'Grok 4.20 Reasoning', badge: 'Reasoning' },
      { id: 'grok-4.20-0309-non-reasoning', label: 'Grok 4.20 Fast', badge: 'Fast' },
    ],
    requiresApiKey: true,
    apiKeyPlaceholder: 'xai-...',
    docsUrl: 'https://console.x.ai',
  },
  {
    id: 'groq',
    adapterId: 'openai-compat',
    name: 'Groq',
    shortLabel: 'Groq',
    description:
      'Ultra-fast LPU inference for open-weight models (GPT-OSS, Qwen3.8).',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'openai/gpt-oss-120b',
    recommendedModels: [
      { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', badge: 'Recommended' },
      { id: 'qwen/qwen3.8-27b', label: 'Qwen3.8 27B', badge: 'Fast' },
      { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B', badge: 'Budget' },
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
    description:
      'Direct Mistral AI chat completions endpoint (Mistral Large 4, Small 4, GLM-5.4).',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-large-4',
    recommendedModels: [
      { id: 'mistral-large-4', label: 'Mistral Large 4', badge: 'Recommended' },
      { id: 'mistral-small-latest', label: 'Mistral Small 4', badge: 'Fast' },
      { id: 'mistral-large-latest', label: 'Mistral Large (latest)', badge: 'Flagship' },
      { id: 'zai-glm-5-4', label: 'GLM-5.4', badge: 'Reasoning' },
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
    description: 'Direct DeepSeek API (DeepSeek V4.1 Flash, V4 Pro, Reasoner).',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-flash',
    recommendedModels: [
      { id: 'deepseek-flash', label: 'DeepSeek V4.1 Flash', badge: 'Recommended' },
      { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro', badge: 'Flagship' },
      { id: 'deepseek-chat', label: 'DeepSeek Chat', badge: 'Alias' },
      { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner', badge: 'Reasoning' },
    ],
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-...',
    docsUrl: 'https://platform.deepseek.com/api_keys',
  },
  {
    id: 'together',
    adapterId: 'openai-compat',
    name: 'Together AI',
    shortLabel: 'Together',
    description:
      'Serverless open-weight inference (DeepSeek V4.1, Qwen4 Max, Kimi K3.1, Step 5).',
    defaultBaseUrl: 'https://api.together.xyz/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
    recommendedModels: [
      {
        id: 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
        label: 'DeepSeek V4.1 Flash',
        badge: 'Recommended',
      },
      { id: 'Qwen/Qwen4-Max', label: 'Qwen4 Max', badge: 'Flagship' },
      { id: 'moonshotai/Kimi-K3.1-Pro', label: 'Kimi K3.1 Pro', badge: 'Reasoning' },
      { id: 'MiniMaxAI/MiniMax-M3.1-Flash', label: 'MiniMax M3.1 Flash', badge: 'Fast' },
      { id: 'stepfun-ai/Step-5', label: 'Step 5', badge: 'New' },
    ],
    requiresApiKey: true,
    apiKeyPlaceholder: 'tgp_v1_...',
    docsUrl: 'https://api.together.xyz/settings/api-keys',
  },
  {
    id: 'fireworks',
    adapterId: 'openai-compat',
    name: 'Fireworks AI',
    shortLabel: 'Fireworks',
    description:
      'Low-latency serverless inference for DeepSeek, Qwen4, Kimi K3.1, and MiniMax.',
    defaultBaseUrl: 'https://api.fireworks.ai/inference/v1',
    defaultModel: 'accounts/fireworks/models/deepseek-v4p1-flash-1017',
    recommendedModels: [
      {
        id: 'accounts/fireworks/models/deepseek-v4p1-flash-1017',
        label: 'DeepSeek V4.1 Flash',
        badge: 'Recommended',
      },
      { id: 'accounts/fireworks/models/qwen4-max', label: 'Qwen4 Max', badge: 'Flagship' },
      { id: 'accounts/fireworks/models/kimi-k3p1-pro', label: 'Kimi K3.1 Pro', badge: 'Reasoning' },
      {
        id: 'accounts/fireworks/models/minimax-m3p1-flash',
        label: 'MiniMax M3.1 Flash',
        badge: 'Fast',
      },
    ],
    requiresApiKey: true,
    apiKeyPlaceholder: 'fw_...',
    docsUrl: 'https://fireworks.ai/account/api-keys',
  },
  {
    id: 'ollama',
    adapterId: 'openai-compat',
    name: 'Ollama (Local)',
    shortLabel: 'Ollama',
    description: 'Run private local models on your own machine with no key.',
    defaultBaseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen3.5:9b',
    recommendedModels: [
      { id: 'qwen3.5:9b', label: 'Qwen3.5 9B', badge: 'Recommended' },
      { id: 'gemma4:12b', label: 'Gemma 4 12B', badge: 'Balanced' },
      { id: 'qwen3.8:27b', label: 'Qwen3.8 27B', badge: '24GB+ VRAM' },
      { id: 'qwen3.5:4b', label: 'Qwen3.5 4B', badge: 'Lightweight' },
    ],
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
    recommendedModels: [
      { id: 'local-model', label: 'Loaded local model', badge: 'Local' },
    ],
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
    recommendedModels: [],
    requiresApiKey: false,
    apiKeyPlaceholder: 'Optional API key / Bearer token',
    corsHint:
      'Ensure your custom endpoint or reverse proxy returns Access-Control-Allow-Origin headers for this origin.',
  },
]

export const AI_PROVIDER_PRESETS: AiProviderPreset[] =
  RAW_AI_PROVIDER_PRESETS.map((preset) => ({
    ...preset,
    modelPresets: preset.recommendedModels.map((m) => m.id),
  }))

const PRESET_MAP = new Map<AiProviderPresetId, AiProviderPreset>(
  AI_PROVIDER_PRESETS.map((p) => [p.id, p]),
)

export function getAiProviderPreset(
  presetId: AiProviderPresetId,
): AiProviderPreset {
  return PRESET_MAP.get(presetId) ?? AI_PROVIDER_PRESETS[0]
}

export function getRecommendedModels(
  presetId: AiProviderPresetId,
): AiModelOption[] {
  const preset = getAiProviderPreset(presetId)
  return preset.recommendedModels.map((m) => ({
    id: m.id,
    label: m.label,
    badge: m.badge,
    source: 'recommended',
  }))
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
