import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react'
import {
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Download,
  GraduationCap,
  Hash,
  Link2,
  MessageSquare,
  MoreHorizontal,
  Palette,
  PauseCircle,
  Pin,
  PlayCircle,
  Search,
  Share2,
  Sparkles,
  X,
} from 'lucide-react'
import {
  AiCardPreviewModal,
  type AiCardScopeOption,
} from '@/components/AiCardPreviewModal'
import { CardConfigPopover } from '@/components/CardConfigPopover'
import { ExamIndicator } from '@/components/ExamIndicator'
import { FloatingPortal } from '@/components/FloatingPortal'
import { RemAppearancePicker } from '@/components/RemAppearancePicker'
import { RemIcon } from '@/components/RemIcon'
import { StudySplitButton } from '@/components/StudySplitButton'
import { TutorDrawer, type TutorScopeOption } from '@/components/TutorDrawer'
import { ImageOcclusionModal } from '@/components/editor/ImageOcclusionModal'
import { NotionDocumentEditor } from '@/components/editor/NotionDocumentEditor'
import { Button } from '@/components/ui/button'
import { getCardsInScope, getScopeQueueStatus } from '@/db/cardRepository'
import { db } from '@/db/database'
import {
  createRem,
  insertGeneratedCardRems,
  openOrCreateDocumentByTitle,
  setRemDeckDisabled,
  toggleRemPinned,
  updateRemAppearance,
  updateRemContent,
  type GeneratedCardInsertSpec,
} from '@/db/remRepository'
import { useLiveQuery } from '@/db/useLiveQuery'
import { useAiConfig, useIsAiConfigured } from '@/lib/ai/config'
import {
  buildSelectionContext,
  toTutorContextFromDocument,
} from '@/lib/ai/contextBuilder'
import {
  buildSelectionTutorSystemPrompt,
  type TutorMessage,
} from '@/lib/ai/prompts'
import type { TeachBackScope } from '@/lib/ai/teachBack'
import { useBuriedCardIds } from '@/lib/buriedCards'
import { getUpcomingExamsForRem } from '@/lib/docContext'
import {
  canUseNativeShare,
  copyTextToClipboard,
  exportCardsToAnkiDelimited,
  exportRemTreeToMarkdown,
  exportWorkspaceWithMediaToJson,
  exportWorkspaceToMarkdown,
  shareMarkdownContent,
  triggerFileDownload,
} from '@/lib/exportWorkspace'
import { formatHashRoute } from '@/lib/hashRoute'
import { t } from '@/lib/i18n'
import { findBacklinks } from '@/lib/referenceParser'
import { getRemColorConfig } from '@/lib/remAppearance'
import type { AppSettings, ReviewOrder } from '@/lib/settingsStore'
import {
  buildBreadcrumbs,
  collectSubtreeIds,
  getActiveChildren,
  getDeckDisabledState,
  sortRems,
} from '@/lib/tree'
import { useFloatingPosition } from '@/lib/useFloatingPosition'
import { cn } from '@/lib/utils'
import type {
  Card,
  ExamPlan,
  PomodoroLog,
  Rem,
  RemReference,
  ReviewLog,
} from '@/types/domain'

interface DocumentEditorProps {
  allRems: Rem[]
  allCards: Card[]
  examPlans: ExamPlan[]
  reviewLogs: ReviewLog[]
  pomoLogs?: PomodoroLog[]
  settings: AppSettings
  effectiveDensity?: AppSettings['appearance']['density']
  activeRemId: string | null
  onSelectRem: (id: string) => void
  onStudyScope: (remId: string, cram?: boolean, order?: ReviewOrder) => void
  onStudyExamPlan: (plan: ExamPlan) => void
  onStartTeachBack?: (scope: TeachBackScope) => void
  onOpenExam: () => void
  onSelectTag?: (tag: string) => void
}

const DEFAULT_ASK_AI_SCOPE: {
  mode: 'document' | 'selection'
  blockIds: string[]
} = { mode: 'document', blockIds: [] }

function DocumentTitleInput({
  remId,
  content,
}: {
  remId: string
  content: string
}) {
  const [draft, setDraft] = useState(content)
  const latestRef = useRef(content)
  const lastCommittedRef = useRef(content)
  const focusedRef = useRef(false)
  const timerRef = useRef<number | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    if (!focusedRef.current && content !== lastCommittedRef.current) {
      latestRef.current = content
      lastCommittedRef.current = content
      setDraft(content)
    }
  }, [content])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    const syncHeight = () => {
      el.style.height = 'auto'
      if (el.scrollHeight > 0) {
        el.style.height = `${el.scrollHeight}px`
      }
    }
    syncHeight()
    window.addEventListener('resize', syncHeight)
    return () => window.removeEventListener('resize', syncHeight)
  }, [draft])

  return (
    <textarea
      ref={textareaRef}
      rows={1}
      value={draft}
      onFocus={() => {
        focusedRef.current = true
      }}
      onBlur={() => {
        focusedRef.current = false
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current)
          timerRef.current = null
        }
        if (latestRef.current !== lastCommittedRef.current) {
          lastCommittedRef.current = latestRef.current
          void updateRemContent(remId, latestRef.current)
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.currentTarget.blur()
        }
      }}
      onChange={(e) => {
        const next = e.target.value.replace(/\r?\n/g, ' ')
        latestRef.current = next
        setDraft(next)
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current)
        }
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null
          if (latestRef.current !== lastCommittedRef.current) {
            lastCommittedRef.current = latestRef.current
            void updateRemContent(remId, latestRef.current)
          }
        }, 160)
      }}
      placeholder="Untitled Document"
      className="flex-1 min-w-0 bg-transparent text-xl min-[360px]:text-2xl sm:text-3xl font-semibold tracking-tight leading-snug outline-none placeholder:text-muted-foreground/40 resize-none overflow-hidden py-0.5 break-words"
    />
  )
}

export const DocumentEditor = memo(function DocumentEditor({
  allRems,
  allCards,
  examPlans,
  reviewLogs,
  pomoLogs = [],
  settings,
  effectiveDensity,
  activeRemId,
  onSelectRem,
  onStudyScope,
  onStudyExamPlan,
  onStartTeachBack,
  onOpenExam,
  onSelectTag,
}: DocumentEditorProps) {
  const aiConfigured = useIsAiConfigured()
  const aiConfig = useAiConfig()
  const { buriedIds } = useBuriedCardIds(settings.scheduler.dayStartHour)
  const [cardGenRequest, setCardGenRequest] = useState<{
    mode: 'document' | 'selection' | 'slash'
    blockIds: string[]
    targetRemId: string | null
    scope: 'selection' | 'document'
  } | null>(null)
  const [askAiOpen, setAskAiOpen] = useState(false)
  const [askAiDocState, setAskAiDocState] = useState<{
    remId: string | null
    scope: { mode: 'document' | 'selection'; blockIds: string[] }
    messages: TutorMessage[]
  }>({
    remId: activeRemId,
    scope: { mode: 'document', blockIds: [] },
    messages: [],
  })
  const [aiToast, setAiToast] = useState<string | null>(null)
  const [toolbarHostEl, setToolbarHostEl] = useState<HTMLDivElement | null>(null)

  const askAiScope = useMemo(
    () =>
      askAiDocState.remId === activeRemId
        ? askAiDocState.scope
        : DEFAULT_ASK_AI_SCOPE,
    [askAiDocState.remId, askAiDocState.scope, activeRemId],
  )
  const askAiMessages =
    askAiDocState.remId === activeRemId ? askAiDocState.messages : []

  const setAskAiMessages: Dispatch<SetStateAction<TutorMessage[]>> =
    useCallback(
      (updater) => {
        setAskAiDocState((prev) => {
          const baseMessages =
            prev.remId === activeRemId ? prev.messages : []
          const baseScope =
            prev.remId === activeRemId
              ? prev.scope
              : { mode: 'document' as const, blockIds: [] }
          const nextMessages =
            typeof updater === 'function' ? updater(baseMessages) : updater
          return {
            remId: activeRemId,
            scope: baseScope,
            messages: nextMessages,
          }
        })
      },
      [activeRemId],
    )

  useEffect(() => {
    if (!aiToast) return
    const timer = window.setTimeout(() => setAiToast(null), 3000)
    return () => window.clearTimeout(timer)
  }, [aiToast])
  const [configPopover, setConfigPopover] = useState<{
    remId: string
    rect: DOMRect
  } | null>(null)
  const [appearancePicker, setAppearancePicker] = useState<{
    remId: string
    anchorEl: HTMLElement
  } | null>(null)
  const [portalPickerOpen, setPortalPickerOpen] = useState(false)
  const [portalSearch, setPortalSearch] = useState('')
  const [occlusionTarget, setOcclusionTarget] = useState<{
    remId: string
    imageSrc: string
    imageAlt?: string
  } | null>(null)
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const [moreMenuPage, setMoreMenuPage] = useState<'root' | 'share' | 'export'>('root')
  const [findState, setFindState] = useState<{
    open: boolean
    remId: string | null
  }>({ open: false, remId: null })
  const [findQuery, setFindQuery] = useState('')
  const [findMatchIdx, setFindMatchIdx] = useState(0)
  const findInputRef = useRef<HTMLInputElement>(null)
  const editorAreaRef = useRef<HTMLDivElement>(null)
  const headerActionsRef = useRef<HTMLDivElement>(null)
  const moreBtnRef = useRef<HTMLDivElement>(null)
  const appearanceBtnRef = useRef<HTMLButtonElement>(null)
  const [now, setNow] = useState(() => Date.now())

  const { floatingRef: portalMenuRef, style: portalMenuStyle } =
    useFloatingPosition({
      open: portalPickerOpen,
      anchorRef: headerActionsRef,
      preferredPlacement: 'bottom',
      align: 'end',
      offset: 8,
      margin: 10,
      fallbackWidth: 288,
      fallbackHeight: 260,
    })

  const { floatingRef: moreMenuRef, style: moreMenuStyle } =
    useFloatingPosition({
      open: moreMenuOpen,
      anchorRef: moreBtnRef,
      preferredPlacement: 'bottom',
      align: 'end',
      offset: 8,
      margin: 10,
      fallbackWidth: 240,
      fallbackHeight: 240,
    })

  useEffect(() => {
    if (!portalPickerOpen && !moreMenuOpen) return
    function handleDown(e: PointerEvent) {
      const target = e.target as Node
      if (
        portalPickerOpen &&
        !portalMenuRef.current?.contains(target) &&
        !headerActionsRef.current?.contains(target)
      ) {
        setPortalPickerOpen(false)
      }
      if (
        moreMenuOpen &&
        !moreMenuRef.current?.contains(target) &&
        !moreBtnRef.current?.contains(target)
      ) {
        setMoreMenuOpen(false)
        setMoreMenuPage('root')
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setPortalPickerOpen(false)
        setMoreMenuOpen(false)
        setMoreMenuPage('root')
      }
    }
    document.addEventListener('pointerdown', handleDown)
    window.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('pointerdown', handleDown)
      window.removeEventListener('keydown', handleKey)
    }
  }, [portalPickerOpen, moreMenuOpen, portalMenuRef, moreMenuRef])

  useEffect(() => {
    const refresh = () => setNow(Date.now())
    const id = window.setInterval(refresh, 30_000)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  useEffect(() => {
    const id = window.setTimeout(() => setNow(Date.now()), 0)
    return () => window.clearTimeout(id)
  }, [activeRemId, allCards, examPlans, reviewLogs])

  const cardsByRem = useMemo(() => {
    const map = new Map<string, Card[]>()
    for (const card of allCards) {
      if (card.deletedAt !== null) continue
      const list = map.get(card.remId) ?? []
      list.push(card)
      map.set(card.remId, list)
    }
    return map
  }, [allCards])

  const allRemsRef = useRef(allRems)
  useEffect(() => {
    allRemsRef.current = allRems
  }, [allRems])

  const activeRem = useMemo(
    () =>
      allRems.find((r) => r.id === activeRemId && r.deletedAt === null) ?? null,
    [allRems, activeRemId],
  )
  const activeRemRef = useRef(activeRem)
  useEffect(() => {
    activeRemRef.current = activeRem
  }, [activeRem])

  const handleOpenReferenceCb = useCallback(
    (title: string) => {
      void (async () => {
        const id = await openOrCreateDocumentByTitle(title)
        onSelectRem(id)
      })()
    },
    [onSelectRem],
  )

  const handleOpenCardConfig = useCallback((remId: string, rect: DOMRect) => {
    setConfigPopover((cur) =>
      cur?.remId === remId ? null : { remId, rect },
    )
  }, [])

  const handleOpenPortalPicker = useCallback(() => {
    setPortalPickerOpen(true)
  }, [])

  const handleOpenOcclusionEditor = useCallback(
    (remId: string, imageSrc: string, imageAlt?: string) => {
      setOcclusionTarget({ remId, imageSrc, imageAlt })
    },
    [],
  )

  const handleOpenCardGenFromEditor = useCallback(
    (req: {
      mode: 'selection' | 'slash'
      blockIds: string[]
      targetRemId?: string | null
    }) => {
      if (!activeRemRef.current) return
      const currentRems = allRemsRef.current
      if (req.mode === 'slash' && req.targetRemId) {
        const target = currentRems.find(
          (r) => r.id === req.targetRemId && r.deletedAt === null,
        )
        const hasChildren =
          target !== undefined &&
          getActiveChildren(currentRems, target.id).some(
            (c) => c.type === 'bullet',
          )
        const hasContent = Boolean(target && target.content.trim().length > 0)
        setCardGenRequest({
          mode: 'slash',
          blockIds: [req.targetRemId],
          targetRemId: req.targetRemId,
          scope: hasContent || hasChildren ? 'selection' : 'document',
        })
        return
      }
      setCardGenRequest({
        mode: 'selection',
        blockIds: req.blockIds,
        targetRemId: req.blockIds[req.blockIds.length - 1] ?? null,
        scope: req.blockIds.length > 0 ? 'selection' : 'document',
      })
    },
    [],
  )

  const handleOpenAiAsk = useCallback(
    (blockIds: string[]) => {
      setAskAiDocState((prev) => ({
        remId: activeRemId,
        messages: prev.remId === activeRemId ? prev.messages : [],
        scope: { mode: 'selection', blockIds },
      }))
      setAskAiOpen(true)
    },
    [activeRemId],
  )

  const deckDisabledState = useMemo(
    () =>
      activeRem
        ? getDeckDisabledState(allRems, activeRem.id)
        : { selfDisabled: false, inheritedFrom: null, isDisabled: false },
    [allRems, activeRem],
  )

  const activeExamPlans = useMemo(
    () => examPlans.filter((p) => p.isActive),
    [examPlans],
  )

  const docActiveCards = useMemo(
    () => (activeRem ? getCardsInScope(allRems, allCards, [activeRem.id]) : []),
    [activeRem, allRems, allCards],
  )

  const docSuspendedCount = useMemo(() => {
    if (!activeRem) return 0
    const subtreeIds = new Set(collectSubtreeIds(allRems, activeRem.id))
    let count = 0
    for (const card of allCards) {
      if (card.deletedAt === null && card.suspended && subtreeIds.has(card.remId)) {
        count += 1
      }
    }
    return count
  }, [activeRem, allRems, allCards])

  const docQueueStatus = useMemo(() => {
    if (!activeRem) return null
    return getScopeQueueStatus({
      allRems,
      allCards,
      scopeRemId: activeRem.id,
      activeExamPlans,
      burySiblings: settings.scheduler.burySiblings,
      dailyNewLimit: settings.scheduler.dailyNewLimit,
      dailyReviewLimit: settings.scheduler.dailyReviewLimit,
      reviewOrder: settings.scheduler.reviewOrder,
      newReviewMix: settings.scheduler.newReviewMix,
      dayStartHour: settings.scheduler.dayStartHour,
      todayReviewLogs: reviewLogs,
      buriedCardIds: buriedIds,
      now,
    })
  }, [
    activeRem,
    allRems,
    allCards,
    activeExamPlans,
    settings.scheduler.burySiblings,
    settings.scheduler.dailyNewLimit,
    settings.scheduler.dailyReviewLimit,
    settings.scheduler.reviewOrder,
    settings.scheduler.newReviewMix,
    settings.scheduler.dayStartHour,
    reviewLogs,
    buriedIds,
    now,
  ])

  const upcomingExams = useMemo(
    () =>
      activeRem
        ? getUpcomingExamsForRem(activeRem.id, allRems, examPlans, now)
        : [],
    [activeRem, allRems, examPlans, now],
  )

  const breadcrumbs = useMemo(
    () => buildBreadcrumbs(allRems, activeRemId),
    [allRems, activeRemId],
  )

  const backlinks = useMemo(
    () => (activeRem ? findBacklinks(allRems, activeRem) : []),
    [allRems, activeRem],
  )

  const needAiContextRefs =
    aiConfigured &&
    Boolean(activeRem) &&
    (cardGenRequest !== null || askAiOpen)

  const aiRemRefs = useLiveQuery<RemReference[]>(
    () => (needAiContextRefs ? db.remRefs.toArray() : Promise.resolve([])),
    [needAiContextRefs],
    [],
  )

  const cardGenContext = useMemo(() => {
    if (!aiConfigured || !activeRem || !cardGenRequest) return null
    return buildSelectionContext({
      rootRem: activeRem,
      selectedRemIds:
        cardGenRequest.scope === 'selection'
          ? cardGenRequest.blockIds
          : undefined,
      allRems,
      remRefs: aiRemRefs,
      examPlans: activeExamPlans,
      existingCards: allCards,
      now,
    })
  }, [
    aiConfigured,
    activeRem,
    cardGenRequest,
    allRems,
    aiRemRefs,
    activeExamPlans,
    allCards,
    now,
  ])

  const cardGenScopeOptions = useMemo<AiCardScopeOption[] | undefined>(() => {
    if (!cardGenRequest || cardGenRequest.blockIds.length === 0) return undefined
    const selLabel =
      cardGenRequest.mode === 'slash'
        ? 'Current bullet'
        : cardGenRequest.blockIds.length === 1
          ? 'Selected bullet'
          : `Selected (${cardGenRequest.blockIds.length} bullets)`
    return [
      {
        id: 'selection',
        label: selLabel,
        active: cardGenRequest.scope === 'selection',
        onSelect: () =>
          setCardGenRequest((cur) =>
            cur ? { ...cur, scope: 'selection' } : null,
          ),
      },
      {
        id: 'document',
        label: 'Entire document',
        active: cardGenRequest.scope === 'document',
        onSelect: () =>
          setCardGenRequest((cur) =>
            cur ? { ...cur, scope: 'document' } : null,
          ),
      },
    ]
  }, [cardGenRequest])

  const askAiContext = useMemo(() => {
    if (!aiConfigured || !activeRem || !askAiOpen) return null
    const docCtx = buildSelectionContext({
      rootRem: activeRem,
      selectedRemIds:
        askAiScope.mode === 'selection' && askAiScope.blockIds.length > 0
          ? askAiScope.blockIds
          : undefined,
      allRems,
      remRefs: aiRemRefs,
      examPlans: activeExamPlans,
      now,
    })
    return toTutorContextFromDocument(docCtx)
  }, [
    aiConfigured,
    activeRem,
    askAiOpen,
    askAiScope,
    allRems,
    aiRemRefs,
    activeExamPlans,
    now,
  ])

  const askAiScopeOptions = useMemo<TutorScopeOption[] | undefined>(() => {
    if (askAiScope.blockIds.length === 0) return undefined
    const selLabel =
      askAiScope.blockIds.length === 1
        ? 'Selected bullet'
        : `Selected (${askAiScope.blockIds.length})`
    return [
      {
        id: 'selection',
        label: selLabel,
        active: askAiScope.mode === 'selection',
        onSelect: () =>
          setAskAiDocState((prev) => ({
            remId: activeRemId,
            messages: prev.remId === activeRemId ? prev.messages : [],
            scope: { mode: 'selection', blockIds: askAiScope.blockIds },
          })),
      },
      {
        id: 'document',
        label: 'Entire document',
        active: askAiScope.mode === 'document',
        onSelect: () =>
          setAskAiDocState((prev) => ({
            remId: activeRemId,
            messages: prev.remId === activeRemId ? prev.messages : [],
            scope: { mode: 'document', blockIds: askAiScope.blockIds },
          })),
      },
    ]
  }, [askAiScope, activeRemId])

  const askAiSystemPrompt = useMemo(() => {
    if (!askAiContext) return ''
    return buildSelectionTutorSystemPrompt({
      config: aiConfig,
      appLanguage: settings.language,
      context: askAiContext,
    })
  }, [askAiContext, aiConfig, settings.language])

  const portalCandidates = useMemo(() => {
    const q = portalSearch.trim().toLowerCase()
    return allRems
      .filter(
        (r) =>
          r.deletedAt === null &&
          r.id !== activeRemId &&
          (r.type === 'document' || r.type === 'bullet') &&
          r.content.trim().length > 0 &&
          (!q || r.content.toLowerCase().includes(q)),
      )
      .slice(0, 12)
  }, [allRems, activeRemId, portalSearch])

  const isFindOpen = findState.open && findState.remId === (activeRem?.id ?? null)

  const findMatches = useMemo(() => {
    const q = findQuery.trim().toLowerCase()
    if (!activeRem || !q) return []

    const childrenByParent = new Map<string, Rem[]>()
    for (const rem of allRems) {
      if (rem.deletedAt !== null || !rem.parentId) continue
      const list = childrenByParent.get(rem.parentId) ?? []
      list.push(rem)
      childrenByParent.set(rem.parentId, list)
    }

    const ordered: Rem[] = []
    function walk(parentId: string) {
      const children = sortRems(childrenByParent.get(parentId) ?? [])
      for (const child of children) {
        if (child.type === 'bullet') {
          ordered.push(child)
        }
        walk(child.id)
      }
    }
    walk(activeRem.id)

    return ordered.filter((r) => r.content.toLowerCase().includes(q))
  }, [activeRem, allRems, findQuery])

  const safeFindIdx =
    findMatches.length > 0
      ? ((findMatchIdx % findMatches.length) + findMatches.length) %
        findMatches.length
      : 0

  useEffect(() => {
    if (!activeRem) return
    const targetRemId = activeRem.id
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        setFindState({ open: true, remId: targetRemId })
        window.setTimeout(() => {
          findInputRef.current?.focus()
          findInputRef.current?.select()
        }, 0)
        return
      }
      if (e.key === 'Escape' && isFindOpen) {
        e.preventDefault()
        setFindState({ open: false, remId: targetRemId })
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeRem, isFindOpen])

  useEffect(() => {
    const container = editorAreaRef.current
    if (!container || !isFindOpen || findMatches.length === 0) return

    const touched: HTMLElement[] = []
    const matchIds = new Set(findMatches.map((m) => m.id))
    const activeMatchId = findMatches[safeFindIdx]?.id ?? null

    const blocks = container.querySelectorAll<HTMLElement>('[data-rem-id]')
    for (const el of blocks) {
      const remId = el.getAttribute('data-rem-id')
      if (!remId || !matchIds.has(remId)) continue
      if (remId === activeMatchId) {
        el.classList.add('ring-1', 'ring-primary', 'bg-primary/15', 'rounded-md')
        el.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
      } else {
        el.classList.add('bg-primary/10', 'rounded-md')
      }
      touched.push(el)
    }

    return () => {
      for (const el of touched) {
        el.classList.remove(
          'ring-1',
          'ring-primary',
          'bg-primary/15',
          'bg-primary/10',
          'rounded-md',
        )
      }
    }
  }, [isFindOpen, findMatches, safeFindIdx])

  if (!activeRem) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-center text-muted-foreground">
        <div className="space-y-2 max-w-sm">
          <p className="text-sm font-medium text-foreground">
            No document selected
          </p>
          <p className="text-xs">
            Pick a document from the sidebar, open Today&apos;s Note, or press{' '}
            <kbd className="rounded border px-1.5 py-0.5 text-[10px]">Ctrl+K</kbd>
            .
          </p>
        </div>
      </div>
    )
  }

  async function handleInsertPortal(targetRem: Rem) {
    if (!activeRem) return
    await createRem({
      parentId: activeRem.id,
      type: 'portal',
      content: '',
      portalTargetId: targetRem.id,
    })
    setPortalPickerOpen(false)
    setPortalSearch('')
  }

  const handleOpenReference = handleOpenReferenceCb

  async function handleInsertGeneratedCards(cards: GeneratedCardInsertSpec[]) {
    if (!activeRem || !cardGenRequest) return

    let parentId = activeRem.id
    let afterRemId: string | null = null
    let replaceEmptyTarget = false

    if (cardGenRequest.mode === 'slash' && cardGenRequest.targetRemId) {
      const target =
        (await db.rems.get(cardGenRequest.targetRemId)) ??
        allRems.find((r) => r.id === cardGenRequest.targetRemId)
      if (target && target.deletedAt === null && target.parentId) {
        parentId = target.parentId
        afterRemId = target.id
        const childCount = (
          await db.rems
            .filter((r) => r.deletedAt === null && r.parentId === target.id)
            .toArray()
        ).length
        replaceEmptyTarget = target.content.trim() === '' && childCount === 0
      }
    } else if (
      cardGenRequest.mode === 'selection' &&
      cardGenRequest.blockIds.length > 0
    ) {
      const lastId = cardGenRequest.blockIds[cardGenRequest.blockIds.length - 1]
      const lastRem =
        (await db.rems.get(lastId)) ?? allRems.find((r) => r.id === lastId)
      if (lastRem && lastRem.deletedAt === null && lastRem.parentId) {
        parentId = lastRem.parentId
        afterRemId = lastRem.id
      }
    }

    const created = await insertGeneratedCardRems({
      parentId,
      afterRemId,
      replaceEmptyTarget,
      cards,
    })
    setAiToast(
      `Inserted ${created.length} flashcard${created.length === 1 ? '' : 's'}`,
    )
  }

  async function handleAppendSelectionNote(content: string) {
    if (!activeRem) return
    const lastId =
      askAiScope.mode === 'selection'
        ? (askAiScope.blockIds[askAiScope.blockIds.length - 1] ?? null)
        : null
    const lastRem = lastId
      ? allRems.find((r) => r.id === lastId && r.deletedAt === null)
      : null
    if (lastRem && lastRem.parentId) {
      const siblings = getActiveChildren(allRems, lastRem.parentId)
      const idx = siblings.findIndex((r) => r.id === lastRem.id)
      const nextSibling = idx !== -1 ? siblings[idx + 1] : undefined
      await createRem({
        parentId: lastRem.parentId,
        type: 'bullet',
        content,
        afterOrderKey: lastRem.orderKey,
        beforeOrderKey: nextSibling?.orderKey ?? null,
      })
      setAiToast('Saved AI note below selection')
    } else {
      await createRem({
        parentId: activeRem.id,
        type: 'bullet',
        content,
      })
      setAiToast('Appended AI note to document')
    }
  }

  const resolvedDensity = effectiveDensity ?? settings.appearance.density

  const densityClass =
    settings.appearance.baseFontSizePx !== null
      ? ''
      : resolvedDensity === 'compact'
        ? 'text-sm'
        : resolvedDensity === 'large'
          ? 'text-[17px]'
          : ''

  const configRem = configPopover
    ? allRems.find(
        (r) => r.id === configPopover.remId && r.deletedAt === null,
      ) ?? null
    : null

  const occlusionRem = occlusionTarget
    ? allRems.find(
        (r) => r.id === occlusionTarget.remId && r.deletedAt === null,
      ) ?? null
    : null

  const totalCards = docActiveCards.length
  const dueCount = docQueueStatus?.dueCount ?? 0
  const deferralReason = docQueueStatus?.deferralReason ?? 'caught_up'
  const deferredByExamCount = docQueueStatus?.deferredByExamCount ?? 0
  const deferredByDailyLimitCount =
    docQueueStatus?.deferredByDailyLimitCount ?? 0

  return (
    <div
      data-editor-density={resolvedDensity}
      className={cn('flex-1 flex min-h-0 overflow-hidden', densityClass)}
    >
      <div className="relative flex-1 min-w-0 flex flex-col min-h-0">
        <div
          ref={editorAreaRef}
          className="flex-1 min-w-0 overflow-y-auto px-4 sm:px-10 pt-3 sm:pt-6 pb-32 relative"
        >
        {isFindOpen && (
          <div className="sticky top-2 z-30 ml-auto mb-2 w-full sm:w-fit max-w-full flex items-center gap-1 rounded-lg border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-lg">
            <Search className="size-3.5 text-muted-foreground shrink-0" />
            <input
              ref={findInputRef}
              value={findQuery}
              onChange={(e) => {
                setFindQuery(e.target.value)
                setFindMatchIdx(0)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && findMatches.length > 0) {
                  e.preventDefault()
                  setFindMatchIdx((i) => i + (e.shiftKey ? -1 : 1))
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  setFindState({ open: false, remId: activeRem.id })
                }
              }}
              placeholder="Find in note..."
              className="min-w-0 flex-1 sm:flex-initial sm:w-44 bg-transparent text-base sm:text-xs outline-none placeholder:text-muted-foreground"
            />
            <span className="text-[11px] text-muted-foreground tabular-nums px-1 shrink-0">
              {findMatches.length > 0
                ? `${safeFindIdx + 1} / ${findMatches.length}`
                : '0 / 0'}
            </span>
            <button
              type="button"
              aria-label="Previous match"
              disabled={findMatches.length === 0}
              onClick={() => setFindMatchIdx((i) => i - 1)}
              className="rounded p-1.5 sm:p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40 cursor-pointer shrink-0"
            >
              <ChevronUp className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label="Next match"
              disabled={findMatches.length === 0}
              onClick={() => setFindMatchIdx((i) => i + 1)}
              className="rounded p-1.5 sm:p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40 cursor-pointer shrink-0"
            >
              <ChevronDown className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label="Close find"
              onClick={() => setFindState({ open: false, remId: activeRem.id })}
              className="rounded p-1.5 sm:p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer shrink-0"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}
        <div
          className="w-full mx-auto space-y-3 sm:space-y-5"
          style={{ maxWidth: 'var(--editor-max-width, 48rem)' }}
        >
          {breadcrumbs.length > 1 && (
            <nav className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              {breadcrumbs.map((crumb, index) => {
                const isLast = index === breadcrumbs.length - 1
                return (
                  <span key={crumb.id} className="flex items-center gap-1 min-w-0">
                    {index > 0 && <span>/</span>}
                    <button
                      type="button"
                      disabled={isLast}
                      onClick={() => onSelectRem(crumb.id)}
                      className={cn(
                        'inline-flex items-center gap-1 rounded px-1 py-0.5 transition-colors max-w-full',
                        isLast
                          ? 'text-foreground font-medium'
                          : 'hover:bg-accent hover:text-foreground cursor-pointer',
                      )}
                    >
                      {(crumb.type === 'folder' || crumb.type === 'document') && (
                        <RemIcon rem={crumb} className="size-3.5 shrink-0" />
                      )}
                      <span className="max-w-[140px] sm:max-w-none truncate">
                        {crumb.content || 'Untitled'}
                      </span>
                    </button>
                  </span>
                )
              })}
            </nav>
          )}

          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-3 pb-3 border-b border-border/50 sm:pb-0 sm:border-b-0">
            <div className="flex items-start gap-2 sm:gap-2.5 flex-1 min-w-0">
              {activeRem.type === 'document' && (
                <button
                  ref={appearanceBtnRef}
                  type="button"
                  data-testid="doc-appearance-trigger"
                  title="Change icon & color"
                  aria-label="Change document icon and color"
                  onClick={(e) => {
                    const el = e.currentTarget
                    setAppearancePicker((cur) =>
                      cur?.remId === activeRem.id
                        ? null
                        : { remId: activeRem.id, anchorEl: el },
                    )
                  }}
                  className={cn(
                    'size-8 sm:size-10 mt-0.5 sm:mt-0 rounded-lg border flex items-center justify-center shrink-0 transition-colors cursor-pointer',
                    getRemColorConfig(activeRem.iconColor)?.badgeBgClass ??
                      'border-transparent hover:border-border hover:bg-accent',
                  )}
                >
                  <RemIcon rem={activeRem} className="size-4 sm:size-6" />
                </button>
              )}
              <DocumentTitleInput
                key={activeRem.id}
                remId={activeRem.id}
                content={activeRem.content}
              />
            </div>
            <div
              ref={headerActionsRef}
              className="flex flex-wrap items-center justify-between sm:justify-end gap-1 w-full sm:w-auto shrink-0 relative"
            >
              <div className="flex items-center gap-0.5 sm:gap-1 order-last sm:order-first ml-auto sm:ml-0">
                <ExamIndicator
                  exams={upcomingExams}
                  onStudyExamPlan={onStudyExamPlan}
                  onOpenExam={onOpenExam}
                />

                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  aria-label="Find in note"
                  title="Find in note (Ctrl+F)"
                  onClick={() => {
                    setFindState({ open: true, remId: activeRem.id })
                    window.setTimeout(() => {
                      findInputRef.current?.focus()
                      findInputRef.current?.select()
                    }, 0)
                  }}
                >
                  <Search className="size-3.5" />
                </Button>

                {aiConfigured && (
                  <>
                    <Button
                      type="button"
                      variant={askAiOpen ? 'secondary' : 'ghost'}
                      size="icon"
                      className="size-8"
                      data-testid="doc-ask-ai-btn"
                      aria-label="Ask AI"
                      aria-pressed={askAiOpen}
                      title={
                        askAiOpen
                          ? 'Hide Ask AI sidebar'
                          : 'Open Ask AI sidebar alongside your notes'
                      }
                      onClick={() => {
                        if (askAiOpen) {
                          setAskAiOpen(false)
                          return
                        }
                        setAskAiDocState((prev) => ({
                          remId: activeRemId,
                          messages:
                            prev.remId === activeRemId ? prev.messages : [],
                          scope: { mode: 'document', blockIds: [] },
                        }))
                        setAskAiOpen(true)
                      }}
                    >
                      <MessageSquare className="size-3.5 text-primary" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      data-testid="doc-generate-cards-btn"
                      aria-label="Generate AI flashcards"
                      title="Generate flashcards from this document with AI"
                      onClick={() =>
                        setCardGenRequest({
                          mode: 'document',
                          blockIds: [],
                          targetRemId: null,
                          scope: 'document',
                        })
                      }
                    >
                      <Sparkles className="size-3.5 text-primary" />
                    </Button>
                    {onStartTeachBack && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        data-testid="doc-teach-back-btn"
                        aria-label="Feynman Teach-Back"
                        title="Practice explaining this document with Feynman Teach-Back"
                        onClick={() =>
                          onStartTeachBack({
                            kind: 'document',
                            remId: activeRem.id,
                          })
                        }
                      >
                        <GraduationCap className="size-3.5 text-primary" />
                      </Button>
                    )}
                  </>
                )}

                <div ref={moreBtnRef} className="inline-flex">
                  <Button
                    type="button"
                    variant={moreMenuOpen ? 'secondary' : 'ghost'}
                    size="icon"
                    className="size-8 text-muted-foreground hover:text-foreground"
                    data-testid="doc-more-menu-btn"
                    aria-label="More note options"
                    aria-haspopup="menu"
                    aria-expanded={moreMenuOpen}
                    title="More note options"
                    onClick={() => {
                      setPortalPickerOpen(false)
                      setMoreMenuPage('root')
                      setMoreMenuOpen((prev) => !prev)
                    }}
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                </div>
              </div>

              {!deckDisabledState.isDisabled && (
                <div
                  data-onboarding="study-action"
                  className="inline-flex order-first sm:order-last"
                >
                  {totalCards === 0 ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled
                      className="h-8 gap-1.5 text-muted-foreground"
                      title={
                        docSuspendedCount > 0
                          ? `0 active cards (${docSuspendedCount} suspended)`
                          : 'Add flashcards with ::, >>, <>, :::, or {{cloze}}'
                      }
                    >
                      <BookOpen className="size-3.5" />
                      <span className="tabular-nums">0 cards</span>
                    </Button>
                  ) : (
                    <StudySplitButton
                      dueCount={dueCount}
                      totalCards={totalCards}
                      onStudy={(cram, order) =>
                        onStudyScope(activeRem.id, cram, order)
                      }
                      label={t(settings.language, 'editor.study')}
                      practiceLabel={
                        deferralReason === 'exam_scheduled'
                          ? 'Scheduled'
                          : deferralReason === 'daily_limit'
                            ? 'Daily limit'
                            : 'Practice'
                      }
                      practiceCountLabel={
                        deferralReason === 'exam_scheduled'
                          ? `${deferredByExamCount} queued`
                          : deferralReason === 'daily_limit'
                            ? `${deferredByDailyLimitCount} left`
                            : undefined
                      }
                      size="sm"
                      showCounts
                      icon="book"
                      title={
                        dueCount > 0
                          ? `${dueCount} due out of ${totalCards} active flashcards in this note`
                          : deferralReason === 'exam_scheduled'
                            ? `${deferredByExamCount} ${deferredByExamCount === 1 ? 'card' : 'cards'} scheduled for later exam prep days — click to practice ahead`
                            : deferralReason === 'daily_limit'
                              ? `Daily study limit reached (${deferredByDailyLimitCount} remaining) — click to practice ahead`
                              : `All ${totalCards} cards caught up — click to practice ahead`
                      }
                    />
                  )}
                </div>
              )}
              {portalPickerOpen && (
                <FloatingPortal>
                  <div
                    ref={portalMenuRef}
                    style={portalMenuStyle}
                    className="w-[min(18rem,calc(100vw-20px))] max-h-[calc(100dvh-24px)] overflow-y-auto rounded-lg border bg-popover p-2 text-popover-foreground shadow-xl z-40 space-y-2"
                  >
                    <input
                      autoFocus
                      value={portalSearch}
                      onChange={(e) => setPortalSearch(e.target.value)}
                      placeholder="Search doc or bullet to embed..."
                      className="w-full rounded border bg-background px-2.5 py-1.5 text-base sm:text-xs outline-none focus:ring-1 focus:ring-ring"
                    />
                    <div className="max-h-48 overflow-y-auto space-y-0.5">
                      {portalCandidates.length === 0 ? (
                        <p className="py-3 text-center text-xs text-muted-foreground">
                          No matching items
                        </p>
                      ) : (
                        portalCandidates.map((cand) => (
                          <button
                            key={cand.id}
                            type="button"
                            onClick={() => void handleInsertPortal(cand)}
                            className="flex w-full items-center gap-2 rounded px-2 py-2 sm:py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
                          >
                            {cand.type === 'document' ? (
                              <RemIcon rem={cand} className="size-3.5 shrink-0" />
                            ) : (
                              <Hash className="size-3.5 text-muted-foreground shrink-0" />
                            )}
                            <span className="truncate">{cand.content}</span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </FloatingPortal>
              )}

              {moreMenuOpen && (
                <FloatingPortal>
                  <div
                    ref={moreMenuRef}
                    role="menu"
                    data-testid="doc-more-menu"
                    style={moreMenuStyle}
                    className="w-[min(15rem,calc(100vw-20px))] max-h-[calc(100dvh-24px)] overflow-y-auto rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-xl z-40 space-y-0.5"
                  >
                    {moreMenuPage === 'root' && (
                      <>
                        {activeRem.type === 'document' && (
                          <>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                void toggleRemPinned(activeRem.id)
                                setMoreMenuOpen(false)
                                setMoreMenuPage('root')
                              }}
                              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                            >
                              <Pin className="size-3.5 text-muted-foreground shrink-0" />
                              <span>
                                {activeRem.isPinned
                                  ? 'Unpin from sidebar'
                                  : 'Pin to sidebar'}
                              </span>
                            </button>

                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                const anchor =
                                  appearanceBtnRef.current ?? moreBtnRef.current
                                setMoreMenuOpen(false)
                                setMoreMenuPage('root')
                                if (anchor) {
                                  setAppearancePicker({
                                    remId: activeRem.id,
                                    anchorEl: anchor,
                                  })
                                }
                              }}
                              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                            >
                              <Palette className="size-3.5 text-muted-foreground shrink-0" />
                              <span>Change icon &amp; color</span>
                            </button>

                            <div className="my-1 border-t border-border/60" />
                          </>
                        )}

                        <button
                          type="button"
                          role="menuitem"
                          data-testid="doc-menu-share"
                          onClick={() => setMoreMenuPage('share')}
                          className="flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5">
                            <Share2 className="size-3.5 text-muted-foreground shrink-0" />
                            <span>Share</span>
                          </span>
                          <ChevronRight className="size-3.5 text-muted-foreground shrink-0" />
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          data-testid="doc-menu-export"
                          onClick={() => setMoreMenuPage('export')}
                          className="flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5">
                            <Download className="size-3.5 text-muted-foreground shrink-0" />
                            <span>Export</span>
                          </span>
                          <ChevronRight className="size-3.5 text-muted-foreground shrink-0" />
                        </button>

                        {(activeRem.type === 'document' ||
                          deckDisabledState.isDisabled) && (
                          <>
                            <div className="my-1 border-t border-border/60" />

                            {deckDisabledState.inheritedFrom ? (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  void setRemDeckDisabled(
                                    deckDisabledState.inheritedFrom!.id,
                                    false,
                                  )
                                  setMoreMenuOpen(false)
                                  setMoreMenuPage('root')
                                }}
                                className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                              >
                                <PlayCircle className="size-3.5 mt-0.5 text-muted-foreground shrink-0" />
                                <div className="min-w-0">
                                  <div className="font-medium truncate">
                                    Enable folder &ldquo;
                                    {deckDisabledState.inheritedFrom.content ||
                                      'Untitled'}
                                    &rdquo;
                                  </div>
                                  <div className="text-[11px] text-muted-foreground">
                                    Re-enable parent folder to resume cards
                                  </div>
                                </div>
                              </button>
                            ) : deckDisabledState.selfDisabled ? (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  void setRemDeckDisabled(activeRem.id, false)
                                  setMoreMenuOpen(false)
                                  setMoreMenuPage('root')
                                }}
                                className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                              >
                                <PlayCircle className="size-3.5 mt-0.5 text-muted-foreground shrink-0" />
                                <div className="min-w-0">
                                  <div className="font-medium">Enable deck</div>
                                  <div className="text-[11px] text-muted-foreground">
                                    Include cards in study queues
                                  </div>
                                </div>
                              </button>
                            ) : (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  void setRemDeckDisabled(activeRem.id, true)
                                  setMoreMenuOpen(false)
                                  setMoreMenuPage('root')
                                }}
                                className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                              >
                                <PauseCircle className="size-3.5 mt-0.5 text-muted-foreground shrink-0" />
                                <div className="min-w-0">
                                  <div className="font-medium">Disable deck</div>
                                  <div className="text-[11px] text-muted-foreground">
                                    Pause cards from study queues
                                  </div>
                                </div>
                              </button>
                            )}
                          </>
                        )}
                      </>
                    )}

                    {moreMenuPage === 'share' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setMoreMenuPage('root')}
                          className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                        >
                          <ChevronLeft className="size-3.5 shrink-0" />
                          <span>Share</span>
                        </button>
                        <div className="my-1 border-t border-border/60" />

                        {canUseNativeShare() && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={async () => {
                              const md = exportRemTreeToMarkdown(
                                allRems,
                                activeRem,
                              )
                              const slug =
                                activeRem.content
                                  .trim()
                                  .toLowerCase()
                                  .replace(/[^a-z0-9]+/g, '-') || 'document'
                              setMoreMenuOpen(false)
                              setMoreMenuPage('root')
                              const outcome = await shareMarkdownContent({
                                title: activeRem.content.trim() || 'Untitled',
                                filename: `${slug}.md`,
                                markdown: md,
                              })
                              if (outcome === 'copied') {
                                setAiToast('Copied note as Markdown')
                              } else if (outcome === 'failed') {
                                setAiToast('Could not share note')
                              }
                            }}
                            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                          >
                            <Share2 className="size-3.5 text-muted-foreground shrink-0" />
                            <span>Share note&hellip;</span>
                          </button>
                        )}

                        <button
                          type="button"
                          role="menuitem"
                          onClick={async () => {
                            const md = exportRemTreeToMarkdown(
                              allRems,
                              activeRem,
                            )
                            const ok = await copyTextToClipboard(md)
                            setMoreMenuOpen(false)
                            setMoreMenuPage('root')
                            setAiToast(
                              ok
                                ? 'Copied note as Markdown'
                                : 'Could not copy to clipboard',
                            )
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                        >
                          <Copy className="size-3.5 text-muted-foreground shrink-0" />
                          <span>Copy as Markdown</span>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={async () => {
                            const res = exportCardsToAnkiDelimited({
                              allRems,
                              allCards,
                              scopeRemIds: [activeRem.id],
                              format: 'tsv',
                            })
                            setMoreMenuOpen(false)
                            setMoreMenuPage('root')
                            if (res.cardCount === 0) {
                              setAiToast('No flashcards in this note')
                              return
                            }
                            const ok = await copyTextToClipboard(res.content)
                            setAiToast(
                              ok
                                ? `Copied ${res.cardCount} Anki ${res.cardCount === 1 ? 'card' : 'cards'}`
                                : 'Could not copy to clipboard',
                            )
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                        >
                          <Copy className="size-3.5 text-muted-foreground shrink-0" />
                          <span>Copy Anki cards</span>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={async () => {
                            const url = `${window.location.origin}${window.location.pathname}${formatHashRoute({ kind: 'rem', remId: activeRem.id })}`
                            const ok = await copyTextToClipboard(url)
                            setMoreMenuOpen(false)
                            setMoreMenuPage('root')
                            setAiToast(
                              ok
                                ? 'Copied note link'
                                : 'Could not copy to clipboard',
                            )
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                        >
                          <Link2 className="size-3.5 text-muted-foreground shrink-0" />
                          <span>Copy link</span>
                        </button>
                      </>
                    )}

                    {moreMenuPage === 'export' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setMoreMenuPage('root')}
                          className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                        >
                          <ChevronLeft className="size-3.5 shrink-0" />
                          <span>Export</span>
                        </button>
                        <div className="my-1 border-t border-border/60" />

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            const md = exportRemTreeToMarkdown(
                              allRems,
                              activeRem,
                            )
                            const slug =
                              activeRem.content
                                .trim()
                                .toLowerCase()
                                .replace(/[^a-z0-9]+/g, '-') || 'document'
                            triggerFileDownload(
                              `${slug}.md`,
                              md,
                              'text/markdown;charset=utf-8',
                            )
                            setMoreMenuOpen(false)
                            setMoreMenuPage('root')
                          }}
                          className="w-full rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
                        >
                          Current Doc (.md)
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            const md = exportWorkspaceToMarkdown(allRems)
                            triggerFileDownload(
                              'opencard-workspace.md',
                              md,
                              'text/markdown;charset=utf-8',
                            )
                            setMoreMenuOpen(false)
                            setMoreMenuPage('root')
                          }}
                          className="w-full rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
                        >
                          All Docs (.md)
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={async () => {
                            const json = await exportWorkspaceWithMediaToJson({
                              rems: allRems,
                              cards: allCards,
                              examPlans,
                              reviewLogs,
                              pomoLogs,
                            })
                            triggerFileDownload(
                              'opencard-backup.json',
                              json,
                              'application/json;charset=utf-8',
                            )
                            setMoreMenuOpen(false)
                            setMoreMenuPage('root')
                          }}
                          className="w-full rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
                        >
                          Full Backup (.json)
                        </button>
                        <div className="my-1 border-t border-border/60" />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            const res = exportCardsToAnkiDelimited({
                              allRems,
                              allCards,
                              scopeRemIds: [activeRem.id],
                              format: 'tsv',
                            })
                            setMoreMenuOpen(false)
                            setMoreMenuPage('root')
                            if (res.cardCount === 0) {
                              setAiToast('No flashcards to export')
                              return
                            }
                            const slug =
                              activeRem.content
                                .trim()
                                .toLowerCase()
                                .replace(/[^a-z0-9]+/g, '-') || 'deck'
                            triggerFileDownload(
                              `${slug}-anki.tsv`,
                              res.content,
                              'text/tab-separated-values;charset=utf-8',
                            )
                          }}
                          className="w-full rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
                        >
                          For Anki (.tsv)
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            const res = exportCardsToAnkiDelimited({
                              allRems,
                              allCards,
                              scopeRemIds: [activeRem.id],
                              format: 'csv',
                            })
                            setMoreMenuOpen(false)
                            setMoreMenuPage('root')
                            if (res.cardCount === 0) {
                              setAiToast('No flashcards to export')
                              return
                            }
                            const slug =
                              activeRem.content
                                .trim()
                                .toLowerCase()
                                .replace(/[^a-z0-9]+/g, '-') || 'deck'
                            triggerFileDownload(
                              `${slug}-anki.csv`,
                              res.content,
                              'text/csv;charset=utf-8',
                            )
                          }}
                          className="w-full rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
                        >
                          For Anki (.csv)
                        </button>
                      </>
                    )}
                  </div>
                </FloatingPortal>
              )}
            </div>
          </div>

          {deckDisabledState.isDisabled && (
            <div
              data-testid="doc-deck-disabled-banner"
              className="rounded-xl border border-border bg-muted/40 px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0 text-muted-foreground">
                <PauseCircle className="size-4 shrink-0" />
                <span className="truncate">
                  {deckDisabledState.inheritedFrom
                    ? `Disabled via folder "${deckDisabledState.inheritedFrom.content || 'Untitled'}". Cards here are paused from study queues.`
                    : 'This deck is disabled. Its flashcards are paused and excluded from study queues.'}
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="doc-enable-deck-banner-btn"
                className="h-7 text-[11px] shrink-0"
                onClick={() => {
                  const targetId = deckDisabledState.inheritedFrom
                    ? deckDisabledState.inheritedFrom.id
                    : activeRem.id
                  void setRemDeckDisabled(targetId, false)
                }}
              >
                {deckDisabledState.inheritedFrom ? 'Enable Folder' : 'Enable Deck'}
              </Button>
            </div>
          )}

          <div data-onboarding="editor-surface">
            <NotionDocumentEditor
              key={activeRem.id}
              rootRemId={activeRem.id}
              allRems={allRems}
              cardsByRem={cardsByRem}
              bulletDots={settings.appearance.bulletDots}
              insertToolbarMode={settings.appearance.insertToolbarMode}
              toolbarPortalTarget={toolbarHostEl}
              onZoomRem={onSelectRem}
              onOpenReference={handleOpenReference}
              onOpenCardConfig={handleOpenCardConfig}
              onOpenPortalPicker={handleOpenPortalPicker}
              onOpenOcclusionEditor={handleOpenOcclusionEditor}
              onSelectTag={onSelectTag}
              onOpenAiCardGenerator={
                aiConfigured ? handleOpenCardGenFromEditor : undefined
              }
              onOpenAiAsk={aiConfigured ? handleOpenAiAsk : undefined}
            />
          </div>

          {/* Backlinks / References */}
          {backlinks.length > 0 && (
            <div className="mt-10 border-t pt-5 space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                References ({backlinks.length})
              </div>
              <div className="space-y-1.5">
                {backlinks.map((refRem) => {
                  const trail = buildBreadcrumbs(allRems, refRem.id)
                  const parentLabel = trail
                    .slice(0, -1)
                    .map((t) => t.content || 'Untitled')
                    .join(' / ')
                  return (
                    <button
                      key={refRem.id}
                      type="button"
                      onClick={() => onSelectRem(refRem.id)}
                      className="w-full rounded-lg border bg-card/50 px-3 py-2 text-left hover:bg-accent/60 transition-colors cursor-pointer space-y-0.5"
                    >
                      {parentLabel && (
                        <div className="text-[11px] text-muted-foreground truncate">
                          {parentLabel}
                        </div>
                      )}
                      <div className="text-sm truncate">{refRem.content}</div>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>
        </div>
        <div
          ref={setToolbarHostEl}
          className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex flex-col items-center md:pb-3.5"
        />
      </div>

      {configPopover && configRem && (
        <CardConfigPopover
          rem={configRem}
          cards={cardsByRem.get(configRem.id) ?? []}
          leechThreshold={settings.scheduler.leechThreshold}
          anchorRect={configPopover.rect}
          onClose={() => setConfigPopover(null)}
          onStudyThisRem={(id) => onStudyScope(id, true)}
        />
      )}

      {occlusionTarget && (
        <ImageOcclusionModal
          key={`${occlusionTarget.remId}-${occlusionTarget.imageSrc}`}
          remId={occlusionTarget.remId}
          imageSrc={occlusionTarget.imageSrc}
          imageAlt={occlusionTarget.imageAlt}
          initialOcclusion={occlusionRem?.occlusion ?? null}
          cards={(cardsByRem.get(occlusionTarget.remId) ?? []).filter(
            (c) => c.cardType === 'image_occlusion' && c.deletedAt === null,
          )}
          onClose={() => setOcclusionTarget(null)}
        />
      )}

      {aiToast && (
        <div className="fixed inset-x-3 bottom-[max(4.75rem,calc(env(safe-area-inset-bottom)+4rem))] md:inset-x-auto md:bottom-4 md:right-4 z-50 rounded-lg border bg-popover px-3.5 py-2 text-xs text-popover-foreground shadow-lg text-center md:text-left">
          {aiToast}
        </div>
      )}

      {aiConfigured && cardGenRequest && cardGenContext && (
        <AiCardPreviewModal
          open
          onClose={() => setCardGenRequest(null)}
          context={cardGenContext}
          scopeOptions={cardGenScopeOptions}
          appLanguage={settings.language}
          onInsert={handleInsertGeneratedCards}
        />
      )}

      {aiConfigured && askAiOpen && askAiContext && (
        <TutorDrawer
          open
          variant="sidebar"
          onClose={() => setAskAiOpen(false)}
          title="Ask AI"
          subtitle={activeRem.content || 'Untitled Document'}
          context={askAiContext}
          scopeOptions={askAiScopeOptions}
          systemPrompt={askAiSystemPrompt}
          quickActions={[]}
          messages={askAiMessages}
          onMessagesChange={setAskAiMessages}
          emptyHint="Ask anything about your notes."
          inputPlaceholder="Ask about your notes..."
          writeBack={{
            appendBulletLabel:
              askAiScope.mode === 'selection'
                ? 'Save note below selection'
                : 'Append note to document',
            onAppendChildBullet: handleAppendSelectionNote,
          }}
        />
      )}
      {appearancePicker &&
        activeRem.type === 'document' &&
        appearancePicker.remId === activeRem.id && (
          <RemAppearancePicker
            open
            anchorEl={appearancePicker.anchorEl}
            rem={activeRem}
            onSelect={(patch) => void updateRemAppearance(activeRem.id, patch)}
            onClose={() => setAppearancePicker(null)}
          />
        )}
    </div>
  )
})
