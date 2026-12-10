import { useMemo, useState } from 'react'
import {
  BookOpen,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  FileText,
  Folder,
  GraduationCap,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
} from 'lucide-react'
import { CreateExamModal } from '@/components/CreateExamModal'
import { ExamForecastChart } from '@/components/ExamForecastChart'
import { ScopePicker } from '@/components/ScopePicker'
import { Button } from '@/components/ui/button'
import { useIsAiConfigured } from '@/lib/ai/config'
import type { TeachBackScope } from '@/lib/ai/teachBack'
import { buildStudyQueue, getExamPlanCards } from '@/db/cardRepository'
import {
  deleteExamPlan,
  toggleExamPlanActive,
  updateExamPlan,
} from '@/db/examPlanRepository'
import {
  buildMonthCalendarGrid,
  groupExamPlansByDateKey,
  parseEndOfDayLocal,
  toLocalDateKey,
} from '@/lib/examCalendar'
import { todayIsoDate } from '@/lib/tree'
import { cn } from '@/lib/utils'
import type { Card, ExamIntensity, ExamPlan, Rem } from '@/types/domain'

export interface ExamsTabProps {
  allRems: Rem[]
  allCards: Card[]
  examPlans: ExamPlan[]
  now: number
  onStudyExamPlan: (plan: ExamPlan) => void
  onOpenQuizForScope: (scopeRemIds: string[]) => void
  onStartTeachBack?: (scope: TeachBackScope) => void
  onOpenRem: (remId: string) => void
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const INTENSITY_OPTIONS: Array<{
  value: ExamIntensity
  label: string
  desc: string
}> = [
  { value: 'standard', label: 'Standard (93%)', desc: 'Balanced intervals' },
  { value: 'intensive', label: 'Intensive (95%)', desc: 'More frequent' },
  { value: 'cram', label: 'Cram (97%)', desc: 'Tight drills' },
]

function defaultExamDateKey(now: number): string {
  const d = new Date(now)
  d.setDate(d.getDate() + 7)
  return todayIsoDate(d)
}

function getExamStatusMeta(plan: ExamPlan, now: number): {
  label: string
  tone: 'urgent' | 'active' | 'paused' | 'passed'
  daysLeft: number
} {
  const daysLeft = Math.ceil((plan.examDate - now) / 86_400_000)
  if (!plan.isActive) {
    return { label: 'Paused', tone: 'paused', daysLeft }
  }
  if (plan.examDate <= now || daysLeft <= 0) {
    return { label: 'Passed', tone: 'passed', daysLeft: 0 }
  }
  if (daysLeft <= 2) {
    return {
      label: `${daysLeft}d left`,
      tone: 'urgent',
      daysLeft,
    }
  }
  return {
    label: `${daysLeft}d left`,
    tone: 'active',
    daysLeft,
  }
}

export function ExamsTab({
  allRems,
  allCards,
  examPlans,
  now,
  onStudyExamPlan,
  onOpenQuizForScope,
  onStartTeachBack,
  onOpenRem,
}: ExamsTabProps) {
  const aiConfigured = useIsAiConfigured()
  const initialDate = new Date(now)
  const [calYear, setCalYear] = useState(initialDate.getFullYear())
  const [calMonth, setCalMonth] = useState(initialDate.getMonth())

  const sortedExams = useMemo(() => {
    return [...examPlans].sort((a, b) => {
      const aUpcoming = a.isActive && a.examDate > now
      const bUpcoming = b.isActive && b.examDate > now
      if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1
      if (aUpcoming) return a.examDate - b.examDate
      return b.examDate - a.examDate
    })
  }, [examPlans, now])

  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(
    () => sortedExams[0]?.id ?? null,
  )
  const [createModalDateKey, setCreateModalDateKey] = useState<string | null>(
    null,
  )
  const [isEditing, setIsEditing] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  // Edit form state
  const [editTitle, setEditTitle] = useState('')
  const [editDateKey, setEditDateKey] = useState('')
  const [editIntensity, setEditIntensity] =
    useState<ExamIntensity>('intensive')
  const [editScopeIds, setEditScopeIds] = useState<string[]>([])

  const selectedPlan = useMemo(() => {
    if (selectedPlanId) {
      const found = examPlans.find((p) => p.id === selectedPlanId)
      if (found) return found
    }
    return sortedExams[0] ?? null
  }, [selectedPlanId, examPlans, sortedExams])

  const remById = useMemo(
    () => new Map(allRems.map((r) => [r.id, r])),
    [allRems],
  )

  const calendarCells = useMemo(
    () => buildMonthCalendarGrid(calYear, calMonth, now),
    [calYear, calMonth, now],
  )

  const examsByDate = useMemo(
    () => groupExamPlansByDateKey(examPlans),
    [examPlans],
  )

  const monthLabel = useMemo(
    () =>
      new Date(calYear, calMonth, 1).toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric',
      }),
    [calYear, calMonth],
  )

  function goPrevMonth() {
    if (calMonth === 0) {
      setCalYear((y) => y - 1)
      setCalMonth(11)
    } else {
      setCalMonth((m) => m - 1)
    }
  }

  function goNextMonth() {
    if (calMonth === 11) {
      setCalYear((y) => y + 1)
      setCalMonth(0)
    } else {
      setCalMonth((m) => m + 1)
    }
  }

  function goToday() {
    const d = new Date(now)
    setCalYear(d.getFullYear())
    setCalMonth(d.getMonth())
  }

  function jumpCalendarToTimestamp(ts: number) {
    const d = new Date(ts)
    setCalYear(d.getFullYear())
    setCalMonth(d.getMonth())
  }

  function openCreateForDate(dateKey: string) {
    setIsEditing(false)
    setConfirmDeleteId(null)
    setCreateModalDateKey(dateKey)
  }

  function selectExam(plan: ExamPlan) {
    setSelectedPlanId(plan.id)
    setIsEditing(false)
    setConfirmDeleteId(null)
    jumpCalendarToTimestamp(plan.examDate)
  }

  function startEditing(plan: ExamPlan) {
    setEditTitle(plan.title)
    setEditDateKey(toLocalDateKey(plan.examDate))
    setEditIntensity(plan.intensity)
    setEditScopeIds(plan.scopeRemIds)
    setIsEditing(true)
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedPlan || !editDateKey || editScopeIds.length === 0) return
    const examDate = parseEndOfDayLocal(editDateKey)
    await updateExamPlan(selectedPlan.id, {
      title: editTitle,
      examDate,
      intensity: editIntensity,
      scopeRemIds: editScopeIds,
    })
    setIsEditing(false)
    jumpCalendarToTimestamp(examDate)
  }

  const selectedStats = useMemo(() => {
    if (!selectedPlan) return null
    const scopeCards = getExamPlanCards(
      allRems,
      allCards,
      selectedPlan.scopeRemIds,
    )
    const dueQueue = buildStudyQueue({
      allRems,
      allCards,
      focusedExamPlan: selectedPlan,
      now,
    })
    const matureCount = scopeCards.filter(
      (c) => c.fsrsState === 'review' && c.scheduledDays >= 21,
    ).length
    const masteredPct =
      scopeCards.length > 0
        ? Math.round((matureCount / scopeCards.length) * 100)
        : 0
    const statusMeta = getExamStatusMeta(selectedPlan, now)
    const dailyPace =
      statusMeta.daysLeft > 0
        ? Math.ceil(scopeCards.length / statusMeta.daysLeft)
        : scopeCards.length

    return {
      scopeCards,
      dueCount: dueQueue.length,
      matureCount,
      masteredPct,
      dailyPace,
      statusMeta,
    }
  }, [selectedPlan, allRems, allCards, now])

  const editScopeCards = useMemo(
    () => getExamPlanCards(allRems, allCards, editScopeIds),
    [allRems, allCards, editScopeIds],
  )
  const editExamDateMs = useMemo(
    () => (editDateKey ? parseEndOfDayLocal(editDateKey) : now),
    [editDateKey, now],
  )

  return (
    <div className="grid lg:grid-cols-[1.25fr_1fr] gap-5 items-start">
      {/* Left Column: Monthly Calendar + All Exams List */}
      <div className="space-y-4 min-w-0">
        <section className="rounded-xl border bg-card/30 p-3 sm:p-4 space-y-3 min-w-0">
          {/* Calendar Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-center justify-between sm:justify-start gap-1.5 min-w-0">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-8 sm:size-7 shrink-0"
                aria-label="Previous month"
                onClick={goPrevMonth}
              >
                <ChevronLeft className="size-3.5" />
              </Button>
              <span className="text-sm font-semibold sm:min-w-[8.5rem] px-1 text-center whitespace-nowrap">
                {monthLabel}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-8 sm:size-7 shrink-0"
                aria-label="Next month"
                onClick={goNextMonth}
              >
                <ChevronRight className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="hidden sm:inline-flex h-7 px-2 text-xs text-muted-foreground hover:text-foreground shrink-0"
                onClick={goToday}
              >
                Today
              </Button>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="sm:hidden h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground shrink-0"
                onClick={goToday}
              >
                Today
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-8 sm:h-7 px-2.5 text-xs gap-1 shrink-0"
                onClick={() => openCreateForDate(defaultExamDateKey(now))}
              >
                <Plus className="size-3.5" />
                <span>Add Exam</span>
              </Button>
            </div>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            {WEEKDAYS.map((wd) => (
              <div key={wd} className="py-1">
                {wd}
              </div>
            ))}
          </div>

          {/* Day Grid */}
          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell) => {
              const dayPlans = examsByDate.get(cell.dateKey) ?? []
              const isSelectedDayForCreate =
                createModalDateKey === cell.dateKey

              return (
                <div
                  key={cell.dateKey}
                  onClick={() => {
                    if (dayPlans.length > 0) {
                      selectExam(dayPlans[0])
                    } else {
                      openCreateForDate(cell.dateKey)
                    }
                  }}
                  className={cn(
                    'group relative min-h-[2.75rem] sm:min-h-[4.5rem] rounded-lg border border-transparent sm:border sm:border-border/70 p-1 sm:p-1.5 flex flex-col items-center sm:items-stretch gap-1 transition-colors cursor-pointer min-w-0',
                    cell.inMonth
                      ? 'bg-transparent sm:bg-background/70 hover:bg-accent/40'
                      : 'bg-transparent sm:bg-muted/20 text-muted-foreground/35 sm:text-muted-foreground/60 hover:bg-accent/25',
                    cell.isToday && 'sm:ring-1 sm:ring-primary/70',
                    isSelectedDayForCreate &&
                      'border-primary/60 bg-primary/10 sm:border-primary sm:bg-primary/5',
                  )}
                >
                  <div className="flex items-center justify-center sm:justify-between w-full">
                    <span
                      className={cn(
                        'text-xs sm:text-[11px] font-medium tabular-nums leading-none inline-flex items-center justify-center size-6 sm:size-auto rounded-full sm:rounded-none',
                        cell.isToday &&
                          'bg-primary text-primary-foreground sm:bg-transparent sm:text-primary font-semibold',
                      )}
                    >
                      {cell.day}
                    </span>
                    <button
                      type="button"
                      title={`Add exam on ${cell.dateKey}`}
                      aria-label={`Add exam on ${cell.dateKey}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        openCreateForDate(cell.dateKey)
                      }}
                      className="hidden sm:flex size-4 rounded items-center justify-center text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-accent hover:text-foreground transition-opacity cursor-pointer"
                    >
                      <Plus className="size-2.5" />
                    </button>
                  </div>

                  {dayPlans.length > 0 && (
                    <div className="sm:hidden flex flex-wrap items-center justify-center gap-0.5">
                      {dayPlans.slice(0, 4).map((plan) => {
                        const meta = getExamStatusMeta(plan, now)
                        const isSelected = selectedPlan?.id === plan.id
                        return (
                          <span
                            key={plan.id}
                            className={cn(
                              'size-1.5 rounded-full',
                              isSelected
                                ? 'bg-primary ring-1 ring-primary/40'
                                : meta.tone === 'urgent'
                                  ? 'bg-destructive'
                                  : meta.tone === 'active'
                                    ? 'bg-warning'
                                    : 'bg-muted-foreground/60',
                            )}
                          />
                        )
                      })}
                      {dayPlans.length > 4 && (
                        <span className="text-[8px] leading-none text-muted-foreground">
                          +
                        </span>
                      )}
                    </div>
                  )}

                  <div className="hidden sm:block space-y-0.5 overflow-hidden">
                    {dayPlans.slice(0, 2).map((plan) => {
                      const meta = getExamStatusMeta(plan, now)
                      const isSelected = selectedPlan?.id === plan.id
                      return (
                        <button
                          key={plan.id}
                          type="button"
                          title={plan.title}
                          onClick={(e) => {
                            e.stopPropagation()
                            selectExam(plan)
                          }}
                          className={cn(
                            'w-full flex items-center gap-1 rounded px-1 py-0.5 text-[10px] font-medium text-left truncate transition-colors cursor-pointer',
                            isSelected
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-card hover:bg-accent text-foreground border border-border/60',
                          )}
                        >
                          <span
                            className={cn(
                              'size-1.5 rounded-full shrink-0',
                              isSelected
                                ? 'bg-primary-foreground'
                                : meta.tone === 'urgent'
                                  ? 'bg-destructive'
                                  : meta.tone === 'active'
                                    ? 'bg-warning'
                                    : 'bg-muted-foreground/50',
                            )}
                          />
                          <span className="truncate">{plan.title}</span>
                        </button>
                      )
                    })}
                    {dayPlans.length > 2 && (
                      <div className="text-[9px] text-muted-foreground px-1 tabular-nums">
                        +{dayPlans.length - 2} more
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        {/* Compact All Exams List */}
        {sortedExams.length > 0 && (
          <section className="space-y-2 min-w-0">
            <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground px-0.5">
              All Exams ({sortedExams.length})
            </div>
            <div className="rounded-xl border divide-y bg-card/30 overflow-hidden">
              {sortedExams.map((plan) => {
                const meta = getExamStatusMeta(plan, now)
                const isSelected = selectedPlan?.id === plan.id
                const dueCount = buildStudyQueue({
                  allRems,
                  allCards,
                  focusedExamPlan: plan,
                  now,
                }).length

                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => selectExam(plan)}
                    className={cn(
                      'w-full flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3 px-3 sm:px-3.5 py-2.5 text-left transition-colors cursor-pointer',
                      isSelected ? 'bg-accent/70' : 'hover:bg-accent/40',
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={cn(
                          'size-2 rounded-full shrink-0',
                          meta.tone === 'urgent'
                            ? 'bg-destructive'
                            : meta.tone === 'active'
                              ? 'bg-warning'
                              : 'bg-muted-foreground/50',
                        )}
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">
                          {plan.title}
                        </div>
                        <div className="text-[11px] text-muted-foreground tabular-nums capitalize">
                          {new Date(plan.examDate).toLocaleDateString()} ·{' '}
                          {plan.intensity}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0 text-xs tabular-nums">
                      {plan.scopeRemIds.length === 0 && (
                        <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[10px] font-medium text-warning">
                          Needs scope
                        </span>
                      )}
                      {dueCount > 0 && plan.isActive && (
                        <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[11px] font-medium">
                          {dueCount} due
                        </span>
                      )}
                      <span
                        className={cn(
                          'text-[11px]',
                          meta.tone === 'urgent'
                            ? 'text-destructive font-medium'
                            : meta.tone === 'active'
                              ? 'text-warning font-medium'
                              : 'text-muted-foreground',
                        )}
                      >
                        {meta.label}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          </section>
        )}
      </div>

      {/* Right Column: Detail & Edit / Empty */}
      <div className="rounded-xl border bg-card/40 p-3.5 sm:p-5 space-y-4 min-w-0">
        {!selectedPlan || !selectedStats ? (
          <div className="py-10 text-center space-y-3">
            <CalendarClock className="size-8 mx-auto text-muted-foreground/50" />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold">No exams scheduled</h3>
              <p className="text-xs text-muted-foreground max-w-xs mx-auto">
                Click any date on the calendar or add an exam to boost FSRS
                review frequency before test day.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              className="gap-1.5"
              onClick={() => openCreateForDate(defaultExamDateKey(now))}
            >
              <Plus className="size-3.5" />
              <span>Schedule First Exam</span>
            </Button>
          </div>
        ) : isEditing ? (
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Edit Exam</h2>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 sm:h-7 px-2.5 sm:px-2 text-xs"
                onClick={() => setIsEditing(false)}
              >
                Cancel
              </Button>
            </div>

            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  Exam Name
                </span>
                <input
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 text-base sm:text-sm outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  Exam Date
                </span>
                <input
                  type="date"
                  required
                  value={editDateKey}
                  onChange={(e) => setEditDateKey(e.target.value)}
                  className="w-full h-10 sm:h-9 rounded-md border bg-background px-3 py-1.5 text-base sm:text-sm outline-none focus:ring-2 focus:ring-ring"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                Study Intensity
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                {INTENSITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setEditIntensity(opt.value)}
                    className={cn(
                      'rounded-lg border p-2.5 sm:p-2 text-left transition-colors cursor-pointer',
                      editIntensity === opt.value
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background hover:bg-accent',
                    )}
                  >
                    <div className="text-xs sm:text-[11px] font-medium">
                      {opt.label}
                    </div>
                    <div
                      className={cn(
                        'text-[11px] sm:text-[10px]',
                        editIntensity === opt.value
                          ? 'text-primary-foreground/80'
                          : 'text-muted-foreground',
                      )}
                    >
                      {opt.desc}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <ScopePicker
              allRems={allRems}
              allCards={allCards}
              selectedIds={editScopeIds}
              onChange={setEditScopeIds}
              required
              label="Included Folders & Documents"
            />

            <ExamForecastChart
              cards={editScopeCards}
              examDate={editExamDateMs}
              intensity={editIntensity}
              now={now}
              compact
            />

            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-9 sm:h-8"
                onClick={() => setIsEditing(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                className="h-9 sm:h-8"
                disabled={!editDateKey || editScopeIds.length === 0}
              >
                Save Changes
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            {/* Detail Header */}
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1 min-w-0">
                <h2 className="text-base font-semibold truncate">
                  {selectedPlan.title}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
                  <span>
                    {new Date(selectedPlan.examDate).toLocaleDateString()}
                  </span>
                  <span>·</span>
                  <span className="capitalize">{selectedPlan.intensity}</span>
                  <span>·</span>
                  <span
                    className={cn(
                      selectedStats.statusMeta.tone === 'urgent'
                        ? 'text-destructive font-medium'
                        : selectedStats.statusMeta.tone === 'active'
                          ? 'text-warning font-medium'
                          : '',
                    )}
                  >
                    {selectedStats.statusMeta.label}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 sm:size-7"
                  title="Edit exam"
                  aria-label="Edit exam"
                  onClick={() => startEditing(selectedPlan)}
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 sm:size-7"
                  title={
                    selectedPlan.isActive ? 'Pause schedule' : 'Resume schedule'
                  }
                  aria-label={
                    selectedPlan.isActive ? 'Pause schedule' : 'Resume schedule'
                  }
                  onClick={() => void toggleExamPlanActive(selectedPlan.id)}
                >
                  {selectedPlan.isActive ? (
                    <Pause className="size-3.5" />
                  ) : (
                    <Play className="size-3.5" />
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 sm:size-7 text-muted-foreground hover:text-destructive"
                  title="Delete exam"
                  aria-label="Delete exam"
                  onClick={() =>
                    setConfirmDeleteId((cur) =>
                      cur === selectedPlan.id ? null : selectedPlan.id,
                    )
                  }
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>

            {confirmDeleteId === selectedPlan.id && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-destructive">Delete this exam?</span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="h-7 sm:h-6 px-2.5 sm:px-2 text-xs sm:text-[11px]"
                    onClick={async () => {
                      const idToDelete = selectedPlan.id
                      setConfirmDeleteId(null)
                      setSelectedPlanId(null)
                      await deleteExamPlan(idToDelete)
                    }}
                  >
                    Confirm
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 sm:h-6 px-2.5 sm:px-2 text-xs sm:text-[11px]"
                    onClick={() => setConfirmDeleteId(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            {/* 3-Cell Stats Strip */}
            <div className="grid grid-cols-3 divide-x rounded-lg border bg-background/50">
              <div className="px-2 py-2 sm:px-3 sm:py-2.5 space-y-0.5 min-w-0">
                <div className="text-[10px] font-medium text-muted-foreground">
                  Cards
                </div>
                <div className="text-base font-semibold tabular-nums">
                  {selectedStats.scopeCards.length}
                </div>
                <div className="text-[10px] text-muted-foreground tabular-nums truncate">
                  ~{selectedStats.dailyPace}/day
                </div>
              </div>
              <div className="px-2 py-2 sm:px-3 sm:py-2.5 space-y-0.5 min-w-0">
                <div className="text-[10px] font-medium text-muted-foreground">
                  Due Now
                </div>
                <div className="text-base font-semibold tabular-nums">
                  {selectedStats.dueCount}
                </div>
                <div className="text-[10px] text-muted-foreground truncate">
                  in queue
                </div>
              </div>
              <div className="px-2 py-2 sm:px-3 sm:py-2.5 space-y-0.5 min-w-0">
                <div className="text-[10px] font-medium text-muted-foreground">
                  Mastered
                </div>
                <div className="text-base font-semibold tabular-nums">
                  {selectedStats.masteredPct}%
                </div>
                <div className="text-[10px] text-muted-foreground tabular-nums truncate">
                  {selectedStats.matureCount} mature
                </div>
              </div>
            </div>

            {/* Live Exam Forecast */}
            <ExamForecastChart
              cards={selectedStats.scopeCards}
              examDate={selectedPlan.examDate}
              intensity={selectedPlan.intensity}
              now={now}
              compact
            />

            {/* Scope Notes */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-muted-foreground">
                Included Notes
              </div>
              {selectedPlan.scopeRemIds.length === 0 ? (
                <div className="rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-warning">
                  <span className="min-w-0">
                    No folder or document assigned. Assign a scope to activate
                    exam pacing.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 sm:h-7 px-2.5 sm:px-2 text-xs shrink-0"
                    onClick={() => startEditing(selectedPlan)}
                  >
                    Assign Scope
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {selectedPlan.scopeRemIds.map((remId) => {
                    const rem = remById.get(remId)
                    if (!rem || rem.deletedAt !== null) return null
                    return (
                      <button
                        key={rem.id}
                        type="button"
                        onClick={() => onOpenRem(rem.id)}
                        className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 sm:px-2 py-1.5 sm:py-1 text-xs hover:bg-accent transition-colors cursor-pointer min-w-0 max-w-full"
                      >
                        {rem.type === 'folder' ? (
                          <Folder className="size-3 shrink-0 text-muted-foreground" />
                        ) : (
                          <FileText className="size-3 shrink-0 text-muted-foreground" />
                        )}
                        <span className="truncate max-w-[11rem] sm:max-w-44">
                          {rem.content || 'Untitled'}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Primary Actions */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                disabled={selectedStats.scopeCards.length === 0}
                onClick={() => onStudyExamPlan(selectedPlan)}
                className="gap-1.5 flex-1 min-w-[9rem]"
              >
                <BookOpen className="size-3.5" />
                <span>Study Queue ({selectedStats.dueCount})</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={selectedStats.scopeCards.length === 0}
                onClick={() => onOpenQuizForScope(selectedPlan.scopeRemIds)}
              >
                Practice Quiz
              </Button>
              {aiConfigured && onStartTeachBack && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="exam-plan-teach-back-btn"
                  disabled={selectedStats.scopeCards.length === 0}
                  onClick={() =>
                    onStartTeachBack({
                      kind: 'exam_plan',
                      examPlan: selectedPlan,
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
        )}
      </div>

      <CreateExamModal
        key={createModalDateKey ?? 'closed'}
        open={createModalDateKey !== null}
        initialDateKey={createModalDateKey ?? defaultExamDateKey(now)}
        allRems={allRems}
        allCards={allCards}
        now={now}
        onClose={() => setCreateModalDateKey(null)}
        onCreated={(plan) => {
          setCreateModalDateKey(null)
          selectExam(plan)
        }}
      />
    </div>
  )
}
