import { useEffect, useMemo, useState } from 'react'
import { CalendarClock, ChevronLeft, ChevronRight, Plus, X } from 'lucide-react'
import { ExamForecastChart } from '@/components/ExamForecastChart'
import { ScopePicker } from '@/components/ScopePicker'
import { Button } from '@/components/ui/button'
import { getExamPlanCards } from '@/db/cardRepository'
import { createExamPlan } from '@/db/examPlanRepository'
import { parseEndOfDayLocal } from '@/lib/examCalendar'
import { todayIsoDate } from '@/lib/tree'
import { cn } from '@/lib/utils'
import type { Card, ExamIntensity, ExamPlan, Rem } from '@/types/domain'

interface CreateExamModalProps {
  open: boolean
  initialDateKey: string
  allRems: Rem[]
  allCards: Card[]
  now: number
  onClose: () => void
  onCreated: (plan: ExamPlan) => void
}

type WizardStep = 1 | 2 | 3

const STEPS: Array<{ step: WizardStep; label: string }> = [
  { step: 1, label: '1. Basics' },
  { step: 2, label: '2. Scope' },
  { step: 3, label: '3. Intensity & Forecast' },
]

const INTENSITY_OPTIONS: Array<{
  value: ExamIntensity
  label: string
  desc: string
}> = [
  { value: 'standard', label: 'Standard (93%)', desc: 'Balanced intervals' },
  { value: 'intensive', label: 'Intensive (95%)', desc: 'More frequent' },
  { value: 'cram', label: 'Cram (97%)', desc: 'Tight drills' },
]

function addDaysKey(now: number, days: number): string {
  const d = new Date(now)
  d.setDate(d.getDate() + days)
  return todayIsoDate(d)
}

export function CreateExamModal({
  open,
  initialDateKey,
  allRems,
  allCards,
  now,
  onClose,
  onCreated,
}: CreateExamModalProps) {
  const [step, setStep] = useState<WizardStep>(1)
  const [title, setTitle] = useState('')
  const [dateKey, setDateKey] = useState(initialDateKey)
  const [scopeIds, setScopeIds] = useState<string[]>([])
  const [intensity, setIntensity] = useState<ExamIntensity>('intensive')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  const scopeCards = useMemo(
    () => getExamPlanCards(allRems, allCards, scopeIds),
    [allRems, allCards, scopeIds],
  )

  const examDateMs = useMemo(
    () => (dateKey ? parseEndOfDayLocal(dateKey) : now + 7 * 86_400_000),
    [dateKey, now],
  )

  const daysDiff = useMemo(() => {
    if (!dateKey) return null
    return Math.ceil((examDateMs - now) / 86_400_000)
  }, [dateKey, examDateMs, now])

  if (!open) return null

  const effectiveTitle = title.trim() || 'Upcoming Exam'
  const dailyPace =
    daysDiff !== null && daysDiff > 0
      ? Math.ceil(scopeCards.length / daysDiff)
      : scopeCards.length

  async function handleCreate() {
    if (!dateKey || scopeIds.length === 0 || saving) return
    setSaving(true)
    try {
      const created = await createExamPlan({
        title: effectiveTitle,
        examDate: parseEndOfDayLocal(dateKey),
        scopeRemIds: scopeIds,
        intensity,
      })
      onCreated(created)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Schedule Exam"
        className="w-full max-w-xl rounded-t-2xl sm:rounded-xl border bg-popover text-popover-foreground shadow-2xl overflow-hidden flex flex-col h-[94dvh] sm:h-auto max-h-[94dvh] sm:max-h-[88dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header & Stepper */}
        <div className="border-b px-4 sm:px-5 py-3 sm:py-3.5 space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarClock className="size-4 text-muted-foreground" />
              <h2 className="text-sm font-semibold">Schedule Exam</h2>
            </div>
            <button
              type="button"
              aria-label="Close modal"
              onClick={onClose}
              className="rounded p-1.5 sm:p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {STEPS.map((item) => {
              const isCurrent = step === item.step
              const isPast = item.step < step
              const clickable = isPast
              return (
                <button
                  key={item.step}
                  type="button"
                  disabled={!clickable}
                  onClick={() => {
                    if (clickable) setStep(item.step)
                  }}
                  className={cn(
                    'rounded-md border px-1.5 sm:px-2 py-1.5 text-[11px] font-medium text-center leading-tight flex items-center justify-center transition-colors',
                    isCurrent
                      ? 'border-primary bg-primary/10 text-foreground'
                      : isPast
                        ? 'border-border bg-card/60 text-foreground hover:bg-accent cursor-pointer'
                        : 'border-border/60 text-muted-foreground cursor-default',
                  )}
                >
                  {item.label}
                </button>
              )
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {step === 1 && (
            <form
              id="create-exam-step1-form"
              onSubmit={(e) => {
                e.preventDefault()
                if (dateKey) setStep(2)
              }}
              className="space-y-4"
            >
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  Exam Name
                </span>
                <input
                  autoFocus
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Neuroanatomy Midterm"
                  className="w-full h-10 rounded-md border bg-background px-3 py-2 text-base sm:text-sm outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <div className="space-y-2">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-muted-foreground">
                    Exam Date
                  </span>
                  <input
                    type="date"
                    required
                    value={dateKey}
                    onChange={(e) => setDateKey(e.target.value)}
                    className="w-full h-10 rounded-md border bg-background px-3 py-2 text-base sm:text-sm outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {[7, 14, 30].map((d) => {
                      const targetKey = addDaysKey(now, d)
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setDateKey(targetKey)}
                          className={cn(
                            'rounded border px-2.5 sm:px-2 py-1 sm:py-0.5 text-xs sm:text-[11px] transition-colors cursor-pointer',
                            dateKey === targetKey
                              ? 'border-primary bg-primary/10 text-foreground font-medium'
                              : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                          )}
                        >
                          +{d}d
                        </button>
                      )
                    })}
                  </div>

                  {daysDiff !== null && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {daysDiff <= 0
                        ? 'Today or past date'
                        : daysDiff === 1
                          ? '1 day from today'
                          : `${daysDiff} days from today`}
                    </span>
                  )}
                </div>
              </div>
            </form>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <ScopePicker
                allRems={allRems}
                allCards={allCards}
                selectedIds={scopeIds}
                onChange={setScopeIds}
                expanded
                required
                label="Select folders or documents"
              />

              <div className="rounded-lg border bg-card/50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                <span
                  className={cn(
                    scopeIds.length === 0 &&
                      'text-amber-600 dark:text-amber-400 font-medium',
                  )}
                >
                  {scopeIds.length === 0
                    ? 'No folders or documents selected'
                    : `${scopeIds.length} ${scopeIds.length === 1 ? 'item' : 'items'} selected`}
                </span>
                <span className="font-medium text-foreground">
                  {scopeCards.length}{' '}
                  {scopeCards.length === 1 ? 'active card' : 'active cards'} in
                  scope
                </span>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  Study Intensity
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                  {INTENSITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setIntensity(opt.value)}
                      className={cn(
                        'rounded-lg border p-2.5 text-left transition-colors cursor-pointer',
                        intensity === opt.value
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
                          intensity === opt.value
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

              <ExamForecastChart
                cards={scopeCards}
                examDate={examDateMs}
                intensity={intensity}
                now={now}
              />

              <div className="rounded-lg border bg-card/50 px-3 py-2 text-xs text-muted-foreground tabular-nums truncate">
                <span className="font-medium text-foreground">
                  {effectiveTitle}
                </span>
                {' · '}
                {new Date(examDateMs).toLocaleDateString()}
                {' · '}
                {scopeCards.length} cards
                {' · '}~{dailyPace}/day pace
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t px-4 sm:px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] flex items-center justify-between gap-2 shrink-0 bg-card/30">
          {step === 1 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 sm:h-8"
              onClick={onClose}
            >
              Cancel
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 sm:h-8 gap-1"
              onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
            >
              <ChevronLeft className="size-3.5" />
              <span>Back</span>
            </Button>
          )}

          {step < 3 ? (
            <Button
              type="button"
              size="sm"
              disabled={(step === 1 && !dateKey) || (step === 2 && scopeIds.length === 0)}
              className="h-9 sm:h-8 gap-1"
              onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
            >
              <span>Next</span>
              <ChevronRight className="size-3.5" />
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={saving || !dateKey || scopeIds.length === 0}
              className="h-9 sm:h-8 gap-1.5"
              onClick={() => void handleCreate()}
            >
              <Plus className="size-3.5" />
              <span>{saving ? 'Creating...' : 'Create Exam'}</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
