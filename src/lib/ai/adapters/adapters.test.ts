// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ANTHROPIC_API_VERSION,
  buildAnthropicRequest,
  createAnthropicAdapter,
} from '@/lib/ai/adapters/anthropicAdapter'
import {
  buildGeminiRequest,
  createGeminiAdapter,
} from '@/lib/ai/adapters/geminiAdapter'
import {
  buildOpenAiCompatRequest,
  createOpenAiCompatAdapter,
  resolveOpenCodeProxyUrl,
} from '@/lib/ai/adapters/openaiCompatAdapter'
import { DEFAULT_AI_CONFIG, saveAiConfig } from '@/lib/ai/config'
import { AiProviderError, isAbortError } from '@/lib/ai/errors'
import { AI_PROVIDER_PRESETS } from '@/lib/ai/presets'
import {
  clearAiModelsCache,
  completeAiChat,
  fetchAiProviderModels,
  getActiveAiAdapter,
  getAiAdapterById,
  getAiAdapters,
} from '@/lib/ai/registry'
import type { AiProviderConfig } from '@/lib/ai/types'

function sseResponse(events: string[], status = 200): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const ev of events) {
        controller.enqueue(encoder.encode(ev))
      }
      controller.close()
    },
  })
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

function jsonErrorResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

async function collectStream(gen: AsyncGenerator<string>): Promise<string> {
  let out = ''
  for await (const chunk of gen) {
    out += chunk
  }
  return out
}

describe('AI provider adapters & registry', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    clearAiModelsCache()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('openaiCompatAdapter', () => {
    it('formats OpenAI, OpenRouter, Ollama, and reasoning model requests accurately', () => {
      const openaiReq = buildOpenAiCompatRequest({
        config: {
          ...DEFAULT_AI_CONFIG,
          enabled: true,
          presetId: 'openai',
          providerId: 'openai-compat',
          apiKey: 'sk-123',
          baseUrl: 'https://api.openai.com/v1/',
          model: 'gpt-4o-mini',
        },
        messages: [
          { role: 'system', content: 'Be helpful.' },
          { role: 'user', content: 'Explain ATP.' },
        ],
        temperature: 0.4,
        maxTokens: 256,
        jsonMode: true,
      })

      expect(openaiReq.url).toBe('https://api.openai.com/v1/chat/completions')
      expect(openaiReq.headers.Authorization).toBe('Bearer sk-123')
      expect(openaiReq.body).toEqual({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: 'Be helpful.' },
          { role: 'user', content: 'Explain ATP.' },
        ],
        stream: true,
        temperature: 0.4,
        max_tokens: 256,
        response_format: { type: 'json_object' },
      })

      // Ollama omits Authorization when apiKey is empty
      const ollamaReq = buildOpenAiCompatRequest({
        config: {
          ...DEFAULT_AI_CONFIG,
          enabled: true,
          presetId: 'ollama',
          providerId: 'openai-compat',
          apiKey: '',
          baseUrl: 'http://localhost:11434/v1',
          model: 'llama3.2',
        },
        messages: [{ role: 'user', content: 'Hi' }],
      })
      expect(ollamaReq.url).toBe('http://localhost:11434/v1/chat/completions')
      expect(ollamaReq.headers.Authorization).toBeUndefined()

      // Reasoning model uses max_completion_tokens and omits temperature
      const o3Req = buildOpenAiCompatRequest({
        config: {
          ...DEFAULT_AI_CONFIG,
          enabled: true,
          presetId: 'openai',
          providerId: 'openai-compat',
          apiKey: 'sk-123',
          baseUrl: 'https://api.openai.com/v1',
          model: 'o3-mini',
        },
        messages: [{ role: 'user', content: 'Hi' }],
        temperature: 0,
        maxTokens: 32,
      })
      expect(o3Req.body.max_completion_tokens).toBe(32)
      expect(o3Req.body.max_tokens).toBeUndefined()
      expect(o3Req.body.temperature).toBeUndefined()

      // OpenRouter adds X-Title header
      const openRouterReq = buildOpenAiCompatRequest({
        config: {
          ...DEFAULT_AI_CONFIG,
          enabled: true,
          presetId: 'openrouter',
          providerId: 'openai-compat',
          apiKey: 'sk-or-1',
          baseUrl: 'https://openrouter.ai/api/v1',
          model: 'openai/gpt-6.2-sol',
        },
        messages: [{ role: 'user', content: 'Hi' }],
      })
      expect(openRouterReq.headers['X-Title']).toBe('openCard')

      // OpenCode Go adds x-opencode-session header
      const openCodeGoReq = buildOpenAiCompatRequest({
        config: {
          ...DEFAULT_AI_CONFIG,
          enabled: true,
          presetId: 'opencode-go',
          providerId: 'openai-compat',
          apiKey: 'oc_sk_123',
          baseUrl: 'https://opencode.ai/inference/go/openai/v1',
          model: 'deepseek-v4.1-flash',
        },
        messages: [{ role: 'user', content: 'Hi' }],
      })
      expect(openCodeGoReq.url).toBe(
        'https://opencode.ai/inference/go/openai/v1/chat/completions',
      )
      expect(openCodeGoReq.headers['x-opencode-session']).toBeTruthy()

      // OpenCode Zen adds x-opencode-session header
      const openCodeZenReq = buildOpenAiCompatRequest({
        config: {
          ...DEFAULT_AI_CONFIG,
          enabled: true,
          presetId: 'opencode',
          providerId: 'openai-compat',
          apiKey: 'oc_sk_123',
          baseUrl: 'https://opencode.ai/inference/openai/v1',
          model: 'claude-sonnet-5-5',
        },
        messages: [{ role: 'user', content: 'Hi' }],
        sessionId: 'custom-session-1',
      })
      expect(openCodeZenReq.headers['x-opencode-session']).toBe(
        'custom-session-1',
      )

      // GPT-6 reasoning models use max_completion_tokens and omit temperature
      const gpt6Req = buildOpenAiCompatRequest({
        config: {
          ...DEFAULT_AI_CONFIG,
          enabled: true,
          presetId: 'openai',
          providerId: 'openai-compat',
          apiKey: 'sk-123',
          baseUrl: 'https://api.openai.com/v1',
          model: 'gpt-6.2-sol',
        },
        messages: [{ role: 'user', content: 'Hi' }],
        temperature: 0.2,
        maxTokens: 256,
      })
      expect(gpt6Req.body.max_completion_tokens).toBe(256)
      expect(gpt6Req.body.max_tokens).toBeUndefined()
      expect(gpt6Req.body.temperature).toBeUndefined()
    })

    it('streams SSE deltas and stops at [DONE]', async () => {
      fetchMock.mockResolvedValueOnce(
        sseResponse([
          ': keep-alive\n\n',
          'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":" world"}}]}\n\n',
          'data: [DONE]\n\n',
          'data: {"choices":[{"delta":{"content":" ignored"}}]}\n\n',
        ]),
      )

      const adapter = createOpenAiCompatAdapter()
      const config: AiProviderConfig = {
        ...DEFAULT_AI_CONFIG,
        enabled: true,
        apiKey: 'sk-test',
      }

      const output = await collectStream(
        adapter.streamChat({
          config,
          messages: [{ role: 'user', content: 'Say hi' }],
        }),
      )

      expect(output).toBe('Hello world')
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('surfaces actionable errors for 401, 429, and local Ollama CORS failures', async () => {
      const adapter = createOpenAiCompatAdapter()
      const baseCfg: AiProviderConfig = {
        ...DEFAULT_AI_CONFIG,
        enabled: true,
        apiKey: 'sk-bad',
      }

      // 401 Invalid API Key
      fetchMock.mockResolvedValueOnce(
        jsonErrorResponse({ error: { message: 'Incorrect API key provided' } }, 401),
      )
      await expect(
        collectStream(
          adapter.streamChat({
            config: baseCfg,
            messages: [{ role: 'user', content: 'Hi' }],
          }),
        ),
      ).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof AiProviderError &&
          err.code === 'auth' &&
          err.message.includes('Incorrect API key provided'),
      )

      // 429 Rate Limit
      fetchMock.mockResolvedValueOnce(
        jsonErrorResponse({ error: { message: 'Rate limit reached' } }, 429),
      )
      await expect(
        collectStream(
          adapter.streamChat({
            config: baseCfg,
            messages: [{ role: 'user', content: 'Hi' }],
          }),
        ),
      ).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof AiProviderError &&
          err.code === 'rate_limit' &&
          err.message.includes('429'),
      )

      // Local Ollama CORS TypeError
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      const ollamaCfg: AiProviderConfig = {
        ...DEFAULT_AI_CONFIG,
        enabled: true,
        presetId: 'ollama',
        providerId: 'openai-compat',
        apiKey: '',
        baseUrl: 'http://localhost:11434/v1',
        model: 'llama3.2',
      }
      await expect(
        collectStream(
          adapter.streamChat({
            config: ollamaCfg,
            messages: [{ role: 'user', content: 'Hi' }],
          }),
        ),
      ).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof AiProviderError &&
          err.code === 'cors_or_network' &&
          err.message.includes('OLLAMA_ORIGINS'),
      )
    })

    it('preserves AbortError when fetch is canceled via AbortController', async () => {
      const abortErr = new DOMException('Aborted', 'AbortError')
      fetchMock.mockRejectedValueOnce(abortErr)

      const adapter = createOpenAiCompatAdapter()
      const controller = new AbortController()
      controller.abort()

      await expect(
        collectStream(
          adapter.streamChat(
            {
              config: { ...DEFAULT_AI_CONFIG, enabled: true, apiKey: 'sk-test' },
              messages: [{ role: 'user', content: 'Hi' }],
            },
            controller.signal,
          ),
        ),
      ).rejects.toSatisfy((err: unknown) => isAbortError(err))
    })

    it('verifies connectivity with testConnection', async () => {
      fetchMock.mockResolvedValueOnce(
        sseResponse(['data: {"choices":[{"delta":{"content":"OK"}}]}\n\n', 'data: [DONE]\n\n']),
      )

      const adapter = createOpenAiCompatAdapter()
      const res = await adapter.testConnection({
        ...DEFAULT_AI_CONFIG,
        enabled: true,
        apiKey: 'sk-test',
        model: 'gpt-4o-mini',
      })

      expect(res.ok).toBe(true)
      expect(res.model).toBe('gpt-4o-mini')
      expect(typeof res.latencyMs).toBe('number')
    })
  })

  describe('geminiAdapter', () => {
    it('formats Gemini REST streaming request with systemInstruction and x-goog-api-key', () => {
      const req = buildGeminiRequest({
        config: {
          ...DEFAULT_AI_CONFIG,
          enabled: true,
          presetId: 'gemini',
          providerId: 'gemini',
          apiKey: 'AIzaTestKey',
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
          model: 'gemini-2.5-flash',
        },
        messages: [
          { role: 'system', content: 'Act as a Socratic tutor.' },
          { role: 'user', content: 'What is mitosis?' },
          { role: 'assistant', content: 'What happens to chromosomes first?' },
        ],
        temperature: 0.3,
        maxTokens: 512,
        jsonMode: true,
      })

      expect(req.url).toBe(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse',
      )
      expect(req.headers['x-goog-api-key']).toBe('AIzaTestKey')
      expect(req.body).toEqual({
        systemInstruction: { parts: [{ text: 'Act as a Socratic tutor.' }] },
        contents: [
          { role: 'user', parts: [{ text: 'What is mitosis?' }] },
          {
            role: 'model',
            parts: [{ text: 'What happens to chromosomes first?' }],
          },
        ],
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 512,
          responseMimeType: 'application/json',
        },
      })
    })

    it('streams Gemini SSE parts and surfaces API errors', async () => {
      fetchMock.mockResolvedValueOnce(
        sseResponse([
          'data: {"candidates":[{"content":{"parts":[{"text":"Cell "}]}}]}\n\n',
          'data: {"candidates":[{"content":{"parts":[{"text":"division"}]}}]}\n\n',
        ]),
      )

      const adapter = createGeminiAdapter()
      const cfg: AiProviderConfig = {
        ...DEFAULT_AI_CONFIG,
        enabled: true,
        presetId: 'gemini',
        providerId: 'gemini',
        apiKey: 'AIzaTest',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        model: 'gemini-2.5-flash',
      }

      const out = await collectStream(
        adapter.streamChat({
          config: cfg,
          messages: [{ role: 'user', content: 'Define mitosis' }],
        }),
      )
      expect(out).toBe('Cell division')

      fetchMock.mockResolvedValueOnce(
        jsonErrorResponse({ error: { message: 'API key not valid.' } }, 403),
      )
      const testRes = await adapter.testConnection(cfg)
      expect(testRes.ok).toBe(false)
      expect(testRes.error).toContain('API key not valid.')
    })
  })

  describe('anthropicAdapter', () => {
    it('formats Anthropic Messages API request with direct-browser header', () => {
      const req = buildAnthropicRequest({
        config: {
          ...DEFAULT_AI_CONFIG,
          enabled: true,
          presetId: 'anthropic',
          providerId: 'anthropic',
          apiKey: 'sk-ant-test',
          baseUrl: 'https://api.anthropic.com/v1',
          model: 'claude-sonnet-4-20250514',
        },
        messages: [
          { role: 'system', content: 'Guide carefully.' },
          { role: 'user', content: 'Hint please' },
        ],
        temperature: 0.5,
        maxTokens: 300,
      })

      expect(req.url).toBe('https://api.anthropic.com/v1/messages')
      expect(req.headers['x-api-key']).toBe('sk-ant-test')
      expect(req.headers['anthropic-version']).toBe(ANTHROPIC_API_VERSION)
      expect(req.headers['anthropic-dangerous-direct-browser-access']).toBe('true')
      expect(req.body).toEqual({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 300,
        stream: true,
        system: 'Guide carefully.',
        messages: [{ role: 'user', content: 'Hint please' }],
        temperature: 0.5,
      })
    })

    it('streams content_block_delta text chunks and handles stream error events', async () => {
      fetchMock.mockResolvedValueOnce(
        sseResponse([
          'event: message_start\ndata: {"type":"message_start"}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Think about "}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ATP."}}\n\n',
          'event: message_stop\ndata: {"type":"message_stop"}\n\n',
        ]),
      )

      const adapter = createAnthropicAdapter()
      const cfg: AiProviderConfig = {
        ...DEFAULT_AI_CONFIG,
        enabled: true,
        presetId: 'anthropic',
        providerId: 'anthropic',
        apiKey: 'sk-ant-test',
        baseUrl: 'https://api.anthropic.com/v1',
        model: 'claude-sonnet-4-20250514',
      }

      const out = await collectStream(
        adapter.streamChat({
          config: cfg,
          messages: [{ role: 'user', content: 'Hint?' }],
        }),
      )
      expect(out).toBe('Think about ATP.')

      fetchMock.mockResolvedValueOnce(
        sseResponse([
          'event: error\ndata: {"type":"error","error":{"message":"Overloaded"}}\n\n',
        ]),
      )
      await expect(
        collectStream(
          adapter.streamChat({
            config: cfg,
            messages: [{ role: 'user', content: 'Hint?' }],
          }),
        ),
      ).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof AiProviderError && err.message.includes('Overloaded'),
      )
    })
  })

  describe('registry helpers', () => {
    it('registers all 3 adapters and resolves active adapter only when configured', async () => {
      expect(getAiAdapters().map((a) => a.id)).toEqual([
        'openai-compat',
        'gemini',
        'anthropic',
      ])
      expect(getAiAdapterById('gemini')?.id).toBe('gemini')
      expect(getAiAdapterById('unknown')).toBeNull()
      expect(getActiveAiAdapter()).toBeNull()

      saveAiConfig({
        ...DEFAULT_AI_CONFIG,
        enabled: true,
        presetId: 'ollama',
        providerId: 'openai-compat',
        apiKey: '',
        baseUrl: 'http://localhost:11434/v1',
        model: 'llama3.2',
      })

      expect(getActiveAiAdapter()?.id).toBe('openai-compat')

      fetchMock.mockResolvedValueOnce(
        sseResponse([
          'data: {"choices":[{"delta":{"content":"Done"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      )
      const text = await completeAiChat({
        messages: [{ role: 'user', content: 'Ping' }],
      })
      expect(text).toBe('Done')
    })
  })

  describe('model discovery & presets', () => {
    it('excludes outdated Claude 3.5 Haiku presets across all providers', () => {
      for (const preset of AI_PROVIDER_PRESETS) {
        expect(
          preset.modelPresets.some((id) => /claude-3[.-]5-haiku/i.test(id)),
        ).toBe(false)
        expect(
          preset.recommendedModels.some((m) =>
            /claude-3[.-]5-haiku/i.test(m.id),
          ),
        ).toBe(false)
      }
    })

    it('fetches, filters, enriches, and sorts OpenAI-compatible & OpenCode Go models', async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            object: 'list',
            data: [
              {
                id: 'text-embedding-3-small',
                type: 'embedding',
                modalities: { output: ['embedding'] },
              },
              {
                id: 'gemini-decision-1',
                type: 'decision',
                modalities: { output: ['decision'] },
              },
              {
                id: 'openai/gpt-6.2-sol:batch',
                type: 'chat',
              },
              {
                id: 'subq-savant-1.4-free',
                name: 'SubQ Savant 1.4 Free',
                type: 'chat',
                release_date: '2026-12-06',
                modalities: { output: ['text'] },
              },
              {
                id: 'glm-5.4',
                name: 'GLM-5.4',
                type: 'chat',
                release_date: '2026-12-03',
                limit: { context: 200000 },
              },
              {
                id: 'deepseek-v4.1-flash',
                name: 'DeepSeek V4.1 Flash 1017',
                type: 'chat',
                release_date: '2026-10-17',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )

      const adapter = createOpenAiCompatAdapter()
      const models = await adapter.listModels({
        ...DEFAULT_AI_CONFIG,
        presetId: 'opencode-go',
        providerId: 'openai-compat',
        apiKey: '',
        baseUrl: 'https://opencode.ai/inference/go/openai/v1',
        model: 'deepseek-v4.1-flash',
      })

      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe('https://opencode.ai/inference/go/openai/v1/models')
      expect((init?.headers as Record<string, string>)?.Authorization).toBeUndefined()

      expect(models.map((m) => m.id)).toEqual([
        'deepseek-v4.1-flash',
        'glm-5.4',
        'subq-savant-1.4-free',
      ])
      expect(models[0].badge).toBe('Recommended')
      expect(models[1].contextLength).toBe(200000)
      expect(models[2].badge).toBe('Free')

      // Bare array response (Together AI style)
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            { id: 'Qwen/Qwen4-Max', display_name: 'Qwen4 Max', context_length: 262144 },
            { id: 'togethercomputer/whisper-large', type: 'audio' },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      const togetherModels = await adapter.listModels({
        ...DEFAULT_AI_CONFIG,
        presetId: 'together',
        providerId: 'openai-compat',
        apiKey: 'tgp_v1_test',
        baseUrl: 'https://api.together.xyz/v1',
        model: 'Qwen/Qwen4-Max',
      })
      expect(togetherModels).toEqual([
        {
          id: 'Qwen/Qwen4-Max',
          label: 'Qwen4 Max',
          contextLength: 262144,
          badge: 'Flagship',
          source: 'fetched',
        },
      ])
    })

    it('fetches Anthropic models with required browser headers and guards missing key', async () => {
      const adapter = createAnthropicAdapter()
      await expect(
        adapter.listModels({
          ...DEFAULT_AI_CONFIG,
          presetId: 'anthropic',
          providerId: 'anthropic',
          apiKey: '',
          baseUrl: 'https://api.anthropic.com/v1',
          model: 'claude-sonnet-5-5',
        }),
      ).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof AiProviderError && err.code === 'config',
      )

      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                id: 'claude-haiku-5-5',
                display_name: 'Claude Haiku 5.5',
                created_at: '2026-10-07T00:00:00Z',
              },
              {
                id: 'claude-sonnet-5-5',
                display_name: 'Claude Sonnet 5.5',
                created_at: '2026-09-28T00:00:00Z',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )

      const models = await adapter.listModels({
        ...DEFAULT_AI_CONFIG,
        presetId: 'anthropic',
        providerId: 'anthropic',
        apiKey: 'sk-ant-key',
        baseUrl: 'https://api.anthropic.com/v1',
        model: 'claude-sonnet-5-5',
      })

      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe('https://api.anthropic.com/v1/models?limit=100')
      const headers = (init?.headers ?? {}) as Record<string, string>
      expect(headers['x-api-key']).toBe('sk-ant-key')
      expect(headers['anthropic-dangerous-direct-browser-access']).toBe('true')
      expect(models.map((m) => m.id)).toEqual([
        'claude-sonnet-5-5',
        'claude-haiku-5-5',
      ])
    })

    it('fetches Gemini models filtered to generateContent chat models', async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            models: [
              {
                name: 'models/gemini-embedding-001',
                displayName: 'Gemini Embedding 001',
                supportedGenerationMethods: ['embedContent'],
              },
              {
                name: 'models/gemini-4-hydrogen',
                displayName: 'Gemini 4 Hydrogen',
                inputTokenLimit: 1000000,
                supportedGenerationMethods: ['generateContent', 'countTokens'],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )

      const adapter = createGeminiAdapter()
      const models = await adapter.listModels({
        ...DEFAULT_AI_CONFIG,
        presetId: 'gemini',
        providerId: 'gemini',
        apiKey: 'AIzaTest',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        model: 'gemini-4-hydrogen',
      })

      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe(
        'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',
      )
      const headers = (init?.headers ?? {}) as Record<string, string>
      expect(headers['x-goog-api-key']).toBe('AIzaTest')
      expect(models).toEqual([
        {
          id: 'gemini-4-hydrogen',
          label: 'Gemini 4 Hydrogen',
          contextLength: 1000000,
          badge: 'Recommended',
          source: 'fetched',
        },
      ])
    })

    it('caches fetchAiProviderModels results and supports forceRefresh', async () => {
      fetchMock.mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              data: [{ id: 'glm-5.4', name: 'GLM-5.4' }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
      )

      const cfg: AiProviderConfig = {
        ...DEFAULT_AI_CONFIG,
        presetId: 'opencode-go',
        providerId: 'openai-compat',
        apiKey: '',
        baseUrl: 'https://opencode.ai/inference/go/openai/v1',
        model: 'glm-5.4',
      }

      const first = await fetchAiProviderModels(cfg)
      const second = await fetchAiProviderModels(cfg)
      expect(first).toHaveLength(1)
      expect(second).toHaveLength(1)
      expect(fetchMock).toHaveBeenCalledTimes(1)

      await fetchAiProviderModels(cfg, { forceRefresh: true })
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('routes OpenCode browser chat requests through /api/opencode proxy and surfaces actionable error if proxy unavailable', async () => {
      const originalLocation = window.location
      try {
        Object.defineProperty(window, 'location', {
          configurable: true,
          value: { protocol: 'http:', origin: 'http://localhost:5173' },
        })

        expect(
          resolveOpenCodeProxyUrl(
            'https://opencode.ai/inference/go/openai/v1/chat/completions',
          ),
        ).toBe('/api/opencode/inference/go/openai/v1/chat/completions')
        expect(
          resolveOpenCodeProxyUrl(
            'https://opencode.ai/inference/go/openai/v1/chat/completions',
            'https://opencard-lake.vercel.app/api/opencode/',
          ),
        ).toBe(
          'https://opencard-lake.vercel.app/api/opencode/inference/go/openai/v1/chat/completions',
        )
        expect(
          resolveOpenCodeProxyUrl('https://api.openai.com/v1/chat/completions'),
        ).toBeNull()

        fetchMock.mockResolvedValueOnce(
          sseResponse([
            'data: {"choices":[{"delta":{"content":"Proxied OK"}}]}\n\n',
            'data: [DONE]\n\n',
          ]),
        )

        const adapter = createOpenAiCompatAdapter()
        const cfg: AiProviderConfig = {
          ...DEFAULT_AI_CONFIG,
          enabled: true,
          presetId: 'opencode-go',
          providerId: 'openai-compat',
          apiKey: 'oc_sk_test',
          baseUrl: 'https://opencode.ai/inference/go/openai/v1',
          model: 'deepseek-v4.1-flash',
        }

        const out = await collectStream(
          adapter.streamChat({
            config: cfg,
            messages: [{ role: 'user', content: 'Hi' }],
          }),
        )
        expect(out).toBe('Proxied OK')
        expect(fetchMock).toHaveBeenCalledWith(
          '/api/opencode/inference/go/openai/v1/chat/completions',
          expect.objectContaining({ method: 'POST' }),
        )

        // Static-host fallback: HTML 404 from /api/opencode falls back to direct URL and surfaces OpenCode CORS hint
        fetchMock.mockResolvedValueOnce(
          new Response('<html>Not Found</html>', {
            status: 404,
            headers: { 'Content-Type': 'text/html' },
          }),
        )
        fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))

        await expect(
          collectStream(
            adapter.streamChat({
              config: cfg,
              messages: [{ role: 'user', content: 'Hi' }],
            }),
          ),
        ).rejects.toSatisfy(
          (err: unknown) =>
            err instanceof AiProviderError &&
            err.code === 'cors_or_network' &&
            err.message.includes('/api/opencode'),
        )

        // Static-host fallback: headerless 405 Varnish HTML response from /api/opencode falls back to direct URL
        fetchMock.mockClear()
        const headerless405 = new Response(
          '<html>\n<head><title>405 Not Allowed</title></head>\n<body bgcolor="white">\n<center><h1>405 Not Allowed</h1></center>\n</body>\n</html>',
          { status: 405 },
        )
        headerless405.headers.delete('content-type')
        fetchMock.mockResolvedValueOnce(headerless405)
        fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))

        await expect(
          collectStream(
            adapter.streamChat({
              config: cfg,
              messages: [{ role: 'user', content: 'Hi' }],
            }),
          ),
        ).rejects.toSatisfy(
          (err: unknown) =>
            err instanceof AiProviderError &&
            err.code === 'cors_or_network' &&
            err.message.includes('/api/opencode'),
        )
        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(fetchMock).toHaveBeenNthCalledWith(
          2,
          'https://opencode.ai/inference/go/openai/v1/chat/completions',
          expect.objectContaining({ method: 'POST' }),
        )

        // Static-host fallback: 200 SPA index.html response from /api/opencode falls back to direct URL
        fetchMock.mockClear()
        fetchMock.mockResolvedValueOnce(
          new Response('<!doctype html><html><body>SPA</body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html' },
          }),
        )
        fetchMock.mockResolvedValueOnce(
          sseResponse([
            'data: {"choices":[{"delta":{"content":"Direct OK"}}]}\n\n',
            'data: [DONE]\n\n',
          ]),
        )

        const spaFallbackOut = await collectStream(
          adapter.streamChat({
            config: cfg,
            messages: [{ role: 'user', content: 'Hi' }],
          }),
        )
        expect(spaFallbackOut).toBe('Direct OK')
        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(fetchMock).toHaveBeenNthCalledWith(
          2,
          'https://opencode.ai/inference/go/openai/v1/chat/completions',
          expect.objectContaining({ method: 'POST' }),
        )

        // Real upstream OpenCode 404 (JSON or x-opencode-log-id) must not retry direct URL
        fetchMock.mockClear()
        fetchMock.mockResolvedValueOnce(
          new Response(
            JSON.stringify({ error: { message: 'Model not found' } }),
            {
              status: 404,
              headers: {
                'Content-Type': 'application/json',
                'x-opencode-log-id': 'req_123',
              },
            },
          ),
        )

        await expect(
          collectStream(
            adapter.streamChat({
              config: cfg,
              messages: [{ role: 'user', content: 'Hi' }],
            }),
          ),
        ).rejects.toSatisfy(
          (err: unknown) =>
            err instanceof AiProviderError && err.code === 'not_found',
        )
        expect(fetchMock).toHaveBeenCalledTimes(1)
      } finally {
        Object.defineProperty(window, 'location', {
          configurable: true,
          value: originalLocation,
        })
      }
    })
  })
})
