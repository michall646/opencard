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

    // All 10 provider tiles render a logo SVG
    const presetTiles = Array.from(container.querySelectorAll('[data-ai-preset]'))
    expect(presetTiles).toHaveLength(10)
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
})
