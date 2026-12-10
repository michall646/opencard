import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react'
import { AiProviderIcon } from '@/components/AiProviderIcon'
import { FormattedText } from '@/components/FormattedText'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  requestAiCardGeneration,
  validateProposedCard,
  type AiProposedCard,
} from '@/lib/ai/cardGen'
import { useAiConfig } from '@/lib/ai/config'
import type { BuiltDocumentContext } from '@/lib/ai/contextBuilder'
import { isAbortError } from '@/lib/ai/errors'
import type { AiCardGenStyle } from '@/lib/ai/prompts'
import { extractCardDelimiter, type ParsedCardSpec } from '@/lib/cardParser'
import type { GeneratedCardInsertSpec } from '@/db/remRepository'
import type { SupportedLocale } from '@/lib/settingsStore'
import { newId } from '@/lib/tree'
import { cn } from '@/lib/utils'

export interface EditableProposedCard {
  id: string
  content: string
  children: string[]
  rationale?: string
  selected: boolean
  parsedSpecs: ParsedCardSpec[]
  isValid: boolean
  validationError: string | null
}

function toEditableCards(proposals: AiProposedCard[]): EditableProposedCard[] {
  return proposals.map((p) => ({
    id: p.id,
    content: p.content,
    children: [...p.children],
    rationale: p.rationale,
    selected: p.isValid,
    parsedSpecs: p.parsedSpecs,
    isValid: p.isValid,
    validationError: p.validationError,
  }))
}

function summarizeCardBadges(specs: ParsedCardSpec[]): string[] {
  if (specs.length === 0) return []
  const first = specs[0]
  if (first.cardType === 'cloze') {
    return [`Cloze (${specs.length})`]
  }
  if (first.cardType === 'ordered_list') {
    const itemCount = first.items?.length ?? 0
    return [
      specs.length > 1
        ? `Ordered · Both (${itemCount})`
        : `Ordered (${itemCount})`,
    ]
  }
  if (first.cardType === 'list') {
    const itemCount = first.items?.length ?? 0
    return [
      specs.length > 1 ? `List · Both (${itemCount})` : `List (${itemCount})`,
    ]
  }
  if (first.cardType === 'multiline') {
    const itemCount = first.items?.length ?? 0
    return [
      specs.length > 1
        ? `Multiline · Both (${itemCount})`
        : `Multiline (${itemCount})`,
    ]
  }
  if (specs.length > 1) return ['Basic · Both']
  return [first.direction === 'reverse' ? 'Basic · Reverse' : 'Basic · Forward']
}

export interface ProposedCardChecklistProps {
  items: EditableProposedCard[]
  onChange: (next: EditableProposedCard[]) => void
}

export function ProposedCardChecklist({
  items,
  onChange,
}: ProposedCardChecklistProps) {
  const validItems = useMemo(() => items.filter((i) => i.isValid), [items])
  const selectedValidItems = useMemo(
    () => items.filter((i) => i.selected && i.isValid),
    [items],
  )
  const totalFsrsCards = useMemo(
    () =>
      selectedValidItems.reduce(
        (sum, item) => sum + item.parsedSpecs.length,
        0,
      ),
    [selectedValidItems],
  )

  const allSelected =
    validItems.length > 0 && validItems.every((i) => i.selected)
  const someSelected = validItems.some((i) => i.selected)
  const headerChecked: boolean | 'indeterminate' = allSelected
    ? true
    : someSelected
      ? 'indeterminate'
      : false

  function updateItem(
    id: string,
    nextContent: string,
    nextChildren: string[],
  ) {
    const check = validateProposedCard(nextContent, nextChildren)
    onChange(
      items.map((item) => {
        if (item.id !== id) return item
        return {
          ...item,
          content: nextContent,
          children: nextChildren,
          parsedSpecs: check.parsedSpecs,
          isValid: check.isValid,
          validationError: check.validationError,
          selected: check.isValid ? item.selected : false,
        }
      }),
    )
  }

  function handleToggleAll() {
    const nextVal = !allSelected
    onChange(
      items.map((item) => ({
        ...item,
        selected: item.isValid ? nextVal : false,
      })),
    )
  }

  function handleAddManualCard() {
    const content = 'Question :: Answer'
    const check = validateProposedCard(content, [])
    onChange([
      ...items,
      {
        id: newId(),
        content,
        children: [],
        selected: check.isValid,
        parsedSpecs: check.parsedSpecs,
        isValid: check.isValid,
        validationError: check.validationError,
      },
    ])
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/25 px-3 py-2 text-xs">
        <label className="inline-flex items-center gap-2 cursor-pointer select-none">
          <Checkbox
            aria-label="Select all proposed cards"
            checked={headerChecked}
            onCheckedChange={handleToggleAll}
          />
          <span className="font-medium">
            {selectedValidItems.length} of {items.length} bullet
            {items.length === 1 ? '' : 's'} selected
          </span>
        </label>
        <span className="text-[11px] text-muted-foreground tabular-nums">
          {totalFsrsCards} FSRS card{totalFsrsCards === 1 ? '' : 's'} will be
          tracked
        </span>
      </div>

      <div className="space-y-2">
        {items.map((item, idx) => {
          const delim = extractCardDelimiter(item.content)
          const showChildren =
            Boolean(delim?.isMultiline) || item.children.length > 0
          const badges = summarizeCardBadges(item.parsedSpecs)

          return (
            <div
              key={item.id}
              data-proposed-card-row=""
              className={cn(
                'rounded-xl border bg-card/60 p-3 space-y-2 transition-colors',
                !item.isValid && 'border-destructive/50 bg-destructive/5',
                item.selected && item.isValid && 'border-primary/40',
              )}
            >
              <div className="flex items-start gap-2.5">
                <Checkbox
                  aria-label={`Select proposed card ${idx + 1}`}
                  checked={item.selected && item.isValid}
                  disabled={!item.isValid}
                  onCheckedChange={(checked) =>
                    onChange(
                      items.map((cur) =>
                        cur.id === item.id
                          ? { ...cur, selected: Boolean(checked) && cur.isValid }
                          : cur,
                      ),
                    )
                  }
                  className="mt-1.5"
                />

                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      {badges.map((b) => (
                        <span
                          key={b}
                          className="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary"
                        >
                          {b}
                        </span>
                      ))}
                      {item.rationale && (
                        <span className="text-[11px] text-muted-foreground break-words min-w-0">
                          {item.rationale}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      title="Discard card"
                      aria-label={`Discard proposed card ${idx + 1}`}
                      onClick={() =>
                        onChange(items.filter((cur) => cur.id !== item.id))
                      }
                      className="rounded p-1.5 sm:p-1 text-muted-foreground hover:bg-accent hover:text-destructive cursor-pointer shrink-0"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>

                  <input
                    type="text"
                    value={item.content}
                    aria-label={`Card ${idx + 1} content`}
                    onChange={(e) =>
                      updateItem(item.id, e.target.value, item.children)
                    }
                    className="w-full h-9 rounded-md border bg-background px-2.5 py-1.5 text-base sm:text-sm font-mono outline-none focus:ring-2 focus:ring-ring"
                  />

                  {showChildren && (
                    <div className="pl-3 border-l-2 border-border/70 space-y-1.5">
                      {item.children.map((child, childIdx) => (
                        <div
                          key={childIdx}
                          className="flex items-center gap-1.5"
                        >
                          <input
                            type="text"
                            value={child}
                            aria-label={`Card ${idx + 1} child bullet ${childIdx + 1}`}
                            onChange={(e) => {
                              const nextChildren = item.children.map((c, i) =>
                                i === childIdx ? e.target.value : c,
                              )
                              updateItem(item.id, item.content, nextChildren)
                            }}
                            className="flex-1 h-9 sm:h-8 rounded-md border bg-background px-2 py-1 text-base sm:text-xs outline-none focus:ring-2 focus:ring-ring"
                          />
                          <button
                            type="button"
                            aria-label={`Remove child bullet ${childIdx + 1}`}
                            onClick={() => {
                              const nextChildren = item.children.filter(
                                (_, i) => i !== childIdx,
                              )
                              updateItem(item.id, item.content, nextChildren)
                            }}
                            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-destructive cursor-pointer"
                          >
                            <X className="size-3" />
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          updateItem(item.id, item.content, [
                            ...item.children,
                            'New item',
                          ])
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-pointer"
                      >
                        <Plus className="size-3" />
                        <span>Add child bullet</span>
                      </button>
                    </div>
                  )}

                  {!item.isValid && item.validationError ? (
                    <p className="flex items-center gap-1.5 text-xs text-destructive">
                      <AlertCircle className="size-3.5 shrink-0" />
                      <span>{item.validationError}</span>
                    </p>
                  ) : item.parsedSpecs[0] ? (
                    <div className="rounded-md bg-muted/30 px-2.5 py-1.5 text-xs space-y-0.5 text-muted-foreground">
                      <div className="truncate">
                        <span className="font-medium text-foreground/80">
                          Front:{' '}
                        </span>
                        <FormattedText
                          text={item.parsedSpecs[0].prompt}
                          interactive={false}
                          compact
                        />
                      </div>
                      <div className="truncate">
                        <span className="font-medium text-foreground/80">
                          Back:{' '}
                        </span>
                        <FormattedText
                          text={item.parsedSpecs[0].answer.replace(/\n+/g, ' · ')}
                          interactive={false}
                          compact
                        />
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          )
        })}
      </div>

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleAddManualCard}
        className="w-full gap-1.5 text-xs border-dashed"
      >
        <Plus className="size-3.5" />
        <span>Add card manually</span>
      </Button>
    </div>
  )
}

export interface AiCardScopeOption {
  id: string
  label: string
  active: boolean
  onSelect: () => void
}

export interface AiCardPreviewModalProps {
  open: boolean
  onClose: () => void
  title?: string
  context: BuiltDocumentContext
  scopeOptions?: AiCardScopeOption[]
  appLanguage: SupportedLocale
  initialProposals?: AiProposedCard[]
  onInsert: (cards: GeneratedCardInsertSpec[]) => Promise<void>
}

const STYLE_OPTIONS: Array<{ id: AiCardGenStyle; label: string }> = [
  { id: 'mixed', label: 'Balanced' },
  { id: 'basic', label: 'Basic (:: / <>)' },
  { id: 'cloze', label: 'Cloze ({{c1::...}})' },
  { id: 'multiline', label: 'Multiline / List' },
]

const COUNT_OPTIONS = [3, 5, 8, 12]

function AiCardPreviewModalBody({
  onClose,
  title,
  context,
  scopeOptions,
  appLanguage,
  initialProposals,
  onInsert,
}: Omit<AiCardPreviewModalProps, 'open'>) {
  const aiConfig = useAiConfig()
  const [style, setStyle] = useState<AiCardGenStyle>('mixed')
  const [count, setCount] = useState<number>(5)
  const [focusHint, setFocusHint] = useState('')
  const [contextExpanded, setContextExpanded] = useState(false)

  const [loading, setLoading] = useState(false)
  const [inserting, setInserting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [metaNotice, setMetaNotice] = useState<string | null>(null)
  const [wasTruncated, setWasTruncated] = useState(false)
  const [hasGenerated, setHasGenerated] = useState(
    Boolean(initialProposals && initialProposals.length > 0),
  )
  const [items, setItems] = useState<EditableProposedCard[]>(() =>
    initialProposals ? toEditableCards(initialProposals) : [],
  )

  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      abortRef.current = null
    }
  }, [])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        abortRef.current?.abort()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onClose])

  async function handleGenerate() {
    if (context.targetIsPrivate || loading) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setLoading(true)
    setError(null)
    setMetaNotice(null)
    setWasTruncated(false)

    try {
      const result = await requestAiCardGeneration(
        {
          config: aiConfig,
          appLanguage,
          context,
          style,
          count,
          focusHint,
        },
        controller.signal,
      )
      setHasGenerated(true)
      setWasTruncated(result.wasTruncated)
      setItems(toEditableCards(result.proposals))

      const notices: string[] = []
      if (result.discardedInvalidCount > 0) {
        notices.push(
          `Filtered out ${result.discardedInvalidCount} malformed suggestion${result.discardedInvalidCount === 1 ? '' : 's'}.`,
        )
      }
      if (
        result.usedFallbackParser &&
        !result.wasTruncated &&
        result.proposals.length > 0
      ) {
        notices.push('Recovered cards from non-JSON response formatting.')
      }
      if (notices.length > 0) {
        setMetaNotice(notices.join(' '))
      }
    } catch (err) {
      if (isAbortError(err)) return
      setError(
        err instanceof Error ? err.message : 'Failed to generate flashcards.',
      )
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
      }
      setLoading(false)
    }
  }

  function handleStop() {
    abortRef.current?.abort()
    abortRef.current = null
    setLoading(false)
  }

  const selectedToInsert = useMemo(
    () =>
      items
        .filter((i) => i.selected && i.isValid)
        .map((i) => ({
          content: i.content.trim(),
          children: i.children.map((c) => c.trim()).filter(Boolean),
        })),
    [items],
  )

  async function handleInsertConfirm() {
    if (selectedToInsert.length === 0 || inserting) return
    setInserting(true)
    setError(null)
    try {
      await onInsert(selectedToInsert)
      onClose()
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to insert flashcards.',
      )
    } finally {
      setInserting(false)
    }
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="ai-card-preview-modal"
      onClick={() => {
        abortRef.current?.abort()
        onClose()
      }}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[92dvh] sm:max-h-[90dvh] rounded-t-2xl sm:rounded-2xl border bg-popover text-popover-foreground shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="border-b px-3.5 sm:px-4 py-3 flex items-center justify-between gap-2 shrink-0 bg-card/50">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="size-4 text-primary shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold truncate">{title}</h2>
              <div className="flex items-center gap-1 text-[11px] text-muted-foreground truncate">
                <AiProviderIcon
                  presetId={aiConfig.presetId}
                  className="size-3 shrink-0"
                />
                <span className="truncate font-mono">{aiConfig.model}</span>
              </div>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9 sm:size-8 shrink-0"
            aria-label="Close modal"
            onClick={() => {
              abortRef.current?.abort()
              onClose()
            }}
          >
            <X className="size-4" />
          </Button>
        </div>

        {/* Collapsible Context Preview */}
        <div className="border-b bg-muted/20 px-4 py-2 shrink-0">
          <button
            type="button"
            data-cardgen-context-toggle=""
            aria-expanded={contextExpanded}
            onClick={() => setContextExpanded((prev) => !prev)}
            className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer text-left"
          >
            <span className="inline-flex items-center gap-1.5 font-medium">
              {contextExpanded ? (
                <ChevronDown className="size-3.5 shrink-0" />
              ) : (
                <ChevronRight className="size-3.5 shrink-0" />
              )}
              <span>Context sent (~{context.estimatedTokens} tokens)</span>
            </span>
            <span className="flex flex-wrap items-center gap-1">
              {context.excludedPrivateCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                  <ShieldCheck className="size-2.5" />
                  {context.excludedPrivateCount} #private excluded
                </span>
              )}
              {context.truncated && (
                <span className="rounded border px-1.5 py-0.5 text-[10px]">
                  Trimmed
                </span>
              )}
            </span>
          </button>

          {contextExpanded && (
            <pre
              data-cardgen-context-preview=""
              className="mt-2 max-h-44 overflow-y-auto rounded-md border bg-background p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-muted-foreground"
            >
              {context.text}
            </pre>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-4 min-h-0">
          {context.targetIsPrivate ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
                <ShieldAlert className="size-4 shrink-0" />
                <span>#private notes protected</span>
              </div>
              <p className="text-muted-foreground leading-relaxed">
                This document or selected section is tagged{' '}
                <code>#private</code>, so its content is never sent to an AI
                provider. Remove the <code>#private</code> tag if you want to
                generate flashcards from it.
              </p>
            </div>
          ) : (
            <>
              {!initialProposals && (
                <div className="rounded-xl border bg-card/40 p-3.5 space-y-3">
                  {scopeOptions && scopeOptions.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground mr-1">
                        Source:
                      </span>
                      {scopeOptions.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={opt.onSelect}
                          className={cn(
                            'rounded-full border px-2.5 py-1 sm:py-0.5 text-xs font-medium transition-colors cursor-pointer',
                            opt.active
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'bg-background text-muted-foreground hover:bg-accent hover:text-foreground',
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground mr-0.5">
                        Style:
                      </span>
                      {STYLE_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setStyle(opt.id)}
                          className={cn(
                            'rounded-full border px-2.5 py-1 sm:py-0.5 text-xs font-medium transition-colors cursor-pointer',
                            style === opt.id
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'bg-background text-muted-foreground hover:bg-accent hover:text-foreground',
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Count:
                      </span>
                      {COUNT_OPTIONS.map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setCount(n)}
                          className={cn(
                            'rounded-md border px-2.5 sm:px-2 py-1 sm:py-0.5 text-xs tabular-nums transition-colors cursor-pointer',
                            count === n
                              ? 'border-primary bg-primary/15 text-primary font-semibold'
                              : 'bg-background text-muted-foreground hover:bg-accent',
                          )}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="text"
                      value={focusHint}
                      onChange={(e) => setFocusHint(e.target.value)}
                      placeholder="Optional focus (e.g. definitions, mechanisms, clinical pitfalls)..."
                      className="flex-1 h-9 rounded-md border bg-background px-2.5 py-1.5 text-base sm:text-xs outline-none focus:ring-2 focus:ring-ring"
                    />
                    {loading ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleStop}
                        className="h-9 sm:h-8 gap-1.5 text-xs shrink-0"
                      >
                        <Square className="size-3.5" />
                        <span>Stop</span>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        data-testid="ai-cardgen-generate-btn"
                        onClick={() => void handleGenerate()}
                        className="h-9 sm:h-8 gap-1.5 text-xs shrink-0"
                      >
                        {hasGenerated ? (
                          <RefreshCw className="size-3.5" />
                        ) : (
                          <Sparkles className="size-3.5" />
                        )}
                        <span>
                          {hasGenerated ? 'Regenerate' : 'Generate Flashcards'}
                        </span>
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {loading && (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                  <Loader2 className="size-4 animate-spin text-primary" />
                  <span>Generating & validating flashcards...</span>
                </div>
              )}

              {error && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 break-words">{error}</span>
                  {!initialProposals && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleGenerate()}
                      className="h-8 sm:h-7 px-2.5 text-xs shrink-0"
                    >
                      Retry
                    </Button>
                  )}
                </div>
              )}

              {!loading && wasTruncated && items.length > 0 && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                  <AlertCircle className="size-4 shrink-0 mt-0.5" />
                  <span>
                    The AI response ended early and was cut off. Recovered{' '}
                    {items.length} complete card{items.length === 1 ? '' : 's'}{' '}
                    — you can insert them or click Regenerate.
                  </span>
                </div>
              )}

              {metaNotice && (
                <p className="text-[11px] text-muted-foreground">
                  {metaNotice}
                </p>
              )}

              {!loading && items.length > 0 && (
                <ProposedCardChecklist items={items} onChange={setItems} />
              )}

              {!loading && hasGenerated && items.length === 0 && !error && (
                <div className="rounded-xl border border-dashed p-6 text-center text-xs text-muted-foreground space-y-2">
                  <p>
                    {wasTruncated
                      ? 'The AI response was cut off before completing any flashcards. Try lowering the card count or clicking Regenerate.'
                      : 'No valid openCard flashcards were extracted.'}
                  </p>
                  {!initialProposals && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleGenerate()}
                    >
                      Try Regenerating
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="border-t bg-muted/20 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] flex flex-wrap items-center justify-end gap-2 shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 sm:h-8"
            onClick={() => {
              abortRef.current?.abort()
              onClose()
            }}
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            data-testid="ai-cardgen-insert-btn"
            disabled={
              context.targetIsPrivate ||
              loading ||
              inserting ||
              selectedToInsert.length === 0
            }
            onClick={() => void handleInsertConfirm()}
            className="h-9 sm:h-8 gap-1.5"
          >
            {inserting && <Loader2 className="size-3.5 animate-spin" />}
            <span>
              Insert {selectedToInsert.length} Flashcard
              {selectedToInsert.length === 1 ? '' : 's'}
            </span>
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function AiCardPreviewModal({
  open,
  title = 'Generate Flashcards (AI)',
  ...rest
}: AiCardPreviewModalProps) {
  if (!open) return null
  return <AiCardPreviewModalBody title={title} {...rest} />
}
