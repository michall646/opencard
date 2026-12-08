import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react'
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Eraser,
  FilePlus2,
  Loader2,
  Pencil,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  X,
} from 'lucide-react'
import { AiProviderIcon } from '@/components/AiProviderIcon'
import { TutorMarkdown } from '@/components/TutorMarkdown'
import { Button } from '@/components/ui/button'
import { useAiConfig } from '@/lib/ai/config'
import type { BuiltAiContext } from '@/lib/ai/contextBuilder'
import { isAbortError } from '@/lib/ai/errors'
import {
  extractBulletNoteSuggestion,
  extractSuggestedCardText,
  type TutorActionKind,
  type TutorMessage,
  type TutorQuickActionChip,
} from '@/lib/ai/prompts'
import { streamAiChat } from '@/lib/ai/registry'
import type { AiChatMessage } from '@/lib/ai/types'
import { newId } from '@/lib/tree'
import { cn } from '@/lib/utils'

export interface TutorWriteBackHandlers {
  appendBulletLabel?: string
  onAppendChildBullet?: (text: string) => Promise<void>
  currentCardContent?: string
  validateCardText?: (text: string) => string | null
  onUpdateCardText?: (nextContent: string) => Promise<void>
}

export interface TutorDrawerProps {
  open: boolean
  onClose: () => void
  title?: string
  subtitle?: string
  statusBadge?: string
  context: BuiltAiContext
  systemPrompt: string
  quickActions: TutorQuickActionChip[]
  messages: TutorMessage[]
  onMessagesChange: Dispatch<SetStateAction<TutorMessage[]>>
  pendingAction?: { id: number; action: TutorQuickActionChip } | null
  onPendingActionHandled?: (id: number) => void
  writeBack?: TutorWriteBackHandlers
  emptyHint?: string
  inputPlaceholder?: string
  onActionTriggered?: (action: TutorQuickActionChip) => void
}

export function TutorDrawer({
  open,
  onClose,
  title = 'AI Tutor',
  subtitle,
  statusBadge,
  context,
  systemPrompt,
  quickActions,
  messages,
  onMessagesChange,
  pendingAction,
  onPendingActionHandled,
  writeBack,
  emptyHint = 'Ask a question or pick a quick action below to get started.',
  inputPlaceholder = 'Ask the tutor a follow-up question...',
  onActionTriggered,
}: TutorDrawerProps) {
  const aiConfig = useAiConfig()
  const [input, setInput] = useState('')
  const [contextExpanded, setContextExpanded] = useState(false)
  const [isStreaming, setIsStreaming] = useState(false)

  // Write-back per-message UI state
  const [savedBulletMsgIds, setSavedBulletMsgIds] = useState<Set<string>>(
    () => new Set(),
  )
  const [savingBulletMsgId, setSavingBulletMsgId] = useState<string | null>(
    null,
  )
  const [editingBulletMsgId, setEditingBulletMsgId] = useState<string | null>(
    null,
  )
  const [bulletDraft, setBulletDraft] = useState('')

  const [updatedCardMsgIds, setUpdatedCardMsgIds] = useState<Set<string>>(
    () => new Set(),
  )
  const [savingCardMsgId, setSavingCardMsgId] = useState<string | null>(null)
  const [editingCardMsgId, setEditingCardMsgId] = useState<string | null>(null)
  const [cardDraft, setCardDraft] = useState('')
  const [writeBackError, setWriteBackError] = useState<string | null>(null)

  const messagesRef = useRef(messages)
  const systemPromptRef = useRef(systemPrompt)
  const aiConfigRef = useRef(aiConfig)

  useEffect(() => {
    messagesRef.current = messages
    systemPromptRef.current = systemPrompt
    aiConfigRef.current = aiConfig
  }, [messages, systemPrompt, aiConfig])

  const abortRef = useRef<AbortController | null>(null)
  const streamSessionIdRef = useRef(0)
  const handledPendingIdRef = useRef<number | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  // Cancel any in-flight stream when drawer closes or unmounts
  useEffect(() => {
    if (!open && abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
    }
  }, [open])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      abortRef.current = null
    }
  }, [])

  // Close drawer on Escape without letting parent study shortcuts intercept
  useEffect(() => {
    if (!open) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, onClose])

  // Auto-scroll when messages update
  useEffect(() => {
    if (!open || !scrollRef.current) return
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  }, [open, messages])

  const executeCompletion = useCallback(
    async (
      priorMessages: TutorMessage[],
      userMsg: TutorMessage,
      assistantMsgId: string,
    ) => {
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      const mySession = ++streamSessionIdRef.current
      setIsStreaming(true)

      const chatHistory: AiChatMessage[] = [
        { role: 'system', content: systemPromptRef.current },
        ...priorMessages
          .filter((m) => !m.error && m.content.trim().length > 0)
          .map((m) => ({
            role: m.role,
            content: m.content,
          })),
        { role: 'user', content: userMsg.content },
      ]

      let accumulated = ''

      try {
        for await (const chunk of streamAiChat(
          {
            messages: chatHistory,
            config: aiConfigRef.current,
          },
          controller.signal,
        )) {
          if (streamSessionIdRef.current !== mySession) return
          accumulated += chunk
          const snapshot = accumulated
          onMessagesChange((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, content: snapshot } : m,
            ),
          )
        }

        if (streamSessionIdRef.current !== mySession) return
        onMessagesChange((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: accumulated.trim()
                    ? accumulated
                    : 'No response returned from the model.',
                  isStreaming: false,
                }
              : m,
          ),
        )
      } catch (err) {
        if (streamSessionIdRef.current !== mySession) return
        if (isAbortError(err)) {
          onMessagesChange((prev) => {
            if (accumulated.trim().length === 0) {
              return prev.filter((m) => m.id !== assistantMsgId)
            }
            return prev.map((m) =>
              m.id === assistantMsgId ? { ...m, isStreaming: false } : m,
            )
          })
        } else {
          const message =
            err instanceof Error ? err.message : 'AI request failed.'
          onMessagesChange((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: accumulated,
                    error: message,
                    isStreaming: false,
                  }
                : m,
            ),
          )
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null
        }
        if (streamSessionIdRef.current === mySession) {
          setIsStreaming(false)
        }
      }
    },
    [onMessagesChange],
  )

  const sendPrompt = useCallback(
    async (params: {
      prompt: string
      displayLabel?: string
      actionKind?: TutorActionKind
      action?: TutorQuickActionChip
    }) => {
      if (context.targetIsPrivate || isStreaming) return
      const trimmed = params.prompt.trim()
      if (!trimmed) return

      if (params.action) {
        onActionTriggered?.(params.action)
      }

      const now = Date.now()
      const userMsg: TutorMessage = {
        id: newId(),
        role: 'user',
        content: trimmed,
        displayLabel: params.displayLabel,
        actionKind: params.actionKind,
        createdAt: now,
      }
      const assistantMsgId = newId()
      const assistantPlaceholder: TutorMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        actionKind: params.actionKind,
        createdAt: now + 1,
        isStreaming: true,
      }

      const prior = messagesRef.current
      onMessagesChange([...prior, userMsg, assistantPlaceholder])
      await executeCompletion(prior, userMsg, assistantMsgId)
    },
    [
      context.targetIsPrivate,
      isStreaming,
      onActionTriggered,
      onMessagesChange,
      executeCompletion,
    ],
  )

  // Trigger pending action (e.g. clicking Hint in ReviewView) exactly once
  useEffect(() => {
    if (!open || !pendingAction) return
    if (handledPendingIdRef.current === pendingAction.id) return
    handledPendingIdRef.current = pendingAction.id
    onPendingActionHandled?.(pendingAction.id)
    void sendPrompt({
      prompt: pendingAction.action.prompt,
      displayLabel: pendingAction.action.label,
      actionKind: pendingAction.action.kind,
      action: pendingAction.action,
    })
  }, [open, pendingAction, onPendingActionHandled, sendPrompt])

  const handleRegenerate = useCallback(async () => {
    if (isStreaming || context.targetIsPrivate) return
    const current = messagesRef.current
    const lastAssistantIdx = [...current]
      .reverse()
      .findIndex((m) => m.role === 'assistant')
    if (lastAssistantIdx === -1) return
    const idx = current.length - 1 - lastAssistantIdx

    // Find preceding user message
    let userIdx = -1
    for (let i = idx - 1; i >= 0; i--) {
      if (current[i].role === 'user') {
        userIdx = i
        break
      }
    }
    if (userIdx === -1) return

    const userMsg = current[userIdx]
    const prior = current.slice(0, userIdx)
    const assistantMsgId = newId()
    const placeholder: TutorMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      actionKind: userMsg.actionKind,
      createdAt: Date.now(),
      isStreaming: true,
    }

    onMessagesChange([...prior, userMsg, placeholder])
    await executeCompletion(prior, userMsg, assistantMsgId)
  }, [isStreaming, context.targetIsPrivate, onMessagesChange, executeCompletion])

  const handleStop = useCallback(() => {
    abortRef.current?.abort()
  }, [])

  const handleClearMessages = useCallback(() => {
    if (isStreaming) return
    onMessagesChange([])
    setWriteBackError(null)
  }, [isStreaming, onMessagesChange])

  async function handleSubmitComposer(e?: React.FormEvent) {
    e?.preventDefault()
    if (!input.trim() || isStreaming || context.targetIsPrivate) return
    const text = input
    setInput('')
    await sendPrompt({ prompt: text, actionKind: 'custom' })
  }

  async function handleAppendBullet(msgId: string, text: string) {
    if (!writeBack?.onAppendChildBullet || !text.trim()) return
    setWriteBackError(null)
    setSavingBulletMsgId(msgId)
    try {
      await writeBack.onAppendChildBullet(text.trim())
      setSavedBulletMsgIds((prev) => new Set(prev).add(msgId))
      setEditingBulletMsgId(null)
    } catch (err) {
      setWriteBackError(
        err instanceof Error ? err.message : 'Failed to save bullet.',
      )
    } finally {
      setSavingBulletMsgId(null)
    }
  }

  async function handleUpdateCard(msgId: string, nextContent: string) {
    if (!writeBack?.onUpdateCardText || !nextContent.trim()) return
    const validationErr = writeBack.validateCardText?.(nextContent) ?? null
    if (validationErr) {
      setWriteBackError(validationErr)
      return
    }
    setWriteBackError(null)
    setSavingCardMsgId(msgId)
    try {
      await writeBack.onUpdateCardText(nextContent.trim())
      setUpdatedCardMsgIds((prev) => new Set(prev).add(msgId))
      setEditingCardMsgId(null)
    } catch (err) {
      setWriteBackError(
        err instanceof Error ? err.message : 'Failed to update card text.',
      )
    } finally {
      setSavingCardMsgId(null)
    }
  }

  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') return messages[i].id
    }
    return null
  }, [messages])

  const cardDraftValidationError = useMemo(() => {
    if (editingCardMsgId === null) return null
    return writeBack?.validateCardText?.(cardDraft) ?? null
  }, [editingCardMsgId, cardDraft, writeBack])

  if (!open) return null

  const soonestExam = context.meta.upcomingExams[0] ?? null

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex justify-end items-end sm:items-stretch"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-tutor-drawer="open"
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'w-full sm:max-w-md bg-popover text-popover-foreground shadow-2xl flex flex-col min-h-0 overflow-hidden',
          'h-[88dvh] rounded-t-2xl border-t sm:h-full sm:rounded-none sm:border-t-0 sm:border-l',
        )}
      >
        {/* Header */}
        <div className="border-b px-4 py-3 flex items-center justify-between gap-2 shrink-0 bg-card/50">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="size-4 text-primary shrink-0" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="text-sm font-semibold truncate">{title}</h2>
                {statusBadge && (
                  <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary shrink-0">
                    {statusBadge}
                  </span>
                )}
              </div>
              {subtitle ? (
                <p className="text-[11px] text-muted-foreground truncate">
                  {subtitle}
                </p>
              ) : (
                <div className="flex items-center gap-1 text-[11px] text-muted-foreground truncate">
                  <AiProviderIcon
                    presetId={aiConfig.presetId}
                    className="size-3 shrink-0"
                  />
                  <span className="truncate font-mono">{aiConfig.model}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {messages.length > 0 && !isStreaming && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Clear tutor conversation"
                title="Clear conversation"
                onClick={handleClearMessages}
                className="size-8 text-muted-foreground"
              >
                <Eraser className="size-3.5" />
              </Button>
            )}
            <button
              type="button"
              aria-label="Close AI Tutor"
              onClick={onClose}
              className="rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* Collapsible Context Preview Bar */}
        <div className="border-b bg-muted/20 px-4 py-2 shrink-0">
          <button
            type="button"
            data-tutor-context-toggle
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
              {soonestExam && (
                <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                  Exam in {soonestExam.daysLeft}d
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
              data-tutor-context-preview
              className="mt-2 max-h-48 overflow-y-auto rounded-md border bg-background p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-muted-foreground"
            >
              {context.previewText}
            </pre>
          )}
        </div>

        {/* Message List */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3.5 min-h-0"
        >
          {context.targetIsPrivate ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
                <ShieldAlert className="size-4 shrink-0" />
                <span>#private bullet protected</span>
              </div>
              <p className="text-muted-foreground leading-relaxed">
                This card (or its parent section) is tagged{' '}
                <code>#private</code>, so its content is never sent to an AI
                provider. Remove the <code>#private</code> tag if you want AI
                assistance on this card.
              </p>
            </div>
          ) : messages.length === 0 ? (
            <div className="rounded-xl border border-dashed bg-card/40 p-4 space-y-3">
              <p className="text-xs text-muted-foreground leading-relaxed">
                {emptyHint}
              </p>
              {quickActions.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {quickActions.map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() =>
                        void sendPrompt({
                          prompt: chip.prompt,
                          displayLabel: chip.label,
                          actionKind: chip.kind,
                          action: chip,
                        })
                      }
                      className="rounded-full border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent transition-colors cursor-pointer"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-primary text-primary-foreground px-3.5 py-2 text-sm leading-relaxed break-words">
                      {msg.displayLabel || msg.content}
                    </div>
                  </div>
                )
              }

              const isLatestAssistant = msg.id === lastAssistantId
              const allowWriteBack =
                Boolean(writeBack) && msg.actionKind !== 'hint'
              const suggestedCard =
                allowWriteBack &&
                !msg.isStreaming &&
                !msg.error &&
                writeBack?.onUpdateCardText
                  ? extractSuggestedCardText(msg.content)
                  : null
              const bulletAlreadySaved = savedBulletMsgIds.has(msg.id)
              const cardAlreadyUpdated = updatedCardMsgIds.has(msg.id)
              const hasWriteBackControls =
                allowWriteBack &&
                !msg.error &&
                Boolean(
                  writeBack?.onAppendChildBullet ||
                    (writeBack?.onUpdateCardText && !suggestedCard),
                )

              return (
                <div key={msg.id} className="space-y-2">
                  <div className="rounded-xl border bg-card/70 px-3.5 py-3 space-y-2.5">
                    {msg.content ? (
                      <TutorMarkdown content={msg.content} />
                    ) : msg.isStreaming ? (
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Loader2 className="size-3.5 animate-spin" />
                        <span>Thinking...</span>
                      </div>
                    ) : null}

                    {msg.isStreaming && msg.content && (
                      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className="size-1.5 rounded-full bg-primary animate-pulse" />
                        <span>Streaming...</span>
                      </div>
                    )}

                    {msg.error && (
                      <div className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-xs text-destructive flex items-start justify-between gap-2">
                        <div className="flex items-start gap-1.5 min-w-0">
                          <AlertCircle className="size-3.5 shrink-0 mt-0.5" />
                          <span className="break-words">{msg.error}</span>
                        </div>
                        {isLatestAssistant && !isStreaming && (
                          <button
                            type="button"
                            onClick={() => void handleRegenerate()}
                            className="shrink-0 font-medium underline underline-offset-2 cursor-pointer"
                          >
                            Retry
                          </button>
                        )}
                      </div>
                    )}

                    {/* Highlighted Suggested Card Rewrite */}
                    {allowWriteBack &&
                      suggestedCard &&
                      writeBack?.onUpdateCardText && (
                        <div className="rounded-lg border border-primary/30 bg-primary/5 p-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-primary">
                              Suggested card edit
                            </span>
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant={
                                  cardAlreadyUpdated ? 'outline' : 'default'
                                }
                                disabled={
                                  savingCardMsgId === msg.id ||
                                  cardAlreadyUpdated
                                }
                                onClick={() =>
                                  void handleUpdateCard(msg.id, suggestedCard)
                                }
                                className="h-7 px-2 text-xs gap-1"
                              >
                                {cardAlreadyUpdated ? (
                                  <>
                                    <Check className="size-3 text-emerald-500" />
                                    <span>Card updated</span>
                                  </>
                                ) : (
                                  <span>
                                    {savingCardMsgId === msg.id
                                      ? 'Updating...'
                                      : 'Update card text'}
                                  </span>
                                )}
                              </Button>
                              {!cardAlreadyUpdated && (
                                <button
                                  type="button"
                                  aria-label="Customize suggested card text"
                                  title="Edit before updating"
                                  onClick={() => {
                                    setEditingCardMsgId(msg.id)
                                    setCardDraft(suggestedCard)
                                    setWriteBackError(null)
                                  }}
                                  className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                                >
                                  <Pencil className="size-3" />
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="font-mono text-xs break-words text-foreground">
                            {suggestedCard}
                          </p>
                        </div>
                      )}

                    {/* Assistant message controls + write-back actions */}
                    {!msg.isStreaming &&
                      (hasWriteBackControls || isLatestAssistant) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/60">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {allowWriteBack &&
                              !msg.error &&
                              writeBack?.onAppendChildBullet && (
                                <div className="inline-flex items-center rounded-md border bg-background overflow-hidden">
                                  <button
                                    type="button"
                                    disabled={
                                      savingBulletMsgId === msg.id ||
                                      bulletAlreadySaved
                                    }
                                    onClick={() =>
                                      void handleAppendBullet(
                                        msg.id,
                                        extractBulletNoteSuggestion(
                                          msg.content,
                                          msg.actionKind,
                                        ),
                                      )
                                    }
                                    className="inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium hover:bg-accent disabled:opacity-60 cursor-pointer"
                                  >
                                    {bulletAlreadySaved ? (
                                      <>
                                        <Check className="size-3 text-emerald-500" />
                                        <span>Saved</span>
                                      </>
                                    ) : (
                                      <>
                                        <FilePlus2 className="size-3 text-primary" />
                                        <span>
                                          {savingBulletMsgId === msg.id
                                            ? 'Saving...'
                                            : writeBack.appendBulletLabel ||
                                              'Append mnemonic as child bullet'}
                                        </span>
                                      </>
                                    )}
                                  </button>
                                  {!bulletAlreadySaved && (
                                    <button
                                      type="button"
                                      aria-label="Edit bullet note before saving"
                                      title="Edit note before saving"
                                      onClick={() => {
                                        setEditingBulletMsgId(
                                          editingBulletMsgId === msg.id
                                            ? null
                                            : msg.id,
                                        )
                                        setBulletDraft(
                                          extractBulletNoteSuggestion(
                                            msg.content,
                                            msg.actionKind,
                                          ),
                                        )
                                        setWriteBackError(null)
                                      }}
                                      className="border-l px-1.5 py-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                                    >
                                      <Pencil className="size-3" />
                                    </button>
                                  )}
                                </div>
                              )}

                            {allowWriteBack &&
                              !msg.error &&
                              writeBack?.onUpdateCardText &&
                              !suggestedCard && (
                                <button
                                  type="button"
                                  disabled={cardAlreadyUpdated}
                                  onClick={() => {
                                    if (editingCardMsgId === msg.id) {
                                      setEditingCardMsgId(null)
                                      return
                                    }
                                    setEditingCardMsgId(msg.id)
                                    setCardDraft(
                                      writeBack.currentCardContent ?? '',
                                    )
                                    setWriteBackError(null)
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-[11px] font-medium hover:bg-accent disabled:opacity-60 cursor-pointer"
                                >
                                  {cardAlreadyUpdated ? (
                                    <>
                                      <Check className="size-3 text-emerald-500" />
                                      <span>Card updated</span>
                                    </>
                                  ) : (
                                    <>
                                      <Pencil className="size-3" />
                                      <span>Update card text</span>
                                    </>
                                  )}
                                </button>
                              )}
                          </div>

                          {isLatestAssistant && !isStreaming && (
                            <button
                              type="button"
                              onClick={() => void handleRegenerate()}
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer ml-auto"
                            >
                              <RefreshCw className="size-3" />
                              <span>Regenerate</span>
                            </button>
                          )}
                        </div>
                      )}

                    {/* Inline editor for bullet write-back */}
                    {editingBulletMsgId === msg.id && (
                      <div className="space-y-2 rounded-md border bg-muted/30 p-2.5">
                        <label className="block text-[11px] font-medium text-muted-foreground">
                          Bullet text to append
                        </label>
                        <textarea
                          rows={2}
                          value={bulletDraft}
                          onChange={(e) => setBulletDraft(e.target.value)}
                          className="w-full rounded border bg-background p-2 text-xs outline-none focus:ring-2 focus:ring-ring"
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => setEditingBulletMsgId(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            disabled={
                              !bulletDraft.trim() ||
                              savingBulletMsgId === msg.id
                            }
                            className="h-7 px-2.5 text-xs"
                            onClick={() =>
                              void handleAppendBullet(msg.id, bulletDraft)
                            }
                          >
                            Save Bullet
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* Inline editor for card text write-back */}
                    {editingCardMsgId === msg.id && (
                      <div className="space-y-2 rounded-md border bg-muted/30 p-2.5">
                        <label className="block text-[11px] font-medium text-muted-foreground">
                          Updated card bullet syntax
                        </label>
                        <textarea
                          rows={2}
                          value={cardDraft}
                          onChange={(e) => setCardDraft(e.target.value)}
                          className="w-full rounded border bg-background p-2 font-mono text-xs outline-none focus:ring-2 focus:ring-ring"
                        />
                        {cardDraftValidationError && (
                          <p className="text-[11px] text-amber-600 dark:text-amber-400">
                            {cardDraftValidationError}
                          </p>
                        )}
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => setEditingCardMsgId(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            disabled={
                              !cardDraft.trim() ||
                              savingCardMsgId === msg.id ||
                              cardDraftValidationError !== null
                            }
                            className="h-7 px-2.5 text-xs"
                            onClick={() =>
                              void handleUpdateCard(msg.id, cardDraft)
                            }
                          >
                            Apply Update
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )
            })
          )}

          {writeBackError && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {writeBackError}
            </div>
          )}
        </div>

        {/* Footer: Quick-action chips, Stop button, & Composer */}
        <div className="border-t bg-card/40 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2 shrink-0">
          {!context.targetIsPrivate && quickActions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {quickActions.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  disabled={isStreaming}
                  onClick={() =>
                    void sendPrompt({
                      prompt: chip.prompt,
                      displayLabel: chip.label,
                      actionKind: chip.kind,
                      action: chip,
                    })
                  }
                  className="rounded-full border bg-background px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {chip.label}
                </button>
              ))}

              {isStreaming && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleStop}
                  className="h-7 px-2.5 text-xs gap-1 ml-auto border-destructive/40 text-destructive hover:bg-destructive/10"
                >
                  <Square className="size-3 fill-current" />
                  <span>Stop</span>
                </Button>
              )}
            </div>
          )}

          {isStreaming && quickActions.length === 0 && (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleStop}
                className="h-7 px-2.5 text-xs gap-1 border-destructive/40 text-destructive hover:bg-destructive/10"
              >
                <Square className="size-3 fill-current" />
                <span>Stop</span>
              </Button>
            </div>
          )}

          <form
            onSubmit={(e) => void handleSubmitComposer(e)}
            className="flex items-end gap-2"
          >
            <textarea
              ref={inputRef}
              rows={2}
              value={input}
              disabled={isStreaming || context.targetIsPrivate}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void handleSubmitComposer()
                }
              }}
              placeholder={
                context.targetIsPrivate
                  ? 'Disabled on #private bullets'
                  : inputPlaceholder
              }
              aria-label="Message AI Tutor"
              className="flex-1 resize-none rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
            />
            <Button
              type="submit"
              size="icon"
              aria-label="Send message"
              disabled={
                isStreaming ||
                context.targetIsPrivate ||
                input.trim().length === 0
              }
              className="size-10 shrink-0"
            >
              <Send className="size-4" />
            </Button>
          </form>
        </div>
      </aside>
    </div>
  )
}
