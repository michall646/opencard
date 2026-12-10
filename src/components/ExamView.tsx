import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  GraduationCap,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react'
import { AncestorContextBanner } from '@/components/AncestorContextBanner'
import { ClozeCardView } from '@/components/ClozeCardView'
import { FormattedText } from '@/components/FormattedText'
import { ImageOcclusionCanvas } from '@/components/ImageOcclusionCanvas'
import { StructuredCardList } from '@/components/StructuredCardList'
import { TableFlashcardView } from '@/components/TableFlashcardView'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ExamForecastChart } from '@/components/ExamForecastChart'
import { ScopePicker } from '@/components/ScopePicker'
import {
  buildStudyQueue,
  getExamPlanCards,
  recordCardReview,
} from '@/db/cardRepository'
import { db } from '@/db/database'
import {
  createExamPlan,
  deleteExamPlan,
  toggleExamPlanActive,
  updateExamPlanIntensity,
} from '@/db/examPlanRepository'
import {
  createAndStartExam,
  finishExam,
  markMissedCardsAsForgot,
  updateExamItem,
} from '@/db/examRepository'
import { useLiveQuery } from '@/db/useLiveQuery'
import { useAiConfig, useIsAiConfigured } from '@/lib/ai/config'
import { isAbortError } from '@/lib/ai/errors'
import {
  enrichExamItemsWithAiDistractors,
  gradeTypeInAnswerWithAi,
  type SemanticGradeResult,
} from '@/lib/ai/examAi'
import type { TeachBackScope } from '@/lib/ai/teachBack'
import {
  buildExamItems,
  isTypeInAnswerCorrect,
  type ExamCardFilter,
  type ExamModeOption,
} from '@/lib/examEngine'
import type { SupportedLocale } from '@/lib/settingsStore'
import { extractAncestorContext } from '@/lib/ancestorContext'
import { getRemColorConfig, resolveRemNoteColor } from '@/lib/remAppearance'
import {
  buildBreadcrumbs,
  collectSubtreeIds,
  getDisabledDeckRemIds,
  newId,
  todayIsoDate,
} from '@/lib/tree'
import { countTopLevelSteps, isChildCardType } from '@/lib/structuredCard'
import { cn } from '@/lib/utils'
import type {
  Card,
  Exam,
  ExamIntensity,
  ExamItem,
  ExamPlan,
  Rem,
} from '@/types/domain'

interface ExamViewProps {
  allRems: Rem[]
  allCards: Card[]
  examPlans: ExamPlan[]
  trackingEnabled?: boolean
  appLanguage?: SupportedLocale
  initialTab?: ExamTab
  activeTab?: ExamTab
  onTabChange?: (tab: ExamTab) => void
  initialQuizScopeIds?: string[]
  onStudyExamPlan: (plan: ExamPlan) => void
  onStartTeachBack?: (scope: TeachBackScope) => void
  onExit: () => void
}

type ExamTab = 'scheduler' | 'quiz'
type QuizScreen = 'builder' | 'runner' | 'results'

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function defaultExamDateStr(): string {
  const d = new Date()
  d.setDate(d.getDate() + 7)
  return todayIsoDate(d)
}

function parseEndOfDay(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1, 23, 59, 59, 999).getTime()
}

export const ExamView = memo(function ExamView({
  allRems,
  allCards,
  examPlans,
  trackingEnabled = true,
  appLanguage = 'en',
  initialTab = 'scheduler',
  activeTab: controlledActiveTab,
  onTabChange,
  initialQuizScopeIds = [],
  onStudyExamPlan,
  onStartTeachBack,
  onExit,
}: ExamViewProps) {
  const aiConfigured = useIsAiConfigured()
  const aiConfig = useAiConfig()
  const [internalTab, setInternalTab] = useState<ExamTab>(initialTab)
  const tab = controlledActiveTab ?? internalTab
  const setTab = (next: ExamTab) => {
    setInternalTab(next)
    onTabChange?.(next)
  }
  const [renderNow] = useState(() => Date.now())

  // Exam Scheduler Form State
  const [planTitle, setPlanTitle] = useState('')
  const [planDateStr, setPlanDateStr] = useState(defaultExamDateStr)
  const [planScopeIds, setPlanScopeIds] = useState<string[]>([])
  const [planIntensity, setPlanIntensity] = useState<ExamIntensity>('intensive')

  // Practice Quiz State
  const [quizScreen, setQuizScreen] = useState<QuizScreen>('builder')
  const [selectedScopeIds, setSelectedScopeIds] =
    useState<string[]>(initialQuizScopeIds)
  const [filter, setFilter] = useState<ExamCardFilter>('all')
  const [mode, setMode] = useState<ExamModeOption>('mixed')
  const [questionLimit, setQuestionLimit] = useState(10)
  const [timeLimitSec, setTimeLimitSec] = useState<number | null>(null)
  const [activeExam, setActiveExam] = useState<Exam | null>(null)
  const [items, setItems] = useState<ExamItem[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [recallRevealed, setRecallRevealed] = useState(false)
  const [orderedRevealCount, setOrderedRevealCount] = useState(0)
  const [typeInDraft, setTypeInDraft] = useState('')
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(null)
  const [srsAppliedCount, setSrsAppliedCount] = useState<number | null>(null)
  const [aiSemanticGrading, setAiSemanticGrading] = useState(false)
  const [aiSmartDistractors, setAiSmartDistractors] = useState(false)
  const [aiIncludeScenarios, setAiIncludeScenarios] = useState(false)
  const [preparingAiQuiz, setPreparingAiQuiz] = useState(false)
  const [gradingTypeIn, setGradingTypeIn] = useState(false)
  const [aiQuizNotice, setAiQuizNotice] = useState<string | null>(null)
  const [aiGradesByItemId, setAiGradesByItemId] = useState<
    Record<string, SemanticGradeResult>
  >({})
  const itemShownAtRef = useRef<number>(0)
  const aiAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => {
      aiAbortRef.current?.abort()
      aiAbortRef.current = null
    }
  }, [])

  const pastExams = useLiveQuery<Exam[]>(
    () => db.exams.orderBy('startedAt').reverse().limit(8).toArray(),
    [],
    [],
  )

  const sortedPlans = useMemo(
    () => [...examPlans].sort((a, b) => a.examDate - b.examDate),
    [examPlans],
  )

  const formScopeCards = useMemo(
    () => getExamPlanCards(allRems, allCards, planScopeIds),
    [allRems, allCards, planScopeIds],
  )

  const formExamDateMs = useMemo(
    () => (planDateStr ? parseEndOfDay(planDateStr) : renderNow),
    [planDateStr, renderNow],
  )

  const availableMatchingCount = useMemo(() => {
    const disabledRemIds = getDisabledDeckRemIds(allRems)
    let allowedRemIds: Set<string> | null = null
    if (selectedScopeIds.length > 0) {
      allowedRemIds = new Set<string>()
      for (const id of selectedScopeIds) {
        for (const subId of collectSubtreeIds(allRems, id)) {
          allowedRemIds.add(subId)
        }
      }
    }
    return allCards.filter((c) => {
      if (c.deletedAt !== null || c.suspended || disabledRemIds.has(c.remId)) {
        return false
      }
      if (allowedRemIds && !allowedRemIds.has(c.remId)) return false
      if (filter === 'weak') return c.lapses > 0 || c.fsrsState === 'relearning'
      if (filter === 'new') return c.fsrsState === 'new' || c.reps === 0
      return true
    }).length
  }, [allRems, allCards, selectedScopeIds, filter])

  const currentItem = items[currentIndex] ?? null
  const currentItemCard = useMemo(
    () =>
      currentItem
        ? allCards.find((c) => c.id === currentItem.cardId) ?? null
        : null,
    [allCards, currentItem],
  )
  const cardById = useMemo(
    () => new Map(allCards.map((c) => [c.id, c])),
    [allCards],
  )
  const remMap = useMemo(
    () => new Map(allRems.map((r) => [r.id, r])),
    [allRems],
  )
  const currentItemRem = useMemo(
    () =>
      currentItemCard ? remMap.get(currentItemCard.remId) ?? null : null,
    [currentItemCard, remMap],
  )
  const currentItemAncestors = useMemo(
    () =>
      currentItemCard
        ? extractAncestorContext(allRems, currentItemCard.remId)
        : [],
    [allRems, currentItemCard],
  )
  const currentItemNoteColor = useMemo(
    () =>
      currentItemCard ? resolveRemNoteColor(allRems, currentItemCard.remId) : null,
    [allRems, currentItemCard],
  )
  const currentItemColorCfg = getRemColorConfig(currentItemNoteColor)

  useEffect(() => {
    if (tab === 'quiz' && quizScreen === 'runner' && currentItem) {
      itemShownAtRef.current = Date.now()
    }
  }, [tab, quizScreen, currentIndex, currentItem])

  const handleFinishExam = useCallback(async () => {
    if (!activeExam) return
    if (trackingEnabled) {
      const updated = await finishExam(activeExam.id, items)
      if (updated) setActiveExam(updated)
    } else {
      const correctCount = items.filter((item) => item.isCorrect === true).length
      const score =
        items.length > 0 ? Math.round((correctCount / items.length) * 100) : 0
      setActiveExam({
        ...activeExam,
        score,
        completedAt: Date.now(),
      })
    }
    setQuizScreen('results')
  }, [activeExam, items, trackingEnabled])

  useEffect(() => {
    if (tab !== 'quiz' || quizScreen !== 'runner' || secondsRemaining === null) {
      return
    }
    const timer = window.setInterval(() => {
      setSecondsRemaining((prev) => {
        if (prev === null) return null
        if (prev <= 1) {
          window.clearInterval(timer)
          void handleFinishExam()
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [tab, quizScreen, secondsRemaining, handleFinishExam])

  async function handleCreatePlan(e: React.FormEvent) {
    e.preventDefault()
    if (!planDateStr || planScopeIds.length === 0) return
    await createExamPlan({
      title: planTitle || 'Upcoming Exam',
      examDate: parseEndOfDay(planDateStr),
      scopeRemIds: planScopeIds,
      intensity: planIntensity,
    })
    setPlanTitle('')
    setPlanScopeIds([])
  }

  async function startExam(explicitCardIds?: string[]) {
    if (preparingAiQuiz) return
    aiAbortRef.current?.abort()
    aiAbortRef.current = null

    const scopeLabel =
      explicitCardIds && explicitCardIds.length > 0
        ? 'Mistake Retest'
        : selectedScopeIds.length === 0
          ? 'Workspace Quiz'
          : selectedScopeIds
              .map(
                (id) =>
                  allRems.find((r) => r.id === id)?.content || 'Untitled',
              )
              .slice(0, 2)
              .join(', ')

    const limit = explicitCardIds ? explicitCardIds.length : questionLimit
    let created: { exam: Exam; items: ExamItem[] } | null = null

    if (trackingEnabled) {
      created = await createAndStartExam({
        title: scopeLabel,
        allRems,
        allCards,
        scopeRemIds: selectedScopeIds,
        filter,
        mode,
        questionLimit: limit,
        timeLimitSec,
        explicitCardIds,
      })
    } else {
      const examId = newId()
      const rawItems = buildExamItems({
        examId,
        allRems,
        allCards,
        scopeRemIds: selectedScopeIds,
        filter,
        mode,
        questionLimit: limit,
        explicitCardIds,
      })
      if (rawItems.length > 0) {
        created = {
          exam: {
            id: examId,
            title: scopeLabel,
            scopeRemIds: selectedScopeIds,
            questionLimit: rawItems.length,
            timeLimitSec,
            score: null,
            startedAt: Date.now(),
            completedAt: null,
          },
          items: rawItems.map((item) => ({
            ...item,
            id: newId(),
          })),
        }
      }
    }

    if (!created) return

    let finalItems = created.items
    let nextNotice: string | null = null
    const shouldEnrichMc =
      aiConfigured &&
      aiSmartDistractors &&
      (mode === 'multiple_choice' || mode === 'mixed')

    if (shouldEnrichMc) {
      const controller = new AbortController()
      aiAbortRef.current = controller
      setPreparingAiQuiz(true)
      try {
        const enriched = await enrichExamItemsWithAiDistractors(
          {
            items: created.items,
            allCards,
            allRems,
            quizMode: mode,
            includeScenarios: aiIncludeScenarios,
            config: aiConfig,
            appLanguage,
          },
          controller.signal,
        )
        finalItems = enriched.items
        if (enriched.enrichedCount > 0 && trackingEnabled) {
          for (let idx = 0; idx < finalItems.length; idx++) {
            const updated = finalItems[idx]
            const orig = created.items[idx]
            if (
              updated.choices !== orig.choices ||
              updated.prompt !== orig.prompt ||
              updated.mode !== orig.mode
            ) {
              await updateExamItem(updated.id, {
                choices: updated.choices,
                prompt: updated.prompt,
                mode: updated.mode,
              })
            }
          }
        }
        if (enriched.usedFallback) {
          nextNotice =
            enriched.fallbackReason === 'offline'
              ? 'Offline — using local multiple-choice distractors.'
              : 'AI distractors unavailable — using local choices.'
        } else if (enriched.skippedPrivateCount > 0) {
          nextNotice = `${enriched.skippedPrivateCount} #private card${enriched.skippedPrivateCount === 1 ? '' : 's'} kept local.`
        }
      } catch (err) {
        if (isAbortError(err)) {
          nextNotice = 'Skipped AI distractors — using local choices.'
        } else {
          nextNotice = 'AI distractors unavailable — using local choices.'
        }
      } finally {
        if (aiAbortRef.current === controller) {
          aiAbortRef.current = null
        }
        setPreparingAiQuiz(false)
      }
    }

    setActiveExam(created.exam)
    setItems(finalItems)
    setAiGradesByItemId({})
    setAiQuizNotice(nextNotice)
    setGradingTypeIn(false)
    setCurrentIndex(0)
    setRecallRevealed(false)
    setOrderedRevealCount(0)
    setTypeInDraft('')
    setSecondsRemaining(created.exam.timeLimitSec)
    setSrsAppliedCount(null)
    setQuizScreen('runner')
  }

  function jumpToQuestion(idx: number) {
    const target = items[idx]
    if (!target) return
    aiAbortRef.current?.abort()
    aiAbortRef.current = null
    setGradingTypeIn(false)
    setCurrentIndex(idx)
    setRecallRevealed(target.isCorrect !== null)
    setOrderedRevealCount(0)
    setTypeInDraft(target.userAnswer ?? '')
  }

  async function handleTypeInSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!currentItem || gradingTypeIn) return

    if (!aiConfigured || !aiSemanticGrading) {
      const correct = isTypeInAnswerCorrect(
        typeInDraft,
        currentItem.expectedAnswer,
      )
      await recordAnswer(typeInDraft, correct)
      return
    }

    aiAbortRef.current?.abort()
    const controller = new AbortController()
    aiAbortRef.current = controller
    setGradingTypeIn(true)

    try {
      const result = await gradeTypeInAnswerWithAi(
        {
          prompt: currentItem.prompt,
          expectedAnswer: currentItem.expectedAnswer,
          userAnswer: typeInDraft,
          card: currentItemCard,
          allRems,
          config: aiConfig,
          appLanguage,
        },
        controller.signal,
      )
      setAiGradesByItemId((prev) => ({
        ...prev,
        [currentItem.id]: result,
      }))
      await recordAnswer(typeInDraft, result.verdict === 'correct', false)
    } catch (err) {
      if (!isAbortError(err)) {
        const fallbackCorrect = isTypeInAnswerCorrect(
          typeInDraft,
          currentItem.expectedAnswer,
        )
        setAiGradesByItemId((prev) => ({
          ...prev,
          [currentItem.id]: {
            verdict: fallbackCorrect ? 'correct' : 'incorrect',
            explanation: 'Graded locally using text matching.',
            usedFallback: true,
            fallbackReason: 'error',
          },
        }))
        await recordAnswer(typeInDraft, fallbackCorrect, false)
      }
    } finally {
      if (aiAbortRef.current === controller) {
        aiAbortRef.current = null
      }
      setGradingTypeIn(false)
    }
  }

  async function recordAnswer(
    userAnswer: string,
    isCorrect: boolean,
    advanceNext = true,
  ) {
    if (!currentItem) return
    const elapsed = Math.max(0, Date.now() - itemShownAtRef.current)
    const patch = {
      userAnswer,
      isCorrect,
      timeMs: currentItem.timeMs + elapsed,
    }

    setItems((prev) =>
      prev.map((item, idx) =>
        idx === currentIndex ? { ...item, ...patch } : item,
      ),
    )
    if (trackingEnabled) {
      await updateExamItem(currentItem.id, patch)
    }

    if (advanceNext && currentIndex + 1 < items.length) {
      jumpToQuestion(currentIndex + 1)
    }
  }

  async function toggleFlag() {
    if (!currentItem) return
    const flagged = !currentItem.flagged
    setItems((prev) =>
      prev.map((item, idx) =>
        idx === currentIndex ? { ...item, flagged } : item,
      ),
    )
    if (trackingEnabled) {
      await updateExamItem(currentItem.id, { flagged })
    }
  }

  const topicBreakdown = useMemo(() => {
    const cardMap = new Map(allCards.map((c) => [c.id, c]))
    const stats = new Map<string, { title: string; correct: number; total: number }>()

    for (const item of items) {
      const card = cardMap.get(item.cardId)
      const trail = card ? buildBreadcrumbs(allRems, card.remId) : []
      const doc = trail.find((r) => r.type === 'document')
      const key = doc?.id ?? 'workspace'
      const title = doc?.content || 'Workspace'
      const entry = stats.get(key) ?? { title, correct: 0, total: 0 }
      entry.total += 1
      if (item.isCorrect === true) entry.correct += 1
      stats.set(key, entry)
    }

    return [...stats.values()]
  }, [items, allCards, allRems])

  const missedCardIds = useMemo(
    () => items.filter((i) => i.isCorrect !== true).map((i) => i.cardId),
    [items],
  )

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-background">
      {/* Header */}
      <div className="border-b px-3 sm:px-4 py-2 sm:py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <div className="hidden sm:flex items-center gap-2 shrink-0">
            <GraduationCap className="size-4 text-muted-foreground shrink-0" />
            <span className="text-sm font-medium">Exam Mode</span>
          </div>

          <div className="grid grid-cols-2 sm:flex flex-1 sm:flex-initial items-center rounded-md border bg-muted/40 p-0.5 text-xs min-w-0">
            <button
              type="button"
              onClick={() => setTab('scheduler')}
              className={cn(
                'rounded px-2.5 py-1.5 sm:py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer text-center',
                tab === 'scheduler'
                  ? 'bg-background text-foreground font-medium shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              Exam Scheduler
            </button>
            <button
              type="button"
              onClick={() => setTab('quiz')}
              className={cn(
                'rounded px-2.5 py-1.5 sm:py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer text-center',
                tab === 'quiz'
                  ? 'bg-background text-foreground font-medium shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              Practice Quiz
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {tab === 'quiz' && quizScreen === 'runner' && secondsRemaining !== null && (
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium tabular-nums',
                secondsRemaining <= 60 && 'border-destructive text-destructive',
              )}
            >
              <Clock className="size-3.5" />
              {formatTimer(secondsRemaining)}
            </span>
          )}
          {tab === 'quiz' && quizScreen === 'runner' && (
            <Button
              size="sm"
              className="h-9 sm:h-8"
              onClick={() => void handleFinishExam()}
            >
              Finish Quiz
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="size-9 sm:size-8"
            onClick={onExit}
            aria-label="Exit Exam Mode"
            title="Exit Exam Mode"
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-3.5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:p-8">
        {tab === 'scheduler' && (
          <div className="max-w-3xl mx-auto space-y-6">
            {/* Create Exam Schedule */}
            <form
              onSubmit={handleCreatePlan}
              className="rounded-xl border bg-card p-4 sm:p-6 space-y-4"
            >
              <div className="space-y-1">
                <h2 className="text-lg font-semibold">Schedule an Exam</h2>
                <p className="text-xs text-muted-foreground">
                  Alters the FSRS spaced repetition algorithm for selected notes so
                  cards are reviewed more frequently and never scheduled past your
                  exam date.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    Exam Name
                  </span>
                  <input
                    value={planTitle}
                    onChange={(e) => setPlanTitle(e.target.value)}
                    placeholder="e.g., Neuroanatomy Midterm"
                    className="w-full h-10 rounded-md border bg-background px-3 py-2 text-base sm:text-sm outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    Exam Date
                  </span>
                  <input
                    type="date"
                    required
                    value={planDateStr}
                    min={todayIsoDate()}
                    onChange={(e) => setPlanDateStr(e.target.value)}
                    className="w-full h-10 rounded-md border bg-background px-3 py-2 text-base sm:text-sm outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  Study Intensity (FSRS target retention &amp; interval cap)
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      ['standard', 'Standard (93%)', 'Balanced intervals'],
                      ['intensive', 'Intensive (95%)', 'More frequent reviews'],
                      ['cram', 'Cram (97%)', 'Tight pre-exam drills'],
                    ] as const
                  ).map(([val, label, desc]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setPlanIntensity(val)}
                      className={cn(
                        'rounded-lg border p-2.5 text-left transition-colors cursor-pointer',
                        planIntensity === val
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background hover:bg-accent',
                      )}
                    >
                      <div className="text-xs font-medium">{label}</div>
                      <div
                        className={cn(
                          'text-[11px] sm:text-[10px]',
                          planIntensity === val
                            ? 'text-primary-foreground/80'
                            : 'text-muted-foreground',
                        )}
                      >
                        {desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <ScopePicker
                allRems={allRems}
                allCards={allCards}
                selectedIds={planScopeIds}
                onChange={setPlanScopeIds}
                required
                label="Folders / Documents"
              />

              <ExamForecastChart
                cards={formScopeCards}
                examDate={formExamDateMs}
                intensity={planIntensity}
                now={renderNow}
              />

              <Button
                type="submit"
                disabled={!planDateStr || planScopeIds.length === 0}
                className="gap-1.5 w-full sm:w-auto"
              >
                <Plus className="size-4" />
                <span>Create Exam Schedule</span>
              </Button>
            </form>

            {/* Scheduled Exams List */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1">
                Scheduled Exams ({sortedPlans.length})
              </h3>

              {sortedPlans.length === 0 ? (
                <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                  No exams scheduled yet. Add an exam date above to boost review
                  frequency before your test.
                </div>
              ) : (
                sortedPlans.map((plan) => {
                  const daysLeft = Math.ceil(
                    (plan.examDate - renderNow) / 86_400_000,
                  )
                  const scopeCards = getExamPlanCards(
                    allRems,
                    allCards,
                    plan.scopeRemIds,
                  )
                  const examDueQueue = buildStudyQueue({
                    allRems,
                    allCards,
                    focusedExamPlan: plan,
                    now: renderNow,
                  })
                  const dailyPace =
                    daysLeft > 0
                      ? Math.ceil(scopeCards.length / daysLeft)
                      : scopeCards.length

                  return (
                    <div
                      key={plan.id}
                      className={cn(
                        'rounded-xl border bg-card p-4 sm:p-5 space-y-4 min-w-0',
                        !plan.isActive && 'opacity-70',
                      )}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="font-semibold text-base break-words">
                              {plan.title}
                            </h4>
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium shrink-0',
                                daysLeft <= 0
                                  ? 'border-destructive/50 text-destructive'
                                  : daysLeft <= 3
                                    ? 'border-amber-500/50 text-amber-500'
                                    : 'text-muted-foreground',
                              )}
                            >
                              <CalendarClock className="size-3" />
                              {daysLeft <= 0
                                ? 'Exam day / passed'
                                : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {new Date(plan.examDate).toLocaleDateString()} ·{' '}
                            {scopeCards.length} cards in scope ·{' '}
                            {examDueQueue.length} due now · ~{dailyPace}/day pace
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          <select
                            aria-label="Exam intensity"
                            value={plan.intensity}
                            onChange={(e) =>
                              void updateExamPlanIntensity(
                                plan.id,
                                e.target.value as ExamIntensity,
                              )
                            }
                            className="h-9 sm:h-8 rounded-md border bg-background px-2.5 sm:px-2 py-1 text-base sm:text-xs outline-none"
                          >
                            <option value="standard">Standard (93%)</option>
                            <option value="intensive">Intensive (95%)</option>
                            <option value="cram">Cram (97%)</option>
                          </select>

                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-9 sm:size-8"
                            title={
                              plan.isActive
                                ? 'Pause exam schedule'
                                : 'Activate exam schedule'
                            }
                            onClick={() => void toggleExamPlanActive(plan.id)}
                          >
                            {plan.isActive ? (
                              <Pause className="size-3.5" />
                            ) : (
                              <Play className="size-3.5" />
                            )}
                          </Button>

                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-9 sm:size-8 text-muted-foreground hover:text-destructive"
                            title="Delete exam schedule"
                            onClick={() => void deleteExamPlan(plan.id)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </div>

                      <ExamForecastChart
                        cards={scopeCards}
                        examDate={plan.examDate}
                        intensity={plan.intensity}
                        now={renderNow}
                        compact
                      />

                      {plan.scopeRemIds.length === 0 && (
                        <div className="rounded-md border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                          No scope assigned — assign folders or documents in
                          Flashcards → Exams.
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          disabled={scopeCards.length === 0}
                          onClick={() => onStudyExamPlan(plan)}
                          className="gap-1.5"
                        >
                          <BookOpen className="size-3.5" />
                          <span>
                            Study Exam Queue ({examDueQueue.length} due)
                          </span>
                        </Button>

                        <Button
                          variant="outline"
                          size="sm"
                          disabled={scopeCards.length === 0}
                          onClick={() => {
                            setSelectedScopeIds(plan.scopeRemIds)
                            setTab('quiz')
                            setQuizScreen('builder')
                          }}
                        >
                          Run Practice Quiz
                        </Button>

                        {aiConfigured && onStartTeachBack && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid="exam-scheduler-teach-back-btn"
                            disabled={scopeCards.length === 0}
                            onClick={() =>
                              onStartTeachBack({
                                kind: 'exam_plan',
                                examPlan: plan,
                              })
                            }
                            className="gap-1.5"
                          >
                            <GraduationCap className="size-3.5 text-primary" />
                            <span>Teach-Back</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        )}

        {tab === 'quiz' && quizScreen === 'builder' && (
          <div className="max-w-2xl mx-auto space-y-6">
            <div className="rounded-xl border bg-card p-4 sm:p-6 space-y-5">
              <div className="space-y-1">
                <h2 className="hidden sm:block text-lg font-semibold">Practice Quiz</h2>
                <p className="text-xs text-muted-foreground">
                  {availableMatchingCount} matching active card
                  {availableMatchingCount === 1 ? '' : 's'} available.
                </p>
              </div>

              <ScopePicker
                allRems={allRems}
                selectedIds={selectedScopeIds}
                onChange={setSelectedScopeIds}
                label="Scope (leave empty for entire workspace)"
              />

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-muted-foreground">
                    Card Filter
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['all', 'All'],
                        ['weak', 'Weak'],
                        ['new', 'New'],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setFilter(val)}
                        className={cn(
                          'rounded-md border py-2 sm:py-1.5 text-xs font-medium transition-colors cursor-pointer',
                          filter === val
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-background text-muted-foreground hover:bg-accent',
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-muted-foreground">
                    Question Format
                  </span>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        ['mixed', 'Mixed'],
                        ['multiple_choice', 'Multiple Choice'],
                        ['type_in', 'Type-in'],
                        ['recall', 'Active Recall'],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setMode(val)}
                        className={cn(
                          'rounded-md border px-1.5 py-2 sm:py-1.5 text-xs font-medium transition-colors cursor-pointer',
                          mode === val
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-background text-muted-foreground hover:bg-accent',
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-muted-foreground">
                    Questions
                  </span>
                  <div className="grid grid-cols-4 gap-1">
                    {[5, 10, 20, 50].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setQuestionLimit(cnt)}
                        className={cn(
                          'rounded-md border py-2 sm:py-1.5 text-xs font-medium transition-colors cursor-pointer',
                          questionLimit === cnt
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-background text-muted-foreground hover:bg-accent',
                        )}
                      >
                        {cnt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-muted-foreground">
                    Time Limit
                  </span>
                  <div className="grid grid-cols-4 gap-1">
                    {[
                      { label: 'None', sec: null },
                      { label: '5m', sec: 300 },
                      { label: '15m', sec: 900 },
                      { label: '30m', sec: 1800 },
                    ].map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setTimeLimitSec(opt.sec)}
                        className={cn(
                          'rounded-md border py-2 sm:py-1.5 text-xs font-medium transition-colors cursor-pointer',
                          timeLimitSec === opt.sec
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-background text-muted-foreground hover:bg-accent',
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {aiConfigured && mode !== 'recall' && (
                <div className="rounded-lg border bg-muted/20 p-3.5 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <Sparkles className="size-3.5 text-primary" />
                    <span>AI Quiz Enhancements</span>
                  </div>
                  <div className="space-y-2">
                    {(mode === 'type_in' || mode === 'mixed') && (
                      <label className="flex items-start gap-2.5 py-0.5 text-xs cursor-pointer">
                        <Checkbox
                          data-testid="exam-ai-semantic-toggle"
                          checked={aiSemanticGrading}
                          onCheckedChange={(v) =>
                            setAiSemanticGrading(Boolean(v))
                          }
                          className="mt-0.5"
                        />
                        <div className="space-y-0.5">
                          <div className="font-medium text-foreground">
                            AI Semantic Grading (type-in)
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            Grade by conceptual meaning with Correct / Partial /
                            Incorrect feedback and nuance notes.
                          </div>
                        </div>
                      </label>
                    )}

                    {(mode === 'multiple_choice' || mode === 'mixed') && (
                      <div className="space-y-2">
                        <label className="flex items-start gap-2.5 py-0.5 text-xs cursor-pointer">
                          <Checkbox
                            data-testid="exam-ai-distractors-toggle"
                            checked={aiSmartDistractors}
                            onCheckedChange={(v) => {
                              const next = Boolean(v)
                              setAiSmartDistractors(next)
                              if (!next) setAiIncludeScenarios(false)
                            }}
                            className="mt-0.5"
                          />
                          <div className="space-y-0.5">
                            <div className="font-medium text-foreground">
                              AI Smart Distractors
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              Enrich sparse multiple-choice pools with plausible
                              domain distractors.
                            </div>
                          </div>
                        </label>

                        {aiSmartDistractors && (
                          <label className="flex items-start gap-2.5 py-0.5 text-xs pl-6 cursor-pointer">
                            <Checkbox
                              data-testid="exam-ai-scenarios-toggle"
                              checked={aiIncludeScenarios}
                              onCheckedChange={(v) =>
                                setAiIncludeScenarios(Boolean(v))
                              }
                              className="mt-0.5"
                            />
                            <div className="space-y-0.5">
                              <div className="font-medium text-foreground">
                                Application-style scenarios
                              </div>
                              <div className="text-[11px] text-muted-foreground">
                                Reframe prompts into short applied questions.
                              </div>
                            </div>
                          </label>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2">
                <Button
                  className="flex-1 h-10 sm:h-9 gap-1.5"
                  disabled={availableMatchingCount === 0 || preparingAiQuiz}
                  onClick={() => void startExam()}
                >
                  {preparingAiQuiz ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      <span>Preparing AI Quiz...</span>
                    </>
                  ) : (
                    (() => {
                      const count = Math.min(questionLimit, availableMatchingCount)
                      return `Start Quiz (${count} ${count === 1 ? 'question' : 'questions'})`
                    })()
                  )}
                </Button>
                {preparingAiQuiz && (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 sm:h-9"
                    onClick={() => aiAbortRef.current?.abort()}
                  >
                    Skip AI
                  </Button>
                )}
              </div>
              {!trackingEnabled && (
                <p className="text-[11px] text-muted-foreground text-center">
                  Quiz history &amp; review logging are paused in Stats &amp;
                  Privacy settings.
                </p>
              )}
            </div>

            {pastExams.length > 0 && (
              <div className="rounded-xl border bg-card p-4 sm:p-5 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Recent Quizzes
                </h3>
                <div className="divide-y">
                  {pastExams.map((ex) => (
                    <div
                      key={ex.id}
                      className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm min-w-0"
                    >
                      <div className="min-w-0">
                        <span className="font-medium break-words">
                          {ex.title}
                        </span>
                        <span className="ml-2 text-xs text-muted-foreground whitespace-nowrap">
                          {ex.questionLimit} questions
                        </span>
                      </div>
                      <span className="text-xs font-medium shrink-0">
                        {ex.score !== null ? `${ex.score}%` : 'In progress'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'quiz' && quizScreen === 'runner' && currentItem && (
          <div className="max-w-2xl mx-auto space-y-4 sm:space-y-5">
            {aiQuizNotice && (
              <div className="rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground flex items-center justify-between gap-2">
                <span>{aiQuizNotice}</span>
                <button
                  type="button"
                  onClick={() => setAiQuizNotice(null)}
                  className="p-1 -mr-1 text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                  aria-label="Dismiss notice"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            )}

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 sm:flex-wrap">
              {items.map((item, idx) => {
                const aiGrade = aiGradesByItemId[item.id]
                const isPartial = aiGrade?.verdict === 'partial'
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => jumpToQuestion(idx)}
                    className={cn(
                      'relative size-9 sm:size-8 shrink-0 rounded-md border text-xs font-medium transition-colors cursor-pointer',
                      idx === currentIndex && 'ring-2 ring-ring',
                      isPartial
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : item.isCorrect !== null
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-card text-muted-foreground hover:bg-accent',
                    )}
                  >
                    {idx + 1}
                    {item.flagged && (
                      <span className="absolute -top-1 -right-1 size-2 rounded-full bg-amber-500" />
                    )}
                  </button>
                )
              })}
            </div>

            <div className="rounded-xl border bg-card p-4 sm:p-8 space-y-5 sm:space-y-6 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  Question {currentIndex + 1} of {items.length} ·{' '}
                  {currentItem.mode.replace('_', ' ')}
                </span>
                <button
                  type="button"
                  onClick={() => void toggleFlag()}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2.5 py-1.5 sm:px-2 sm:py-1 hover:bg-accent cursor-pointer',
                    currentItem.flagged && 'text-amber-500 font-medium',
                  )}
                >
                  <Flag className="size-3.5" />
                  <span>{currentItem.flagged ? 'Flagged' : 'Flag'}</span>
                </button>
              </div>

              <AncestorContextBanner ancestors={currentItemAncestors} />

              <div
                className={cn(
                  'text-base sm:text-xl leading-relaxed min-w-0 break-words',
                  currentItemCard?.cardType === 'cloze'
                    ? 'font-normal'
                    : 'font-medium',
                  currentItemCard?.cardType !== 'cloze' &&
                    (!currentItemCard ||
                      !isChildCardType(currentItemCard.cardType)) &&
                    'whitespace-pre-wrap',
                )}
              >
                {currentItemCard?.cardType === 'table' &&
                currentItemCard.tableMeta ? (
                  <TableFlashcardView
                    card={currentItemCard}
                    revealed={recallRevealed || currentItem.mode !== 'recall'}
                    compact={currentItem.mode !== 'recall'}
                    accentColor={currentItemNoteColor}
                  />
                ) : currentItemCard?.cardType === 'image_occlusion' &&
                currentItemCard.occlusion ? (
                  <div className="flex justify-center">
                    <ImageOcclusionCanvas
                      occlusion={currentItemCard.occlusion}
                      revealed={recallRevealed}
                      accentColor={currentItemNoteColor}
                    />
                  </div>
                ) : currentItemCard?.cardType === 'cloze' ? (
                  <ClozeCardView
                    sourceText={
                      currentItem.prompt === currentItemCard.prompt
                        ? currentItemRem?.content
                        : undefined
                    }
                    prompt={currentItem.prompt}
                    answer={currentItem.expectedAnswer}
                    clozeIndex={currentItemCard.clozeIndex}
                    revealed={
                      recallRevealed || Boolean(aiGradesByItemId[currentItem.id])
                    }
                    accentColor={currentItemNoteColor}
                  />
                ) : currentItemCard &&
                  isChildCardType(currentItemCard.cardType) &&
                  currentItemCard.direction === 'reverse' ? (
                  <div className="space-y-2.5">
                    <div className="text-xs font-medium text-muted-foreground">
                      Recall the parent concept for these items:
                    </div>
                    <div className="rounded-lg border bg-muted/25 px-3.5 sm:px-4 py-3 text-base sm:text-lg font-medium leading-relaxed">
                      <StructuredCardList
                        items={currentItemCard.items}
                        fallbackText={currentItem.prompt}
                        variant={currentItemCard.cardType}
                        accentColor={currentItemNoteColor}
                      />
                    </div>
                  </div>
                ) : (
                  <FormattedText text={currentItem.prompt} interactive={false} />
                )}
              </div>

              {currentItem.mode === 'multiple_choice' && currentItem.choices && (
                <div className="space-y-2">
                  {currentItem.choices.map((choice, idx) => {
                    const selected = currentItem.userAnswer === choice
                    return (
                      <button
                        key={choice}
                        type="button"
                        onClick={() =>
                          void recordAnswer(
                            choice,
                            choice === currentItem.expectedAnswer,
                          )
                        }
                        className={cn(
                          'w-full flex items-center gap-3 rounded-lg border px-3.5 sm:px-4 py-3 text-left text-sm transition-colors cursor-pointer min-w-0',
                          selected
                            ? currentItemColorCfg
                              ? cn(currentItemColorCfg.badgeBgClass, 'font-medium')
                              : 'border-primary bg-primary/10 font-medium'
                            : 'bg-background hover:bg-accent',
                        )}
                      >
                        <span className="hidden sm:flex size-6 rounded border items-center justify-center text-xs text-muted-foreground shrink-0">
                          {idx + 1}
                        </span>
                        <span className="min-w-0 flex-1 break-words">
                          <FormattedText text={choice} interactive={false} />
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}

              {currentItem.mode === 'type_in' && (() => {
                const semanticGrade = aiGradesByItemId[currentItem.id]
                const isLastQuestion = currentIndex >= items.length - 1
                return (
                  <div className="space-y-3">
                    <form
                      onSubmit={(e) => void handleTypeInSubmit(e)}
                      className="space-y-3"
                    >
                      <input
                        key={currentItem.id}
                        autoFocus
                        disabled={gradingTypeIn}
                        value={typeInDraft}
                        onChange={(e) => setTypeInDraft(e.target.value)}
                        placeholder="Type your answer and press Enter..."
                        className="w-full h-11 sm:h-10 rounded-lg border bg-background px-3.5 py-2.5 text-base sm:text-sm outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="submit"
                          size="sm"
                          disabled={gradingTypeIn}
                          className="gap-1.5"
                        >
                          {gradingTypeIn && (
                            <Loader2 className="size-3.5 animate-spin" />
                          )}
                          <span>
                            {gradingTypeIn
                              ? 'Grading...'
                              : semanticGrade
                                ? 'Re-grade Answer'
                                : 'Submit Answer'}
                          </span>
                        </Button>
                        {aiConfigured && aiSemanticGrading && !semanticGrade && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                            <Sparkles className="size-3 text-primary" />
                            Semantic grading on
                          </span>
                        )}
                      </div>
                    </form>

                    {semanticGrade && (
                      <div
                        data-testid="semantic-grade-feedback"
                        className="rounded-lg border bg-muted/25 p-3.5 space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize',
                              semanticGrade.verdict === 'correct'
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                : semanticGrade.verdict === 'partial'
                                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                  : 'border-destructive/40 bg-destructive/10 text-destructive',
                            )}
                          >
                            {semanticGrade.verdict === 'correct' ? (
                              <CheckCircle2 className="size-3" />
                            ) : semanticGrade.verdict === 'partial' ? (
                              <Sparkles className="size-3" />
                            ) : (
                              <XCircle className="size-3" />
                            )}
                            {semanticGrade.verdict}
                          </span>
                          {semanticGrade.usedFallback && (
                            <span className="text-[11px] text-muted-foreground">
                              Local check (
                              {semanticGrade.fallbackReason === 'offline'
                                ? 'offline'
                                : semanticGrade.fallbackReason === 'private'
                                  ? '#private card'
                                  : 'AI unavailable'}
                              )
                            </span>
                          )}
                        </div>
                        <p className="text-foreground leading-relaxed">
                          {semanticGrade.explanation}
                        </p>
                        {semanticGrade.missedNuance && (
                          <p className="text-muted-foreground">
                            Missed nuance: {semanticGrade.missedNuance}
                          </p>
                        )}
                        {semanticGrade.verdict !== 'correct' && (
                          <div className="pt-1 border-t text-muted-foreground">
                            <span>Expected: </span>
                            <span className="text-foreground">
                              <FormattedText
                                text={currentItem.expectedAnswer}
                                interactive={false}
                              />
                            </span>
                          </div>
                        )}
                        <div className="pt-1 flex justify-end">
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              if (isLastQuestion) {
                                void handleFinishExam()
                              } else {
                                jumpToQuestion(currentIndex + 1)
                              }
                            }}
                          >
                            {isLastQuestion ? 'Finish Quiz' : 'Next Question'}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })()}

              {currentItem.mode === 'recall' && (() => {
                const isForwardOrdered =
                  currentItemCard?.cardType === 'ordered_list' &&
                  currentItemCard.direction === 'forward'
                const totalSteps = isForwardOrdered
                  ? countTopLevelSteps(
                      currentItemCard.items,
                      currentItem.expectedAnswer,
                    )
                  : 0
                const hasStepReveal = isForwardOrdered && totalSteps > 1

                const isForwardMultiline =
                  currentItemCard?.cardType === 'multiline' &&
                  currentItemCard.direction === 'forward'
                const isForwardList =
                  currentItemCard?.cardType === 'list' &&
                  currentItemCard.direction === 'forward'

                return (
                  <div className="space-y-4">
                    {hasStepReveal && !recallRevealed && (
                      <div
                        className={cn(
                          'border-l-2 pl-3.5 pt-0.5 text-base text-foreground/90',
                          currentItemColorCfg?.leftBorderClass ?? 'border-primary/20',
                        )}
                      >
                        <StructuredCardList
                          items={currentItemCard?.items}
                          fallbackText={currentItem.expectedAnswer}
                          variant="ordered_list"
                          revealedStepCount={orderedRevealCount}
                          accentColor={currentItemNoteColor}
                        />
                      </div>
                    )}

                    {isForwardMultiline && !recallRevealed && (
                      <div
                        className={cn(
                          'border-l-2 pl-3.5 pt-0.5 text-base text-foreground/90',
                          currentItemColorCfg?.leftBorderClass ?? 'border-primary/20',
                        )}
                      >
                        <StructuredCardList
                          items={currentItemCard?.items}
                          fallbackText={currentItem.expectedAnswer}
                          variant="multiline"
                          hiddenPreview
                          accentColor={currentItemNoteColor}
                        />
                      </div>
                    )}

                    {isForwardList && !recallRevealed && (
                      <div
                        className={cn(
                          'border-l-2 pl-3.5 pt-0.5 text-base text-foreground/90',
                          currentItemColorCfg?.leftBorderClass ?? 'border-primary/20',
                        )}
                      >
                        <StructuredCardList
                          items={currentItemCard?.items}
                          fallbackText={currentItem.expectedAnswer}
                          variant="list"
                          hiddenPreview
                          checkable
                          accentColor={currentItemNoteColor}
                        />
                      </div>
                    )}

                    {!recallRevealed ? (
                      hasStepReveal ? (
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                          <Button
                            className="flex-1 min-w-[10rem] h-10 sm:h-9"
                            onClick={() => {
                              const next = orderedRevealCount + 1
                              if (next >= totalSteps) {
                                setOrderedRevealCount(totalSteps)
                                setRecallRevealed(true)
                              } else {
                                setOrderedRevealCount(next)
                              }
                            }}
                          >
                            Reveal Step {orderedRevealCount + 1} of {totalSteps}
                          </Button>
                          <Button
                            variant="outline"
                            className="h-10 sm:h-9"
                            onClick={() => {
                              setOrderedRevealCount(totalSteps)
                              setRecallRevealed(true)
                            }}
                          >
                            Reveal All
                          </Button>
                        </div>
                      ) : (
                        <Button
                          className="w-full h-10 sm:h-9"
                          onClick={() => setRecallRevealed(true)}
                        >
                          Reveal Answer
                        </Button>
                      )
                    ) : (
                      <>
                        {!(
                          (currentItemCard?.cardType === 'table' &&
                            currentItemCard.tableMeta) ||
                          currentItemCard?.cardType === 'cloze'
                        ) && (
                          currentItemCard &&
                          isChildCardType(currentItemCard.cardType) &&
                          currentItemCard.direction === 'forward' ? (
                            <div
                              className={cn(
                                'border-l-2 pl-3.5 text-base text-foreground/90 study-reveal-enter',
                                currentItemColorCfg?.leftBorderClass ??
                                  'border-primary/25',
                              )}
                            >
                              <StructuredCardList
                                items={currentItemCard.items}
                                fallbackText={currentItem.expectedAnswer}
                                variant={currentItemCard.cardType}
                                checkable={currentItemCard.cardType === 'list'}
                                accentColor={currentItemNoteColor}
                              />
                            </div>
                          ) : (
                            <div className="border-t pt-4 text-base whitespace-pre-wrap break-words text-foreground/90 study-reveal-enter">
                              <FormattedText
                                text={currentItem.expectedAnswer}
                                interactive={false}
                              />
                            </div>
                          )
                        )}
                        <div className="grid grid-cols-2 gap-2">
                          <Button
                            variant="outline"
                            className="h-11 sm:h-9 gap-1.5 border-destructive/40 hover:bg-destructive/10"
                            onClick={() => void recordAnswer('Incorrect', false)}
                          >
                            <XCircle className="size-4 text-destructive" />
                            <span>Incorrect</span>
                          </Button>
                          <Button
                            variant="outline"
                            className="h-11 sm:h-9 gap-1.5 border-emerald-500/40 hover:bg-emerald-500/10"
                            onClick={() => void recordAnswer('Correct', true)}
                          >
                            <CheckCircle2 className="size-4 text-emerald-500" />
                            <span>Correct</span>
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                )
              })()}
            </div>

            <div className="flex items-center justify-between gap-2 pb-[env(safe-area-inset-bottom)]">
              <Button
                variant="outline"
                size="sm"
                className="h-9 sm:h-8"
                disabled={currentIndex === 0}
                onClick={() => jumpToQuestion(currentIndex - 1)}
              >
                <ChevronLeft className="size-4 mr-1" />
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-9 sm:h-8"
                disabled={currentIndex >= items.length - 1}
                onClick={() => jumpToQuestion(currentIndex + 1)}
              >
                Next
                <ChevronRight className="size-4 ml-1" />
              </Button>
            </div>
          </div>
        )}

        {tab === 'quiz' && quizScreen === 'results' && activeExam && (
          <div className="max-w-2xl mx-auto space-y-6">
            <div className="rounded-xl border bg-card p-5 sm:p-6 text-center space-y-4">
              <div className="text-4xl font-bold tracking-tight">
                {activeExam.score ?? 0}%
              </div>
              <p className="text-sm text-muted-foreground">
                {items.filter((i) => i.isCorrect === true).length} of{' '}
                {items.length} correct
                {(() => {
                  const partialCount = items.filter(
                    (i) => aiGradesByItemId[i.id]?.verdict === 'partial',
                  ).length
                  return partialCount > 0 ? ` · ${partialCount} partial` : ''
                })()}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                {missedCardIds.length > 0 && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={srsAppliedCount !== null}
                      onClick={async () => {
                        if (trackingEnabled) {
                          const count = await markMissedCardsAsForgot(
                            items,
                            allCards,
                          )
                          setSrsAppliedCount(count)
                        } else {
                          const cardById = new Map(
                            allCards.map((c) => [c.id, c]),
                          )
                          const uniqueMissedIds = new Set(missedCardIds)
                          let count = 0
                          for (const cardId of uniqueMissedIds) {
                            const card = cardById.get(cardId)
                            if (!card || card.deletedAt !== null) continue
                            await recordCardReview(
                              card,
                              1,
                              0,
                              undefined,
                              undefined,
                              0,
                              'suspend',
                              { trackingEnabled: false },
                            )
                            count += 1
                          }
                          setSrsAppliedCount(count)
                        }
                      }}
                    >
                      <Sparkles className="size-3.5 mr-1.5" />
                      {srsAppliedCount !== null
                        ? `Queued ${srsAppliedCount} in FSRS`
                        : `Mark ${missedCardIds.length} Missed as Forgot`}
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => void startExam(missedCardIds)}
                    >
                      <RotateCcw className="size-3.5 mr-1.5" />
                      Retest Mistakes
                    </Button>
                  </>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setQuizScreen('builder')}
                >
                  New Quiz
                </Button>
              </div>
            </div>

            {topicBreakdown.length > 0 && (
              <div className="rounded-xl border bg-card p-4 sm:p-5 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Breakdown by Document
                </h3>
                <div className="space-y-2">
                  {topicBreakdown.map((t) => (
                    <div
                      key={t.title}
                      className="flex items-center justify-between gap-2 text-sm min-w-0"
                    >
                      <span className="truncate">{t.title}</span>
                      <span className="text-xs font-medium text-muted-foreground shrink-0 tabular-nums">
                        {t.correct} / {t.total} (
                        {Math.round((t.correct / t.total) * 100)}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-xl border bg-card divide-y">
              {items.map((item, idx) => {
                const itemCard = cardById.get(item.cardId)
                const itemNoteColor = itemCard
                  ? resolveRemNoteColor(allRems, itemCard.remId)
                  : null
                const semanticGrade = aiGradesByItemId[item.id]
                const isPartial = semanticGrade?.verdict === 'partial'
                return (
                  <div key={item.id} className="p-3.5 sm:p-4 space-y-2 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium min-w-0 break-words">
                        {idx + 1}.{' '}
                        <FormattedText text={item.prompt} interactive={false} />
                      </span>
                      {isPartial ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300 shrink-0">
                          Partial
                        </span>
                      ) : item.isCorrect === true ? (
                        <CheckCircle2 className="size-4 text-emerald-500 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="size-4 text-destructive shrink-0 mt-0.5" />
                      )}
                    </div>
                    {itemCard?.cardType === 'image_occlusion' &&
                      itemCard.occlusion && (
                        <ImageOcclusionCanvas
                          occlusion={itemCard.occlusion}
                          revealed
                          compact
                          accentColor={itemNoteColor}
                        />
                      )}
                    {itemCard?.cardType === 'table' && itemCard.tableMeta && (
                      <TableFlashcardView
                        card={itemCard}
                        revealed
                        compact
                        accentColor={itemNoteColor}
                      />
                    )}
                    <div className="text-xs text-muted-foreground space-y-1 min-w-0">
                      <span>Expected: </span>
                      {itemCard &&
                      isChildCardType(itemCard.cardType) &&
                      itemCard.direction === 'forward' ? (
                        <div className="text-foreground pt-0.5">
                          <StructuredCardList
                            items={itemCard.items}
                            fallbackText={item.expectedAnswer}
                            variant={itemCard.cardType}
                            compact
                            accentColor={itemNoteColor}
                          />
                        </div>
                      ) : (
                        <span className="text-foreground break-words">
                          <FormattedText
                            text={item.expectedAnswer}
                            interactive={false}
                          />
                        </span>
                      )}
                    </div>
                    {item.userAnswer && item.isCorrect !== true && (
                      <div
                        className={cn(
                          'text-xs break-words',
                          isPartial
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-destructive',
                        )}
                      >
                        Your answer:{' '}
                        <FormattedText text={item.userAnswer} interactive={false} />
                      </div>
                    )}
                    {semanticGrade && (
                      <div className="text-xs text-muted-foreground space-y-0.5 pt-0.5">
                        <div>
                          <span className="font-medium text-foreground capitalize">
                            AI Feedback ({semanticGrade.verdict}):
                          </span>{' '}
                          {semanticGrade.explanation}
                          {semanticGrade.usedFallback && ' (Local fallback)'}
                        </div>
                        {semanticGrade.missedNuance && (
                          <div>Missed nuance: {semanticGrade.missedNuance}</div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
})
