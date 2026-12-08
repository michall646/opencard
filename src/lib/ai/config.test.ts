// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AI_CONFIG_STORAGE_KEY,
  clearAiConfig,
  DEFAULT_AI_CONFIG,
  isAiConfigured,
  loadAiConfig,
  resolveAiResponseLanguage,
  saveAiConfig,
  subscribeAiConfigChange,
  validateAiConfig,
} from '@/lib/ai/config'
import { exportWorkspaceToJson } from '@/lib/exportWorkspace'

describe('AI config isolated storage', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
  })

  it('defaults to unconfigured and disabled', () => {
    const cfg = loadAiConfig()
    expect(cfg).toEqual(DEFAULT_AI_CONFIG)
    expect(isAiConfigured(cfg)).toBe(false)
    expect(isAiConfigured()).toBe(false)
  })

  it('persists config to localStorage when sessionOnly is false and clears sessionStorage', () => {
    sessionStorage.setItem(
      AI_CONFIG_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_AI_CONFIG, enabled: true, apiKey: 'old-session' }),
    )

    const saved = saveAiConfig({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      presetId: 'openai',
      providerId: 'openai-compat',
      apiKey: '  sk-test-key  ',
      model: 'gpt-4o-mini',
      sessionOnly: false,
      tutorStyle: 'concise',
      responseLanguage: 'pl',
    })

    expect(saved.apiKey).toBe('sk-test-key')
    expect(localStorage.getItem(AI_CONFIG_STORAGE_KEY)).toContain('sk-test-key')
    expect(sessionStorage.getItem(AI_CONFIG_STORAGE_KEY)).toBeNull()

    const loaded = loadAiConfig()
    expect(loaded.enabled).toBe(true)
    expect(loaded.apiKey).toBe('sk-test-key')
    expect(loaded.sessionOnly).toBe(false)
    expect(loaded.tutorStyle).toBe('concise')
    expect(loaded.responseLanguage).toBe('pl')
    expect(isAiConfigured(loaded)).toBe(true)
  })

  it('stores config strictly in sessionStorage in session-only mode and purges localStorage', () => {
    saveAiConfig({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      apiKey: 'sk-persistent',
      sessionOnly: false,
    })
    expect(localStorage.getItem(AI_CONFIG_STORAGE_KEY)).not.toBeNull()

    saveAiConfig({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      apiKey: 'sk-ephemeral',
      sessionOnly: true,
    })

    expect(localStorage.getItem(AI_CONFIG_STORAGE_KEY)).toBeNull()
    expect(sessionStorage.getItem(AI_CONFIG_STORAGE_KEY)).toContain('sk-ephemeral')

    const loaded = loadAiConfig()
    expect(loaded.sessionOnly).toBe(true)
    expect(loaded.apiKey).toBe('sk-ephemeral')
    expect(isAiConfigured(loaded)).toBe(true)

    // Simulate tab close wiping sessionStorage
    sessionStorage.clear()
    expect(isAiConfigured()).toBe(false)
    expect(loadAiConfig().apiKey).toBe('')
  })

  it('allows local Ollama and LM Studio without an API key while requiring keys for cloud providers', () => {
    const ollamaConfig = {
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      presetId: 'ollama' as const,
      providerId: 'openai-compat' as const,
      apiKey: '',
      baseUrl: 'http://localhost:11434/v1',
      model: 'llama3.2',
    }
    expect(validateAiConfig(ollamaConfig)).toBeNull()
    expect(isAiConfigured(ollamaConfig)).toBe(true)

    const openaiNoKey = {
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      presetId: 'openai' as const,
      providerId: 'openai-compat' as const,
      apiKey: '',
    }
    expect(validateAiConfig(openaiNoKey)).toContain('API key is required')
    expect(isAiConfigured(openaiNoKey)).toBe(false)
  })

  it('clears both storages and notifies subscribers on save and clear', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeAiConfigChange(listener)

    saveAiConfig({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      apiKey: 'sk-notify',
      sessionOnly: true,
    })
    expect(listener).toHaveBeenCalledTimes(1)

    clearAiConfig()
    expect(listener).toHaveBeenCalledTimes(2)
    expect(localStorage.getItem(AI_CONFIG_STORAGE_KEY)).toBeNull()
    expect(sessionStorage.getItem(AI_CONFIG_STORAGE_KEY)).toBeNull()
    expect(isAiConfigured()).toBe(false)

    unsubscribe()
  })

  it('falls back safely on corrupted storage JSON and resolves response language', () => {
    localStorage.setItem(AI_CONFIG_STORAGE_KEY, '{not-valid-json')
    expect(loadAiConfig()).toEqual(DEFAULT_AI_CONFIG)

    expect(
      resolveAiResponseLanguage(
        { ...DEFAULT_AI_CONFIG, responseLanguage: 'auto' },
        'de',
      ),
    ).toBe('de')
    expect(
      resolveAiResponseLanguage(
        { ...DEFAULT_AI_CONFIG, responseLanguage: 'es' },
        'de',
      ),
    ).toBe('es')
  })

  it('never leaks API keys into JSON workspace exports', () => {
    saveAiConfig({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      apiKey: 'sk-super-secret-do-not-export',
      sessionOnly: false,
    })

    const exported = exportWorkspaceToJson({
      rems: [],
      cards: [],
      examPlans: [],
      reviewLogs: [],
      pomoLogs: [],
    })

    expect(exported).not.toContain('sk-super-secret-do-not-export')
    expect(exported).not.toContain(AI_CONFIG_STORAGE_KEY)
  })
})
