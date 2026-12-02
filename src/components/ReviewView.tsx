import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  EyeOff,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  buildStudyQueue,
  findSoonestExamForRem,
  recordCardReview,
  undoCardReview,
} from '@/db/cardRepository'
import { updateRemContent } from '@/db/remRepository'
import { previewCardRatings, type RatingValue } from '@/lib/fsrsEngine'
import { t } from '@/lib/i18n'
import type { AppSettings } from '@/lib/settingsStore'
import { buildBreadcrumbs } from '@/lib/tree'
import { cn } from '@/lib/utils'
import type { Card, ExamPlan, Rem, ReviewLog } from '@/types/domain'

interface ReviewViewProps {
  allRems: Rem[]
  allCards: Card[]
  reviewLogs: ReviewLog[]
  activeExamPlans: ExamPlan[]
  settings: AppSettings
  scopeRemId: string | null
  focusedExamPlan?: ExamPlan | null
  initialCram?: boolean
  onExit: () => void
}

interface HistoryEntry {
  card: Card
  action: 'rated' | 'buried'
  rating?: RatingValue
  reviewLogId?: string
  prevRequeue: Array<{ cardId: string; readyAfterStep: number }>
}

interface RequeueEntry {
  cardId: string
  readyAfterStep: number
}

export function ReviewView({
  allRems,
  allCards,
  reviewLogs,
  activeExamPlans,
  settings,
  scopeRemId,
  focusedExamPlan = null,
  initialCram = false,
  onExit,
}: ReviewViewProps) {
  const [cramMode, setCramMode] = useState(initialCram)
  const [extraNewLimit, setExtraNewLimit] = useState(0)
  const [buriedIds, setBuriedIds] = useState<Set<string>>(() => new Set())
  const [cramDoneIds, setCramDoneIds] = useState<Set<string>>(() => new Set())
  const [sessionRequeue, setSessionRequeue] = useState<RequeueEntry[]>([])
  const [stepCount, setStepCount] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [editing, setEditing] = useState(false)
  const [editDraft, setEditDraft] = useState('')
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [pinnedCard, setPinnedCard] = useState<Card | null>(null)
  const [renderNow] = useState(() => Date.now())
  const shownAtRef = useRef<number>(0)

  const inSessionStepMs =
    Math.max(1, settings.scheduler.inSessionLimitMinutes) * 60_000

  const requeueIdSet = useMemo(
    () => new Set(sessionRequeue.map((r) => r.cardId)),
    [sessionRequeue],
  )

  const queue = useMemo(() => {
    const base = buildStudyQueue({
      allRems,
      allCards,
      scopeRemId,
      activeExamPlans,
      focusedExamPlan,
      cramMode,
      burySiblings: settings.scheduler.burySiblings,
      dailyNewLimit: settings.scheduler.dailyNewLimit,
      dailyReviewLimit: settings.scheduler.dailyReviewLimit,
      reviewOrder: settings.scheduler.reviewOrder,
      newReviewMix: settings.scheduler.newReviewMix,
      dayStartHour: settings.scheduler.dayStartHour,
      todayReviewLogs: reviewLogs,
      extraNewLimit,
      buriedCardIds: buriedIds,
      excludeCardIds: requeueIdSet,
    })
    return cramMode ? base.filter((c) => !cramDoneIds.has(c.id)) : base
  }, [
    allRems,
    allCards,
    reviewLogs,
    scopeRemId,
    activeExamPlans,
    focusedExamPlan,
    cramMode,
    settings.scheduler.burySiblings,
    settings.scheduler.dailyNewLimit,
    settings.scheduler.dailyReviewLimit,
    settings.scheduler.reviewOrder,
    settings.scheduler.newReviewMix,
    settings.scheduler.dayStartHour,
    extraNewLimit,
    buriedIds,
    requeueIdSet,
    cramDoneIds,
  ])

  const cardById = useMemo(
    () => new Map(allCards.map((c) => [c.id, c])),
    [allCards],
  )

  const currentCard = useMemo(() => {
    if (pinnedCard) {
      return cardById.get(pinnedCard.id) ?? pinnedCard
    }

    const readyRequeue = sessionRequeue.find(
      (entry) => entry.readyAfterStep <= stepCount,
    )
    if (readyRequeue) {
      const found = cardById.get(readyRequeue.cardId)
      if (found && found.deletedAt === null && !found.suspended) return found
    }

    if (queue[0]) return queue[0]

    if (sessionRequeue[0]) {
      const fallback = cardById.get(sessionRequeue[0].cardId)
      if (fallback && fallback.deletedAt === null && !fallback.suspended) {
        return fallback
      }
    }

    return null
  }, [pinnedCard, cardById, sessionRequeue, stepCount, queue])

  const currentRem = useMemo(
    () => (currentCard ? allRems.find((r) => r.id === currentCard.remId) ?? null : null),
    [allRems, currentCard],
  )

  const breadcrumbs = useMemo(
    () => (currentCard ? buildBreadcrumbs(allRems, currentCard.remId) : []),
    [allRems, currentCard],
  )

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

  const advance = useCallback(() => {
    setPinnedCard(null)
    setRevealed(false)
    setEditing(false)
  }, [])

  const handleRate = useCallback(
    async (rating: RatingValue) => {
      if (!currentCard) return
      const elapsedMs = Math.max(0, Date.now() - shownAtRef.current)
      const now = Date.now()
      const { updatedCard, reviewLogId } = await recordCardReview(
        currentCard,
        rating,
        elapsedMs,
        activeExamForCard,
        settings.scheduler,
        settings.scheduler.leechThreshold,
        settings.scheduler.leechAction,
      )

      const nextStep = stepCount + 1
      setStepCount(nextStep)

      setHistory((prev) => [
        ...prev,
        {
          card: currentCard,
          action: 'rated',
          rating,
          reviewLogId,
          prevRequeue: sessionRequeue,
        },
      ])

      const staysInSession =
        !cramMode &&
        !updatedCard.suspended &&
        (rating === 1 || updatedCard.dueAt <= now + inSessionStepMs)

      setSessionRequeue((prev) => {
        const filtered = prev.filter((item) => item.cardId !== currentCard.id)
        if (staysInSession) {
          return [...filtered, { cardId: currentCard.id, readyAfterStep: nextStep + 3 }]
        }
        return filtered
      })

      if (cramMode) {
        setCramDoneIds((prev) => new Set(prev).add(currentCard.id))
      }
      advance()
    },
    [
      currentCard,
      activeExamForCard,
      settings.scheduler,
      inSessionStepMs,
      stepCount,
      sessionRequeue,
      cramMode,
      advance,
    ],
  )

  const handleBury = useCallback(() => {
    if (!currentCard) return
    setBuriedIds((prev) => new Set(prev).add(currentCard.id))
    setSessionRequeue((prev) =>
      prev.filter((item) => item.cardId !== currentCard.id),
    )
    setHistory((prev) => [
      ...prev,
      {
        card: currentCard,
        action: 'buried',
        prevRequeue: sessionRequeue,
      },
    ])
    advance()
  }, [currentCard, sessionRequeue, advance])

  const handleGoBack = useCallback(async () => {
    if (history.length === 0) return
    const last = history[history.length - 1]
    setHistory((prev) => prev.slice(0, -1))
    setSessionRequeue(last.prevRequeue)

    if (last.action === 'rated') {
      await undoCardReview(last.card, last.reviewLogId)
      if (cramMode) {
        setCramDoneIds((prev) => {
          const next = new Set(prev)
          next.delete(last.card.id)
          return next
        })
      }
    } else if (last.action === 'buried') {
      setBuriedIds((prev) => {
        const next = new Set(prev)
        next.delete(last.card.id)
        return next
      })
    }

    setPinnedCard(last.card)
    setRevealed(false)
    setEditing(false)
  }, [history, cramMode])

  const handleSaveEdit = useCallback(async () => {
    if (!currentRem) return
    await updateRemContent(currentRem.id, editDraft)
    setEditing(false)
  }, [currentRem, editDraft])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (editing) {
        if (e.key === 'Escape') {
          e.preventDefault()
          setEditing(false)
        }
        return
      }

      if (e.key === 'Escape') {
        e.preventDefault()
        onExit()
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
        handleBury()
        return
      }

      if (e.key.toLowerCase() === 'e') {
        e.preventDefault()
        setEditDraft(currentRem?.content ?? '')
        setEditing(true)
        return
      }

      if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault()
        setRevealed(true)
        return
      }

      if (revealed && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault()
        void handleRate(Number(e.key) as RatingValue)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    editing,
    currentCard,
    currentRem,
    revealed,
    onExit,
    handleGoBack,
    handleBury,
    handleRate,
  ])

  const scopeTitle = useMemo(() => {
    if (focusedExamPlan) return `Exam Prep: ${focusedExamPlan.title}`
    if (!scopeRemId) return 'All Due Cards'
    const rem = allRems.find((r) => r.id === scopeRemId)
    return rem?.content || 'Selected Scope'
  }, [focusedExamPlan, allRems, scopeRemId])

  const remainingTotal = queue.length + sessionRequeue.length
  const reviewedCount = history.filter((h) => h.action === 'rated').length
  const forgotCount = history.filter(
    (h) => h.action === 'rated' && h.rating === 1,
  ).length

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-background">
      {/* Top Bar */}
      <div className="border-b px-4 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Button
            variant="ghost"
            size="sm"
            disabled={history.length === 0}
            onClick={() => void handleGoBack()}
            title="Previous card (Left Arrow)"
            className="gap-1.5"
          >
            <ArrowLeft className="size-4" />
            <span className="hidden sm:inline">
              {t(settings.language, 'review.previous')}
            </span>
          </Button>
          <span className="text-sm font-medium truncate">{scopeTitle}</span>
          {cramMode && (
            <span className="text-[11px] rounded border px-1.5 py-0.5 text-muted-foreground">
              Cram
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">
            {remainingTotal} left · {reviewedCount} done
          </span>
          <Button variant="ghost" size="icon" onClick={onExit} title="Exit (Esc)">
            <X className="size-4" />
          </Button>
        </div>
      </div>

      {/* Main Stage */}
      <div className="flex-1 overflow-y-auto flex items-center justify-center p-4 sm:p-8">
        {!currentCard ? (
          <div className="max-w-md w-full rounded-xl border bg-card p-6 text-center space-y-4">
            <CheckCircle2 className="size-10 mx-auto text-emerald-500" />
            <div className="space-y-1">
              <h2 className="text-lg font-semibold">
                {t(settings.language, 'review.queueComplete')}
              </h2>
              <p className="text-sm text-muted-foreground">
                Reviewed {reviewedCount} card{reviewedCount === 1 ? '' : 's'}
                {reviewedCount > 0 &&
                  ` (${Math.round(((reviewedCount - forgotCount) / reviewedCount) * 100)}% recalled)`}
                .
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {(focusedExamPlan || activeExamPlans.length > 0) && (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => setExtraNewLimit((prev) => prev + 10)}
                >
                  <Plus className="size-3.5" />
                  <span>Study Ahead (+10 New)</span>
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => {
                  setCramDoneIds(new Set())
                  setBuriedIds(new Set())
                  setSessionRequeue([])
                  setCramMode(true)
                }}
              >
                <Sparkles className="size-3.5" />
                <span>Cram All Cards</span>
              </Button>
              <Button size="sm" onClick={onExit}>
                {t(settings.language, 'review.backToNotes')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="max-w-2xl w-full space-y-5">
            <div className="rounded-xl border bg-card p-6 sm:p-8 shadow-sm space-y-6">
              {/* Card Header */}
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="truncate">
                    {breadcrumbs
                      .slice(0, -1)
                      .map((b) => b.content || 'Untitled')
                      .join(' / ') || 'Workspace'}
                  </span>
                  {activeExamForCard && (
                    <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-500 shrink-0">
                      <CalendarClock className="size-3" />
                      <span>
                        {activeExamForCard.title} ·{' '}
                        {Math.max(
                          1,
                          Math.ceil(
                            (activeExamForCard.examDate - renderNow) / 86_400_000,
                          ),
                        )}
                        d
                      </span>
                    </span>
                  )}
                  {requeueIdSet.has(currentCard.id) && (
                    <span className="rounded border px-1.5 py-0.5 text-[10px] text-amber-500 border-amber-500/40">
                      Re-learning
                    </span>
                  )}
                  {settings.scheduler.leechThreshold > 0 &&
                    currentCard.lapses >= settings.scheduler.leechThreshold && (
                      <span className="rounded border px-1.5 py-0.5 text-[10px] text-destructive border-destructive/40">
                        Leech ({currentCard.lapses})
                      </span>
                    )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span className="uppercase tracking-wider text-[10px] border rounded px-1.5 py-0.5">
                    {currentCard.cardType}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    title="Edit bullet (E)"
                    onClick={() => {
                      setEditDraft(currentRem?.content ?? '')
                      setEditing((prev) => !prev)
                    }}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    title="Hide / Bury card (B)"
                    onClick={handleBury}
                  >
                    <EyeOff className="size-3.5" />
                  </Button>
                </div>
              </div>

              {/* Edit in place or Card Prompt/Answer */}
              {editing ? (
                <div className="space-y-3">
                  <textarea
                    autoFocus
                    rows={3}
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    className="w-full rounded-md border bg-background p-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setEditing(false)}
                    >
                      Cancel
                    </Button>
                    <Button size="sm" onClick={() => void handleSaveEdit()}>
                      Save Bullet
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  <div className="text-lg sm:text-xl font-medium leading-relaxed whitespace-pre-wrap">
                    {currentCard.prompt}
                  </div>

                  {revealed && (
                    <div className="border-t pt-5 text-base sm:text-lg text-foreground/90 leading-relaxed whitespace-pre-wrap">
                      {currentCard.answer}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Action Buttons */}
            {!editing && (
              <div className="space-y-3">
                {!revealed ? (
                  <Button
                    className="w-full h-11 text-sm"
                    onClick={() => setRevealed(true)}
                  >
                    {t(settings.language, 'review.showAnswer')}
                    <kbd className="ml-2 rounded bg-primary-foreground/15 px-1.5 py-0.5 text-[11px]">
                      Space
                    </kbd>
                  </Button>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {ratingOptions.map((opt) => {
                      const labelKey =
                        opt.rating === 1
                          ? 'review.forgot'
                          : opt.rating === 2
                            ? 'review.hard'
                            : opt.rating === 3
                              ? 'review.good'
                              : 'review.easy'
                      return (
                        <button
                          key={opt.rating}
                          type="button"
                          onClick={() => void handleRate(opt.rating)}
                          className={cn(
                            'flex flex-col items-center justify-center rounded-lg border bg-card px-3 py-2.5 transition-colors hover:bg-accent cursor-pointer',
                            opt.rating === 1 && 'hover:border-destructive/60',
                            opt.rating === 3 && 'border-primary/40',
                          )}
                        >
                          <div className="flex items-center gap-1.5 text-sm font-medium">
                            <span>{t(settings.language, labelKey)}</span>
                            <kbd className="rounded border px-1 text-[10px] text-muted-foreground">
                              {opt.shortcut}
                            </kbd>
                          </div>
                          <span className="text-xs text-muted-foreground mt-0.5">
                            {opt.intervalLabel}
                            {opt.examClamped && ' · Final'}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}

                <div className="flex items-center justify-center gap-4 text-[11px] text-muted-foreground">
                  <span>
                    <kbd className="rounded border px-1">B</kbd> Hide card
                  </span>
                  <span>
                    <kbd className="rounded border px-1">←</kbd> Previous
                  </span>
                  <span>
                    <kbd className="rounded border px-1">E</kbd> Edit
                  </span>
                  {cramMode && (
                    <button
                      type="button"
                      onClick={() => setCramMode(false)}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      <RotateCcw className="size-3" />
                      <span>Due Only</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
