import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  AlertCircle,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Keyboard,
  Lightbulb,
  ListOrdered,
  Loader2,
  Pencil,
  Plus,
  Scale,
  Shuffle,
  Sparkles,
  Stethoscope,
  Undo2,
  X,
  XCircle,
} from 'lucide-react'
import { AnswerDiffView } from '@/components/AnswerDiffView'
import { CardDoctorModal } from '@/components/CardDoctorModal'
import { ClozeCardView } from '@/components/ClozeCardView'
import { FormattedText } from '@/components/FormattedText'
import { ImageOcclusionCanvas } from '@/components/ImageOcclusionCanvas'
import { LocalImage } from '@/components/LocalImage'
import { MathFormula } from '@/components/MathFormula'
import { RemIcon } from '@/components/RemIcon'
import { StructuredCardList } from '@/components/StructuredCardList'
import { TableFlashcardView } from '@/components/TableFlashcardView'
import { TutorDrawer } from '@/components/TutorDrawer'
import { Button } from '@/components/ui/button'
import {
  buildStudyQueue,
  findSoonestExamForRem,
  getExamPlanCards,
  getLogicalDayStartMs,
  getRemIdsForTag,
  recordCardReview,
  undoCardReview,
} from '@/db/cardRepository'
import { db } from '@/db/database'
import {
  createRem,
  updateRemContent,
  updateTableCellValue,
} from '@/db/remRepository'
import { useLiveQuery } from '@/db/useLiveQuery'
import { useAiConfig, useIsAiConfigured } from '@/lib/ai/config'
import { isLeechCard } from '@/lib/ai/cardGen'
import { buildCardContext } from '@/lib/ai/contextBuilder'
import { isAbortError } from '@/lib/ai/errors'
import {
  gradeTypeInAnswerWithAi,
  suggestedRatingForSemanticVerdict,
  type SemanticGradeResult,
} from '@/lib/ai/examAi'
import {
  buildHintAction,
  buildPostRevealTutorSystemPrompt,
  buildPreRevealTutorSystemPrompt,
  getPostRevealQuickActions,
  getPreRevealQuickActions,
  type TutorMessage,
  type TutorQuickActionChip,
} from '@/lib/ai/prompts'
import { isTypeInAnswerCorrect } from '@/lib/examEngine'
import { useBuriedCardIds } from '@/lib/buriedCards'
import { extractCardDelimiter, parseClozeCards } from '@/lib/cardParser'
import { previewCardRatings, type RatingValue } from '@/lib/fsrsEngine'
import {
  collectWaitingLearningEntries,
  countDueRequeueCards,
  findNextDueRequeueCard,
  findNextUnlockedWaitingCard,
  formatWaitingCountdown,
  shouldTrackInSession,
  upsertSessionRequeue,
  type RequeueEntry,
} from '@/lib/sessionRequeue'
import { t } from '@/lib/i18n'
import { parseBulletBlock, stripBlockPrefix } from '@/lib/markdownParser'
import {
  getRemColorConfig,
  resolveNoteColorFromTrail,
  resolveNoteColor,
} from '@/lib/remAppearance'
import type { AppSettings, ReviewOrder } from '@/lib/settingsStore'
import {
  collectEditableChildBullets,
  countTopLevelSteps,
  isChildCardType,
  parseStructuredItems,
} from '@/lib/structuredCard'
import { TABLE_ROW_LABEL_COL_ID } from '@/lib/tableData'
import {
  buildBreadcrumbs,
  collectSubtreeIds,
  getActiveChildren,
  getDisabledDeckRemIds,
  newId,
} from '@/lib/tree'
import { formatPomodoroClock } from '@/lib/usePomodoro'
import { cn } from '@/lib/utils'
import type {
  Card,
  CardType,
  ExamPlan,
  Rem,
  RemReference,
  ReviewLog,
  StructuredCardItem,
} from '@/types/domain'

const RATING_STYLES: Record<
  RatingValue,
  {
    labelKey: 'review.forgot' | 'review.hard' | 'review.good' | 'review.easy'
    buttonClass: string
    labelClass: string
  }
> = {
  1: {
    labelKey: 'review.forgot',
    buttonClass: 'rating-btn-forgot',
    labelClass: 'rating-label-forgot',
  },
  2: {
    labelKey: 'review.hard',
    buttonClass: 'rating-btn-hard',
    labelClass: 'rating-label-hard',
  },
  3: {
    labelKey: 'review.good',
    buttonClass: 'rating-btn-good',
    labelClass: 'rating-label-good',
  },
  4: {
    labelKey: 'review.easy',
    buttonClass: 'rating-btn-easy',
    labelClass: 'rating-label-easy',
  },
}

function formatCardTypeLabel(card: Card): string {
  const labels: Record<CardType, string> = {
    basic: 'Basic',
    cloze: 'Cloze',
    multiline: 'Multiline',
    list: 'List',
    ordered_list: 'Ordered List',
    image_occlusion: 'Occlusion',
    table: 'Table',
  }
  const base = labels[card.cardType] ?? card.cardType
  if (card.cardType === 'image_occlusion' && card.occlusion) {
    const totalGroups = new Set(
      card.occlusion.masks.map((m) => m.groupIndex),
    ).size
    if (totalGroups > 0) {
      return `${base} · c${card.occlusion.targetGroupIndex} (${totalGroups} ${totalGroups === 1 ? 'group' : 'groups'})`
    }
  }
  if (
    (isChildCardType(card.cardType) || card.cardType === 'table') &&
    card.direction === 'reverse'
  ) {
    return `${base} · Reverse`
  }
  return base
}

function CardFormattedBody({
  text,
  isMultilineAnswer = false,
}: {
  text: string
  isMultilineAnswer?: boolean
}) {
  if (isMultilineAnswer && text.includes('\n')) {
    const lines = text.split('\n').filter(Boolean)
    return (
      <ul className="space-y-2 list-disc pl-5">
        {lines.map((line, i) => (
          <li key={i}>
            <FormattedText text={stripBlockPrefix(line)} interactive={false} />
          </li>
        ))}
      </ul>
    )
  }

  const block = parseBulletBlock(text)
  if (block.kind === 'math') {
    return <MathFormula latex={block.text} displayMode />
  }
  if (block.kind === 'image') {
    return (
      <LocalImage
        src={block.src}
        alt={block.alt}
        width={block.width}
        zoomable
      />
    )
  }
  if (block.kind === 'code') {
    return (
      <pre className="rounded-lg border bg-muted/65 p-3 font-mono text-sm leading-relaxed overflow-x-auto">
        <code>{block.text}</code>
      </pre>
    )
  }
  if (block.kind === 'quote') {
    return (
      <blockquote className="border-l border-border pl-3 italic text-muted-foreground">
        <FormattedText text={block.text} interactive={false} />
      </blockquote>
    )
  }

  const display =
    block.kind === 'h1' || block.kind === 'h2' || block.kind === 'h3'
      ? block.text
      : text
  return <FormattedText text={display} interactive={false} />
}

const TYPE_ANSWER_STORAGE_KEY = 'opencard-review-type-answer'

function loadTypeAnswerMode(): boolean {
  try {
    if (typeof window === 'undefined') return false
    return window.localStorage.getItem(TYPE_ANSWER_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

interface ReviewViewProps {
  allRems: Rem[]
  allCards: Card[]
  reviewLogs: ReviewLog[]
  activeExamPlans: ExamPlan[]
  settings: AppSettings
  scopeRemId: string | null
  scopeTag?: string | null
  focusedExamPlan?: ExamPlan | null
  initialCram?: boolean
  initialOrder?: ReviewOrder
  onOpenRem?: (remId: string) => void
  pomodoro?: {
    running: boolean
    phase: 'focus' | 'short_break' | 'long_break'
    formattedTime?: string
    subscribeClock?: (listener: () => void) => () => void
    getSecondsLeft?: () => number
    toggleRun: () => void
  }
  onExit: () => void
}

const noopSubscribe = () => () => {}
const fallbackSecondsSnapshot = () => 0

const ReviewPomodoroPill = memo(function ReviewPomodoroPill({
  phase,
  formattedTime,
  subscribeClock,
  getSecondsLeft,
  toggleRun,
}: {
  phase: 'focus' | 'short_break' | 'long_break'
  formattedTime?: string
  subscribeClock?: (listener: () => void) => () => void
  getSecondsLeft?: () => number
  toggleRun: () => void
}) {
  const subscribe = subscribeClock ?? noopSubscribe
  const getSnapshot = getSecondsLeft ?? fallbackSecondsSnapshot
  const liveSeconds = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const displayTime =
    subscribeClock && getSecondsLeft
      ? formatPomodoroClock(liveSeconds)
      : (formattedTime ?? '')

  return (
    <button
      type="button"
      onClick={toggleRun}
      title="Pomodoro running — click to pause"
      className="inline-flex items-center gap-1.5 rounded-full border border-transparent sm:border bg-accent/70 sm:bg-card/80 px-2 py-1 sm:py-0.5 text-[11px] font-medium tabular-nums hover:bg-accent transition-colors cursor-pointer"
    >
      <span
        className={cn(
          'size-1.5 rounded-full animate-pulse',
          phase === 'focus' ? 'bg-emerald-500' : 'bg-amber-500',
        )}
      />
      <span>{displayTime}</span>
    </button>
  )
})

interface HistoryEntry {
  card: Card
  action: 'rated' | 'buried'
  rating?: RatingValue
  reviewLogId?: string
  prevRequeue: RequeueEntry[]
  prevStudyWaitingIds: string[]
}

export const ReviewView = memo(function ReviewView({
  allRems,
  allCards,
  reviewLogs,
  activeExamPlans,
  settings,
  scopeRemId,
  scopeTag = null,
  focusedExamPlan = null,
  initialCram = false,
  initialOrder,
  onOpenRem,
  pomodoro,
  onExit,
}: ReviewViewProps) {
  const aiConfigured = useIsAiConfigured()
  const aiConfig = useAiConfig()
  const [cramMode, setCramMode] = useState(initialCram)
  const [sessionOrder, setSessionOrder] = useState<ReviewOrder>(
    () => initialOrder ?? settings.scheduler.reviewOrder,
  )
  const [sessionSeed, setSessionSeed] = useState<string>(() => newId())
  const [lockedCardId, setLockedCardId] = useState<string | null>(null)
  const [extraNewLimit, setExtraNewLimit] = useState(0)
  const { buriedIds, buryCard, unburyCard, unburyCards } = useBuriedCardIds(
    settings.scheduler.dayStartHour,
  )
  const [cramDoneIds, setCramDoneIds] = useState<Set<string>>(() => new Set())
  const [sessionRequeue, setSessionRequeue] = useState<RequeueEntry[]>([])
  const [studyWaitingIds, setStudyWaitingIds] = useState<Set<string>>(
    () => new Set(),
  )
  const [revealed, setRevealed] = useState(false)
  const [orderedRevealCount, setOrderedRevealCount] = useState(0)
  const [multilineRevealCount, setMultilineRevealCount] = useState(0)
  const [peekAllMasks, setPeekAllMasks] = useState(false)
  const [editing, setEditing] = useState(false)
  const [editDraft, setEditDraft] = useState('')
  const [tableCellDraft, setTableCellDraft] = useState('')
  const [childDrafts, setChildDrafts] = useState<
    Array<StructuredCardItem & { originalText: string }>
  >([])
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [pinnedCard, setPinnedCard] = useState<Card | null>(null)
  const [feedbackToast, setFeedbackToast] = useState<{
    id: number
    message: string
    canUndo?: boolean
  } | null>(null)
  const [liveAnnouncement, setLiveAnnouncement] = useState('')
  const [cardStepKey, setCardStepKey] = useState(0)
  const [exitingCard, setExitingCard] = useState<Card | null>(null)
  const [cardExiting, setCardExiting] = useState(false)
  const [viewExiting, setViewExiting] = useState(false)
  const [renderNow, setRenderNow] = useState(() => Date.now())
  const [tutorOpen, setTutorOpen] = useState(false)
  const [cardDoctorOpen, setCardDoctorOpen] = useState(false)
  const [tutorMessages, setTutorMessages] = useState<TutorMessage[]>([])
  const [hintLevel, setHintLevel] = useState(0)
  const [pendingTutorAction, setPendingTutorAction] = useState<{
    id: number
    action: TutorQuickActionChip
  } | null>(null)
  const [typeAnswerMode, setTypeAnswerMode] = useState<boolean>(loadTypeAnswerMode)
  const [localTypeMode, setLocalTypeMode] = useState(false)
  const [typedAnswer, setTypedAnswer] = useState('')
  const [submittedAnswer, setSubmittedAnswer] = useState<string | null>(null)
  const [judgingAnswer, setJudgingAnswer] = useState(false)
  const [judgeResult, setJudgeResult] = useState<SemanticGradeResult | null>(null)
  const judgeAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    try {
      window.localStorage.setItem(
        TYPE_ANSWER_STORAGE_KEY,
        typeAnswerMode ? 'true' : 'false',
      )
    } catch {
      // Ignore storage errors
    }
  }, [typeAnswerMode])

  useEffect(() => {
    const refresh = () => setRenderNow(Date.now())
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
    const id = window.setTimeout(() => setRenderNow(Date.now()), 0)
    return () => window.clearTimeout(id)
  }, [cardStepKey])
  const shownAtRef = useRef<number>(0)
  const answerSectionRef = useRef<HTMLDivElement>(null)
  const cardTransitionRef = useRef(false)
  const viewExitingRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      judgeAbortRef.current?.abort()
      judgeAbortRef.current = null
    }
  }, [])

  const getExitMs = useCallback(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return 0
    }
    return 110
  }, [])

  const waitExitDelay = useCallback(
    () =>
      new Promise<void>((resolve) => {
        const ms = getExitMs()
        if (ms <= 0) {
          resolve()
          return
        }
        window.setTimeout(resolve, ms)
      }),
    [getExitMs],
  )

  const handleRequestExit = useCallback(() => {
    if (viewExitingRef.current) return
    viewExitingRef.current = true
    setViewExiting(true)
    const ms = getExitMs()
    if (ms <= 0) {
      onExit()
      return
    }
    window.setTimeout(() => {
      if (mountedRef.current) onExit()
    }, ms)
  }, [getExitMs, onExit])

  const showToast = useCallback((message: string, canUndo = false) => {
    setFeedbackToast({ id: Date.now(), message, canUndo })
    setLiveAnnouncement(message)
  }, [])

  useEffect(() => {
    if (!feedbackToast) return
    const timer = window.setTimeout(() => {
      setFeedbackToast(null)
    }, 3500)
    return () => window.clearTimeout(timer)
  }, [feedbackToast])

  const requeueIdSet = useMemo(
    () => new Set(sessionRequeue.map((r) => r.cardId)),
    [sessionRequeue],
  )

  const disabledRemIds = useMemo(
    () => getDisabledDeckRemIds(allRems),
    [allRems],
  )

  const inScopeActiveCards = useMemo(() => {
    if (focusedExamPlan) {
      return getExamPlanCards(
        allRems,
        allCards,
        focusedExamPlan.scopeRemIds,
      )
    }

    let allowedRemIds: Set<string> | null = null
    if (scopeRemId) {
      allowedRemIds = new Set(collectSubtreeIds(allRems, scopeRemId))
    }
    if (scopeTag) {
      const tagAllowedIds = getRemIdsForTag(allRems, scopeTag)
      if (allowedRemIds) {
        for (const id of allowedRemIds) {
          if (!tagAllowedIds.has(id)) allowedRemIds.delete(id)
        }
      } else {
        allowedRemIds = tagAllowedIds
      }
    }

    return allCards.filter(
      (c) =>
        c.deletedAt === null &&
        !c.suspended &&
        !disabledRemIds.has(c.remId) &&
        (!allowedRemIds || allowedRemIds.has(c.remId)),
    )
  }, [focusedExamPlan, allRems, allCards, scopeRemId, scopeTag, disabledRemIds])

  const buriedInScopeIds = useMemo(() => {
    if (buriedIds.size === 0) return []
    return inScopeActiveCards
      .filter((c) => buriedIds.has(c.id))
      .map((c) => c.id)
  }, [buriedIds, inScopeActiveCards])

  const queue = useMemo(() => {
    const base = buildStudyQueue({
      allRems,
      allCards,
      scopeRemId,
      scopeTag,
      activeExamPlans,
      focusedExamPlan,
      cramMode,
      burySiblings: settings.scheduler.burySiblings,
      dailyNewLimit: settings.scheduler.dailyNewLimit,
      dailyReviewLimit: settings.scheduler.dailyReviewLimit,
      reviewOrder: sessionOrder,
      newReviewMix: settings.scheduler.newReviewMix,
      dayStartHour: settings.scheduler.dayStartHour,
      todayReviewLogs: reviewLogs,
      extraNewLimit,
      buriedCardIds: buriedIds,
      excludeCardIds: requeueIdSet,
      shuffleSeed: sessionSeed,
      now: renderNow,
    })
    return cramMode ? base.filter((c) => !cramDoneIds.has(c.id)) : base
  }, [
    allRems,
    allCards,
    reviewLogs,
    scopeRemId,
    scopeTag,
    activeExamPlans,
    focusedExamPlan,
    cramMode,
    settings.scheduler.burySiblings,
    settings.scheduler.dailyNewLimit,
    settings.scheduler.dailyReviewLimit,
    sessionOrder,
    sessionSeed,
    settings.scheduler.newReviewMix,
    settings.scheduler.dayStartHour,
    extraNewLimit,
    buriedIds,
    requeueIdSet,
    cramDoneIds,
    renderNow,
  ])

  const cardById = useMemo(
    () => new Map(allCards.map((c) => [c.id, c])),
    [allCards],
  )

  const sameDayEndMs =
    getLogicalDayStartMs(renderNow, settings.scheduler.dayStartHour) + 86_400_000

  const waitingLearningEntries = useMemo(() => {
    if (cramMode) return []
    return collectWaitingLearningEntries({
      sessionRequeue,
      scopeCards: inScopeActiveCards,
      buriedIds,
      disabledRemIds,
      cardById,
      now: renderNow,
      sameDayEndMs,
    })
  }, [
    cramMode,
    sessionRequeue,
    inScopeActiveCards,
    buriedIds,
    disabledRemIds,
    cardById,
    renderNow,
    sameDayEndMs,
  ])

  useEffect(() => {
    let earliestFutureDueAt: number | null = null
    for (const entry of sessionRequeue) {
      if (
        entry.dueAt > renderNow &&
        (earliestFutureDueAt === null || entry.dueAt < earliestFutureDueAt)
      ) {
        earliestFutureDueAt = entry.dueAt
      }
    }
    for (const entry of waitingLearningEntries) {
      if (
        entry.dueAt > renderNow &&
        (earliestFutureDueAt === null || entry.dueAt < earliestFutureDueAt)
      ) {
        earliestFutureDueAt = entry.dueAt
      }
    }
    if (earliestFutureDueAt === null) return
    const delayMs = Math.max(0, earliestFutureDueAt - Date.now()) + 50
    const id = window.setTimeout(() => setRenderNow(Date.now()), delayMs)
    return () => window.clearTimeout(id)
  }, [sessionRequeue, waitingLearningEntries, renderNow])

  const currentCard = useMemo(() => {
    if (exitingCard) {
      return exitingCard
    }

    if (pinnedCard) {
      return cardById.get(pinnedCard.id) ?? pinnedCard
    }

    if (lockedCardId) {
      const stillInSession =
        queue.some((c) => c.id === lockedCardId) ||
        sessionRequeue.some((r) => {
          if (r.cardId !== lockedCardId) return false
          const c = cardById.get(r.cardId)
          return c !== undefined && Math.max(r.dueAt, c.dueAt) <= renderNow
        }) ||
        studyWaitingIds.has(lockedCardId)
      if (stillInSession) {
        const locked = cardById.get(lockedCardId)
        if (
          locked &&
          locked.deletedAt === null &&
          !locked.suspended &&
          !disabledRemIds.has(locked.remId)
        ) {
          return locked
        }
      }
    }

    const dueRequeueCard = findNextDueRequeueCard({
      entries: sessionRequeue,
      cardById,
      disabledRemIds,
      now: renderNow,
    })
    if (dueRequeueCard) return dueRequeueCard

    if (queue[0]) return queue[0]

    if (studyWaitingIds.size > 0) {
      return findNextUnlockedWaitingCard({
        entries: waitingLearningEntries,
        unlockedIds: studyWaitingIds,
        cardById,
        disabledRemIds,
      })
    }

    return null
  }, [
    exitingCard,
    pinnedCard,
    lockedCardId,
    cardById,
    sessionRequeue,
    studyWaitingIds,
    waitingLearningEntries,
    renderNow,
    queue,
    disabledRemIds,
  ])

  const nextLockedCardId =
    exitingCard || pinnedCard ? lockedCardId : (currentCard?.id ?? null)
  if (nextLockedCardId !== lockedCardId) {
    setLockedCardId(nextLockedCardId)
  }

  const currentRem = useMemo(
    () => (currentCard ? allRems.find((r) => r.id === currentCard.remId) ?? null : null),
    [allRems, currentCard],
  )

  const breadcrumbs = useMemo(
    () => (currentCard ? buildBreadcrumbs(allRems, currentCard.remId) : []),
    [allRems, currentCard],
  )

  const currentNoteColor = useMemo(
    () => resolveNoteColorFromTrail(breadcrumbs),
    [breadcrumbs],
  )

  const scopeRem = useMemo(
    () => (scopeRemId ? allRems.find((r) => r.id === scopeRemId) ?? null : null),
    [allRems, scopeRemId],
  )

  const scopeNoteColor = useMemo(
    () => resolveNoteColor(allRems, scopeRemId),
    [allRems, scopeRemId],
  )

  const activeNoteColor = currentNoteColor ?? scopeNoteColor
  const activeColorCfg = getRemColorConfig(activeNoteColor)
  const cardColorCfg = getRemColorConfig(currentNoteColor)

  const activeExamForCard = useMemo(() => {
    if (focusedExamPlan && focusedExamPlan.examDate > renderNow) {
      return focusedExamPlan
    }
    if (!currentCard) return null
    return findSoonestExamForRem(
      currentCard.remId,
      allRems,
      activeExamPlans,
      renderNow,
    )
  }, [focusedExamPlan, currentCard, allRems, activeExamPlans, renderNow])

  const currentRemRefs = useLiveQuery<RemReference[]>(
    () =>
      aiConfigured && currentCard
        ? db.remRefs.where('sourceRemId').equals(currentCard.remId).toArray()
        : Promise.resolve([]),
    [aiConfigured, currentCard?.remId],
    [],
  )

  const tutorContext = useMemo(() => {
    if (!aiConfigured || !currentCard) return null
    return buildCardContext({
      card: currentCard,
      allRems,
      remRefs: currentRemRefs,
      examPlans: activeExamPlans,
      now: renderNow,
      hideAnswerInPreview: !revealed,
      leechThreshold: settings.scheduler.leechThreshold,
    })
  }, [
    aiConfigured,
    currentCard,
    allRems,
    currentRemRefs,
    activeExamPlans,
    renderNow,
    revealed,
    settings.scheduler.leechThreshold,
  ])

  const tutorSystemPrompt = useMemo(() => {
    if (!tutorContext) return ''
    return revealed
      ? buildPostRevealTutorSystemPrompt({
          config: aiConfig,
          appLanguage: settings.language,
          context: tutorContext,
        })
      : buildPreRevealTutorSystemPrompt({
          config: aiConfig,
          appLanguage: settings.language,
          context: tutorContext,
        })
  }, [tutorContext, revealed, aiConfig, settings.language])

  const tutorQuickActions = useMemo(
    () =>
      revealed
        ? getPostRevealQuickActions()
        : getPreRevealQuickActions(hintLevel),
    [revealed, hintLevel],
  )

  const ratingOptions = useMemo(
    () =>
      currentCard
        ? previewCardRatings(
            currentCard,
            renderNow,
            activeExamForCard,
            settings.scheduler,
          )
        : [],
    [currentCard, renderNow, activeExamForCard, settings.scheduler],
  )

  useEffect(() => {
    if (currentCard) {
      shownAtRef.current = Date.now()
    }
  }, [currentCard])

  const orderedTotalSteps = useMemo(() => {
    if (
      !currentCard ||
      currentCard.cardType !== 'ordered_list' ||
      currentCard.direction !== 'forward'
    ) {
      return 0
    }
    return countTopLevelSteps(currentCard.items, currentCard.answer)
  }, [currentCard])

  const multilineTotalGroups = useMemo(() => {
    if (
      !currentCard ||
      currentCard.cardType !== 'multiline' ||
      currentCard.direction !== 'forward'
    ) {
      return 0
    }
    return countTopLevelSteps(currentCard.items, currentCard.answer)
  }, [currentCard])

  const structuredItemCount = useMemo(() => {
    if (!currentCard || !isChildCardType(currentCard.cardType)) return 0
    const text =
      currentCard.direction === 'reverse'
        ? currentCard.prompt
        : currentCard.answer
    return parseStructuredItems(currentCard.items, text).length
  }, [currentCard])

  const supportsStepReveal =
    currentCard?.cardType === 'ordered_list' &&
    currentCard.direction === 'forward' &&
    orderedTotalSteps > 1

  const supportsMultilineStepReveal =
    currentCard?.cardType === 'multiline' &&
    currentCard.direction === 'forward' &&
    multilineTotalGroups >= 3

  const advance = useCallback(() => {
    judgeAbortRef.current?.abort()
    judgeAbortRef.current = null
    setPinnedCard(null)
    setLockedCardId(null)
    setRenderNow(Date.now())
    setRevealed(false)
    setOrderedRevealCount(0)
    setMultilineRevealCount(0)
    setPeekAllMasks(false)
    setEditing(false)
    setChildDrafts([])
    setTutorOpen(false)
    setCardDoctorOpen(false)
    setTutorMessages([])
    setHintLevel(0)
    setPendingTutorAction(null)
    setTypedAnswer('')
    setSubmittedAnswer(null)
    setJudgingAnswer(false)
    setJudgeResult(null)
    setCardStepKey((k) => k + 1)
  }, [])

  const revealAnswer = useCallback(() => {
    judgeAbortRef.current?.abort()
    judgeAbortRef.current = null
    setJudgingAnswer(false)
    if (orderedTotalSteps > 0) {
      setOrderedRevealCount(orderedTotalSteps)
    }
    if (multilineTotalGroups > 0) {
      setMultilineRevealCount(multilineTotalGroups)
    }
    setRevealed(true)
    setLiveAnnouncement('Answer revealed')
  }, [orderedTotalSteps, multilineTotalGroups])

  const handleToggleSessionOrder = useCallback(() => {
    const nextOrder: ReviewOrder =
      sessionOrder === 'random' ? 'document_order' : 'random'
    judgeAbortRef.current?.abort()
    judgeAbortRef.current = null
    setSessionOrder(nextOrder)
    if (nextOrder === 'random') {
      let nextSeed = newId()
      if (queue.length > 1) {
        const currentSig = queue.map((c) => c.id).join(',')
        let fallbackSeed: string | null = null
        for (let attempt = 0; attempt < 8; attempt++) {
          const candidate = attempt === 0 ? nextSeed : newId()
          const base = buildStudyQueue({
            allRems,
            allCards,
            scopeRemId,
            scopeTag,
            activeExamPlans,
            focusedExamPlan,
            cramMode,
            burySiblings: settings.scheduler.burySiblings,
            dailyNewLimit: settings.scheduler.dailyNewLimit,
            dailyReviewLimit: settings.scheduler.dailyReviewLimit,
            reviewOrder: 'random',
            newReviewMix: settings.scheduler.newReviewMix,
            dayStartHour: settings.scheduler.dayStartHour,
            todayReviewLogs: reviewLogs,
            extraNewLimit,
            buriedCardIds: buriedIds,
            excludeCardIds: requeueIdSet,
            shuffleSeed: candidate,
            now: Date.now(),
          })
          const nextQueue = cramMode
            ? base.filter((c) => !cramDoneIds.has(c.id))
            : base
          if (nextQueue[0]?.id !== currentCard?.id) {
            nextSeed = candidate
            break
          }
          if (!fallbackSeed && nextQueue.map((c) => c.id).join(',') !== currentSig) {
            fallbackSeed = candidate
          }
          if (attempt === 7 && fallbackSeed) {
            nextSeed = fallbackSeed
          }
        }
      }
      setSessionSeed(nextSeed)
    }
    setPinnedCard(null)
    setLockedCardId(null)
    setRenderNow(Date.now())
    setRevealed(false)
    setOrderedRevealCount(0)
    setMultilineRevealCount(0)
    setPeekAllMasks(false)
    setEditing(false)
    setTypedAnswer('')
    setSubmittedAnswer(null)
    setJudgingAnswer(false)
    setJudgeResult(null)
    setCardStepKey((k) => k + 1)
    showToast(
      nextOrder === 'document_order'
        ? 'Queue order: In order'
        : 'Queue order: Random',
    )
  }, [
    sessionOrder,
    queue,
    currentCard?.id,
    allRems,
    allCards,
    scopeRemId,
    scopeTag,
    activeExamPlans,
    focusedExamPlan,
    cramMode,
    settings.scheduler.burySiblings,
    settings.scheduler.dailyNewLimit,
    settings.scheduler.dailyReviewLimit,
    settings.scheduler.newReviewMix,
    settings.scheduler.dayStartHour,
    reviewLogs,
    extraNewLimit,
    buriedIds,
    requeueIdSet,
    cramDoneIds,
    showToast,
  ])

  const handleCheckLocalTypedAnswer = useCallback(() => {
    if (!currentCard) return
    const trimmed = typedAnswer.trim()
    if (!trimmed) return
    setSubmittedAnswer(trimmed)
    setJudgeResult(null)
    revealAnswer()
  }, [currentCard, typedAnswer, revealAnswer])

  const handleCheckTypedAnswer = useCallback(async () => {
    if (!currentCard || !aiConfigured || judgingAnswer) return
    const trimmed = typedAnswer.trim()
    if (!trimmed) return

    judgeAbortRef.current?.abort()
    const controller = new AbortController()
    judgeAbortRef.current = controller
    setJudgingAnswer(true)

    try {
      const result = await gradeTypeInAnswerWithAi(
        {
          prompt: currentCard.prompt,
          expectedAnswer: currentCard.answer,
          userAnswer: trimmed,
          card: currentCard,
          allRems,
          config: aiConfig,
          appLanguage: settings.language,
        },
        controller.signal,
      )
      if (!mountedRef.current) return
      setSubmittedAnswer(trimmed)
      setJudgeResult(result)
      revealAnswer()
      setLiveAnnouncement(`AI verdict: ${result.verdict}`)
    } catch (err) {
      if (!isAbortError(err) && mountedRef.current) {
        const localCorrect = isTypeInAnswerCorrect(trimmed, currentCard.answer)
        setSubmittedAnswer(trimmed)
        setJudgeResult({
          verdict: localCorrect ? 'correct' : 'incorrect',
          explanation: 'Graded locally using text matching.',
          usedFallback: true,
          fallbackReason: 'error',
        })
        revealAnswer()
      }
    } finally {
      if (judgeAbortRef.current === controller) {
        judgeAbortRef.current = null
      }
      if (mountedRef.current) {
        setJudgingAnswer(false)
      }
    }
  }, [
    currentCard,
    aiConfigured,
    judgingAnswer,
    typedAnswer,
    allRems,
    aiConfig,
    settings.language,
    revealAnswer,
  ])

  const revealNextOrderedStep = useCallback(() => {
    if (!supportsStepReveal) {
      revealAnswer()
      return
    }
    const nextCount = orderedRevealCount + 1
    if (nextCount >= orderedTotalSteps) {
      setOrderedRevealCount(orderedTotalSteps)
      setRevealed(true)
      setLiveAnnouncement('All steps revealed')
    } else {
      setOrderedRevealCount(nextCount)
      setLiveAnnouncement(`Step ${nextCount} of ${orderedTotalSteps} revealed`)
    }
  }, [supportsStepReveal, orderedRevealCount, orderedTotalSteps, revealAnswer])

  const revealNextMultilineGroup = useCallback(() => {
    if (!supportsMultilineStepReveal) {
      revealAnswer()
      return
    }
    const nextCount = multilineRevealCount + 1
    if (nextCount >= multilineTotalGroups) {
      setMultilineRevealCount(multilineTotalGroups)
      setRevealed(true)
      setLiveAnnouncement('All points revealed')
    } else {
      setMultilineRevealCount(nextCount)
      setLiveAnnouncement(
        `Point ${nextCount} of ${multilineTotalGroups} revealed`,
      )
    }
  }, [
    supportsMultilineStepReveal,
    multilineRevealCount,
    multilineTotalGroups,
    revealAnswer,
  ])

  useEffect(() => {
    if (revealed && answerSectionRef.current) {
      answerSectionRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      })
    }
  }, [revealed])

  const handleRate = useCallback(
    async (rating: RatingValue) => {
      if (!currentCard || cardTransitionRef.current || viewExitingRef.current) {
        return
      }
      const ratedCard = currentCard
      cardTransitionRef.current = true
      setExitingCard(ratedCard)
      setCardExiting(true)
      const elapsedMs = Math.max(0, Date.now() - shownAtRef.current)
      const now = Date.now()

      try {
        const [{ updatedCard, reviewLogId, becameLeech }] = await Promise.all([
          recordCardReview(
            ratedCard,
            rating,
            elapsedMs,
            activeExamForCard,
            settings.scheduler,
            settings.scheduler.leechThreshold,
            settings.scheduler.leechAction,
            {
              trackingEnabled: settings.stats.trackingEnabled,
              trackResponseTime: settings.stats.trackResponseTime,
            },
          ),
          waitExitDelay(),
        ])

        if (!mountedRef.current) return

        setHistory((prev) => [
          ...prev,
          {
            card: ratedCard,
            action: 'rated',
            rating,
            reviewLogId,
            prevRequeue: sessionRequeue,
            prevStudyWaitingIds: Array.from(studyWaitingIds),
          },
        ])

        setStudyWaitingIds((prev) => {
          if (!prev.has(ratedCard.id)) return prev
          const next = new Set(prev)
          next.delete(ratedCard.id)
          return next
        })

        const rateDayEndMs =
          getLogicalDayStartMs(now, settings.scheduler.dayStartHour) + 86_400_000
        const staysInSession = shouldTrackInSession({
          updatedCard,
          cramMode,
          sameDayEndMs: rateDayEndMs,
        })

        setSessionRequeue((prev) =>
          upsertSessionRequeue(
            prev,
            ratedCard.id,
            staysInSession ? updatedCard.dueAt : null,
          ),
        )

        if (cramMode) {
          setCramDoneIds((prev) => new Set(prev).add(ratedCard.id))
        }
        if (becameLeech) {
          showToast(
            settings.scheduler.leechAction === 'suspend'
              ? 'Leech detected — card suspended'
              : 'Leech detected — consider editing this card',
            true,
          )
        }
        const ratedOpt = ratingOptions.find((o) => o.rating === rating)
        setLiveAnnouncement(
          ratedOpt
            ? `Rated ${t(settings.language, RATING_STYLES[rating].labelKey)}, next in ${ratedOpt.intervalLabel}`
            : 'Card rated',
        )
        advance()
      } catch (err) {
        console.error('Failed to record card review:', err)
        if (mountedRef.current) {
          showToast('Could not save review — please try again')
        }
      } finally {
        if (mountedRef.current) {
          setExitingCard(null)
          setCardExiting(false)
        }
        cardTransitionRef.current = false
      }
    },
    [
      currentCard,
      activeExamForCard,
      settings.scheduler,
      settings.stats.trackingEnabled,
      settings.stats.trackResponseTime,
      settings.language,
      sessionRequeue,
      studyWaitingIds,
      cramMode,
      ratingOptions,
      advance,
      showToast,
      waitExitDelay,
    ],
  )

  const handleBury = useCallback(async () => {
    if (!currentCard || cardTransitionRef.current || viewExitingRef.current) {
      return
    }
    const buriedCard = currentCard
    cardTransitionRef.current = true
    setExitingCard(buriedCard)
    setCardExiting(true)
    try {
      await waitExitDelay()
      if (!mountedRef.current) return

      buryCard(buriedCard.id)
      setSessionRequeue((prev) =>
        prev.filter((item) => item.cardId !== buriedCard.id),
      )
      setStudyWaitingIds((prev) => {
        if (!prev.has(buriedCard.id)) return prev
        const next = new Set(prev)
        next.delete(buriedCard.id)
        return next
      })
      setHistory((prev) => [
        ...prev,
        {
          card: buriedCard,
          action: 'buried',
          prevRequeue: sessionRequeue,
          prevStudyWaitingIds: Array.from(studyWaitingIds),
        },
      ])
      advance()
      showToast('Card hidden until tomorrow', true)
    } finally {
      if (mountedRef.current) {
        setExitingCard(null)
        setCardExiting(false)
      }
      cardTransitionRef.current = false
    }
  }, [currentCard, sessionRequeue, studyWaitingIds, advance, showToast, waitExitDelay, buryCard])

  const handleGoBack = useCallback(async () => {
    if (
      history.length === 0 ||
      cardTransitionRef.current ||
      viewExitingRef.current
    ) {
      return
    }
    cardTransitionRef.current = true
    if (currentCard) {
      setExitingCard(currentCard)
    }
    setCardExiting(true)

    const last = history[history.length - 1]
    const undoPromise =
      last.action === 'rated'
        ? undoCardReview(
            last.card,
            last.reviewLogId && last.reviewLogId.length > 0
              ? last.reviewLogId
              : undefined,
          )
        : Promise.resolve()

    try {
      await Promise.all([undoPromise, waitExitDelay()])
      if (!mountedRef.current) return

      setHistory((prev) => prev.slice(0, -1))
      setSessionRequeue(last.prevRequeue)
      setStudyWaitingIds(new Set(last.prevStudyWaitingIds))

      if (last.action === 'rated') {
        if (cramMode) {
          setCramDoneIds((prev) => {
            const next = new Set(prev)
            next.delete(last.card.id)
            return next
          })
        }
      } else if (last.action === 'buried') {
        unburyCard(last.card.id)
      }

      judgeAbortRef.current?.abort()
      judgeAbortRef.current = null
      setPinnedCard(last.card)
      setLockedCardId(null)
      setRenderNow(Date.now())
      setRevealed(false)
      setOrderedRevealCount(0)
      setMultilineRevealCount(0)
      setPeekAllMasks(false)
      setEditing(false)
      setChildDrafts([])
      setTutorOpen(false)
      setCardDoctorOpen(false)
      setTutorMessages([])
      setHintLevel(0)
      setPendingTutorAction(null)
      setTypedAnswer('')
      setSubmittedAnswer(null)
      setJudgingAnswer(false)
      setJudgeResult(null)
      setCardStepKey((k) => k + 1)
      showToast(
        last.action === 'buried' ? 'Restored hidden card' : 'Undid last rating',
      )
    } catch (err) {
      console.error('Failed to undo review:', err)
      if (mountedRef.current) {
        showToast('Could not undo last action')
      }
    } finally {
      if (mountedRef.current) {
        setExitingCard(null)
        setCardExiting(false)
      }
      cardTransitionRef.current = false
    }
  }, [history, currentCard, cramMode, showToast, waitExitDelay, unburyCard])

  const handleUnhideScopeCards = useCallback(() => {
    if (buriedInScopeIds.length === 0) return
    const count = buriedInScopeIds.length
    unburyCards(buriedInScopeIds)
    if (!currentCard) {
      setPinnedCard(null)
      setLockedCardId(null)
      setCardStepKey((k) => k + 1)
    }
    showToast(`Restored ${count} hidden ${count === 1 ? 'card' : 'cards'}`)
  }, [buriedInScopeIds, currentCard, unburyCards, showToast])

  const handleStudyWaiting = useCallback(() => {
    if (waitingLearningEntries.length === 0) return
    setStudyWaitingIds(new Set(waitingLearningEntries.map((e) => e.cardId)))
    setPinnedCard(null)
    setLockedCardId(null)
    setRenderNow(Date.now())
    setRevealed(false)
    setOrderedRevealCount(0)
    setMultilineRevealCount(0)
    setPeekAllMasks(false)
    setEditing(false)
    setTypedAnswer('')
    setSubmittedAnswer(null)
    setJudgingAnswer(false)
    setJudgeResult(null)
    setCardStepKey((k) => k + 1)
  }, [waitingLearningEntries])

  const handleOpenHint = useCallback(() => {
    if (!aiConfigured || !currentCard) return
    setTutorOpen(true)
    if (hintLevel === 0) {
      setPendingTutorAction({
        id: Date.now(),
        action: buildHintAction(1),
      })
    }
  }, [aiConfigured, currentCard, hintLevel])

  const handleTutorActionTriggered = useCallback(
    (action: TutorQuickActionChip) => {
      if (action.kind === 'hint') {
        setHintLevel((prev) => Math.min(3, prev + 1))
      }
    },
    [],
  )

  const handleAppendTutorBullet = useCallback(
    async (content: string) => {
      if (!currentRem || !currentCard) return
      if (isChildCardType(currentCard.cardType)) {
        const siblings = getActiveChildren(allRems, currentRem.parentId)
        const idx = siblings.findIndex((r) => r.id === currentRem.id)
        const nextSibling = idx !== -1 ? siblings[idx + 1] : undefined
        await createRem({
          parentId: currentRem.parentId,
          type: 'bullet',
          content,
          afterOrderKey: currentRem.orderKey,
          beforeOrderKey: nextSibling?.orderKey ?? null,
        })
        showToast('Saved note below card')
        return
      }
      await createRem({
        parentId: currentRem.id,
        type: 'bullet',
        content,
      })
      showToast('Saved mnemonic as child bullet')
    },
    [currentRem, currentCard, allRems, showToast],
  )

  const handleUpdateTutorCardText = useCallback(
    async (nextContent: string) => {
      if (!currentRem) return
      await updateRemContent(currentRem.id, nextContent)
      showToast('Card text updated')
    },
    [currentRem, showToast],
  )

  const validateTutorCardText = useCallback(
    (text: string): string | null => {
      const trimmed = text.trim()
      if (!trimmed) return 'Card text cannot be empty.'
      if (!currentCard) return null
      if (isChildCardType(currentCard.cardType)) {
        const delim = extractCardDelimiter(trimmed)
        return delim?.isMultiline
          ? null
          : 'Keep a child-card delimiter (:::, >>>, <<<, <>>, ::*, ::1).'
      }
      if (currentCard.cardType === 'cloze') {
        return parseClozeCards(trimmed).length > 0
          ? null
          : 'Keep {{c1::...}} around the answer so this stays a cloze card.'
      }
      const delim = extractCardDelimiter(trimmed)
      if (delim && !delim.isMultiline) return null
      if (parseClozeCards(trimmed).length > 0) return null
      return 'Keep a card delimiter (::, >>, <<, <>) or {{c1::...}} syntax.'
    },
    [currentCard],
  )

  const openInPlaceEditor = useCallback(() => {
    setEditDraft(currentRem?.content ?? '')
    if (
      currentCard?.cardType === 'table' &&
      currentCard.tableMeta &&
      currentRem?.table
    ) {
      const row = currentRem.table.rows.find(
        (r) => r.id === currentCard.tableMeta!.rowId,
      )
      setTableCellDraft(
        currentCard.direction === 'reverse'
          ? (row?.label ?? currentCard.answer)
          : (row?.cells[currentCard.tableMeta.columnId]?.value ?? currentCard.answer),
      )
      setChildDrafts([])
    } else if (currentCard && isChildCardType(currentCard.cardType)) {
      const items = collectEditableChildBullets(allRems, currentCard.remId)
      setChildDrafts(items.map((item) => ({ ...item, originalText: item.text })))
    } else {
      setChildDrafts([])
    }
    setEditing(true)
  }, [currentRem, currentCard, allRems])

  const handleSaveEdit = useCallback(async () => {
    if (!currentRem) return
    if (
      currentCard?.cardType === 'table' &&
      currentCard.tableMeta &&
      currentRem.table
    ) {
      const targetColId =
        currentCard.direction === 'reverse'
          ? TABLE_ROW_LABEL_COL_ID
          : currentCard.tableMeta.columnId
      await updateTableCellValue(
        currentRem.id,
        currentCard.tableMeta.rowId,
        targetColId,
        tableCellDraft,
      )
      setEditing(false)
      showToast('Table cell saved')
      return
    }
    if (editDraft !== currentRem.content) {
      await updateRemContent(currentRem.id, editDraft)
    }
    for (const draft of childDrafts) {
      if (draft.text !== draft.originalText) {
        await updateRemContent(draft.remId, draft.text)
      }
    }
    setEditing(false)
    setChildDrafts([])
    showToast('Bullet saved')
  }, [currentRem, currentCard, tableCellDraft, editDraft, childDrafts, showToast])

  const editHasCardSyntax = useMemo(() => {
    if (!currentCard) return true
    if (
      currentCard.cardType === 'image_occlusion' ||
      currentCard.cardType === 'table'
    ) {
      return true
    }
    const trimmed = editDraft.trim()
    if (!trimmed) return false
    if (currentCard.cardType === 'cloze') {
      return parseClozeCards(trimmed).length > 0
    }
    const delim = extractCardDelimiter(trimmed)
    if (!delim) return false
    if (isChildCardType(currentCard.cardType)) return delim.isMultiline
    return !delim.isMultiline
  }, [currentCard, editDraft])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (tutorOpen || cardDoctorOpen) return

      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return
      }

      if (editing) {
        if (e.key === 'Escape') {
          e.preventDefault()
          setEditing(false)
        }
        return
      }

      if (e.key === 'Escape') {
        e.preventDefault()
        handleRequestExit()
        return
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        void handleGoBack()
        return
      }

      if (!currentCard) return

      if (e.key.toLowerCase() === 'b') {
        e.preventDefault()
        void handleBury()
        return
      }

      if (e.key.toLowerCase() === 'e') {
        e.preventDefault()
        openInPlaceEditor()
        return
      }

      if (aiConfigured && !revealed && e.key.toLowerCase() === 'h') {
        e.preventDefault()
        handleOpenHint()
        return
      }

      if (aiConfigured && e.key.toLowerCase() === 'j') {
        e.preventDefault()
        setTypeAnswerMode((prev) => !prev)
        return
      }

      if (aiConfigured && revealed && e.key.toLowerCase() === 't') {
        e.preventDefault()
        setTutorOpen(true)
        return
      }

      if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault()
        if (supportsStepReveal && !e.shiftKey) {
          revealNextOrderedStep()
        } else {
          revealAnswer()
        }
        return
      }

      if (revealed && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault()
        void handleRate(Number(e.key) as RatingValue)
        return
      }

      if (
        revealed &&
        judgeResult &&
        e.key === 'Enter' &&
        !(
          typeof target?.closest === 'function' &&
          target.closest('button, a, select')
        )
      ) {
        e.preventDefault()
        void handleRate(suggestedRatingForSemanticVerdict(judgeResult.verdict))
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    tutorOpen,
    cardDoctorOpen,
    editing,
    currentCard,
    revealed,
    judgeResult,
    aiConfigured,
    supportsStepReveal,
    handleRequestExit,
    handleGoBack,
    handleBury,
    handleRate,
    handleOpenHint,
    openInPlaceEditor,
    revealAnswer,
    revealNextOrderedStep,
  ])

  const scopeTitle = useMemo(() => {
    if (focusedExamPlan) return `Exam Prep: ${focusedExamPlan.title}`
    if (scopeTag) return `#${scopeTag.replace(/^#/, '')}`
    if (!scopeRemId) return 'All Due Cards'
    const rem = allRems.find((r) => r.id === scopeRemId)
    return (rem ? stripBlockPrefix(rem.content) : '') || 'Selected Scope'
  }, [focusedExamPlan, scopeTag, allRems, scopeRemId])

  const dueRequeueCount = useMemo(
    () =>
      countDueRequeueCards({
        entries: sessionRequeue,
        cardById,
        disabledRemIds,
        now: renderNow,
      }),
    [sessionRequeue, cardById, disabledRemIds, renderNow],
  )
  const unlockedWaitingCount = useMemo(
    () =>
      waitingLearningEntries.filter((e) => studyWaitingIds.has(e.cardId))
        .length,
    [waitingLearningEntries, studyWaitingIds],
  )
  const remainingTotal = queue.length + dueRequeueCount + unlockedWaitingCount
  const reviewedCount = history.filter((h) => h.action === 'rated').length
  const forgotCount = history.filter(
    (h) => h.action === 'rated' && h.rating === 1,
  ).length
  const totalSessionCount = reviewedCount + remainingTotal
  const progressPct =
    totalSessionCount > 0
      ? Math.min(100, Math.round((reviewedCount / totalSessionCount) * 100))
      : 100
  const isScopedSession = Boolean(scopeRemId || scopeTag || focusedExamPlan || cramMode)

  return (
    <div
      className={cn(
        'flex-1 flex flex-col min-h-0 bg-background',
        viewExiting ? 'study-view-exit' : 'study-view-enter',
      )}
    >
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Focused Study Top Bar */}
      <div className="border-b bg-background shrink-0 pt-[env(safe-area-inset-top)]">
        <div className="px-2 sm:px-4 min-h-12 flex items-center justify-between gap-1.5 sm:gap-2">
          <div className="flex items-center gap-1 sm:gap-2 min-w-0">
            <Button
              variant="ghost"
              size="sm"
              disabled={history.length === 0}
              onClick={() => void handleGoBack()}
              aria-label="Undo last review (Left Arrow)"
              title="Undo last review (Left Arrow)"
              className="h-9 sm:h-8 px-2 sm:px-2.5 gap-1.5 shrink-0"
            >
              <Undo2 className="size-4" />
              <span className="hidden sm:inline">
                {t(settings.language, 'review.undo')}
              </span>
            </Button>
            {scopeRem &&
              (scopeRem.type === 'document' || scopeRem.type === 'folder') && (
                <RemIcon rem={scopeRem} className="size-4 shrink-0" />
              )}
            <span className="text-sm font-medium truncate">{scopeTitle}</span>
            {cramMode && (
              <button
                type="button"
                onClick={() => {
                  setPinnedCard(null)
                  setLockedCardId(null)
                  setRenderNow(Date.now())
                  setCramMode(false)
                }}
                title="Exit cram mode and return to due cards"
                className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 shrink-0 cursor-pointer"
              >
                <span>Cram</span>
                <X className="size-3" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {pomodoro?.running && (
              <ReviewPomodoroPill
                phase={pomodoro.phase}
                formattedTime={pomodoro.formattedTime}
                subscribeClock={pomodoro.subscribeClock}
                getSecondsLeft={pomodoro.getSecondsLeft}
                toggleRun={pomodoro.toggleRun}
              />
            )}
            <button
              type="button"
              data-testid="review-order-toggle"
              onClick={handleToggleSessionOrder}
              title={
                sessionOrder === 'document_order'
                  ? 'Studying in document order — click to switch to random'
                  : sessionOrder === 'random'
                    ? 'Studying in random order — click to study in document order'
                    : sessionOrder === 'due_oldest'
                      ? 'Studying most overdue first — click to switch to random'
                      : 'Studying shortest interval first — click to switch to random'
              }
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-1.5 sm:px-2 py-1 sm:py-0.5 text-[11px] font-medium transition-colors cursor-pointer shrink-0',
                sessionOrder === 'document_order'
                  ? (activeColorCfg?.pillClass ??
                      'border-primary/40 bg-primary/10 text-foreground hover:bg-primary/15')
                  : 'border-transparent sm:border bg-transparent sm:bg-card/80 text-muted-foreground hover:text-foreground hover:bg-accent',
              )}
            >
              {sessionOrder === 'document_order' ? (
                <>
                  <ListOrdered className="size-3.5" />
                  <span className="sr-only sm:not-sr-only">In order</span>
                </>
              ) : sessionOrder === 'random' ? (
                <>
                  <Shuffle className="size-3.5" />
                  <span className="sr-only sm:not-sr-only">Random</span>
                </>
              ) : (
                <>
                  <Clock className="size-3.5" />
                  <span className="sr-only sm:not-sr-only">
                    {sessionOrder === 'due_oldest' ? 'Overdue' : 'Short int.'}
                  </span>
                </>
              )}
            </button>
            {buriedInScopeIds.length > 0 && (
              <button
                type="button"
                data-testid="review-hidden-count"
                onClick={handleUnhideScopeCards}
                title={`${buriedInScopeIds.length} ${buriedInScopeIds.length === 1 ? 'card' : 'cards'} hidden until tomorrow — click to unhide`}
                className="inline-flex items-center gap-1 rounded-full border border-transparent sm:border bg-transparent sm:bg-card/80 px-1.5 sm:px-2 py-1 sm:py-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-accent transition-colors cursor-pointer shrink-0 tabular-nums"
              >
                <EyeOff className="size-3" />
                <span>
                  {buriedInScopeIds.length}
                  <span className="sr-only sm:not-sr-only"> hidden</span>
                </span>
              </button>
            )}
            <span className="text-xs text-muted-foreground tabular-nums px-0.5">
              <span className="sm:hidden">{remainingTotal} left</span>
              <span className="hidden sm:inline">
                {remainingTotal} left · {reviewedCount} done
              </span>
            </span>
            <Button
              variant="ghost"
              size="icon"
              onClick={handleRequestExit}
              aria-label="Exit study (Esc)"
              title="Exit study (Esc)"
              className="size-8"
            >
              <X className="size-4" />
            </Button>
          </div>
        </div>

        <div
          className="h-0.5 w-full bg-muted overflow-hidden"
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Session progress"
        >
          <div
            data-testid="review-progress-fill"
            className={cn(
              'h-full transition-[width,background-color] duration-300 ease-out',
              activeColorCfg?.swatchClass ?? 'bg-primary',
            )}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Main Stage */}
      {!currentCard ? (
        <div className="flex-1 overflow-y-auto flex items-center justify-center p-4 sm:p-8 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <div className="max-w-md w-full space-y-3">
            {feedbackToast && (
              <div className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-xs shadow-xs study-reveal-enter">
                <span className="text-muted-foreground">
                  {feedbackToast.message}
                </span>
                {feedbackToast.canUndo && history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleGoBack()}
                    className="font-medium text-foreground underline underline-offset-2 cursor-pointer"
                  >
                    Undo
                  </button>
                )}
              </div>
            )}
            <div
              className={cn(
                'w-full rounded-xl border bg-card p-6 text-center space-y-4',
                cardStepKey > 0 && 'study-card-enter',
              )}
            >
              <CheckCircle2 className="size-10 mx-auto text-emerald-500" />
              <div className="space-y-1">
                <h2 className="text-lg font-semibold">
                  {t(
                    settings.language,
                    isScopedSession ? 'review.sessionComplete' : 'review.queueComplete',
                  )}
                </h2>
                <p className="text-sm text-muted-foreground tabular-nums">
                  Reviewed {reviewedCount} card{reviewedCount === 1 ? '' : 's'}
                  {reviewedCount > 0 &&
                    ` (${Math.round(((reviewedCount - forgotCount) / reviewedCount) * 100)}% recalled)`}
                  {buriedInScopeIds.length > 0 &&
                    ` · ${buriedInScopeIds.length} hidden until tomorrow`}
                  .
                </p>
                {!cramMode && waitingLearningEntries.length > 0 && (
                  <p
                    data-testid="review-waiting-notice"
                    className="text-xs text-muted-foreground tabular-nums"
                  >
                    {waitingLearningEntries.length === 1
                      ? `1 learning card ready in ${formatWaitingCountdown(waitingLearningEntries[0].dueAt - renderNow)}`
                      : `${waitingLearningEntries.length} learning cards · next ready in ${formatWaitingCountdown(waitingLearningEntries[0].dueAt - renderNow)}`}
                  </p>
                )}
              </div>
              <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-2">
                {!cramMode && waitingLearningEntries.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="review-study-waiting-btn"
                    className="gap-1.5 min-h-10 sm:min-h-8"
                    onClick={handleStudyWaiting}
                  >
                    <Clock className="size-3.5" />
                    <span>Study waiting ({waitingLearningEntries.length})</span>
                  </Button>
                )}
                {buriedInScopeIds.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="review-unhide-btn"
                    className="gap-1.5 min-h-10 sm:min-h-8"
                    onClick={handleUnhideScopeCards}
                  >
                    <Eye className="size-3.5" />
                    <span>Unhide ({buriedInScopeIds.length})</span>
                  </Button>
                )}
                {(focusedExamPlan || activeExamPlans.length > 0) && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5 min-h-10 sm:min-h-8"
                    onClick={() => setExtraNewLimit((prev) => prev + 10)}
                  >
                    <Plus className="size-3.5" />
                    <span>Study Ahead (+10 New)</span>
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5 min-h-10 sm:min-h-8"
                  title="Practice all cards in this scope (ratings still update FSRS)"
                  onClick={() => {
                    setCramDoneIds(new Set())
                    unburyCards(buriedInScopeIds)
                    setSessionRequeue([])
                    setStudyWaitingIds(new Set())
                    setSessionSeed(newId())
                    setLockedCardId(null)
                    setCramMode(true)
                  }}
                >
                  <Sparkles className="size-3.5" />
                  <span>Cram All Cards</span>
                </Button>
                <Button
                  size="sm"
                  className="min-h-10 sm:min-h-8"
                  onClick={handleRequestExit}
                >
                  {t(settings.language, 'review.backToNotes')}
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col sm:items-center sm:justify-center sm:overflow-y-auto sm:p-8">
          <div className="flex-1 min-h-0 flex flex-col sm:flex-initial w-full max-w-2xl sm:gap-5">
            {/* Scrollable Card Area on mobile (centered when short), centered with actions on desktop */}
            <div className="flex-1 overflow-y-auto flex flex-col px-3 py-4 sm:p-0 sm:overflow-visible">
              <div className="my-auto sm:my-0 w-full">
                {feedbackToast && (
                  <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-xs shadow-xs study-reveal-enter">
                    <span className="text-muted-foreground">
                      {feedbackToast.message}
                    </span>
                    {feedbackToast.canUndo && history.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleGoBack()}
                        className="font-medium text-foreground underline underline-offset-2 cursor-pointer"
                      >
                        Undo
                      </button>
                    )}
                  </div>
                )}

                <div
                  key={`${currentCard.id}-${cardStepKey}`}
                  className={cn(
                    'rounded-xl border bg-card p-3.5 sm:p-8 shadow-sm flex flex-col gap-3 sm:gap-4 min-w-0',
                    cardExiting
                      ? 'study-card-exit'
                      : cardStepKey > 0
                        ? 'study-card-enter'
                        : undefined,
                  )}
                >
                  {/* Card Header */}
                  <div className="flex items-center justify-between gap-2 text-muted-foreground shrink-0">
                    <div className="flex items-center gap-1 min-w-0 flex-1">
                    {(() => {
                      const headerCrumbs = breadcrumbs.slice(0, -1)
                      const crumbContent =
                        headerCrumbs.length > 0 ? (
                          headerCrumbs.map((b, idx) => (
                            <Fragment key={b.id}>
                              {idx > 0 && (
                                <span className="mx-1 opacity-55">/</span>
                              )}
                              {(b.type === 'folder' || b.type === 'document') && (
                                <RemIcon
                                  rem={b}
                                  className="inline-block size-3.5 align-[-0.18em] mr-1"
                                />
                              )}
                              <span>
                                {stripBlockPrefix(b.content) || 'Untitled'}
                              </span>
                            </Fragment>
                          ))
                        ) : (
                          <span>Workspace</span>
                        )

                      return onOpenRem ? (
                        <button
                          type="button"
                          onClick={() => onOpenRem(currentCard.remId)}
                          title="Open in note"
                          className="inline-flex items-center gap-1 text-[13px] sm:text-sm truncate max-w-full hover:text-foreground transition-colors cursor-pointer text-left"
                        >
                          <span className="truncate">{crumbContent}</span>
                          <ArrowUpRight className="size-3.5 shrink-0 opacity-70" />
                        </button>
                      ) : (
                        <span className="text-[13px] sm:text-sm truncate max-w-full">
                          {crumbContent}
                        </span>
                      )
                    })()}
                    {activeExamForCard && (
                      <span
                        title={`${activeExamForCard.title} · ${Math.max(
                          1,
                          Math.ceil(
                            (activeExamForCard.examDate - renderNow) /
                              86_400_000,
                          ),
                        )}d left`}
                        aria-label={`Exam: ${activeExamForCard.title}`}
                        className="inline-flex items-center text-amber-500/85 shrink-0"
                      >
                        <CalendarClock className="size-3.5" />
                      </span>
                    )}
                    {(requeueIdSet.has(currentCard.id) ||
                      studyWaitingIds.has(currentCard.id)) && (
                      <span className="rounded border border-amber-500/40 px-1.5 py-0.5 text-[11px] text-amber-700 dark:text-amber-300 shrink-0">
                        {currentCard.fsrsState === 'relearning'
                          ? 'Re-learning'
                          : 'Learning'}
                      </span>
                    )}
                    {settings.scheduler.leechThreshold > 0 &&
                      currentCard.lapses >= settings.scheduler.leechThreshold && (
                        <span
                          title="Missed repeatedly — consider editing or simplifying this card"
                          className="rounded border border-destructive/40 px-1.5 py-0.5 text-[11px] text-destructive shrink-0"
                        >
                          Leech ({currentCard.lapses})
                        </span>
                      )}
                  </div>

                  <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                    <span
                      data-testid="review-card-type-badge"
                      className={cn(
                        'uppercase tracking-wider text-[10px] sm:text-[11px] border rounded px-1.5 py-0.5',
                        cardColorCfg?.pillClass,
                      )}
                    >
                      {formatCardTypeLabel(currentCard)}
                    </span>
                    {!aiConfigured &&
                      (currentCard.cardType === 'basic' ||
                        currentCard.cardType === 'cloze') && (
                        <Button
                          type="button"
                          variant={localTypeMode ? 'secondary' : 'ghost'}
                          size="icon"
                          data-testid="review-type-recall-toggle"
                          aria-pressed={localTypeMode}
                          aria-label="Toggle type-answer mode"
                          title="Type answer mode"
                          className="size-7 sm:size-8"
                          onClick={() => setLocalTypeMode((prev) => !prev)}
                        >
                          <Keyboard className="size-3.5" />
                        </Button>
                      )}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 sm:size-8"
                      aria-label="Edit bullet (E)"
                      title="Edit bullet (E)"
                      onClick={() => {
                        if (editing) {
                          if (editDraft === (currentRem?.content ?? '')) {
                            setEditing(false)
                          }
                          return
                        }
                        openInPlaceEditor()
                      }}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 sm:size-8"
                      aria-label="Hide card until tomorrow (B)"
                      title="Hide card until tomorrow (B)"
                      onClick={() => void handleBury()}
                    >
                      <EyeOff className="size-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Edit in place or Scrollable Card Prompt/Answer */}
                <div className="sm:max-h-[min(62dvh,540px)] sm:overflow-y-auto p-1 -m-1">
                {editing ? (
                  currentCard.cardType === 'table' && currentCard.tableMeta ? (
                    <div className="space-y-3">
                      <div className="text-xs font-medium text-muted-foreground">
                        {currentCard.direction === 'reverse' ? (
                          <>
                            Editing row label for{' '}
                            <span className="text-foreground font-semibold">
                              {currentCard.tableMeta.rowHeader}
                            </span>
                          </>
                        ) : (
                          <>
                            Editing{' '}
                            <span className="text-foreground font-semibold">
                              {currentCard.tableMeta.columnHeader}
                            </span>{' '}
                            for{' '}
                            <span className="text-foreground font-semibold">
                              {currentCard.tableMeta.rowHeader}
                            </span>
                          </>
                        )}
                      </div>
                      <input
                        autoFocus
                        value={tableCellDraft}
                        onChange={(e) => setTableCellDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                            e.preventDefault()
                            void handleSaveEdit()
                          } else if (e.key === 'Escape') {
                            e.preventDefault()
                            setEditing(false)
                          }
                        }}
                        aria-label="Edit table cell value"
                        className="w-full rounded-lg border border-input bg-background/80 px-3 py-2 text-base sm:text-sm text-foreground placeholder:text-muted-foreground outline-none transition-[border-color,box-shadow] focus:border-ring/80 focus:ring-2 focus:ring-ring/20"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setEditing(false)}
                        >
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => void handleSaveEdit()}
                        >
                          Save Cell
                        </Button>
                      </div>
                    </div>
                  ) : (
                  <div className="space-y-3">
                    <textarea
                      autoFocus
                      rows={3}
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                          e.preventDefault()
                          void handleSaveEdit()
                        } else if (e.key === 'Escape') {
                          e.preventDefault()
                          setEditing(false)
                        }
                      }}
                      aria-label="Edit flashcard source bullet"
                      className="block w-full resize-none rounded-lg border border-input bg-background/80 px-3.5 py-2.5 text-base sm:text-sm leading-relaxed text-foreground placeholder:text-muted-foreground outline-none transition-[border-color,box-shadow] focus:border-ring/80 focus:ring-2 focus:ring-ring/20"
                    />
                    {childDrafts.length > 0 && (
                      <div className="space-y-1.5 rounded-md border bg-muted/25 p-2.5">
                        <div className="text-[11px] font-medium text-muted-foreground">
                          Child Items ({childDrafts.length})
                        </div>
                        <div className="space-y-1.5 max-h-48 overflow-y-auto p-0.5 -m-0.5">
                          {childDrafts.map((child, idx) => (
                            <div
                              key={child.remId}
                              style={{ paddingLeft: `${child.depth * 14}px` }}
                            >
                              <input
                                value={child.text}
                                onChange={(e) =>
                                  setChildDrafts((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, text: e.target.value }
                                        : item,
                                    ),
                                  )
                                }
                                onKeyDown={(e) => {
                                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                                    e.preventDefault()
                                    void handleSaveEdit()
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault()
                                    setEditing(false)
                                  }
                                }}
                                aria-label={`Child bullet ${idx + 1}`}
                                className="w-full rounded-lg border border-input bg-background/80 px-2.5 py-1.5 text-base sm:text-sm text-foreground placeholder:text-muted-foreground outline-none transition-[border-color,box-shadow] focus:border-ring/80 focus:ring-2 focus:ring-ring/20"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {!editHasCardSyntax && (
                      <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                        <AlertCircle className="size-3.5 shrink-0 mt-0.5" />
                        <span>
                          {isChildCardType(currentCard.cardType)
                            ? 'Keep a child-card delimiter (:::, >>>, <<<, <>>, ::*, ::1) on the prompt bullet.'
                            : currentCard.cardType === 'cloze'
                              ? 'Keep {{c1::...}} around the answer so this stays a cloze card.'
                              : 'Keep a delimiter (::, >>, <<, <>) so this stays a flashcard.'}
                        </span>
                      </p>
                    )}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="hidden sm:inline text-[11px] text-muted-foreground">
                        Ctrl+Enter to save · Esc to cancel
                      </span>
                      <div className="flex items-center gap-2 ml-auto">
                        {onOpenRem && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="min-h-10 sm:min-h-8 gap-1"
                            onClick={() => onOpenRem(currentCard.remId)}
                          >
                            <ArrowUpRight className="size-3.5" />
                            <span>Open in Note</span>
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="min-h-10 sm:min-h-8"
                          onClick={() => setEditing(false)}
                        >
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          className="min-h-10 sm:min-h-8"
                          onClick={() => void handleSaveEdit()}
                        >
                          Save Bullet
                        </Button>
                      </div>
                    </div>
                  </div>
                  )
                ) : (
                  <div className="space-y-4 sm:space-y-5">
                    {currentCard.cardType === 'table' &&
                    currentCard.tableMeta ? (
                      <TableFlashcardView
                        card={currentCard}
                        revealed={revealed}
                        accentColor={currentNoteColor}
                      />
                    ) : currentCard.cardType === 'image_occlusion' &&
                    currentCard.occlusion ? (
                      <div className="space-y-4">
                        <div className="flex justify-center">
                          <ImageOcclusionCanvas
                            occlusion={currentCard.occlusion}
                            revealed={revealed}
                            peekAll={peekAllMasks}
                            accentColor={currentNoteColor}
                          />
                        </div>

                        {revealed && (
                          <div
                            ref={answerSectionRef}
                            className="border-t pt-4 sm:pt-5 flex flex-wrap items-center justify-between gap-2 text-sm text-foreground/90 study-reveal-enter"
                          >
                            <span className="font-medium">
                              {currentCard.answer}
                            </span>
                            {currentCard.occlusion.mode ===
                              'hide_all_guess_one' &&
                              currentCard.occlusion.masks.some(
                                (m) =>
                                  m.groupIndex !==
                                  currentCard.occlusion!.targetGroupIndex,
                              ) && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 px-2.5 text-xs"
                                  onClick={() =>
                                    setPeekAllMasks((prev) => !prev)
                                  }
                                >
                                  {peekAllMasks
                                    ? 'Hide other masks'
                                    : 'Peek all masks'}
                                </Button>
                              )}
                          </div>
                        )}
                      </div>
                    ) : currentCard.cardType === 'cloze' ? (
                      <div className="text-lg sm:text-xl font-normal leading-relaxed">
                        <ClozeCardView
                          sourceText={currentRem?.content}
                          prompt={currentCard.prompt}
                          answer={currentCard.answer}
                          clozeIndex={currentCard.clozeIndex}
                          revealed={revealed}
                          accentColor={currentNoteColor}
                        />
                      </div>
                    ) : (
                      <>
                        {isChildCardType(currentCard.cardType) &&
                        currentCard.direction === 'reverse' ? (
                          <div className="space-y-2.5">
                            <div className="text-xs font-medium text-muted-foreground">
                              Recall the parent concept for these items:
                            </div>
                            <div className="rounded-lg border bg-muted/25 px-4 py-3 text-base sm:text-lg font-medium leading-relaxed">
                              <StructuredCardList
                                items={currentCard.items}
                                fallbackText={currentCard.prompt}
                                variant={currentCard.cardType}
                                accentColor={currentNoteColor}
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div
                              className={cn(
                                'text-lg sm:text-xl font-medium leading-relaxed',
                                !isChildCardType(currentCard.cardType) &&
                                  'whitespace-pre-wrap',
                              )}
                            >
                              <CardFormattedBody text={currentCard.prompt} />
                            </div>
                            {isChildCardType(currentCard.cardType) &&
                              structuredItemCount > 0 && (
                                <div className="inline-flex items-center rounded-full border bg-muted/40 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                  {currentCard.cardType === 'ordered_list'
                                    ? `Ordered sequence · ${orderedTotalSteps} steps`
                                    : currentCard.cardType === 'list'
                                      ? `Unordered list · ${structuredItemCount} ${structuredItemCount === 1 ? 'item' : 'items'}`
                                      : `Multiline · ${structuredItemCount} ${structuredItemCount === 1 ? 'point' : 'points'}`}
                                </div>
                              )}
                          </div>
                        )}

                        {supportsStepReveal && !revealed && (
                          <div
                            className={cn(
                              'border-l-2 pl-3.5 pt-0.5 text-base sm:text-lg text-foreground/90 leading-relaxed',
                              cardColorCfg?.leftBorderClass ?? 'border-primary/20',
                            )}
                          >
                            <StructuredCardList
                              items={currentCard.items}
                              fallbackText={currentCard.answer}
                              variant="ordered_list"
                              revealedStepCount={orderedRevealCount}
                              accentColor={currentNoteColor}
                            />
                            <div className="mt-2.5 hidden sm:flex items-center gap-2 text-[11px] text-muted-foreground">
                              <span>
                                <kbd className="rounded border px-1">Space</kbd> next step
                              </span>
                              <span className="opacity-50">·</span>
                              <span>
                                <kbd className="rounded border px-1">Shift+Space</kbd> reveal all
                              </span>
                            </div>
                          </div>
                        )}

                        {currentCard.cardType === 'multiline' &&
                          currentCard.direction === 'forward' &&
                          !revealed &&
                          structuredItemCount > 0 && (
                            <div
                              className={cn(
                                'border-l-2 pl-3.5 pt-0.5 text-base sm:text-lg text-foreground/90 leading-relaxed',
                                cardColorCfg?.leftBorderClass ?? 'border-primary/20',
                              )}
                            >
                              <StructuredCardList
                                items={currentCard.items}
                                fallbackText={currentCard.answer}
                                variant="multiline"
                                hiddenPreview
                                revealedGroupCount={multilineRevealCount}
                                accentColor={currentNoteColor}
                                onRevealNextGroup={
                                  supportsMultilineStepReveal
                                    ? revealNextMultilineGroup
                                    : undefined
                                }
                              />
                            </div>
                          )}

                        {currentCard.cardType === 'list' &&
                          currentCard.direction === 'forward' &&
                          !revealed &&
                          structuredItemCount > 0 && (
                            <div
                              className={cn(
                                'border-l-2 pl-3.5 pt-0.5 text-base sm:text-lg text-foreground/90 leading-relaxed',
                                cardColorCfg?.leftBorderClass ?? 'border-primary/20',
                              )}
                            >
                              <StructuredCardList
                                items={currentCard.items}
                                fallbackText={currentCard.answer}
                                variant="list"
                                hiddenPreview
                                checkable
                                accentColor={currentNoteColor}
                              />
                            </div>
                          )}

                        {revealed && (
                          isChildCardType(currentCard.cardType) &&
                          currentCard.direction === 'forward' ? (
                            <div
                              ref={answerSectionRef}
                              className={cn(
                                'border-l-2 pl-3.5 text-base sm:text-lg text-foreground/90 leading-relaxed study-reveal-enter',
                                cardColorCfg?.leftBorderClass ?? 'border-primary/25',
                              )}
                            >
                              <StructuredCardList
                                items={currentCard.items}
                                fallbackText={currentCard.answer}
                                variant={currentCard.cardType}
                                checkable={currentCard.cardType === 'list'}
                                accentColor={currentNoteColor}
                              />
                            </div>
                          ) : (
                            <div
                              ref={answerSectionRef}
                              className="border-t pt-4 sm:pt-5 text-base sm:text-lg text-foreground/90 leading-relaxed whitespace-pre-wrap study-reveal-enter"
                            >
                              <CardFormattedBody text={currentCard.answer} />
                            </div>
                          )
                        )}
                      </>
                    )}

                    {revealed && submittedAnswer && !judgeResult && (
                      <div
                        data-testid="review-local-type-feedback"
                        className="border-t pt-4 space-y-2 study-reveal-enter"
                      >
                        <div className="flex items-center gap-2 text-xs">
                          {isTypeInAnswerCorrect(
                            submittedAnswer,
                            currentCard.answer,
                          ) ? (
                            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 className="size-3.5" />
                              Match
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-400">
                              <AlertCircle className="size-3.5" />
                              Compare answer
                            </span>
                          )}
                          <span className="text-muted-foreground">
                            · Your answer vs expected
                          </span>
                        </div>
                        <AnswerDiffView
                          expected={currentCard.answer}
                          actual={submittedAnswer}
                        />
                      </div>
                    )}

                    {revealed && judgeResult && submittedAnswer && (
                      <div
                        data-testid="review-judge-feedback"
                        className="border-t pt-4 space-y-2.5 study-reveal-enter"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span
                              className={cn(
                                'inline-flex items-center gap-1.5 font-semibold capitalize',
                                judgeResult.verdict === 'correct'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : judgeResult.verdict === 'partial'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-destructive',
                              )}
                            >
                              {judgeResult.verdict === 'correct' ? (
                                <CheckCircle2 className="size-3.5" />
                              ) : judgeResult.verdict === 'partial' ? (
                                <AlertCircle className="size-3.5" />
                              ) : (
                                <XCircle className="size-3.5" />
                              )}
                              {judgeResult.verdict}
                            </span>
                            <span className="text-muted-foreground/50">·</span>
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              <Scale className="size-3" />
                              AI Judge
                            </span>
                            {judgeResult.usedFallback && (
                              <span className="text-[11px] text-muted-foreground">
                                (Local check:{' '}
                                {judgeResult.fallbackReason === 'offline'
                                  ? 'offline'
                                  : judgeResult.fallbackReason === 'private'
                                    ? '#private card'
                                    : 'AI unavailable'}
                                )
                              </span>
                            )}
                          </div>

                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            data-testid="review-judge-discuss-btn"
                            onClick={() => {
                              setTutorOpen(true)
                              setPendingTutorAction({
                                id: Date.now(),
                                action: {
                                  id: `judge-discuss-${Date.now()}`,
                                  label: 'Discuss my answer',
                                  kind: 'custom',
                                  prompt: `I typed this answer during review: "${submittedAnswer}" and got a "${judgeResult.verdict}" verdict (${judgeResult.explanation}${judgeResult.missedNuance ? ` Missed nuance: ${judgeResult.missedNuance}` : ''}). Briefly clarify what I got right, what nuance I missed, and give a crisp memory cue.`,
                                },
                              })
                            }}
                            className="h-7 px-2 text-xs gap-1 text-muted-foreground hover:text-foreground shrink-0"
                          >
                            <Sparkles className="size-3 text-primary" />
                            <span>Discuss</span>
                          </Button>
                        </div>

                        <div className="flex items-baseline gap-2 text-xs">
                          <span className="text-muted-foreground shrink-0">
                            You wrote
                          </span>
                          <span className="text-foreground/85 break-words">
                            {submittedAnswer}
                          </span>
                        </div>

                        {!currentCard.answer.includes('\n') &&
                          currentCard.answer.length <= 140 &&
                          submittedAnswer.length <= 140 && (
                            <AnswerDiffView
                              expected={currentCard.answer}
                              actual={submittedAnswer}
                            />
                          )}

                        <p className="text-sm text-foreground/90 leading-relaxed">
                          {judgeResult.explanation}
                        </p>

                        {judgeResult.missedNuance && (
                          <p className="text-xs leading-relaxed">
                            <span
                              className={cn(
                                'font-medium mr-1',
                                judgeResult.verdict === 'partial'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-destructive',
                              )}
                            >
                              Missed:
                            </span>
                            <span className="text-muted-foreground">
                              {judgeResult.missedNuance}
                            </span>
                          </p>
                        )}
                      </div>
                    )}

                    {revealed && aiConfigured && (
                      <div className="border-t pt-3 flex flex-wrap items-center justify-end gap-2 study-reveal-enter">
                        {isLeechCard(currentCard, settings.scheduler.leechThreshold) &&
                          currentRem && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              data-testid="review-card-doctor-btn"
                              onClick={() => setCardDoctorOpen(true)}
                              className="h-8 gap-1.5 text-xs border-destructive/40 text-destructive hover:bg-destructive/10"
                            >
                              <Stethoscope className="size-3.5" />
                              <span>Card Doctor</span>
                            </Button>
                          )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid="review-ask-tutor-btn"
                          onClick={() => setTutorOpen(true)}
                          className="h-8 gap-1.5 text-xs"
                        >
                          <Sparkles className="size-3.5 text-primary" />
                          <span>Ask Tutor</span>
                          <kbd className="hidden sm:inline-flex rounded border px-1 text-[10px] text-muted-foreground">
                            T
                          </kbd>
                        </Button>
                      </div>
                    )}
                  </div>
                )}
                </div>
                </div>
              </div>
            </div>

            {/* Bottom Thumb Dock on mobile, inline below card on desktop */}
            {!editing && (
              <div className="shrink-0 border-t bg-background px-2.5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:border-t-0 sm:bg-transparent sm:p-0 space-y-3">
                {!revealed ? (
                  aiConfigured && typeAnswerMode ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        void handleCheckTypedAnswer()
                      }}
                      className="rounded-xl border bg-card p-2.5 shadow-sm space-y-2"
                    >
                      <textarea
                        key={`type-${currentCard.id}-${cardStepKey}`}
                        autoFocus
                        rows={2}
                        disabled={judgingAnswer}
                        data-testid="review-type-answer-input"
                        aria-label="Type your answer for AI Judge"
                        value={typedAnswer}
                        onChange={(e) => setTypedAnswer(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault()
                            void handleCheckTypedAnswer()
                          } else if (e.key === 'Escape') {
                            e.currentTarget.blur()
                          }
                        }}
                        placeholder="Type your answer for AI Judge..."
                        className="w-full resize-none bg-transparent px-1.5 py-1 text-base sm:text-sm outline-none placeholder:text-muted-foreground disabled:opacity-60"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t">
                        <div className="flex flex-wrap items-center gap-1">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            data-testid="review-ai-judge-toggle"
                            aria-pressed={true}
                            title="Switch back to Show Answer (J)"
                            onClick={() => setTypeAnswerMode(false)}
                            className="h-8 sm:h-7 px-2 text-xs gap-1"
                          >
                            <Scale className="size-3 text-primary" />
                            <span>AI Judge</span>
                            <X className="size-3 text-muted-foreground" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            data-testid="review-hint-btn"
                            title="Get a spoiler-free hint (H)"
                            onClick={handleOpenHint}
                            className="h-8 sm:h-7 px-2 text-xs gap-1 text-muted-foreground hover:text-foreground"
                          >
                            <Lightbulb className="size-3 text-amber-500" />
                            <span>
                              {hintLevel > 0 ? `Hint (${hintLevel}/3)` : 'Hint'}
                            </span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={revealAnswer}
                            className="h-8 sm:h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                          >
                            Reveal
                          </Button>
                        </div>

                        <Button
                          type="submit"
                          size="sm"
                          data-testid="review-check-answer-btn"
                          disabled={!typedAnswer.trim() || judgingAnswer}
                          className="h-8 sm:h-7 px-3 text-xs gap-1.5"
                        >
                          {judgingAnswer ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <Scale className="size-3" />
                          )}
                          <span>{judgingAnswer ? 'Judging...' : 'Judge'}</span>
                          {!judgingAnswer && (
                            <kbd className="hidden sm:inline-flex rounded bg-primary-foreground/15 px-1 text-[10px]">
                              Enter
                            </kbd>
                          )}
                        </Button>
                      </div>
                    </form>
                  ) : !aiConfigured &&
                    localTypeMode &&
                    (currentCard.cardType === 'basic' ||
                      currentCard.cardType === 'cloze') ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        handleCheckLocalTypedAnswer()
                      }}
                      className="rounded-xl border bg-card p-2.5 shadow-sm space-y-2"
                    >
                      <input
                        key={`local-type-${currentCard.id}-${cardStepKey}`}
                        type="text"
                        autoFocus
                        data-testid="review-local-type-input"
                        aria-label="Type your answer"
                        value={typedAnswer}
                        onChange={(e) => setTypedAnswer(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.currentTarget.blur()
                          }
                        }}
                        placeholder="Type your answer..."
                        className="w-full bg-transparent px-1.5 py-1 text-base sm:text-sm outline-none placeholder:text-muted-foreground"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t">
                        <div className="flex flex-wrap items-center gap-1">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => setLocalTypeMode(false)}
                            className="h-8 sm:h-7 px-2 text-xs gap-1"
                          >
                            <Keyboard className="size-3" />
                            <span>Type mode</span>
                            <X className="size-3 text-muted-foreground" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={revealAnswer}
                            className="h-8 sm:h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                          >
                            Reveal
                          </Button>
                        </div>
                        <Button
                          type="submit"
                          size="sm"
                          data-testid="review-local-check-btn"
                          disabled={!typedAnswer.trim()}
                          className="h-8 sm:h-7 px-3 text-xs gap-1.5"
                        >
                          <span>Check</span>
                          <kbd className="hidden sm:inline-flex rounded bg-primary-foreground/15 px-1 text-[10px]">
                            Enter
                          </kbd>
                        </Button>
                      </div>
                    </form>
                  ) : supportsStepReveal ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        className="flex-1 min-w-[150px] basis-full sm:basis-auto h-11 rounded-lg text-sm font-medium"
                        onClick={revealNextOrderedStep}
                      >
                        {orderedRevealCount === 0
                          ? `Reveal Step 1 of ${orderedTotalSteps}`
                          : `Reveal Step ${orderedRevealCount + 1} of ${orderedTotalSteps}`}
                        <kbd className="hidden sm:inline-flex ml-2 rounded bg-primary-foreground/15 px-1.5 py-0.5 text-[11px]">
                          Space
                        </kbd>
                      </Button>
                      <Button
                        variant="outline"
                        className="h-11 rounded-lg px-4 text-sm font-medium flex-1 sm:flex-initial shrink-0"
                        title="Reveal all remaining steps (Shift+Space)"
                        onClick={revealAnswer}
                      >
                        Reveal All
                      </Button>
                      {aiConfigured && (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            data-testid="review-ai-judge-toggle"
                            aria-pressed={false}
                            title="Type your answer for AI Judge (J)"
                            onClick={() => setTypeAnswerMode(true)}
                            className="h-11 rounded-lg px-3.5 text-sm font-medium gap-1.5 flex-1 sm:flex-initial shrink-0"
                          >
                            <Scale className="size-4 text-primary" />
                            <span>AI Judge</span>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            data-testid="review-hint-btn"
                            title="Get a spoiler-free hint (H)"
                            onClick={handleOpenHint}
                            className="h-11 rounded-lg px-3.5 text-sm font-medium gap-1.5 shrink-0"
                          >
                            <Lightbulb className="size-4 text-amber-500" />
                            <span>
                              {hintLevel > 0 ? `Hint (${hintLevel}/3)` : 'Hint'}
                            </span>
                          </Button>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        className="flex-1 min-w-[150px] basis-full sm:basis-auto h-11 rounded-lg text-sm font-medium"
                        onClick={revealAnswer}
                      >
                        {t(settings.language, 'review.showAnswer')}
                        <kbd className="hidden sm:inline-flex ml-2 rounded bg-primary-foreground/15 px-1.5 py-0.5 text-[11px]">
                          Space
                        </kbd>
                      </Button>
                      {supportsMultilineStepReveal && (
                        <Button
                          type="button"
                          variant="outline"
                          data-testid="review-multiline-next-point"
                          title={`Reveal point ${multilineRevealCount + 1} of ${multilineTotalGroups}`}
                          onClick={revealNextMultilineGroup}
                          className="h-11 rounded-lg px-3 text-sm font-medium gap-1.5 flex-1 sm:flex-initial shrink-0"
                        >
                          <span>Next point</span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {multilineRevealCount}/{multilineTotalGroups}
                          </span>
                        </Button>
                      )}
                      {aiConfigured && (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            data-testid="review-ai-judge-toggle"
                            aria-pressed={false}
                            title="Type your answer for AI Judge (J)"
                            onClick={() => setTypeAnswerMode(true)}
                            className="h-11 rounded-lg px-3.5 text-sm font-medium gap-1.5 flex-1 sm:flex-initial shrink-0"
                          >
                            <Scale className="size-4 text-primary" />
                            <span>AI Judge</span>
                            <kbd className="hidden sm:inline-flex rounded border px-1 text-[10px] text-muted-foreground">
                              J
                            </kbd>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            data-testid="review-hint-btn"
                            title="Get a spoiler-free hint (H)"
                            onClick={handleOpenHint}
                            className="h-11 rounded-lg px-4 text-sm font-medium gap-1.5 shrink-0"
                          >
                            <Lightbulb className="size-4 text-amber-500" />
                            <span>
                              {hintLevel > 0 ? `Hint (${hintLevel}/3)` : 'Hint'}
                            </span>
                            <kbd className="hidden sm:inline-flex rounded border px-1 text-[10px] text-muted-foreground">
                              H
                            </kbd>
                          </Button>
                        </>
                      )}
                    </div>
                  )
                ) : (
                  <div className="grid grid-cols-4 gap-1.5 sm:gap-2 study-reveal-enter">
                    {ratingOptions.map((opt) => {
                      const style = RATING_STYLES[opt.rating]
                      const isSuggested =
                        judgeResult !== null &&
                        suggestedRatingForSemanticVerdict(
                          judgeResult.verdict,
                        ) === opt.rating
                      return (
                        <button
                          key={opt.rating}
                          type="button"
                          onClick={() => void handleRate(opt.rating)}
                          className={cn(
                            'flex flex-col items-center justify-center rounded-lg border bg-card px-1 sm:px-3 py-2 sm:py-2.5 min-h-[52px] sm:min-h-[60px] transition-colors hover:bg-accent cursor-pointer active:scale-[0.98] min-w-0',
                            style.buttonClass,
                            isSuggested && 'ring-2 ring-primary/70 bg-accent/40',
                          )}
                        >
                          <div className="flex items-center justify-center gap-1.5 max-w-full">
                            <span
                              className={cn(
                                'text-xs sm:text-sm font-semibold truncate',
                                style.labelClass,
                              )}
                            >
                              {t(settings.language, style.labelKey)}
                            </span>
                            <kbd className="hidden sm:inline-flex rounded border px-1 text-[10px] text-muted-foreground">
                              {opt.shortcut}
                            </kbd>
                          </div>
                          <span className="text-[11px] sm:text-xs text-muted-foreground mt-0.5 tabular-nums truncate max-w-full">
                            {opt.intervalLabel}
                            {opt.examClamped && ' · Final'}
                            {isSuggested && (
                              <>
                                <span className="sr-only"> · Suggested</span>
                                <span className="hidden sm:inline"> · ↵ Enter</span>
                              </>
                            )}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}

                <div className="hidden sm:flex items-center justify-center gap-4 text-[11px] text-muted-foreground">
                  <span>
                    <kbd className="rounded border px-1">B</kbd> Hide card
                  </span>
                  <span>
                    <kbd className="rounded border px-1">←</kbd> Undo
                  </span>
                  <span>
                    <kbd className="rounded border px-1">E</kbd> Edit
                  </span>
                  {aiConfigured && !revealed && (
                    <>
                      <span>
                        <kbd className="rounded border px-1">H</kbd> Hint
                      </span>
                      <span>
                        <kbd className="rounded border px-1">J</kbd> AI Judge
                      </span>
                    </>
                  )}
                  {aiConfigured && revealed && (
                    <>
                      {judgeResult && (
                        <span>
                          <kbd className="rounded border px-1">Enter</kbd> Accept{' '}
                          {t(
                            settings.language,
                            RATING_STYLES[
                              suggestedRatingForSemanticVerdict(
                                judgeResult.verdict,
                              )
                            ].labelKey,
                          )}
                        </span>
                      )}
                      <span>
                        <kbd className="rounded border px-1">T</kbd> Tutor
                      </span>
                      {typeAnswerMode && (
                        <button
                          type="button"
                          onClick={() => setTypeAnswerMode(false)}
                          title="Turn off AI Judge (J)"
                          className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
                        >
                          <Scale className="size-2.5 text-primary" />
                          <span>AI Judge on</span>
                          <X className="size-2.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {aiConfigured && cardDoctorOpen && currentCard && (
        <CardDoctorModal
          open
          onClose={() => setCardDoctorOpen(false)}
          card={currentCard}
          rem={currentRem}
          allRems={allRems}
          remRefs={currentRemRefs}
          examPlans={activeExamPlans}
          settings={settings}
          now={renderNow}
          onApplied={(res) => {
            if (res.replaced) {
              showToast(
                res.insertedCount > 0
                  ? `Card rewritten + ${res.insertedCount} split card${res.insertedCount === 1 ? '' : 's'} added`
                  : 'Card rewritten with Card Doctor',
              )
            } else {
              showToast(
                res.mode === 'insert_and_suspend'
                  ? `Added ${res.insertedCount} atomic card${res.insertedCount === 1 ? '' : 's'} & suspended original leech`
                  : `Added ${res.insertedCount} atomic card${res.insertedCount === 1 ? '' : 's'}`,
              )
            }
          }}
        />
      )}

      {aiConfigured && currentCard && tutorContext && (
        <TutorDrawer
          key={cardStepKey}
          open={tutorOpen}
          onClose={() => setTutorOpen(false)}
          title="AI Tutor"
          statusBadge={
            !revealed
              ? `Spoiler-free${hintLevel > 0 ? ` · Hint ${hintLevel}/3` : ''}`
              : tutorContext.meta.knowledgeLabel
          }
          context={tutorContext}
          systemPrompt={tutorSystemPrompt}
          quickActions={tutorQuickActions}
          messages={tutorMessages}
          onMessagesChange={setTutorMessages}
          pendingAction={pendingTutorAction}
          onPendingActionHandled={(handledId) => {
            setPendingTutorAction((curr) =>
              curr?.id === handledId ? null : curr,
            )
          }}
          onActionTriggered={handleTutorActionTriggered}
          emptyHint={
            revealed
              ? 'Ask for a simpler explanation, mnemonic, analogy, or improved card wording.'
              : 'Need a nudge? Ask for a progressive hint without spoiling the answer.'
          }
          inputPlaceholder={
            revealed
              ? 'Ask about this concept or request a rewrite...'
              : 'Try a guess or ask for a clue without spoilers...'
          }
          writeBack={
            revealed && currentRem
              ? {
                  appendBulletLabel: isChildCardType(currentCard.cardType)
                    ? 'Save note below card'
                    : 'Append mnemonic as child bullet',
                  onAppendChildBullet: handleAppendTutorBullet,
                  ...(currentCard.cardType !== 'table' &&
                  currentCard.cardType !== 'image_occlusion'
                    ? {
                        currentCardContent: currentRem.content,
                        validateCardText: validateTutorCardText,
                        onUpdateCardText: handleUpdateTutorCardText,
                      }
                    : {}),
                }
              : undefined
          }
        />
      )}
    </div>
  )
})
