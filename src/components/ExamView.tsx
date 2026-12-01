import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  GraduationCap,
  RotateCcw,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { db } from '@/db/database'
import {
  createAndStartExam,
  finishExam,
  markMissedCardsAsForgot,
  updateExamItem,
} from '@/db/examRepository'
import { useLiveQuery } from '@/db/useLiveQuery'
import {
  isTypeInAnswerCorrect,
  type ExamCardFilter,
  type ExamModeOption,
} from '@/lib/examEngine'
import { buildBreadcrumbs, collectSubtreeIds } from '@/lib/tree'
import { cn } from '@/lib/utils'
import type { Card, Exam, ExamItem, Rem } from '@/types/domain'

interface ExamViewProps {
  allRems: Rem[]
  allCards: Card[]
  onExit: () => void
}

type ExamScreen = 'builder' | 'runner' | 'results'

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function ExamView({ allRems, allCards, onExit }: ExamViewProps) {
  const [screen, setScreen] = useState<ExamScreen>('builder')

  // Builder state
  const [selectedScopeIds, setSelectedScopeIds] = useState<string[]>([])
  const [filter, setFilter] = useState<ExamCardFilter>('all')
  const [mode, setMode] = useState<ExamModeOption>('mixed')
  const [questionLimit, setQuestionLimit] = useState(10)
  const [timeLimitSec, setTimeLimitSec] = useState<number | null>(null)

  // Active exam state
  const [activeExam, setActiveExam] = useState<Exam | null>(null)
  const [items, setItems] = useState<ExamItem[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [recallRevealed, setRecallRevealed] = useState(false)
  const [typeInDraft, setTypeInDraft] = useState('')
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(null)
  const [srsAppliedCount, setSrsAppliedCount] = useState<number | null>(null)
  const itemShownAtRef = useRef<number>(0)

  const pastExams = useLiveQuery<Exam[]>(
    () => db.exams.orderBy('startedAt').reverse().limit(8).toArray(),
    [],
    [],
  )

  const scopeCandidates = useMemo(
    () =>
      allRems.filter(
        (r) =>
          r.deletedAt === null && (r.type === 'folder' || r.type === 'document'),
      ),
    [allRems],
  )

  const availableMatchingCount = useMemo(() => {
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
      if (c.deletedAt !== null || c.suspended) return false
      if (allowedRemIds && !allowedRemIds.has(c.remId)) return false
      if (filter === 'weak') return c.lapses > 0 || c.fsrsState === 'relearning'
      if (filter === 'new') return c.fsrsState === 'new' || c.reps === 0
      return true
    }).length
  }, [allRems, allCards, selectedScopeIds, filter])

  const currentItem = items[currentIndex] ?? null

  useEffect(() => {
    if (screen === 'runner' && currentItem) {
      itemShownAtRef.current = Date.now()
    }
  }, [screen, currentIndex, currentItem])

  const handleFinishExam = useCallback(async () => {
    if (!activeExam) return
    const updated = await finishExam(activeExam.id, items)
    if (updated) setActiveExam(updated)
    setScreen('results')
  }, [activeExam, items])

  useEffect(() => {
    if (screen !== 'runner' || secondsRemaining === null) return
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
  }, [screen, secondsRemaining, handleFinishExam])

  function toggleScopeId(id: string) {
    setSelectedScopeIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  async function startExam(explicitCardIds?: string[]) {
    const scopeLabel =
      explicitCardIds && explicitCardIds.length > 0
        ? 'Mistake Retest'
        : selectedScopeIds.length === 0
          ? 'Workspace Exam'
          : selectedScopeIds
              .map(
                (id) =>
                  allRems.find((r) => r.id === id)?.content || 'Untitled',
              )
              .slice(0, 2)
              .join(', ')

    const created = await createAndStartExam({
      title: scopeLabel,
      allRems,
      allCards,
      scopeRemIds: selectedScopeIds,
      filter,
      mode,
      questionLimit: explicitCardIds ? explicitCardIds.length : questionLimit,
      timeLimitSec,
      explicitCardIds,
    })

    if (!created) return
    setActiveExam(created.exam)
    setItems(created.items)
    setCurrentIndex(0)
    setRecallRevealed(false)
    setTypeInDraft('')
    setSecondsRemaining(created.exam.timeLimitSec)
    setSrsAppliedCount(null)
    setScreen('runner')
  }

  function jumpToQuestion(idx: number) {
    const target = items[idx]
    if (!target) return
    setCurrentIndex(idx)
    setRecallRevealed(target.isCorrect !== null)
    setTypeInDraft(target.userAnswer ?? '')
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
    await updateExamItem(currentItem.id, patch)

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
    await updateExamItem(currentItem.id, { flagged })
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
      <div className="border-b px-4 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <GraduationCap className="size-4 text-muted-foreground shrink-0" />
          <span className="text-sm font-medium truncate">
            {screen === 'builder'
              ? 'Exam Builder'
              : activeExam?.title || 'Exam'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {screen === 'runner' && secondsRemaining !== null && (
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
          {screen === 'runner' && (
            <Button size="sm" onClick={() => void handleFinishExam()}>
              Finish Exam
            </Button>
          )}
          <Button variant="ghost" size="icon" onClick={onExit} title="Exit Exam">
            <X className="size-4" />
          </Button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-8">
        {screen === 'builder' && (
          <div className="max-w-2xl mx-auto space-y-6">
            <div className="rounded-xl border bg-card p-5 sm:p-6 space-y-5">
              <div className="space-y-1">
                <h2 className="text-lg font-semibold">Configure Practice Exam</h2>
                <p className="text-xs text-muted-foreground">
                  {availableMatchingCount} matching active card
                  {availableMatchingCount === 1 ? '' : 's'} available.
                </p>
              </div>

              {/* Scope */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">
                    Scope (leave empty for entire workspace)
                  </span>
                  {selectedScopeIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedScopeIds([])}
                      className="text-xs text-muted-foreground hover:text-foreground"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                  {scopeCandidates.map((rem) => {
                    const selected = selectedScopeIds.includes(rem.id)
                    return (
                      <button
                        key={rem.id}
                        type="button"
                        onClick={() => toggleScopeId(rem.id)}
                        className={cn(
                          'rounded-md border px-2.5 py-1 text-xs transition-colors cursor-pointer',
                          selected
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-background text-muted-foreground hover:bg-accent hover:text-foreground',
                        )}
                      >
                        {rem.type === 'folder' ? '📁 ' : ''}
                        {rem.content || 'Untitled'}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Filter & Mode */}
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
                          'rounded-md border py-1.5 text-xs font-medium transition-colors cursor-pointer',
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
                          'rounded-md border py-1.5 text-xs font-medium transition-colors cursor-pointer',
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

              {/* Count & Timer */}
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
                          'rounded-md border py-1.5 text-xs font-medium transition-colors cursor-pointer',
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
                          'rounded-md border py-1.5 text-xs font-medium transition-colors cursor-pointer',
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

              <Button
                className="w-full"
                disabled={availableMatchingCount === 0}
                onClick={() => void startExam()}
              >
                Start Exam ({Math.min(questionLimit, availableMatchingCount)}{' '}
                questions)
              </Button>
            </div>

            {pastExams.length > 0 && (
              <div className="rounded-xl border bg-card p-5 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Recent Exams
                </h3>
                <div className="divide-y">
                  {pastExams.map((ex) => (
                    <div
                      key={ex.id}
                      className="py-2 flex items-center justify-between text-sm"
                    >
                      <div>
                        <span className="font-medium">{ex.title}</span>
                        <span className="ml-2 text-xs text-muted-foreground">
                          {ex.questionLimit} questions
                        </span>
                      </div>
                      <span className="text-xs font-medium">
                        {ex.score !== null ? `${ex.score}%` : 'In progress'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {screen === 'runner' && currentItem && (
          <div className="max-w-2xl mx-auto space-y-5">
            {/* Question Navigator Grid */}
            <div className="flex flex-wrap gap-1.5">
              {items.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => jumpToQuestion(idx)}
                  className={cn(
                    'relative size-8 rounded-md border text-xs font-medium transition-colors cursor-pointer',
                    idx === currentIndex && 'ring-2 ring-ring',
                    item.isCorrect !== null
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-card text-muted-foreground hover:bg-accent',
                  )}
                >
                  {idx + 1}
                  {item.flagged && (
                    <span className="absolute -top-1 -right-1 size-2 rounded-full bg-amber-500" />
                  )}
                </button>
              ))}
            </div>

            {/* Question Card */}
            <div className="rounded-xl border bg-card p-6 sm:p-8 space-y-6">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Question {currentIndex + 1} of {items.length} ·{' '}
                  {currentItem.mode.replace('_', ' ')}
                </span>
                <button
                  type="button"
                  onClick={() => void toggleFlag()}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-accent cursor-pointer',
                    currentItem.flagged && 'text-amber-500 font-medium',
                  )}
                >
                  <Flag className="size-3.5" />
                  <span>{currentItem.flagged ? 'Flagged' : 'Flag'}</span>
                </button>
              </div>

              <div className="text-lg sm:text-xl font-medium leading-relaxed whitespace-pre-wrap">
                {currentItem.prompt}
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
                          'w-full flex items-center gap-3 rounded-lg border px-4 py-3 text-left text-sm transition-colors cursor-pointer',
                          selected
                            ? 'border-primary bg-primary/10 font-medium'
                            : 'bg-background hover:bg-accent',
                        )}
                      >
                        <span className="size-6 rounded border flex items-center justify-center text-xs text-muted-foreground shrink-0">
                          {idx + 1}
                        </span>
                        <span>{choice}</span>
                      </button>
                    )
                  })}
                </div>
              )}

              {currentItem.mode === 'type_in' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    const correct = isTypeInAnswerCorrect(
                      typeInDraft,
                      currentItem.expectedAnswer,
                    )
                    void recordAnswer(typeInDraft, correct)
                  }}
                  className="space-y-3"
                >
                  <input
                    autoFocus
                    value={typeInDraft}
                    onChange={(e) => setTypeInDraft(e.target.value)}
                    placeholder="Type your answer and press Enter..."
                    className="w-full rounded-lg border bg-background px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring"
                  />
                  <Button type="submit" size="sm">
                    Submit Answer
                  </Button>
                </form>
              )}

              {currentItem.mode === 'recall' && (
                <div className="space-y-4">
                  {!recallRevealed ? (
                    <Button
                      className="w-full"
                      onClick={() => setRecallRevealed(true)}
                    >
                      Reveal Answer
                    </Button>
                  ) : (
                    <>
                      <div className="border-t pt-4 text-base whitespace-pre-wrap text-foreground/90">
                        {currentItem.expectedAnswer}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          variant="outline"
                          className="gap-1.5 border-destructive/40 hover:bg-destructive/10"
                          onClick={() => void recordAnswer('Incorrect', false)}
                        >
                          <XCircle className="size-4 text-destructive" />
                          <span>Incorrect</span>
                        </Button>
                        <Button
                          variant="outline"
                          className="gap-1.5 border-emerald-500/40 hover:bg-emerald-500/10"
                          onClick={() => void recordAnswer('Correct', true)}
                        >
                          <CheckCircle2 className="size-4 text-emerald-500" />
                          <span>Correct</span>
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between">
              <Button
                variant="outline"
                size="sm"
                disabled={currentIndex === 0}
                onClick={() => jumpToQuestion(currentIndex - 1)}
              >
                <ChevronLeft className="size-4 mr-1" />
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={currentIndex >= items.length - 1}
                onClick={() => jumpToQuestion(currentIndex + 1)}
              >
                Next
                <ChevronRight className="size-4 ml-1" />
              </Button>
            </div>
          </div>
        )}

        {screen === 'results' && activeExam && (
          <div className="max-w-2xl mx-auto space-y-6">
            <div className="rounded-xl border bg-card p-6 text-center space-y-4">
              <div className="text-4xl font-bold tracking-tight">
                {activeExam.score ?? 0}%
              </div>
              <p className="text-sm text-muted-foreground">
                {items.filter((i) => i.isCorrect === true).length} of{' '}
                {items.length} correct
              </p>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                {missedCardIds.length > 0 && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={srsAppliedCount !== null}
                      onClick={async () => {
                        const count = await markMissedCardsAsForgot(
                          items,
                          allCards,
                        )
                        setSrsAppliedCount(count)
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
                  onClick={() => setScreen('builder')}
                >
                  New Exam
                </Button>
              </div>
            </div>

            {topicBreakdown.length > 0 && (
              <div className="rounded-xl border bg-card p-5 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Breakdown by Document
                </h3>
                <div className="space-y-2">
                  {topicBreakdown.map((t) => (
                    <div
                      key={t.title}
                      className="flex items-center justify-between text-sm"
                    >
                      <span className="truncate">{t.title}</span>
                      <span className="text-xs font-medium text-muted-foreground">
                        {t.correct} / {t.total} (
                        {Math.round((t.correct / t.total) * 100)}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-xl border bg-card divide-y">
              {items.map((item, idx) => (
                <div key={item.id} className="p-4 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-medium">
                      {idx + 1}. {item.prompt}
                    </span>
                    {item.isCorrect === true ? (
                      <CheckCircle2 className="size-4 text-emerald-500 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="size-4 text-destructive shrink-0 mt-0.5" />
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    <span>Expected: </span>
                    <span className="text-foreground">{item.expectedAnswer}</span>
                  </div>
                  {item.userAnswer && item.isCorrect !== true && (
                    <div className="text-xs text-destructive">
                      Your answer: {item.userAnswer}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
