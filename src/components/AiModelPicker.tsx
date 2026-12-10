import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { isAbortError } from '@/lib/ai/errors'
import { formatContextLength } from '@/lib/ai/models'
import { getRecommendedModels } from '@/lib/ai/presets'
import { fetchAiProviderModels } from '@/lib/ai/registry'
import type {
  AiModelOption,
  AiProviderConfig,
  AiProviderPreset,
} from '@/lib/ai/types'
import { cn } from '@/lib/utils'

export interface AiModelPickerProps {
  config: AiProviderConfig
  preset: AiProviderPreset
  onChangeModel: (model: string) => void
}

const MAX_RENDERED_MODELS = 100

export function AiModelPicker({
  config,
  preset,
  onChangeModel,
}: AiModelPickerProps) {
  const scopeKey = `${config.presetId}|${config.providerId}|${config.baseUrl.trim()}`

  const [fetchedModels, setFetchedModels] = useState<AiModelOption[]>([])
  const [fetchedForKey, setFetchedForKey] = useState<string | null>(null)
  const [manualLoadingScope, setManualLoadingScope] = useState<string | null>(
    null,
  )
  const [fetchError, setFetchError] = useState<{
    scopeKey: string
    message: string
    isAuto: boolean
  } | null>(null)
  const [searchState, setSearchState] = useState<{
    scopeKey: string
    query: string
    filterMode: 'all' | 'free'
  }>({
    scopeKey,
    query: '',
    filterMode: 'all',
  })
  const [browserExpanded, setBrowserExpanded] = useState(true)

  const abortRef = useRef<AbortController | null>(null)
  const requestSeqRef = useRef(0)

  const isCurrentScopeFetched = fetchedForKey === scopeKey
  const activeFetchedModels = useMemo(
    () => (isCurrentScopeFetched ? fetchedModels : []),
    [fetchedModels, isCurrentScopeFetched],
  )
  const activeFetchError =
    fetchError?.scopeKey === scopeKey ? fetchError : null
  const searchQuery =
    searchState.scopeKey === scopeKey ? searchState.query : ''
  const filterMode =
    searchState.scopeKey === scopeKey ? searchState.filterMode : 'all'
  const loading =
    manualLoadingScope === scopeKey ||
    (Boolean(preset.publicModelsCatalog) &&
      !isCurrentScopeFetched &&
      activeFetchError === null)

  const recommendedModels = useMemo(
    () => getRecommendedModels(preset.id),
    [preset.id],
  )

  // Auto-fetch public model catalogs (e.g. OpenCode Go, OpenCode Zen, OpenRouter) on provider selection.
  useEffect(() => {
    abortRef.current?.abort()
    abortRef.current = null

    if (!preset.publicModelsCatalog) {
      return
    }

    const controller = new AbortController()
    abortRef.current = controller
    const seq = ++requestSeqRef.current

    void fetchAiProviderModels(config, { signal: controller.signal })
      .then((models) => {
        if (controller.signal.aborted || requestSeqRef.current !== seq) return
        setFetchedModels(models)
        setFetchedForKey(scopeKey)
        setBrowserExpanded(true)
        setFetchError(null)
      })
      .catch((err) => {
        if (controller.signal.aborted || isAbortError(err)) return
        if (requestSeqRef.current !== seq) return
        setFetchError({
          scopeKey,
          message:
            err instanceof Error ? err.message : 'Failed to load model list.',
          isAuto: true,
        })
      })

    return () => {
      controller.abort()
    }
    // Track scopeKey and publicModelsCatalog; config.apiKey/model edits should not re-trigger auto-fetch on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, preset.publicModelsCatalog])

  async function handleManualFetch() {
    if (loading) {
      abortRef.current?.abort()
      abortRef.current = null
      setManualLoadingScope(null)
      setFetchError({
        scopeKey,
        message: 'Model fetch canceled.',
        isAuto: true,
      })
      return
    }

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const seq = ++requestSeqRef.current
    setManualLoadingScope(scopeKey)
    setFetchError(null)

    try {
      const models = await fetchAiProviderModels(config, {
        signal: controller.signal,
        forceRefresh: true,
      })
      if (controller.signal.aborted || requestSeqRef.current !== seq) return
      setFetchedModels(models)
      setFetchedForKey(scopeKey)
      setBrowserExpanded(true)
      if (models.length === 0) {
        setFetchError({
          scopeKey,
          message: `${preset.name} returned no chat models.`,
          isAuto: false,
        })
      }
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return
      if (requestSeqRef.current !== seq) return
      setFetchError({
        scopeKey,
        message:
          err instanceof Error ? err.message : 'Failed to fetch models.',
        isAuto: false,
      })
    } finally {
      if (requestSeqRef.current === seq) {
        setManualLoadingScope((prev) => (prev === scopeKey ? null : prev))
      }
    }
  }

  const freeCount = useMemo(
    () => activeFetchedModels.filter((m) => m.badge === 'Free').length,
    [activeFetchedModels],
  )

  const filteredModels = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return activeFetchedModels.filter((m) => {
      if (filterMode === 'free' && m.badge !== 'Free') {
        return false
      }
      if (!query) return true
      return (
        m.id.toLowerCase().includes(query) ||
        (m.label && m.label.toLowerCase().includes(query)) ||
        (m.description && m.description.toLowerCase().includes(query))
      )
    })
  }, [activeFetchedModels, filterMode, searchQuery])

  const visibleModels = useMemo(
    () => filteredModels.slice(0, MAX_RENDERED_MODELS),
    [filteredModels],
  )

  const hasLiveModels = activeFetchedModels.length > 0

  return (
    <div className="space-y-2.5">
      {/* Header + Manual Model Input */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <label
              htmlFor="ai-model-input"
              className="text-xs font-medium text-muted-foreground"
            >
              Model
            </label>
            {hasLiveModels ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                {activeFetchedModels.length} live models
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                <Sparkles className="size-2.5" />
                Proposed
              </span>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            data-ai-fetch-models
            onClick={() => void handleManualFetch()}
            className="h-8 sm:h-7 gap-1.5 px-2.5 text-[11px]"
          >
            <RefreshCw
              className={cn('size-3', loading && 'animate-spin')}
            />
            <span>
              {loading
                ? 'Fetching...'
                : hasLiveModels
                  ? 'Refresh'
                  : 'Fetch models'}
            </span>
          </Button>
        </div>

        <input
          id="ai-model-input"
          type="text"
          value={config.model}
          onChange={(e) => onChangeModel(e.target.value)}
          placeholder={preset.defaultModel || 'e.g. gpt-6.2-sol'}
          spellCheck={false}
          className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 text-base sm:text-sm font-mono outline-none focus:ring-2 focus:ring-ring"
        />
      </div>

      {/* Fetch Error Banner */}
      {activeFetchError && (
        <div
          role={activeFetchError.isAuto ? 'status' : 'alert'}
          className={cn(
            'flex items-start justify-between gap-2 rounded-md border px-2.5 py-2 text-[11px]',
            activeFetchError.isAuto
              ? 'border-amber-500/30 bg-amber-500/10 text-muted-foreground'
              : 'border-destructive/40 bg-destructive/10 text-destructive',
          )}
        >
          <div className="flex items-start gap-1.5 min-w-0">
            <AlertCircle className="size-3.5 shrink-0 mt-0.5" />
            <span className="break-words">{activeFetchError.message}</span>
          </div>
          {activeFetchError.isAuto && (
            <button
              type="button"
              onClick={() => void handleManualFetch()}
              className="shrink-0 font-medium text-primary hover:underline cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Proposed Models */}
      {recommendedModels.length > 0 && (
        <div className="space-y-1">
          <div className="text-[11px] text-muted-foreground">Proposed:</div>
          <div className="flex flex-wrap items-center gap-1.5">
            {recommendedModels.map((modelOption) => {
              const active = config.model.trim() === modelOption.id
              return (
                <button
                  key={modelOption.id}
                  type="button"
                  data-ai-proposed-model={modelOption.id}
                  title={modelOption.id}
                  onClick={() => onChangeModel(modelOption.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 sm:py-1 text-xs sm:text-[11px] transition-colors cursor-pointer max-w-full min-w-0',
                    active
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background text-muted-foreground hover:bg-accent hover:text-foreground',
                  )}
                >
                  <span className="font-medium truncate">
                    {modelOption.label || modelOption.id}
                  </span>
                  {modelOption.badge && (
                    <span
                      className={cn(
                        'rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide leading-none shrink-0',
                        active
                          ? 'bg-primary-foreground/20 text-primary-foreground'
                          : 'bg-muted text-muted-foreground',
                      )}
                    >
                      {modelOption.badge}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Live Fetched Model Browser */}
      {hasLiveModels && (
        <div className="rounded-lg border bg-card/40 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-2.5 py-2 sm:py-1.5">
            <span className="text-[11px] font-medium text-muted-foreground min-w-0">
              Available from {preset.shortLabel} ({filteredModels.length}
              {filteredModels.length !== activeFetchedModels.length
                ? ` of ${activeFetchedModels.length}`
                : ''}
              )
            </span>
            <button
              type="button"
              onClick={() => setBrowserExpanded((v) => !v)}
              className="inline-flex items-center gap-1 py-0.5 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
            >
              <span>{browserExpanded ? 'Hide list' : 'Browse list'}</span>
              {browserExpanded ? (
                <ChevronUp className="size-3.5" />
              ) : (
                <ChevronDown className="size-3.5" />
              )}
            </button>
          </div>

          {browserExpanded && (
            <div className="p-2 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative flex-1 min-w-[160px]">
                  <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    data-ai-model-search
                    value={searchQuery}
                    onChange={(e) =>
                      setSearchState({
                        scopeKey,
                        query: e.target.value,
                        filterMode,
                      })
                    }
                    placeholder={`Search ${activeFetchedModels.length} models...`}
                    aria-label="Search fetched models"
                    spellCheck={false}
                    className="w-full h-9 sm:h-8 rounded-md border bg-background pl-8 pr-2.5 py-1 text-base sm:text-xs outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>

                {freeCount > 0 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setSearchState({
                          scopeKey,
                          query: searchQuery,
                          filterMode: 'all',
                        })
                      }
                      className={cn(
                        'rounded-md border px-2.5 sm:px-2 py-1.5 sm:py-1 text-xs sm:text-[11px] font-medium cursor-pointer transition-colors',
                        filterMode === 'all'
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background text-muted-foreground hover:text-foreground',
                      )}
                    >
                      All ({activeFetchedModels.length})
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSearchState({
                          scopeKey,
                          query: searchQuery,
                          filterMode: 'free',
                        })
                      }
                      className={cn(
                        'rounded-md border px-2.5 sm:px-2 py-1.5 sm:py-1 text-xs sm:text-[11px] font-medium cursor-pointer transition-colors',
                        filterMode === 'free'
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Free ({freeCount})
                    </button>
                  </div>
                )}
              </div>

              {visibleModels.length === 0 ? (
                <div className="py-4 text-center text-xs text-muted-foreground">
                  No models match &ldquo;{searchQuery}&rdquo;.
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto rounded-md border bg-background divide-y">
                  {visibleModels.map((modelOption) => {
                    const selected = config.model.trim() === modelOption.id
                    const ctxLabel = formatContextLength(
                      modelOption.contextLength,
                    )
                    const hasDistinctLabel =
                      modelOption.label && modelOption.label !== modelOption.id

                    return (
                      <button
                        key={modelOption.id}
                        type="button"
                        data-ai-model-option={modelOption.id}
                        onClick={() => onChangeModel(modelOption.id)}
                        className={cn(
                          'w-full flex items-center justify-between gap-2 px-2.5 py-2.5 sm:py-2 text-left transition-colors cursor-pointer',
                          selected
                            ? 'bg-primary/10 text-foreground'
                            : 'hover:bg-accent/60',
                        )}
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                'text-xs font-medium truncate',
                                !hasDistinctLabel && 'font-mono',
                              )}
                            >
                              {modelOption.label || modelOption.id}
                            </span>
                            {modelOption.badge && (
                              <span
                                className={cn(
                                  'rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide leading-none',
                                  modelOption.badge === 'Free'
                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                    : 'bg-primary/15 text-primary',
                                )}
                              >
                                {modelOption.badge}
                              </span>
                            )}
                            {ctxLabel && (
                              <span className="rounded border px-1.5 py-0.5 text-[9px] font-mono text-muted-foreground leading-none">
                                {ctxLabel}
                              </span>
                            )}
                          </div>
                          {hasDistinctLabel && (
                            <div className="text-[10px] font-mono text-muted-foreground truncate">
                              {modelOption.id}
                            </div>
                          )}
                        </div>

                        {selected && (
                          <Check className="size-3.5 text-primary shrink-0" />
                        )}
                      </button>
                    )
                  })}
                </div>
              )}

              {filteredModels.length > MAX_RENDERED_MODELS && (
                <div className="text-[10px] text-muted-foreground text-center">
                  Showing first {MAX_RENDERED_MODELS} of{' '}
                  {filteredModels.length} matches — type to narrow search.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
