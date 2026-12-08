// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AiSettingsTab } from '@/components/AiSettingsTab'
import {
  AI_CONFIG_STORAGE_KEY,
  isAiConfigured,
  loadAiConfig,
} from '@/lib/ai/config'
import { AI_PROVIDER_PRESETS } from '@/lib/ai/presets'
import { clearAiModelsCache } from '@/lib/ai/registry'

function setNativeInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value',
  )
  descriptor?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('AiSettingsTab', () => {
  let container: HTMLDivElement
  const fetchMock = vi.fn()

  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    clearAiModelsCache()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
    vi.unstubAllGlobals()
  })

  it('configures local Ollama, tests connection, and supports disconnect', async () => {
    const encoder = new TextEncoder()
    fetchMock.mockResolvedValueOnce(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                'data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n',
              ),
            )
            controller.close()
          },
        }),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      ),
    )

    const root = createRoot(container)
    await act(async () => {
      root.render(<AiSettingsTab appLanguage="pl" />)
    })

    // Initially disabled & response language defaults to appLanguage (Polski)
    expect(
      container.querySelector('[data-ai-status="unconfigured"]'),
    ).not.toBeNull()
    expect(container.textContent).toContain('Match app language (Polski)')

    // All provider tiles render a logo SVG
    const presetTiles = Array.from(container.querySelectorAll('[data-ai-preset]'))
    expect(presetTiles).toHaveLength(AI_PROVIDER_PRESETS.length)
    expect(presetTiles.every((tile) => tile.querySelector('svg') !== null)).toBe(
      true,
    )

    // Select Ollama preset -> shows CORS hint and localhost URL
    const ollamaBtn = container.querySelector(
      '[data-ai-preset="ollama"]',
    ) as HTMLButtonElement
    expect(ollamaBtn).not.toBeNull()
    await act(async () => {
      ollamaBtn.click()
    })
    expect(container.textContent).toContain('OLLAMA_ORIGINS')

    // Click Test Connection
    const testBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Test Connection'),
    )
    expect(testBtn).toBeDefined()
    await act(async () => {
      testBtn!.click()
    })
    expect(container.textContent).toContain('Connected to Ollama (Local)')

    // Submit form to save & enable AI
    const form = container.querySelector('form')!
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })

    expect(
      container.querySelector('[data-ai-status="configured"]'),
    ).not.toBeNull()
    expect(isAiConfigured()).toBe(true)
    expect(loadAiConfig().presetId).toBe('ollama')

    // Disconnect & Clear Key
    const disconnectBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Disconnect'),
    )
    expect(disconnectBtn).toBeDefined()
    await act(async () => {
      disconnectBtn!.click()
    })

    expect(isAiConfigured()).toBe(false)
    expect(localStorage.getItem(AI_CONFIG_STORAGE_KEY)).toBeNull()
    expect(sessionStorage.getItem(AI_CONFIG_STORAGE_KEY)).toBeNull()

    await act(async () => {
      root.unmount()
    })
  })

  it('saves API key strictly to sessionStorage when Session only mode is toggled', async () => {
    const root = createRoot(container)
    await act(async () => {
      root.render(<AiSettingsTab appLanguage="en" />)
    })

    // Select Anthropic preset
    const anthropicBtn = container.querySelector(
      '[data-ai-preset="anthropic"]',
    ) as HTMLButtonElement
    await act(async () => {
      anthropicBtn.click()
    })

    // Fill API key
    const keyInput = container.querySelector(
      '#ai-api-key-input',
    ) as HTMLInputElement
    expect(keyInput.type).toBe('password')
    await act(async () => {
      setNativeInputValue(keyInput, 'sk-ant-session-secret')
    })

    // Toggle Session only checkbox
    const sessionCheckbox = container.querySelector(
      '#ai-session-only',
    ) as HTMLButtonElement
    await act(async () => {
      sessionCheckbox.click()
    })

    // Submit form
    const form = container.querySelector('form')!
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })

    expect(localStorage.getItem(AI_CONFIG_STORAGE_KEY)).toBeNull()
    expect(sessionStorage.getItem(AI_CONFIG_STORAGE_KEY)).toContain(
      'sk-ant-session-secret',
    )
    expect(container.textContent).toContain('Session only')

    await act(async () => {
      root.unmount()
    })
  })

  it('auto-fetches OpenCode Go models, supports search filtering, and selects a live model', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          object: 'list',
          data: [
            {
              id: 'deepseek-v4.1-flash',
              name: 'DeepSeek V4.1 Flash',
              type: 'chat',
            },
            {
              id: 'glm-5.4',
              name: 'GLM-5.4',
              type: 'chat',
              limit: { context: 200000 },
            },
            {
              id: 'kimi-k3.1-pro',
              name: 'Kimi K3.1 Pro',
              type: 'chat',
            },
            {
              id: 'text-embedding-3-small',
              type: 'embedding',
              modalities: { output: ['embedding'] },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const root = createRoot(container)
    await act(async () => {
      root.render(<AiSettingsTab appLanguage="en" />)
    })

    const openCodeGoBtn = container.querySelector(
      '[data-ai-preset="opencode-go"]',
    ) as HTMLButtonElement
    expect(openCodeGoBtn).not.toBeNull()

    await act(async () => {
      openCodeGoBtn.click()
    })

    expect(fetchMock).toHaveBeenCalledWith(
      'https://opencode.ai/inference/go/openai/v1/models',
      expect.objectContaining({ method: 'GET' }),
    )
    expect(container.textContent).toContain('3 live models')
    expect(
      container.querySelector('[data-ai-model-option="text-embedding-3-small"]'),
    ).toBeNull()

    const searchInput = container.querySelector(
      '[data-ai-model-search]',
    ) as HTMLInputElement
    await act(async () => {
      setNativeInputValue(searchInput, 'kimi')
    })

    expect(
      container.querySelector('[data-ai-model-option="kimi-k3.1-pro"]'),
    ).not.toBeNull()
    expect(
      container.querySelector('[data-ai-model-option="glm-5.4"]'),
    ).toBeNull()

    const kimiOption = container.querySelector(
      '[data-ai-model-option="kimi-k3.1-pro"]',
    ) as HTMLButtonElement
    await act(async () => {
      kimiOption.click()
    })

    const modelInput = container.querySelector(
      '#ai-model-input',
    ) as HTMLInputElement
    expect(modelInput.value).toBe('kimi-k3.1-pro')

    await act(async () => {
      root.unmount()
    })
  })

  it('fetches Anthropic models manually when API key is provided and shows error without key', async () => {
    const root = createRoot(container)
    await act(async () => {
      root.render(<AiSettingsTab appLanguage="en" />)
    })

    const anthropicBtn = container.querySelector(
      '[data-ai-preset="anthropic"]',
    ) as HTMLButtonElement
    await act(async () => {
      anthropicBtn.click()
    })

    // Proposed model chip works without fetching
    const haikuChip = container.querySelector(
      '[data-ai-proposed-model="claude-haiku-5-5"]',
    ) as HTMLButtonElement
    expect(haikuChip).not.toBeNull()

    // Manual fetch without key shows actionable error
    const fetchBtn = container.querySelector(
      '[data-ai-fetch-models]',
    ) as HTMLButtonElement
    await act(async () => {
      fetchBtn.click()
    })
    expect(container.textContent).toContain('Enter your Anthropic Claude API key')

    // Provide API key and fetch live models
    const keyInput = container.querySelector(
      '#ai-api-key-input',
    ) as HTMLInputElement
    await act(async () => {
      setNativeInputValue(keyInput, 'sk-ant-live-key')
    })

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            { id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5' },
            { id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    await act(async () => {
      fetchBtn.click()
    })

    expect(container.textContent).toContain('2 live models')
    expect(
      container.querySelector('[data-ai-model-option="claude-opus-5-5"]'),
    ).not.toBeNull()

    await act(async () => {
      root.unmount()
    })
  })

  it('saves one API key per provider, restores keys when switching providers, and supports clearing a single provider key', async () => {
    const root = createRoot(container)
    await act(async () => {
      root.render(<AiSettingsTab appLanguage="en" />)
    })

    const keyInput = () =>
      container.querySelector('#ai-api-key-input') as HTMLInputElement
    const openaiTile = () =>
      container.querySelector('[data-ai-preset="openai"]') as HTMLButtonElement
    const anthropicTile = () =>
      container.querySelector('[data-ai-preset="anthropic"]') as HTMLButtonElement
    const ollamaTile = () =>
      container.querySelector('[data-ai-preset="ollama"]') as HTMLButtonElement

    // Enter & save OpenAI key
    await act(async () => {
      setNativeInputValue(keyInput(), 'sk-openai-1')
    })
    const form = container.querySelector('form')!
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(openaiTile().getAttribute('data-ai-has-key')).toBe('true')
    expect(anthropicTile().getAttribute('data-ai-has-key')).toBe('false')

    // Switch to Anthropic -> key field is empty, OpenAI retains saved-key indicator
    await act(async () => {
      anthropicTile().click()
    })
    expect(keyInput().value).toBe('')
    expect(openaiTile().getAttribute('data-ai-has-key')).toBe('true')

    // Enter & save Anthropic key
    await act(async () => {
      setNativeInputValue(keyInput(), 'sk-ant-2')
    })
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(anthropicTile().getAttribute('data-ai-has-key')).toBe('true')

    // Switch back to OpenAI -> OpenAI key is restored without retyping
    await act(async () => {
      openaiTile().click()
    })
    expect(keyInput().value).toBe('sk-openai-1')

    // Switch to Ollama and save -> both OpenAI and Anthropic keys remain persisted
    await act(async () => {
      ollamaTile().click()
    })
    expect(keyInput().value).toBe('')
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(loadAiConfig().apiKeys).toEqual({
      openai: 'sk-openai-1',
      anthropic: 'sk-ant-2',
    })

    // Switch to Anthropic and click "Clear key" -> removes only Anthropic's key
    await act(async () => {
      anthropicTile().click()
    })
    expect(keyInput().value).toBe('sk-ant-2')
    const clearBtn = container.querySelector(
      '[data-ai-clear-provider-key]',
    ) as HTMLButtonElement
    expect(clearBtn).not.toBeNull()
    await act(async () => {
      clearBtn.click()
    })
    expect(keyInput().value).toBe('')
    expect(anthropicTile().getAttribute('data-ai-has-key')).toBe('false')
    expect(openaiTile().getAttribute('data-ai-has-key')).toBe('true')

    // Disconnect clears all keys
    const disconnectBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Disconnect'),
    )
    await act(async () => {
      disconnectBtn!.click()
    })
    expect(loadAiConfig().apiKeys).toEqual({})

    await act(async () => {
      root.unmount()
    })
  })
})
