import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { AiModelPicker } from '@/components/AiModelPicker'
import { AiProviderIcon } from '@/components/AiProviderIcon'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  areApiKeysEqual,
  clearAiConfig,
  DEFAULT_AI_CONFIG,
  isAiConfigured,
  loadAiConfig,
  saveAiConfig,
  validateAiConfig,
} from '@/lib/ai/config'
import {
  AI_PROVIDER_PRESETS,
  AI_TUTOR_STYLE_OPTIONS,
  getAiProviderPreset,
} from '@/lib/ai/presets'
import {
  clearAiModelsCache,
  testAiProviderConnection,
} from '@/lib/ai/registry'
import type {
  AiProviderConfig,
  AiProviderPresetId,
  AiResponseLanguage,
} from '@/lib/ai/types'
import { LOCALE_OPTIONS } from '@/lib/i18n'
import type { SupportedLocale } from '@/lib/settingsStore'
import { cn } from '@/lib/utils'

export interface AiSettingsTabProps {
  appLanguage: SupportedLocale
}

export function AiSettingsTab({ appLanguage }: AiSettingsTabProps) {
  const [savedConfig, setSavedConfig] = useState<AiProviderConfig>(() =>
    loadAiConfig(),
  )
  const [draft, setDraft] = useState<AiProviderConfig>(() => loadAiConfig())
  const [showKey, setShowKey] = useState(false)
  const [testing, setTesting] = useState(false)
  const [statusMessage, setStatusMessage] = useState<{
    kind: 'success' | 'error'
    text: string
  } | null>(null)
  const testAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => {
      testAbortRef.current?.abort()
    }
  }, [])

  const preset = getAiProviderPreset(draft.presetId)
  const configured = isAiConfigured(savedConfig)
  const savedPreset = getAiProviderPreset(savedConfig.presetId)
  const appLocaleMeta =
    LOCALE_OPTIONS.find((l) => l.code === appLanguage) ?? LOCALE_OPTIONS[0]

  const hasUnsavedChanges =
    draft.presetId !== savedConfig.presetId ||
    draft.providerId !== savedConfig.providerId ||
    draft.apiKey.trim() !== savedConfig.apiKey.trim() ||
    !areApiKeysEqual(draft.apiKeys, savedConfig.apiKeys) ||
    draft.baseUrl.trim() !== savedConfig.baseUrl.trim() ||
    draft.model.trim() !== savedConfig.model.trim() ||
    draft.sessionOnly !== savedConfig.sessionOnly ||
    draft.tutorStyle !== savedConfig.tutorStyle ||
    draft.responseLanguage !== savedConfig.responseLanguage

  function handleSelectPreset(nextPresetId: AiProviderPresetId) {
    const nextPreset = getAiProviderPreset(nextPresetId)
    setStatusMessage(null)
    setShowKey(false)
    setDraft((prev) => {
      const nextApiKeys = { ...(prev.apiKeys ?? {}) }
      const currentTrimmed = prev.apiKey.trim()
      if (currentTrimmed) {
        nextApiKeys[prev.presetId] = currentTrimmed
      } else {
        delete nextApiKeys[prev.presetId]
      }
      const restoredKey = nextApiKeys[nextPreset.id] ?? ''
      const isSavedPreset = nextPreset.id === savedConfig.presetId

      return {
        ...prev,
        presetId: nextPreset.id,
        providerId: nextPreset.adapterId,
        apiKey: restoredKey,
        apiKeys: nextApiKeys,
        baseUrl: isSavedPreset
          ? savedConfig.baseUrl
          : nextPreset.defaultBaseUrl,
        model: isSavedPreset ? savedConfig.model : nextPreset.defaultModel,
      }
    })
  }

  function handleClearProviderKey() {
    setStatusMessage(null)
    setShowKey(false)
    setDraft((prev) => {
      const nextApiKeys = { ...(prev.apiKeys ?? {}) }
      delete nextApiKeys[prev.presetId]
      return {
        ...prev,
        apiKey: '',
        apiKeys: nextApiKeys,
      }
    })
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setStatusMessage(null)
    const candidate: AiProviderConfig = {
      ...draft,
      enabled: true,
    }
    const validationError = validateAiConfig(candidate)
    if (validationError) {
      setStatusMessage({ kind: 'error', text: validationError })
      return
    }
    const persisted = saveAiConfig(candidate)
    setSavedConfig(persisted)
    setDraft(persisted)
    setStatusMessage({
      kind: 'success',
      text: persisted.sessionOnly
        ? `Saved ${preset.name} (${persisted.model}) for this browser session only.`
        : `Saved ${preset.name} (${persisted.model}).`,
    })
  }

  async function handleTestConnection() {
    if (testing) {
      testAbortRef.current?.abort()
      return
    }

    setStatusMessage(null)
    const validationError = validateAiConfig(draft)
    if (validationError) {
      setStatusMessage({ kind: 'error', text: validationError })
      return
    }

    const controller = new AbortController()
    testAbortRef.current = controller
    setTesting(true)

    try {
      const result = await testAiProviderConnection(draft, controller.signal)
      if (result.ok) {
        const latency =
          typeof result.latencyMs === 'number' ? ` in ${result.latencyMs}ms` : ''
        setStatusMessage({
          kind: 'success',
          text: `Connected to ${preset.name} (${result.model || draft.model.trim()})${latency}.`,
        })
      } else {
        setStatusMessage({
          kind: 'error',
          text: result.error || 'Connection test failed.',
        })
      }
    } finally {
      if (testAbortRef.current === controller) {
        testAbortRef.current = null
      }
      setTesting(false)
    }
  }

  function handleDisconnect() {
    testAbortRef.current?.abort()
    clearAiConfig()
    clearAiModelsCache()
    const fresh = { ...DEFAULT_AI_CONFIG }
    setSavedConfig(fresh)
    setDraft(fresh)
    setShowKey(false)
    setStatusMessage({
      kind: 'success',
      text: 'AI configuration cleared. All AI features are now hidden.',
    })
  }

  return (
    <div className="space-y-5">
      {/* Status Summary Card */}
      <div className="rounded-lg border bg-card/60 p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {configured ? (
              <AiProviderIcon
                presetId={savedConfig.presetId}
                className="size-4 text-primary shrink-0"
              />
            ) : (
              <Sparkles className="size-4 text-primary shrink-0" />
            )}
            <span className="text-sm font-medium break-words">
              {configured
                ? `${savedPreset.name} · ${savedConfig.model}`
                : 'BYOK AI Tutor (Not Configured)'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {configured && savedConfig.sessionOnly && (
              <span className="rounded border border-amber-500/40 px-2 py-0.5 text-[11px] font-medium text-amber-500">
                Session only
              </span>
            )}
            <span
              data-ai-status={configured ? 'configured' : 'unconfigured'}
              className={cn(
                'rounded border px-2 py-0.5 text-[11px] font-medium',
                configured
                  ? 'border-emerald-500/40 text-emerald-500'
                  : 'text-muted-foreground',
              )}
            >
              {configured ? 'Configured' : 'Disabled'}
            </span>
          </div>
        </div>

        <p className="text-xs text-muted-foreground">
          {configured
            ? 'Direct browser requests are enabled for your configured provider. No openCard backend is used.'
            : 'Bring your own API key or connect a local Ollama / LM Studio server. All AI buttons and menus stay hidden until configured.'}
        </p>

        <div className="flex items-start gap-2 rounded-md border bg-muted/30 px-2.5 py-2 text-[11px] text-muted-foreground">
          <ShieldCheck className="size-3.5 text-emerald-500 shrink-0 mt-0.5" />
          <span>
            API keys are stored only in this browser&apos;s{' '}
            <code>{draft.sessionOnly ? 'sessionStorage' : 'localStorage'}</code>{' '}
            and are never saved to IndexedDB, JSON backups, or BYOS sync.
          </span>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-4">
        {/* Provider Selector */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              AI Provider
            </span>
            {preset.docsUrl && (
              <a
                href={preset.docsUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline underline-offset-2"
              >
                <span>Get API key / docs</span>
                <ExternalLink className="size-3" />
              </a>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {AI_PROVIDER_PRESETS.map((item) => {
              const active = draft.presetId === item.id
              const hasKey = Boolean(
                active
                  ? draft.apiKey.trim()
                  : draft.apiKeys?.[item.id]?.trim(),
              )
              return (
                <button
                  key={item.id}
                  type="button"
                  data-ai-preset={item.id}
                  data-ai-has-key={hasKey ? 'true' : 'false'}
                  aria-pressed={active}
                  onClick={() => handleSelectPreset(item.id)}
                  className={cn(
                    'relative flex min-h-[82px] flex-col items-center justify-center gap-2.5 rounded-lg border px-2.5 py-3.5 text-xs font-medium transition-all cursor-pointer text-center',
                    active
                      ? 'border-primary bg-accent text-foreground ring-1 ring-primary/40 shadow-xs'
                      : 'bg-background text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                  )}
                >
                  {hasKey && (
                    <span
                      title="API key saved"
                      aria-label="API key saved"
                      className="absolute top-1.5 right-1.5 size-2 rounded-full bg-emerald-500"
                    />
                  )}
                  <AiProviderIcon
                    presetId={item.id}
                    className={cn(
                      'size-6 transition-transform',
                      active && 'scale-105',
                    )}
                  />
                  <span className="max-w-full truncate leading-none">
                    {item.shortLabel}
                  </span>
                </button>
              )
            })}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {preset.description}
          </p>
        </div>

        {/* API Key */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="ai-api-key-input"
              className="text-xs font-medium text-muted-foreground"
            >
              API Key{!preset.requiresApiKey ? ' (Optional)' : ''}
            </label>
            {draft.apiKey.trim().length > 0 && (
              <button
                type="button"
                data-ai-clear-provider-key
                onClick={handleClearProviderKey}
                className="text-[11px] text-muted-foreground hover:text-destructive transition-colors cursor-pointer"
              >
                Clear key
              </button>
            )}
          </div>
          <div className="relative">
            <input
              id="ai-api-key-input"
              type={showKey ? 'text' : 'password'}
              value={draft.apiKey}
              onChange={(e) => {
                const nextValue = e.target.value
                setStatusMessage(null)
                setDraft((prev) => {
                  const nextApiKeys = { ...(prev.apiKeys ?? {}) }
                  const trimmed = nextValue.trim()
                  if (trimmed) {
                    nextApiKeys[prev.presetId] = trimmed
                  } else {
                    delete nextApiKeys[prev.presetId]
                  }
                  return {
                    ...prev,
                    apiKey: nextValue,
                    apiKeys: nextApiKeys,
                  }
                })
              }}
              placeholder={preset.apiKeyPlaceholder}
              autoComplete="off"
              spellCheck={false}
              className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 pr-10 text-base sm:text-sm font-mono outline-none focus:ring-2 focus:ring-ring"
            />
            <button
              type="button"
              aria-label={showKey ? 'Hide API key' : 'Show API key'}
              onClick={() => setShowKey((v) => !v)}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1.5 sm:p-1 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              {showKey ? (
                <EyeOff className="size-4 sm:size-3.5" />
              ) : (
                <Eye className="size-4 sm:size-3.5" />
              )}
            </button>
          </div>

          <label className="flex items-start gap-2 pt-1 cursor-pointer select-none">
            <Checkbox
              id="ai-session-only"
              checked={draft.sessionOnly}
              onCheckedChange={(checked) => {
                setStatusMessage(null)
                setDraft((prev) => ({
                  ...prev,
                  sessionOnly: checked === true,
                }))
              }}
              className="mt-0.5"
            />
            <span className="text-xs text-muted-foreground leading-snug">
              <span className="font-medium text-foreground">
                Session only (sessionStorage)
              </span>{' '}
              — Avoid persisting your API key to <code>localStorage</code>. Key
              is cleared automatically when this tab closes.
            </span>
          </label>
        </div>

        {/* Base URL & Model Picker */}
        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">
              Base URL
            </span>
            <input
              id="ai-base-url-input"
              type="text"
              inputMode="url"
              value={draft.baseUrl}
              onChange={(e) => {
                setStatusMessage(null)
                setDraft((prev) => ({ ...prev, baseUrl: e.target.value }))
              }}
              placeholder={
                preset.defaultBaseUrl || 'https://your-endpoint.example/v1'
              }
              spellCheck={false}
              className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 text-base sm:text-sm font-mono outline-none focus:ring-2 focus:ring-ring"
            />
          </label>

          <AiModelPicker
            config={draft}
            preset={preset}
            onChangeModel={(model) => {
              setStatusMessage(null)
              setDraft((prev) => ({ ...prev, model }))
            }}
          />
        </div>

        {/* Contextual CORS Hint */}
        {preset.corsHint && (
          <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground">CORS tip: </span>
            {preset.corsHint}
          </div>
        )}

        {/* Tutor Preferences */}
        <div className="rounded-lg border bg-card/40 p-3.5 space-y-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Tutor Preferences
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              Tutor Style
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              {AI_TUTOR_STYLE_OPTIONS.map((style) => {
                const active = draft.tutorStyle === style.id
                return (
                  <button
                    key={style.id}
                    type="button"
                    data-ai-style={style.id}
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, tutorStyle: style.id }))
                    }
                    className={cn(
                      'rounded-md border px-3 sm:px-2.5 py-2.5 sm:py-2 text-xs font-medium transition-colors cursor-pointer text-left',
                      active
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background text-muted-foreground hover:bg-accent hover:text-foreground',
                    )}
                  >
                    <div>{style.label}</div>
                    <div
                      className={cn(
                        'text-[11px] sm:text-[10px] font-normal mt-0.5 leading-tight',
                        active
                          ? 'text-primary-foreground/80'
                          : 'text-muted-foreground/80',
                      )}
                    >
                      {style.description}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">
              Response Language
            </span>
            <select
              id="ai-response-language"
              value={draft.responseLanguage}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  responseLanguage: e.target.value as AiResponseLanguage,
                }))
              }
              className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 text-base sm:text-sm outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="auto">
                Match app language ({appLocaleMeta.nativeName})
              </option>
              {LOCALE_OPTIONS.map((loc) => (
                <option key={loc.code} value={loc.code}>
                  {loc.nativeName} ({loc.code.toUpperCase()})
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Feedback Banner */}
        {statusMessage && (
          <div
            role="status"
            className={cn(
              'flex items-start gap-2 rounded-md border px-3 py-2 text-xs',
              statusMessage.kind === 'success'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'border-destructive/40 bg-destructive/10 text-destructive',
            )}
          >
            {statusMessage.kind === 'success' ? (
              <CheckCircle2 className="size-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
            )}
            <span className="break-words">{statusMessage.text}</span>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm">
              {configured && !hasUnsavedChanges
                ? 'Saved'
                : configured
                  ? 'Save Changes'
                  : 'Save & Enable AI'}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleTestConnection()}
              className="gap-1.5"
            >
              {testing && <Loader2 className="size-3.5 animate-spin" />}
              <span>{testing ? 'Cancel Test' : 'Test Connection'}</span>
            </Button>
          </div>

          {configured && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleDisconnect}
              className="gap-1.5 text-destructive hover:text-destructive hover:bg-destructive/10"
            >
              <Trash2 className="size-3.5" />
              <span>Disconnect &amp; Clear Keys</span>
            </Button>
          )}
        </div>
      </form>
    </div>
  )
}
