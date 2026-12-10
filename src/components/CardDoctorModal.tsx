import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
  Stethoscope,
  X,
} from 'lucide-react'
import {
  ProposedCardChecklist,
  type EditableProposedCard,
} from '@/components/AiCardPreviewModal'
import { AiProviderIcon } from '@/components/AiProviderIcon'
import { FormattedText } from '@/components/FormattedText'
import { Button } from '@/components/ui/button'
import { applyCardDoctorProposal } from '@/db/remRepository'
import {
  requestAiCardDoctor,
  type AiCardDoctorApplyMode,
  type AiCardDoctorDiagnosis,
} from '@/lib/ai/cardGen'
import { useAiConfig } from '@/lib/ai/config'
import { buildCardContext } from '@/lib/ai/contextBuilder'
import { isAbortError } from '@/lib/ai/errors'
import type { AppSettings } from '@/lib/settingsStore'
import { cn } from '@/lib/utils'
import type { Card, ExamPlan, Rem, RemReference } from '@/types/domain'

export interface CardDoctorModalProps {
  open: boolean
  onClose: () => void
  card: Card
  rem: Rem | null
  allRems: Rem[]
  remRefs?: RemReference[]
  examPlans?: ExamPlan[]
  settings: AppSettings
  now?: number
  onApplied?: (result: {
    mode: AiCardDoctorApplyMode
    insertedCount: number
    replaced: boolean
  }) => void
}

function CardDoctorModalBody({
  onClose,
  card,
  rem,
  allRems,
  remRefs,
  examPlans,
  settings,
  now,
  onApplied,
}: Omit<CardDoctorModalProps, 'open'>) {
  const aiConfig = useAiConfig()
  const [contextExpanded, setContextExpanded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [diagnosis, setDiagnosis] = useState<AiCardDoctorDiagnosis | null>(null)
  const [items, setItems] = useState<EditableProposedCard[]>([])
  const [applyMode, setApplyMode] =
    useState<AiCardDoctorApplyMode>('insert_and_suspend')

  const abortRef = useRef<AbortController | null>(null)

  const canReplaceOriginal = Boolean(
    rem && !rem.table && !rem.occlusion && card.cardType !== 'table' && card.cardType !== 'image_occlusion',
  )

  const cardContext = useMemo(
    () =>
      buildCardContext({
        card,
        allRems,
        remRefs,
        examPlans,
        now,
        hideAnswerInPreview: false,
        leechThreshold: settings.scheduler.leechThreshold,
      }),
    [
      card,
      allRems,
      remRefs,
      examPlans,
      now,
      settings.scheduler.leechThreshold,
    ],
  )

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

  async function handleDiagnose() {
    if (cardContext.targetIsPrivate || loading) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setLoading(true)
    setError(null)

    try {
      const result = await requestAiCardDoctor(
        {
          config: aiConfig,
          appLanguage: settings.language,
          context: cardContext,
          card,
        },
        controller.signal,
      )
      setDiagnosis(result)
      setItems(
        result.proposals.map((p) => ({
          id: p.id,
          content: p.content,
          children: [...p.children],
          rationale: p.rationale,
          selected: p.isValid,
          parsedSpecs: p.parsedSpecs,
          isValid: p.isValid,
          validationError: p.validationError,
        })),
      )

      if (
        result.strategy === 'rewrite' &&
        result.proposals.length <= 1 &&
        canReplaceOriginal
      ) {
        setApplyMode('replace')
      } else {
        setApplyMode('insert_and_suspend')
      }
    } catch (err) {
      if (isAbortError(err)) return
      setError(
        err instanceof Error ? err.message : 'Failed to diagnose leech card.',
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

  const selectedCards = useMemo(
    () =>
      items
        .filter((i) => i.selected && i.isValid)
        .map((i) => ({
          content: i.content.trim(),
          children: i.children.map((c) => c.trim()).filter(Boolean),
        })),
    [items],
  )

  async function handleApply() {
    if (selectedCards.length === 0 || applying) return
    setApplying(true)
    setError(null)
    try {
      const res = await applyCardDoctorProposal({
        targetRemId: card.remId,
        targetCardId: card.id,
        mode: canReplaceOriginal ? applyMode : applyMode === 'replace' ? 'insert_and_suspend' : applyMode,
        cards: selectedCards,
      })
      onApplied?.({
        mode: applyMode,
        insertedCount: res.createdRems.length,
        replaced: res.updatedRemId !== null,
      })
      onClose()
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to apply Card Doctor fix.',
      )
    } finally {
      setApplying(false)
    }
  }

  const effectiveMode: AiCardDoctorApplyMode =
    !canReplaceOriginal && applyMode === 'replace'
      ? 'insert_and_suspend'
      : applyMode

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Card Doctor"
      data-testid="card-doctor-modal"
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
            <Stethoscope className="size-4 text-destructive shrink-0" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="text-sm font-semibold truncate">Card Doctor</h2>
                <span className="rounded border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive shrink-0">
                  Leech · {card.lapses} lapses
                </span>
              </div>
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
            data-doctor-context-toggle=""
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
              <span>Context sent (~{cardContext.estimatedTokens} tokens)</span>
            </span>
            <span className="flex flex-wrap items-center gap-1">
              {cardContext.excludedPrivateCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                  <ShieldCheck className="size-2.5" />
                  {cardContext.excludedPrivateCount} #private excluded
                </span>
              )}
              {cardContext.truncated && (
                <span className="rounded border px-1.5 py-0.5 text-[10px]">
                  Trimmed
                </span>
              )}
            </span>
          </button>

          {contextExpanded && (
            <pre
              data-doctor-context-preview=""
              className="mt-2 max-h-44 overflow-y-auto rounded-md border bg-background p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-muted-foreground"
            >
              {cardContext.previewText}
            </pre>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-0">
          {cardContext.targetIsPrivate ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
                <ShieldAlert className="size-4 shrink-0" />
                <span>#private bullet protected</span>
              </div>
              <p className="text-muted-foreground leading-relaxed">
                This card (or its parent section) is tagged{' '}
                <code>#private</code>, so its content is never sent to an AI
                provider. Remove the <code>#private</code> tag if you want Card
                Doctor to analyze it.
              </p>
            </div>
          ) : (
            <>
              {/* Leech Card Summary */}
              <div className="rounded-xl border bg-card/40 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] text-muted-foreground tabular-nums">
                    {card.reps} reps · {card.lapses} lapses ·{' '}
                    {card.stability.toFixed(1)}d stability · difficulty{' '}
                    {card.difficulty.toFixed(1)}
                  </div>
                  {loading ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleStop}
                      className="gap-1.5 text-xs h-7"
                    >
                      <Square className="size-3" />
                      <span>Stop</span>
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      data-testid="card-doctor-diagnose-btn"
                      onClick={() => void handleDiagnose()}
                      className="gap-1.5 text-xs h-8"
                    >
                      {diagnosis ? (
                        <RefreshCw className="size-3.5" />
                      ) : (
                        <Stethoscope className="size-3.5" />
                      )}
                      <span>
                        {diagnosis ? 'Re-diagnose' : 'Diagnose Leech Card'}
                      </span>
                    </Button>
                  )}
                </div>

                <div className="space-y-1 text-xs">
                  <div>
                    <span className="font-medium text-muted-foreground">
                      Prompt:{' '}
                    </span>
                    <FormattedText text={card.prompt} interactive={false} compact />
                  </div>
                  <div>
                    <span className="font-medium text-muted-foreground">
                      Answer:{' '}
                    </span>
                    <FormattedText
                      text={card.answer.replace(/\n+/g, ' · ')}
                      interactive={false}
                      compact
                    />
                  </div>
                </div>
              </div>

              {loading && (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                  <Loader2 className="size-4 animate-spin text-primary" />
                  <span>Diagnosing recall bottlenecks &amp; drafting atomic cards...</span>
                </div>
              )}

              {error && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-center justify-between gap-2">
                  <span>{error}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleDiagnose()}
                    className="h-7 px-2.5 text-xs shrink-0"
                  >
                    Retry
                  </Button>
                </div>
              )}

              {!loading && diagnosis && (
                <>
                  {diagnosis.wasTruncated && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                      <AlertCircle className="size-4 shrink-0 mt-0.5" />
                      <span>
                        {items.length > 0
                          ? `The AI response ended early and was cut off. Recovered ${items.length} complete card${items.length === 1 ? '' : 's'} — you can apply them or click Re-diagnose.`
                          : 'The AI response was cut off before completing any card suggestions. Try clicking Re-diagnose.'}
                      </span>
                    </div>
                  )}

                  {/* Diagnosis Card */}
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold">Diagnosis</span>
                      <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary uppercase tracking-wide">
                        {diagnosis.strategy === 'split'
                          ? 'Split into atomic cards'
                          : 'Atomic rewrite'}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-foreground/90">
                      {diagnosis.diagnosis}
                    </p>
                    {diagnosis.issues.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {diagnosis.issues.map((issue) => (
                          <span
                            key={issue}
                            className="rounded-md border bg-background px-2 py-0.5 text-[11px] text-muted-foreground"
                          >
                            {issue}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Editable Validated Proposals */}
                  {items.length > 0 && (
                    <ProposedCardChecklist items={items} onChange={setItems} />
                  )}

                  {/* Explicit Apply Mode Confirmation */}
                  <div className="rounded-xl border bg-card/40 p-3.5 space-y-2">
                    <div className="text-xs font-semibold">
                      How should Card Doctor apply the selected cards?
                    </div>
                    <div className="space-y-1.5 text-xs">
                      <label
                        className={cn(
                          'flex items-start gap-2.5 rounded-lg border p-3 sm:p-2.5 cursor-pointer transition-colors',
                          effectiveMode === 'insert_and_suspend'
                            ? 'border-primary bg-primary/5'
                            : 'hover:bg-accent/40',
                        )}
                      >
                        <input
                          type="radio"
                          name="card-doctor-apply-mode"
                          value="insert_and_suspend"
                          checked={effectiveMode === 'insert_and_suspend'}
                          onChange={() => setApplyMode('insert_and_suspend')}
                          className="mt-0.5 size-4 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-medium">
                            Insert below &amp; suspend original leech (Recommended)
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            Keeps your original note intact, disables the
                            struggling card from reviews, and starts tracking the
                            new cards.
                          </div>
                        </div>
                      </label>

                      {canReplaceOriginal && (
                        <label
                          className={cn(
                            'flex items-start gap-2.5 rounded-lg border p-3 sm:p-2.5 cursor-pointer transition-colors',
                            effectiveMode === 'replace'
                              ? 'border-primary bg-primary/5'
                              : 'hover:bg-accent/40',
                          )}
                        >
                          <input
                            type="radio"
                            name="card-doctor-apply-mode"
                            value="replace"
                            checked={effectiveMode === 'replace'}
                            onChange={() => setApplyMode('replace')}
                            className="mt-0.5 size-4 shrink-0"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="font-medium">
                              Replace original bullet
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              Overwrites the original bullet with the first
                              selected card and inserts any extra cards below it.
                            </div>
                            {effectiveMode === 'replace' && rem && (
                              <div className="rounded border bg-background px-2 py-1 font-mono text-[11px] text-muted-foreground break-words">
                                Original: {rem.content}
                              </div>
                            )}
                          </div>
                        </label>
                      )}

                      <label
                        className={cn(
                          'flex items-start gap-2.5 rounded-lg border p-3 sm:p-2.5 cursor-pointer transition-colors',
                          effectiveMode === 'insert_keep'
                            ? 'border-primary bg-primary/5'
                            : 'hover:bg-accent/40',
                        )}
                      >
                        <input
                          type="radio"
                          name="card-doctor-apply-mode"
                          value="insert_keep"
                          checked={effectiveMode === 'insert_keep'}
                          onChange={() => setApplyMode('insert_keep')}
                          className="mt-0.5 size-4 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-medium">
                            Insert below &amp; keep original active
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            Adds the new atomic cards below the bullet without
                            modifying or suspending the original card.
                          </div>
                        </div>
                      </label>
                    </div>
                  </div>
                </>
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
            data-testid="card-doctor-apply-btn"
            disabled={
              cardContext.targetIsPrivate ||
              loading ||
              applying ||
              !diagnosis ||
              selectedCards.length === 0
            }
            onClick={() => void handleApply()}
            className="h-9 sm:h-8 gap-1.5"
          >
            {applying && <Loader2 className="size-3.5 animate-spin" />}
            <span>
              Apply Fix ({selectedCards.length} card
              {selectedCards.length === 1 ? '' : 's'})
            </span>
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function CardDoctorModal({ open, ...rest }: CardDoctorModalProps) {
  if (!open) return null
  return <CardDoctorModalBody {...rest} />
}
