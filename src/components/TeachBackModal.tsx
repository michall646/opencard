import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  GraduationCap,
  Loader2,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  X,
} from 'lucide-react'
import {
  ProposedCardChecklist,
  type EditableProposedCard,
} from '@/components/AiCardPreviewModal'
import { AiProviderIcon } from '@/components/AiProviderIcon'
import { TutorMarkdown } from '@/components/TutorMarkdown'
import { Button } from '@/components/ui/button'
import {
  insertGeneratedCardRems,
  type GeneratedCardInsertSpec,
} from '@/db/remRepository'
import type { AiProposedCard } from '@/lib/ai/cardGen'
import { useAiConfig } from '@/lib/ai/config'
import { isAbortError } from '@/lib/ai/errors'
import {
  buildTeachBackSystemPrompt,
  type TutorMessage,
} from '@/lib/ai/prompts'
import { streamAiChat } from '@/lib/ai/registry'
import {
  buildTeachBackContext,
  requestTeachBackGapCards,
  type TeachBackScope,
} from '@/lib/ai/teachBack'
import type { AiChatMessage } from '@/lib/ai/types'
import type { SupportedLocale } from '@/lib/settingsStore'
import { newId } from '@/lib/tree'
import { cn } from '@/lib/utils'
import type { Card, ExamPlan, Rem } from '@/types/domain'

export interface TeachBackModalProps {
  open: boolean
  initialScope: TeachBackScope
  allRems: Rem[]
  allCards: Card[]
  examPlans: ExamPlan[]
  appLanguage: SupportedLocale
  onClose: () => void
  onOpenRem?: (remId: string) => void
}

function encodeScopeKey(scope: TeachBackScope): string {
  if (scope.kind === 'exam_plan') return `plan:${scope.examPlan.id}`
  if (scope.kind === 'document') return `doc:${scope.remId}`
  if (scope.kind === 'folder') return `folder:${scope.remId}`
  return 'workspace'
}

function toEditableList(proposals: AiProposedCard[]): EditableProposedCard[] {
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

function TeachBackModalBody({
  initialScope,
  allRems,
  allCards,
  examPlans,
  appLanguage,
  onClose,
  onOpenRem,
}: Omit<TeachBackModalProps, 'open'>) {
  const aiConfig = useAiConfig()
  const [scope, setScope] = useState<TeachBackScope>(initialScope)
  const [messages, setMessages] = useState<TutorMessage[]>([])
  const [draft, setDraft] = useState('')
  const [contextExpanded, setContextExpanded] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [isNearBottom, setIsNearBottom] = useState(true)

  // Gap-to-card extraction view state
  const [viewMode, setViewMode] = useState<'coach' | 'cards'>('coach')
  const [extractingCards, setExtractingCards] = useState(false)
  const [extractError, setExtractError] = useState<string | null>(null)
  const [proposedCards, setProposedCards] = useState<EditableProposedCard[]>([])
  const [wasTruncated, setWasTruncated] = useState(false)
  const [cardsMetaNotice, setCardsMetaNotice] = useState<string | null>(null)
  const [selectedDocId, setSelectedDocId] = useState<string>('')
  const [insertingCards, setInsertingCards] = useState(false)
  const [insertNotice, setInsertNotice] = useState<string | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)

  const context = useMemo(
    () =>
      buildTeachBackContext({
        scope,
        allRems,
        allCards,
        examPlans,
      }),
    [scope, allRems, allCards, examPlans],
  )

  const systemPrompt = useMemo(
    () =>
      buildTeachBackSystemPrompt({
        config: aiConfig,
        appLanguage,
        title: context.title,
        scopeLabel: context.scopeLabel,
        examCountdown: context.examCountdown,
        contextText: context.text,
      }),
    [
      aiConfig,
      appLanguage,
      context.title,
      context.scopeLabel,
      context.examCountdown,
      context.text,
    ],
  )

  const activeScopeKey = encodeScopeKey(scope)

  const scopeOptions = useMemo(() => {
    const activePlans = examPlans.filter((p) => p.isActive)
    const docs = allRems.filter(
      (r) => r.deletedAt === null && r.type === 'document',
    )
    const folders = allRems.filter(
      (r) => r.deletedAt === null && r.type === 'folder',
    )
    return { activePlans, docs, folders }
  }, [examPlans, allRems])

  const effectiveTargetDocId = useMemo(() => {
    if (
      selectedDocId &&
      context.candidateDocuments.some((d) => d.id === selectedDocId)
    ) {
      return selectedDocId
    }
    return context.candidateDocuments[0]?.id ?? ''
  }, [selectedDocId, context.candidateDocuments])

  const hasAssistantReply = useMemo(
    () =>
      messages.some((m) => m.role === 'assistant' && m.content.trim().length > 0),
    [messages],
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

  useEffect(() => {
    if (isNearBottom && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, isNearBottom])

  function handleStop() {
    abortRef.current?.abort()
    abortRef.current = null
    setStreaming(false)
    setExtractingCards(false)
  }

  function handleResetSession() {
    handleStop()
    setMessages([])
    setViewMode('coach')
    setProposedCards([])
    setExtractError(null)
    setInsertNotice(null)
    window.setTimeout(() => inputRef.current?.focus(), 0)
  }

  function handleScopeSelectChange(encoded: string) {
    handleStop()
    setMessages([])
    setViewMode('coach')
    setProposedCards([])
    setExtractError(null)
    setInsertNotice(null)
    setSelectedDocId('')

    if (encoded === 'workspace') {
      setScope({ kind: 'workspace' })
      return
    }
    if (encoded.startsWith('plan:')) {
      const id = encoded.slice('plan:'.length)
      const plan = examPlans.find((p) => p.id === id)
      if (plan) {
        setScope({ kind: 'exam_plan', examPlan: plan })
      }
      return
    }
    if (encoded.startsWith('doc:')) {
      setScope({ kind: 'document', remId: encoded.slice('doc:'.length) })
      return
    }
    if (encoded.startsWith('folder:')) {
      setScope({ kind: 'folder', remId: encoded.slice('folder:'.length) })
    }
  }

  async function sendTurn(promptText: string, displayLabel?: string) {
    const trimmed = promptText.trim()
    if (!trimmed || context.targetIsPrivate || streaming) return

    setInsertNotice(null)
    const userMessage: TutorMessage = {
      id: newId(),
      role: 'user',
      content: trimmed,
      displayLabel,
      createdAt: Date.now(),
    }
    const assistantId = newId()
    const assistantMessage: TutorMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      createdAt: Date.now(),
      isStreaming: true,
    }

    const priorHistory: AiChatMessage[] = messages
      .filter((m) => !m.error && m.content.trim().length > 0)
      .slice(-10)
      .map((m) => ({
        role: m.role,
        content: m.content,
      }))

    const apiMessages: AiChatMessage[] = [
      { role: 'system', content: systemPrompt },
      ...priorHistory,
      { role: 'user', content: trimmed },
    ]

    setMessages((prev) => [...prev, userMessage, assistantMessage])
    setIsNearBottom(true)

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setStreaming(true)

    try {
      let accumulated = ''
      for await (const chunk of streamAiChat(
        {
          messages: apiMessages,
          config: aiConfig,
          temperature: 0.4,
        },
        controller.signal,
      )) {
        accumulated += chunk
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, content: accumulated } : m,
          ),
        )
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: accumulated.trim()
                  ? accumulated
                  : 'Explain a bit more about how the mechanism works so I can probe any subtle gaps.',
                isStreaming: false,
              }
            : m,
        ),
      )
    } catch (err) {
      if (isAbortError(err)) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, isStreaming: false } : m,
          ),
        )
      } else {
        const msg =
          err instanceof Error ? err.message : 'Teach-Back request failed.'
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, isStreaming: false, error: msg } : m,
          ),
        )
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
      }
      setStreaming(false)
    }
  }

  async function handleExtractGapCards() {
    if (extractingCards || streaming || context.targetIsPrivate) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setExtractingCards(true)
    setExtractError(null)
    setCardsMetaNotice(null)
    setWasTruncated(false)

    try {
      const result = await requestTeachBackGapCards(
        {
          messages,
          context,
          config: aiConfig,
          appLanguage,
        },
        controller.signal,
      )
      setProposedCards(toEditableList(result.proposals))
      setWasTruncated(result.wasTruncated)

      const notices: string[] = []
      if (result.discardedInvalidCount > 0) {
        notices.push(
          `Filtered out ${result.discardedInvalidCount} malformed card${result.discardedInvalidCount === 1 ? '' : 's'}.`,
        )
      }
      if (
        result.usedFallbackParser &&
        !result.wasTruncated &&
        result.proposals.length > 0
      ) {
        notices.push('Recovered cards from non-JSON response formatting.')
      }
      if (notices.length > 0) setCardsMetaNotice(notices.join(' '))
      setViewMode('cards')
    } catch (err) {
      if (!isAbortError(err)) {
        setExtractError(
          err instanceof Error ? err.message : 'Failed to extract gap cards.',
        )
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
      }
      setExtractingCards(false)
    }
  }

  const selectedInsertSpecs = useMemo<GeneratedCardInsertSpec[]>(
    () =>
      proposedCards
        .filter((i) => i.selected && i.isValid)
        .map((i) => ({
          content: i.content.trim(),
          children: i.children.map((c) => c.trim()).filter(Boolean),
        })),
    [proposedCards],
  )

  async function handleConfirmInsertCards() {
    if (
      !effectiveTargetDocId ||
      selectedInsertSpecs.length === 0 ||
      insertingCards
    ) {
      return
    }
    setInsertingCards(true)
    setExtractError(null)
    try {
      const created = await insertGeneratedCardRems({
        parentId: effectiveTargetDocId,
        cards: selectedInsertSpecs,
      })
      const cardCount = proposedCards
        .filter((i) => i.selected && i.isValid)
        .reduce((sum, i) => sum + i.parsedSpecs.length, 0)
      const docTitle =
        context.candidateDocuments.find((d) => d.id === effectiveTargetDocId)
          ?.title ?? 'Document'
      setInsertNotice(
        `Added ${created.length} outline bullet${created.length === 1 ? '' : 's'} (${cardCount} flashcard${cardCount === 1 ? '' : 's'}) to "${docTitle}".`,
      )
      setViewMode('coach')
    } catch (err) {
      setExtractError(
        err instanceof Error ? err.message : 'Failed to insert cards.',
      )
    } finally {
      setInsertingCards(false)
    }
  }

  async function handleCopyMessage(msg: TutorMessage) {
    try {
      await navigator.clipboard.writeText(msg.content)
      setCopiedId(msg.id)
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === msg.id ? null : cur))
      }, 1500)
    } catch {
      // Clipboard unavailable
    }
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Feynman Teach-Back Coach"
      data-testid="teach-back-modal"
      onClick={() => {
        handleStop()
        onClose()
      }}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl h-[92dvh] sm:h-[min(86dvh,46rem)] rounded-t-2xl sm:rounded-2xl border bg-popover text-popover-foreground shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="border-b px-3.5 sm:px-4 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-card/50">
          <div className="flex items-center gap-2 min-w-0">
            <GraduationCap className="size-4 text-primary shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold truncate">
                Feynman Teach-Back
              </h2>
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground truncate">
                <AiProviderIcon
                  presetId={aiConfig.presetId}
                  className="size-3 shrink-0"
                />
                <span className="truncate font-mono">{aiConfig.model}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <select
              aria-label="Teach-Back scope"
              value={activeScopeKey}
              onChange={(e) => handleScopeSelectChange(e.target.value)}
              className="h-9 sm:h-8 max-w-44 sm:max-w-56 rounded-md border bg-background px-2 py-1 text-base sm:text-xs outline-none truncate"
            >
              {scopeOptions.activePlans.length > 0 && (
                <optgroup label="Exam Plans">
                  {scopeOptions.activePlans.map((plan) => (
                    <option key={plan.id} value={`plan:${plan.id}`}>
                      Exam: {plan.title}
                    </option>
                  ))}
                </optgroup>
              )}
              {scopeOptions.docs.length > 0 && (
                <optgroup label="Documents">
                  {scopeOptions.docs.map((doc) => (
                    <option key={doc.id} value={`doc:${doc.id}`}>
                      {doc.content.trim() || 'Untitled Document'}
                    </option>
                  ))}
                </optgroup>
              )}
              {scopeOptions.folders.length > 0 && (
                <optgroup label="Folders">
                  {scopeOptions.folders.map((folder) => (
                    <option key={folder.id} value={`folder:${folder.id}`}>
                      Folder: {folder.content.trim() || 'Untitled Folder'}
                    </option>
                  ))}
                </optgroup>
              )}
              <option value="workspace">Entire Workspace</option>
            </select>

            {messages.length > 0 && viewMode === 'coach' && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9 sm:size-8"
                title="Reset session"
                aria-label="Reset session"
                onClick={handleResetSession}
              >
                <RotateCcw className="size-3.5" />
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9 sm:size-8 shrink-0"
              aria-label="Close modal"
              onClick={() => {
                handleStop()
                onClose()
              }}
            >
              <X className="size-4" />
            </Button>
          </div>
        </div>

        {/* Collapsible Context Summary */}
        <div className="border-b bg-muted/20 px-4 py-2 shrink-0">
          <button
            type="button"
            data-teachback-context-toggle=""
            aria-expanded={contextExpanded}
            onClick={() => setContextExpanded((prev) => !prev)}
            className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer text-left"
          >
            <span className="inline-flex items-center gap-1.5 font-medium min-w-0">
              {contextExpanded ? (
                <ChevronDown className="size-3.5 shrink-0" />
              ) : (
                <ChevronRight className="size-3.5 shrink-0" />
              )}
              <span className="truncate">
                {context.weakCards.length > 0
                  ? `${context.weakCards.length} weak card${context.weakCards.length === 1 ? '' : 's'} targeted`
                  : `${context.totalCardsInScope} cards in scope`}{' '}
                · ~{context.estimatedTokens} tokens
              </span>
            </span>

            <span className="flex flex-wrap items-center gap-1.5">
              {context.examCountdown && (
                <span className="rounded border px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                  {context.examCountdown.daysLeft}d to{' '}
                  {context.examCountdown.title}
                </span>
              )}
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
            <div
              data-teachback-context-preview=""
              className="mt-2 max-h-48 overflow-y-auto space-y-2"
            >
              {context.weakCards.length > 0 && (
                <div className="rounded-lg border bg-background divide-y">
                  {context.weakCards.map((wc) => (
                    <div
                      key={wc.card.id}
                      className="px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2"
                    >
                      <span className="truncate text-foreground font-medium">
                        {wc.card.prompt}
                      </span>
                      <span className="shrink-0 text-muted-foreground tabular-nums">
                        {wc.reasons.join(' · ')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <pre className="rounded-md border bg-background p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-muted-foreground">
                {context.text}
              </pre>
            </div>
          )}
        </div>

        {/* Body */}
        {context.targetIsPrivate ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-sm text-center space-y-2">
              <ShieldAlert className="size-8 mx-auto text-muted-foreground" />
              <h3 className="text-sm font-semibold">
                #private content excluded
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                This scope is tagged <code className="font-mono">#private</code>
                , so its notes and cards are never sent to external AI
                providers. Choose another document, folder, or exam scope above.
              </p>
            </div>
          </div>
        ) : viewMode === 'cards' ? (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="border-b px-4 py-2 flex items-center justify-between gap-2 bg-muted/15 shrink-0">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs gap-1"
                onClick={() => setViewMode('coach')}
              >
                <ArrowLeft className="size-3.5" />
                <span>Back to Coach</span>
              </Button>
              <span className="text-xs font-medium text-muted-foreground">
                Patch Gaps with New Flashcards
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {wasTruncated && (
                <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                  <AlertCircle className="size-3.5 shrink-0 mt-0.5" />
                  <span>
                    The AI response ended early, so any incomplete final card
                    was skipped. You can insert these cards now or go back to
                    try again.
                  </span>
                </div>
              )}
              {cardsMetaNotice && (
                <div className="rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                  {cardsMetaNotice}
                </div>
              )}
              {extractError && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {extractError}
                </div>
              )}
              <ProposedCardChecklist
                items={proposedCards}
                onChange={setProposedCards}
              />
            </div>

            <div className="border-t px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] bg-card/50 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs text-muted-foreground shrink-0">
                  Save to:
                </span>
                {context.candidateDocuments.length > 0 ? (
                  <select
                    aria-label="Insert into document"
                    value={effectiveTargetDocId}
                    onChange={(e) => setSelectedDocId(e.target.value)}
                    className="h-9 sm:h-8 max-w-48 rounded-md border bg-background px-2 py-1 text-base sm:text-xs outline-none truncate"
                  >
                    {context.candidateDocuments.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {doc.title}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-xs text-destructive">
                    Create a document first
                  </span>
                )}
              </div>

              <Button
                type="button"
                size="sm"
                disabled={
                  !effectiveTargetDocId ||
                  selectedInsertSpecs.length === 0 ||
                  insertingCards
                }
                onClick={() => void handleConfirmInsertCards()}
                className="h-9 sm:h-8 gap-1.5"
              >
                {insertingCards ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Sparkles className="size-3.5" />
                )}
                <span>
                  {insertingCards
                    ? 'Inserting...'
                    : `Insert ${selectedInsertSpecs.length} Bullet${selectedInsertSpecs.length === 1 ? '' : 's'}`}
                </span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col relative">
            {insertNotice && (
              <div className="mx-4 mt-3 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2 shrink-0">
                <span>{insertNotice}</span>
                {onOpenRem && effectiveTargetDocId && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenRem(effectiveTargetDocId)
                      onClose()
                    }}
                    className="font-medium underline shrink-0 cursor-pointer"
                  >
                    Open Note
                  </button>
                )}
              </div>
            )}

            {extractError && (
              <div className="mx-4 mt-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive flex items-center justify-between gap-2 shrink-0">
                <span>{extractError}</span>
                <button
                  type="button"
                  onClick={() => setExtractError(null)}
                  className="cursor-pointer"
                  aria-label="Dismiss error"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            )}

            <div
              ref={scrollRef}
              onScroll={() => {
                const el = scrollRef.current
                if (!el) return
                setIsNearBottom(
                  el.scrollHeight - el.scrollTop - el.clientHeight < 64,
                )
              }}
              className="flex-1 overflow-y-auto px-4 py-4 space-y-4"
            >
              {messages.length === 0 ? (
                <div className="h-full flex flex-col justify-center max-w-md mx-auto space-y-4 py-6">
                  <div className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-foreground">
                      Explain it in your own words
                    </h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Write out what you know about{' '}
                      <span className="text-foreground font-medium">
                        {context.title}
                      </span>{' '}
                      as if teaching a friend. The coach will challenge missing
                      links, spot fuzzy distinctions from your weak cards, and
                      help you patch gaps.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={streaming}
                      onClick={() =>
                        void sendTurn(
                          'Pick one of my weak concepts from this scope and ask me to explain it in my own words.',
                          'Pick a weak concept for me',
                        )
                      }
                      className="rounded-full border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Pick a weak concept for me
                    </button>
                    <button
                      type="button"
                      disabled={streaming}
                      onClick={() =>
                        void sendTurn(
                          'Give me a concrete real-world scenario targeting my hardest cards and ask me to explain why the mechanism works.',
                          'Test my intuition',
                        )
                      }
                      className="rounded-full border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Test my intuition
                    </button>
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={cn(
                      'flex flex-col gap-1',
                      msg.role === 'user' ? 'items-end' : 'items-start',
                    )}
                  >
                    {msg.role === 'user' ? (
                      <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-xs text-primary-foreground leading-relaxed whitespace-pre-wrap">
                        {msg.displayLabel ?? msg.content}
                      </div>
                    ) : (
                      <div className="w-full space-y-1.5">
                        {msg.error ? (
                          <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                            {msg.error}
                          </div>
                        ) : (
                          <div className="text-sm text-foreground leading-relaxed">
                            {msg.content ? (
                              <TutorMarkdown content={msg.content} />
                            ) : msg.isStreaming ? (
                              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                                <Loader2 className="size-3.5 animate-spin" />
                                Thinking...
                              </span>
                            ) : null}
                          </div>
                        )}

                        {!msg.isStreaming && msg.content && !msg.error && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleCopyMessage(msg)}
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
                            >
                              {copiedId === msg.id ? (
                                <Check className="size-3 text-emerald-500" />
                              ) : (
                                <Copy className="size-3" />
                              )}
                              <span>
                                {copiedId === msg.id ? 'Copied' : 'Copy'}
                              </span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {!isNearBottom && messages.length > 0 && (
              <div className="absolute bottom-28 right-5">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-7 rounded-full px-2.5 text-[11px] shadow-md gap-1"
                  onClick={() => {
                    if (scrollRef.current) {
                      scrollRef.current.scrollTop =
                        scrollRef.current.scrollHeight
                    }
                    setIsNearBottom(true)
                  }}
                >
                  <ArrowDown className="size-3" />
                  <span>Jump to latest</span>
                </Button>
              </div>
            )}

            {/* Composer & Extract Gaps Action */}
            <div className="border-t px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] bg-card/50 space-y-2 shrink-0">
              {hasAssistantReply && !streaming && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    Found a gap in your explanation?
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="teachback-extract-cards-btn"
                    disabled={extractingCards}
                    onClick={() => void handleExtractGapCards()}
                    className="h-8 sm:h-7 px-2.5 text-xs gap-1.5"
                  >
                    {extractingCards ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <Sparkles className="size-3 text-primary" />
                    )}
                    <span>
                      {extractingCards
                        ? 'Extracting gaps...'
                        : 'Turn Gaps into Cards'}
                    </span>
                  </Button>
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const next = draft.trim()
                  if (!next) return
                  setDraft('')
                  void sendTurn(next)
                }}
                className="flex items-end gap-2"
              >
                <textarea
                  ref={inputRef}
                  rows={2}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      const next = draft.trim()
                      if (!next || streaming) return
                      setDraft('')
                      void sendTurn(next)
                    }
                  }}
                  placeholder="Explain the concept in your own words..."
                  className="flex-1 min-w-0 resize-none rounded-xl border bg-background px-3 py-2 text-base sm:text-xs leading-relaxed outline-none focus:ring-2 focus:ring-ring"
                />
                {streaming ? (
                  <Button
                    type="button"
                    size="icon"
                    variant="secondary"
                    aria-label="Stop response"
                    onClick={handleStop}
                    className="size-10 sm:size-9 shrink-0 rounded-xl"
                  >
                    <Square className="size-3.5 fill-current" />
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    size="icon"
                    aria-label="Send explanation"
                    disabled={!draft.trim() || extractingCards}
                    className="size-10 sm:size-9 shrink-0 rounded-xl"
                  >
                    <Send className="size-3.5" />
                  </Button>
                )}
              </form>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

export function TeachBackModal({ open, ...rest }: TeachBackModalProps) {
  if (!open) return null
  return <TeachBackModalBody key={encodeScopeKey(rest.initialScope)} {...rest} />
}
