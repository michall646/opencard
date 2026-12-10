import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type SetStateAction,
} from 'react'
import {
  AlertCircle,
  ArrowDown,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FilePlus2,
  Loader2,
  PanelRightClose,
  Pencil,
  RefreshCw,
  RotateCcw,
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

const SIDEBAR_WIDTH_STORAGE_KEY = 'opencard-ai-sidebar-width'
const DEFAULT_SIDEBAR_WIDTH = 400
const MIN_SIDEBAR_WIDTH = 280
const MAX_FALLBACK_SIDEBAR_WIDTH = 960

function getMaxSidebarWidth(): number {
  if (typeof window === 'undefined' || !window.innerWidth) {
    return MAX_FALLBACK_SIDEBAR_WIDTH
  }
  return Math.max(
    MIN_SIDEBAR_WIDTH,
    Math.min(MAX_FALLBACK_SIDEBAR_WIDTH, Math.floor(window.innerWidth * 0.72)),
  )
}

function clampSidebarWidth(width: number): number {
  return Math.min(getMaxSidebarWidth(), Math.max(MIN_SIDEBAR_WIDTH, width))
}

function loadSavedSidebarWidth(): number {
  try {
    if (typeof window === 'undefined') return DEFAULT_SIDEBAR_WIDTH
    const raw = window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)
    if (!raw) return DEFAULT_SIDEBAR_WIDTH
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) return DEFAULT_SIDEBAR_WIDTH
    return clampSidebarWidth(parsed)
  } catch {
    return DEFAULT_SIDEBAR_WIDTH
  }
}

export interface TutorWriteBackHandlers {
  appendBulletLabel?: string
  onAppendChildBullet?: (text: string) => Promise<void>
  currentCardContent?: string
  validateCardText?: (text: string) => string | null
  onUpdateCardText?: (nextContent: string) => Promise<void>
}

export interface TutorScopeOption {
  id: string
  label: string
  active: boolean
  onSelect: () => void
}

export interface TutorDrawerProps {
  open: boolean
  onClose: () => void
  variant?: 'drawer' | 'sidebar'
  title?: string
  subtitle?: string
  statusBadge?: string
  context: BuiltAiContext
  scopeOptions?: TutorScopeOption[]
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
  variant = 'drawer',
  title = 'AI Tutor',
  subtitle,
  statusBadge,
  context,
  scopeOptions,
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
  const [sidebarWidth, setSidebarWidth] = useState(loadSavedSidebarWidth)
  const [isResizing, setIsResizing] = useState(false)
  const [showJumpToLatest, setShowJumpToLatest] = useState(false)
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null)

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
  const sidebarWidthRef = useRef(sidebarWidth)

  useEffect(() => {
    messagesRef.current = messages
    systemPromptRef.current = systemPrompt
    aiConfigRef.current = aiConfig
  }, [messages, systemPrompt, aiConfig])

  useEffect(() => {
    sidebarWidthRef.current = sidebarWidth
  }, [sidebarWidth])

  const abortRef = useRef<AbortController | null>(null)
  const streamSessionIdRef = useRef(0)
  const handledPendingIdRef = useRef<number | null>(null)
  const asideRef = useRef<HTMLElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const isNearBottomRef = useRef(true)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  // Reset copied indicator after 1.5s
  useEffect(() => {
    if (!copiedMsgId) return
    const timer = window.setTimeout(() => setCopiedMsgId(null), 1500)
    return () => window.clearTimeout(timer)
  }, [copiedMsgId])

  // Cancel any in-flight stream when drawer/sidebar closes or unmounts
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

  // Close on Escape: always in modal drawer; only when focus is inside sidebar
  useEffect(() => {
    if (!open) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      if (variant === 'sidebar') {
        const active = document.activeElement
        if (!active || !asideRef.current?.contains(active)) {
          return
        }
      }
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, onClose, variant])

  // Auto-scroll when near bottom
  useEffect(() => {
    if (!open || !scrollRef.current || !isNearBottomRef.current) return
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  }, [open, messages])

  // Auto-resize composer textarea
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    const maxHeight = 132
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`
  }, [input, open])

  const handleScrollThread = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const distanceFromBottom =
      el.scrollHeight - el.scrollTop - el.clientHeight
    const nearBottom = distanceFromBottom < 80
    isNearBottomRef.current = nearBottom
    setShowJumpToLatest(!nearBottom && messagesRef.current.length > 0)
  }, [])

  const jumpToLatest = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
    isNearBottomRef.current = true
    setShowJumpToLatest(false)
  }, [])

  const handleResizePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (variant !== 'sidebar') return
      e.preventDefault()
      const startX = e.clientX
      const startWidth = sidebarWidthRef.current
      setIsResizing(true)
      const prevCursor = document.body.style.cursor
      document.body.style.cursor = 'col-resize'

      function onMove(ev: PointerEvent) {
        const delta = startX - ev.clientX
        const next = clampSidebarWidth(startWidth + delta)
        sidebarWidthRef.current = next
        setSidebarWidth(next)
      }

      function onUp() {
        setIsResizing(false)
        document.body.style.cursor = prevCursor
        try {
          window.localStorage.setItem(
            SIDEBAR_WIDTH_STORAGE_KEY,
            String(sidebarWidthRef.current),
          )
        } catch {
          // Ignore storage quota errors
        }
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    },
    [variant],
  )

  const handleResetSidebarWidth = useCallback(() => {
    if (variant !== 'sidebar') return
    sidebarWidthRef.current = DEFAULT_SIDEBAR_WIDTH
    setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)
    try {
      window.localStorage.setItem(
        SIDEBAR_WIDTH_STORAGE_KEY,
        String(DEFAULT_SIDEBAR_WIDTH),
      )
    } catch {
      // Ignore storage quota errors
    }
  }, [variant])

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
      isNearBottomRef.current = true
      setShowJumpToLatest(false)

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
    setShowJumpToLatest(false)
  }, [isStreaming, onMessagesChange])

  async function handleSubmitComposer(e?: React.FormEvent) {
    e?.preventDefault()
    if (!input.trim() || isStreaming || context.targetIsPrivate) return
    const text = input
    setInput('')
    await sendPrompt({ prompt: text, actionKind: 'custom' })
  }

  function handleCopyMessage(msgId: string, content: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(content).catch(() => {})
    }
    setCopiedMsgId(msgId)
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
  const isSidebar = variant === 'sidebar'

  const panelContent = (
    <aside
      ref={asideRef}
      role={isSidebar ? 'complementary' : 'dialog'}
      aria-modal={isSidebar ? undefined : true}
      aria-label={title}
      data-tutor-drawer="open"
      data-tutor-sidebar={isSidebar ? 'open' : undefined}
      onClick={(e) => e.stopPropagation()}
      style={
        isSidebar
          ? ({ '--ai-sidebar-width': `${sidebarWidth}px` } as CSSProperties)
          : undefined
      }
      className={cn(
        'flex flex-col min-h-0 overflow-hidden text-popover-foreground relative',
        isSidebar
          ? 'fixed inset-x-0 bottom-0 z-50 h-[85dvh] rounded-t-2xl border-t bg-popover shadow-2xl md:static md:inset-auto md:z-auto md:h-full md:w-[var(--ai-sidebar-width)] md:rounded-none md:border-t-0 md:border-l md:bg-muted/15 md:shadow-none md:shrink-0'
          : 'w-full sm:max-w-md bg-popover shadow-2xl h-[88dvh] rounded-t-2xl border-t sm:h-full sm:rounded-none sm:border-t-0 sm:border-l',
        isResizing && 'select-none',
      )}
    >
      {/* Header */}
      <div className="border-b px-3.5 py-2 flex items-center justify-between gap-2 shrink-0 bg-background/70">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex size-7 items-center justify-center rounded-lg border bg-background shrink-0">
            <Sparkles className="size-3.5 text-primary" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="text-sm font-semibold tracking-tight truncate">
                {title}
              </h2>
              {statusBadge && (
                <span className="rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary shrink-0">
                  {statusBadge}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground min-w-0">
              {subtitle && <span className="truncate">{subtitle}</span>}
              {subtitle && <span aria-hidden="true">·</span>}
              <span className="inline-flex items-center gap-1 truncate shrink-0 max-w-[160px]">
                <AiProviderIcon
                  presetId={aiConfig.presetId}
                  className="size-3 shrink-0"
                />
                <span className="truncate font-mono text-[10.5px]">
                  {aiConfig.model}
                </span>
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {messages.length > 0 && !isStreaming && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Clear tutor conversation"
              title="New conversation"
              onClick={handleClearMessages}
              className="size-9 sm:size-8 text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="size-3.5" />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close AI Tutor"
            title={isSidebar ? 'Close sidebar' : 'Close'}
            onClick={onClose}
            className="size-9 sm:size-8 text-muted-foreground hover:text-foreground"
          >
            {isSidebar ? (
              <PanelRightClose className="size-4" />
            ) : (
              <X className="size-4" />
            )}
          </Button>
        </div>
      </div>

      {/* Scope Switcher + Collapsible Context Bar */}
      <div className="border-b bg-muted/20 px-3.5 py-1.5 shrink-0 space-y-1.5">
        {scopeOptions && scopeOptions.length > 1 && (
          <div className="flex items-center gap-1 rounded-lg bg-muted/60 p-0.5 text-[11px] overflow-x-auto no-scrollbar">
            {scopeOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-tutor-scope-option={opt.id}
                aria-pressed={opt.active}
                onClick={opt.onSelect}
                className={cn(
                  'flex-1 min-w-fit whitespace-nowrap rounded-md px-2.5 py-1.5 sm:py-1 font-medium transition-colors cursor-pointer',
                  opt.active
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          data-tutor-context-toggle
          aria-expanded={contextExpanded}
          onClick={() => setContextExpanded((prev) => !prev)}
          className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer text-left"
        >
          <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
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
            className="max-h-48 overflow-y-auto rounded-md border bg-background p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-muted-foreground"
          >
            {context.previewText}
          </pre>
        )}
      </div>

      {/* Message List */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          ref={scrollRef}
          onScroll={handleScrollThread}
          className="flex-1 overflow-y-auto px-4 py-4 space-y-5 min-h-0"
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
            quickActions.length > 0 ? (
              <div className="py-6 px-2 space-y-4">
                <div className="space-y-1.5">
                  <div className="text-sm font-medium text-foreground">
                    {subtitle || 'Ready to explore your notes'}
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {emptyHint}
                  </p>
                </div>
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
                      className="rounded-full border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors cursor-pointer"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="h-full flex items-center justify-center px-4 text-center">
                <p className="text-xs text-muted-foreground max-w-[26ch] leading-relaxed">
                  {emptyHint}
                </p>
              </div>
            )
          ) : (
            messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary text-primary-foreground px-3.5 py-2 text-sm leading-relaxed break-words shadow-xs">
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
              const isCopied = copiedMsgId === msg.id

              return (
                <div key={msg.id} className="space-y-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                    <Sparkles className="size-3 text-primary" />
                    <span>{title}</span>
                    {msg.isStreaming && msg.content && (
                      <span className="inline-flex items-center gap-1 text-[10px] text-primary ml-1">
                        <span className="size-1.5 rounded-full bg-primary animate-pulse" />
                        <span>Streaming</span>
                      </span>
                    )}
                  </div>

                  {msg.content ? (
                    <TutorMarkdown content={msg.content} />
                  ) : msg.isStreaming ? (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground py-1">
                      <Loader2 className="size-3.5 animate-spin text-primary" />
                      <span>Thinking...</span>
                    </div>
                  ) : null}

                  {msg.error && (
                    <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive flex items-start justify-between gap-2">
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
                      <div className="rounded-lg border border-primary/25 bg-primary/5 p-3 space-y-2">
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
                                savingCardMsgId === msg.id || cardAlreadyUpdated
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
                  {!msg.isStreaming && msg.content.trim().length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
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

                      <div className="flex items-center gap-1 ml-auto">
                        {!msg.error && (
                          <button
                            type="button"
                            aria-label={isCopied ? 'Copied response' : 'Copy response'}
                            onClick={() =>
                              handleCopyMessage(msg.id, msg.content)
                            }
                            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                          >
                            {isCopied ? (
                              <>
                                <Check className="size-3 text-emerald-500" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="size-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        )}
                        {isLatestAssistant && !isStreaming && (
                          <button
                            type="button"
                            onClick={() => void handleRegenerate()}
                            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                          >
                            <RefreshCw className="size-3" />
                            <span>Regenerate</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Inline editor for bullet write-back */}
                  {editingBulletMsgId === msg.id && (
                    <div className="space-y-2 rounded-lg border bg-background p-2.5">
                      <label className="block text-[11px] font-medium text-muted-foreground">
                        Bullet text to append
                      </label>
                      <textarea
                        rows={2}
                        value={bulletDraft}
                        onChange={(e) => setBulletDraft(e.target.value)}
                        className="w-full rounded border bg-background p-2 text-base sm:text-xs outline-none focus:ring-2 focus:ring-ring"
                      />
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 sm:h-7 px-2.5 sm:px-2 text-xs"
                          onClick={() => setEditingBulletMsgId(null)}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={
                            !bulletDraft.trim() || savingBulletMsgId === msg.id
                          }
                          className="h-8 sm:h-7 px-2.5 text-xs"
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
                    <div className="space-y-2 rounded-lg border bg-background p-2.5">
                      <label className="block text-[11px] font-medium text-muted-foreground">
                        Updated card bullet syntax
                      </label>
                      <textarea
                        rows={2}
                        value={cardDraft}
                        onChange={(e) => setCardDraft(e.target.value)}
                        className="w-full rounded border bg-background p-2 font-mono text-base sm:text-xs outline-none focus:ring-2 focus:ring-ring"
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
                          className="h-8 sm:h-7 px-2.5 sm:px-2 text-xs"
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
                          className="h-8 sm:h-7 px-2.5 text-xs"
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
              )
            })
          )}

          {writeBackError && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {writeBackError}
            </div>
          )}
        </div>

        {showJumpToLatest && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <button
              type="button"
              onClick={jumpToLatest}
              className="pointer-events-auto inline-flex items-center gap-1 rounded-full border bg-popover px-3 py-1.5 sm:py-1 text-[11px] font-medium text-foreground shadow-md hover:bg-accent cursor-pointer"
            >
              <ArrowDown className="size-3" />
              <span>Jump to latest</span>
            </button>
          </div>
        )}
      </div>

      {/* Footer: Quick-action chips (when thread active) & Composer */}
      <div className="border-t bg-background/70 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] space-y-2 shrink-0">
        {!context.targetIsPrivate &&
          messages.length > 0 &&
          quickActions.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap">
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
                  className="rounded-full border bg-background px-2.5 py-1.5 sm:py-1 text-xs sm:text-[11px] font-medium whitespace-nowrap shrink-0 text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}

        <form
          onSubmit={(e) => void handleSubmitComposer(e)}
          className="rounded-xl border bg-background p-1.5 shadow-xs focus-within:ring-2 focus-within:ring-ring/40 transition-shadow flex items-end gap-1.5"
        >
          <textarea
            ref={inputRef}
            rows={1}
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
            className="flex-1 max-h-32 resize-none bg-transparent px-2 py-1.5 text-base sm:text-sm outline-none placeholder:text-muted-foreground disabled:opacity-50"
          />
          {isStreaming ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleStop}
              className="h-9 sm:h-8 px-2.5 text-xs gap-1 rounded-lg border-destructive/40 text-destructive hover:bg-destructive/10 shrink-0"
            >
              <Square className="size-3 fill-current" />
              <span>Stop</span>
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon"
              aria-label="Send message"
              disabled={context.targetIsPrivate || input.trim().length === 0}
              className="size-9 sm:size-8 rounded-lg shrink-0"
            >
              <Send className="size-3.5" />
            </Button>
          )}
        </form>
      </div>
    </aside>
  )

  if (isSidebar) {
    return (
      <>
        <div
          aria-hidden="true"
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/45 md:hidden"
        />
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize AI sidebar"
          aria-valuemin={MIN_SIDEBAR_WIDTH}
          aria-valuemax={getMaxSidebarWidth()}
          aria-valuenow={sidebarWidth}
          data-tutor-resize-handle=""
          title="Drag to resize (double-click to reset)"
          onPointerDown={handleResizePointerDown}
          onDoubleClick={handleResetSidebarWidth}
          className="hidden md:flex w-2 -mr-1 shrink-0 cursor-col-resize items-center justify-center group select-none z-20"
        >
          <span
            className={cn(
              'w-[3px] h-9 rounded-full transition-colors',
              isResizing
                ? 'bg-primary'
                : 'bg-border/80 group-hover:bg-primary/60',
            )}
          />
        </div>
        {panelContent}
      </>
    )
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex justify-end items-end sm:items-stretch"
      onClick={onClose}
    >
      {panelContent}
    </div>
  )
}
