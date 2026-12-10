import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { AiModelPicker } from '@/components/AiModelPicker'
import { AiProviderIcon } from '@/components/AiProviderIcon'
import { FloatingPortal } from '@/components/FloatingPortal'
import {
  SettingRow,
  SettingsGroup,
  SettingsSelect,
  UnsavedChangesBar,
} from '@/components/settings/SettingsPrimitives'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useFloatingPosition } from '@/lib/useFloatingPosition'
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
  AiTutorStyle,
} from '@/lib/ai/types'
import { LOCALE_OPTIONS } from '@/lib/i18n'
import type { SupportedLocale } from '@/lib/settingsStore'
import { cn } from '@/lib/utils'

export interface AiSettingsTabProps {
  appLanguage: SupportedLocale
  onDirtyChange?: (dirty: boolean) => void
  highlightedSettingId?: string | null
}

const PROVIDER_GROUPS: Array<{
  label: string
  ids: AiProviderPresetId[]
}> = [
  {
    label: 'Popular',
    ids: ['openai', 'gemini', 'anthropic', 'openrouter', 'opencode-go', 'opencode'],
  },
  {
    label: 'Gateways & Fast Inference',
    ids: ['xai', 'groq', 'mistral', 'deepseek', 'together', 'fireworks'],
  },
  {
    label: 'Local & Custom',
    ids: ['ollama', 'lmstudio', 'custom'],
  },
]

export function AiSettingsTab({
  appLanguage,
  onDirtyChange,
  highlightedSettingId,
}: AiSettingsTabProps) {
  const [savedConfig, setSavedConfig] = useState<AiProviderConfig>(() =>
    loadAiConfig(),
  )
  const [draft, setDraft] = useState<AiProviderConfig>(() => loadAiConfig())
  const [showKey, setShowKey] = useState(false)
  const [testing, setTesting] = useState(false)
  const [providerMenuOpen, setProviderMenuOpen] = useState(false)
  const [providerQuery, setProviderQuery] = useState('')
  const [statusMessage, setStatusMessage] = useState<{
    kind: 'success' | 'error'
    text: string
  } | null>(null)
  const testAbortRef = useRef<AbortController | null>(null)
  const providerTriggerRef = useRef<HTMLButtonElement>(null)
  const providerSearchRef = useRef<HTMLInputElement>(null)

  const { floatingRef: providerFloatingRef, style: providerMenuStyle } =
    useFloatingPosition({
      open: providerMenuOpen,
      anchorRef: providerTriggerRef,
      preferredPlacement: 'bottom',
      align: 'end',
      offset: 6,
      margin: 10,
      maxHeightCap: 340,
      fallbackWidth: 320,
      fallbackHeight: 280,
      scrollable: false,
    })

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

  useEffect(() => {
    onDirtyChange?.(hasUnsavedChanges)
  }, [hasUnsavedChanges, onDirtyChange])

  useEffect(() => {
    return () => {
      onDirtyChange?.(false)
    }
  }, [onDirtyChange])

  useEffect(() => {
    if (!providerMenuOpen) return
    function handleOutside(e: MouseEvent) {
      const target = e.target as Node | null
      if (!target) return
      if (
        !providerTriggerRef.current?.contains(target) &&
        !providerFloatingRef.current?.contains(target)
      ) {
        setProviderMenuOpen(false)
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setProviderMenuOpen(false)
        providerTriggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handleOutside)
    window.addEventListener('keydown', handleKey, true)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      window.removeEventListener('keydown', handleKey, true)
    }
  }, [providerMenuOpen, providerFloatingRef])

  const filteredGroups = useMemo(() => {
    const q = providerQuery.trim().toLowerCase()
    return PROVIDER_GROUPS.map((grp) => {
      const items = grp.ids
        .map((id) => AI_PROVIDER_PRESETS.find((p) => p.id === id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
        .filter((p) => {
          if (!q) return true
          return (
            p.name.toLowerCase().includes(q) ||
            p.shortLabel.toLowerCase().includes(q) ||
            p.id.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q)
          )
        })
      return { label: grp.label, items }
    }).filter((grp) => grp.items.length > 0)
  }, [providerQuery])

  function handleSelectPreset(nextPresetId: AiProviderPresetId) {
    const nextPreset = getAiProviderPreset(nextPresetId)
    setStatusMessage(null)
    setShowKey(false)
    setProviderMenuOpen(false)
    setProviderQuery('')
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

  function handleDiscard() {
    setDraft(savedConfig)
    setStatusMessage(null)
    setShowKey(false)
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

  const activeStyleMeta =
    AI_TUTOR_STYLE_OPTIONS.find((s) => s.id === draft.tutorStyle) ??
    AI_TUTOR_STYLE_OPTIONS[0]

  const currentHasKey = Boolean(draft.apiKey.trim())

  return (
    <div className="space-y-5">
      {/* Status Summary Card */}
      <div className="rounded-lg border bg-card/60 p-4 space-y-2.5">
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
              <span className="rounded border border-warning/40 px-2 py-0.5 text-[11px] font-medium text-warning">
                Session only
              </span>
            )}
            <span
              data-ai-status={configured ? 'configured' : 'unconfigured'}
              className={cn(
                'rounded border px-2 py-0.5 text-[11px] font-medium',
                configured
                  ? 'border-success/40 text-success'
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
          <ShieldCheck className="size-3.5 text-success shrink-0 mt-0.5" />
          <span>
            API keys are stored only in this browser&apos;s{' '}
            <code>{draft.sessionOnly ? 'sessionStorage' : 'localStorage'}</code>{' '}
            and are never saved to IndexedDB, JSON backups, or BYOS sync.
          </span>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-5">
        {/* Provider & Credentials */}
        <SettingsGroup
          title="Provider & Authentication"
          settingId="ai-provider"
          highlighted={highlightedSettingId === 'ai-provider'}
          action={
            preset.docsUrl ? (
              <a
                href={preset.docsUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline underline-offset-2"
              >
                <span>Get API key / docs</span>
                <ExternalLink className="size-3" />
              </a>
            ) : undefined
          }
        >
          <SettingRow
            label="AI Provider"
            description={preset.description}
          >
            <div className="relative w-full sm:w-64">
              <button
                ref={providerTriggerRef}
                type="button"
                data-ai-provider-trigger
                aria-haspopup="listbox"
                aria-expanded={providerMenuOpen}
                onClick={() => {
                  setProviderMenuOpen((open) => {
                    const next = !open
                    if (next) {
                      setTimeout(() => providerSearchRef.current?.focus(), 0)
                    }
                    return next
                  })
                }}
                className="w-full flex items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-1.5 min-h-10 sm:min-h-8 text-xs font-medium text-foreground shadow-2xs hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <AiProviderIcon
                    presetId={preset.id}
                    className="size-4 shrink-0"
                  />
                  <span className="truncate">{preset.name}</span>
                  {currentHasKey && (
                    <span
                      title="API key entered"
                      className="size-1.5 rounded-full bg-success shrink-0"
                    />
                  )}
                </span>
                <ChevronDown
                  className={cn(
                    'size-3.5 text-muted-foreground transition-transform shrink-0',
                    providerMenuOpen && 'rotate-180',
                  )}
                />
              </button>

              {providerMenuOpen && (
                <FloatingPortal>
                  <div
                    ref={providerFloatingRef}
                    data-ai-provider-menu
                    role="listbox"
                    aria-label="AI Providers"
                    style={{
                      ...providerMenuStyle,
                      minWidth: 280,
                    }}
                    className="z-[70] w-80 rounded-lg border border-border bg-popover text-popover-foreground shadow-xl overflow-hidden flex flex-col"
                  >
                  <div className="p-2 border-b bg-muted/25">
                    <div className="relative">
                      <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        ref={providerSearchRef}
                        type="text"
                        value={providerQuery}
                        onChange={(e) => setProviderQuery(e.target.value)}
                        placeholder="Filter providers..."
                        className="w-full rounded-md border border-input bg-background pl-8 pr-2.5 py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </div>
                  </div>

                  <div className="max-h-72 overflow-y-auto p-1.5 space-y-2">
                    {filteredGroups.length === 0 ? (
                      <div className="px-3 py-4 text-center text-xs text-muted-foreground">
                        No matching providers.
                      </div>
                    ) : (
                      filteredGroups.map((group) => (
                        <div key={group.label} className="space-y-0.5">
                          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                            {group.label}
                          </div>
                          {group.items.map((item) => {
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
                                role="option"
                                aria-selected={active}
                                data-ai-preset={item.id}
                                data-ai-has-key={hasKey ? 'true' : 'false'}
                                onClick={() => handleSelectPreset(item.id)}
                                className={cn(
                                  'w-full flex items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs text-left transition-colors cursor-pointer',
                                  active
                                    ? 'bg-accent text-accent-foreground font-medium'
                                    : 'text-foreground hover:bg-accent/60',
                                )}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <AiProviderIcon
                                    presetId={item.id}
                                    className="size-4 shrink-0"
                                  />
                                  <span className="truncate">{item.name}</span>
                                </span>
                                <span className="flex items-center gap-1.5 shrink-0">
                                  {hasKey && (
                                    <span
                                      title="API key saved"
                                      aria-label="API key saved"
                                      className="rounded bg-success/15 px-1.5 py-0.5 text-[10px] font-medium text-success"
                                    >
                                      Key
                                    </span>
                                  )}
                                  {active && (
                                    <Check className="size-3.5 text-primary" />
                                  )}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      ))
                    )}
                  </div>
                  </div>
                </FloatingPortal>
              )}
            </div>
          </SettingRow>

          <div className="p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="ai-api-key-input"
                className="text-xs font-medium text-foreground"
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
                className="w-full rounded-md border border-input bg-background px-3 py-1.5 pr-10 min-h-10 sm:min-h-8 text-sm sm:text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <button
                type="button"
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {showKey ? (
                  <EyeOff className="size-3.5" />
                ) : (
                  <Eye className="size-3.5" />
                )}
              </button>
            </div>

            <label className="flex items-start gap-2.5 pt-0.5 cursor-pointer select-none">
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
                — Avoid persisting your API key to <code>localStorage</code>.
                Key is cleared automatically when this tab closes.
              </span>
            </label>
          </div>
        </SettingsGroup>

        {/* Base URL & Model Picker */}
        <SettingsGroup
          title="Endpoint & Model"
          settingId="ai-model"
          highlighted={highlightedSettingId === 'ai-model'}
        >
          <div className="p-3.5 space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-foreground">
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
                className="w-full rounded-md border border-input bg-background px-3 py-1.5 min-h-10 sm:min-h-8 text-sm sm:text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-ring"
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

            {preset.corsHint && (
              <div className="rounded-md border border-warning/35 bg-warning/10 px-3 py-2 text-[11px] text-muted-foreground">
                <span className="font-medium text-foreground">CORS tip: </span>
                {preset.corsHint}
              </div>
            )}
          </div>
        </SettingsGroup>

        {/* Tutor Preferences */}
        <SettingsGroup
          title="Tutor Preferences"
          settingId="ai-preferences"
          highlighted={highlightedSettingId === 'ai-preferences'}
        >
          <SettingRow
            label="Tutor Style"
            htmlFor="ai-tutor-style"
            description={activeStyleMeta.description}
          >
            <SettingsSelect
              id="ai-tutor-style"
              aria-label="Tutor Style"
              value={draft.tutorStyle}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  tutorStyle: e.target.value as AiTutorStyle,
                }))
              }
            >
              {AI_TUTOR_STYLE_OPTIONS.map((style) => (
                <option key={style.id} value={style.id}>
                  {style.label}
                </option>
              ))}
            </SettingsSelect>
          </SettingRow>

          <SettingRow
            label="Response Language"
            htmlFor="ai-response-language"
            description="Override the language used by the AI Tutor and card generator."
          >
            <SettingsSelect
              id="ai-response-language"
              aria-label="Response Language"
              value={draft.responseLanguage}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  responseLanguage: e.target.value as AiResponseLanguage,
                }))
              }
            >
              <option value="auto">
                Match app language ({appLocaleMeta.nativeName})
              </option>
              {LOCALE_OPTIONS.map((loc) => (
                <option key={loc.code} value={loc.code}>
                  {loc.nativeName} ({loc.code.toUpperCase()})
                </option>
              ))}
            </SettingsSelect>
          </SettingRow>
        </SettingsGroup>

        {/* Feedback Banner */}
        {statusMessage && (
          <div
            role="status"
            className={cn(
              'flex items-start gap-2 rounded-md border px-3 py-2 text-xs',
              statusMessage.kind === 'success'
                ? 'border-success/40 bg-success/10 text-success'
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
            <Button type="submit" size="sm" className="min-h-10 sm:min-h-8">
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
              className="gap-1.5 min-h-10 sm:min-h-8"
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
              className="gap-1.5 text-destructive hover:text-destructive hover:bg-destructive/10 min-h-10 sm:min-h-8"
            >
              <Trash2 className="size-3.5" />
              <span>Disconnect &amp; Clear Keys</span>
            </Button>
          )}
        </div>

        <UnsavedChangesBar
          visible={hasUnsavedChanges}
          saveLabel={configured ? 'Save Changes' : 'Save & Enable AI'}
          onDiscard={handleDiscard}
        />
      </form>
    </div>
  )
}
