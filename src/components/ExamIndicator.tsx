import { useEffect, useRef, useState } from 'react'
import { CalendarClock } from 'lucide-react'
import { FloatingPortal } from '@/components/FloatingPortal'
import { Button } from '@/components/ui/button'
import type { UpcomingExamMatch } from '@/lib/docContext'
import { useFloatingPosition } from '@/lib/useFloatingPosition'
import { cn } from '@/lib/utils'
import type { ExamPlan } from '@/types/domain'

interface ExamIndicatorProps {
  exams: UpcomingExamMatch[]
  onStudyExamPlan: (plan: ExamPlan) => void
  onOpenExam: () => void
}

export function ExamIndicator({
  exams,
  onStudyExamPlan,
  onOpenExam,
}: ExamIndicatorProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const { floatingRef, style } = useFloatingPosition({
    open,
    anchorRef: containerRef,
    preferredPlacement: 'bottom',
    align: 'end',
    offset: 8,
    margin: 10,
    fallbackWidth: 256,
    fallbackHeight: 220,
  })

  useEffect(() => {
    if (!open) return

    function handlePointerDown(e: MouseEvent) {
      const target = e.target as Node
      if (
        !containerRef.current?.contains(target) &&
        !floatingRef.current?.contains(target)
      ) {
        setOpen(false)
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, floatingRef])

  if (exams.length === 0) return null

  const primary = exams[0]
  const urgent = primary.daysLeft <= 2

  return (
    <div ref={containerRef} className="relative">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={`${primary.plan.title} · ${primary.daysLeft}d left`}
        title={`${primary.plan.title} · ${primary.daysLeft}d left`}
        onClick={() => setOpen((prev) => !prev)}
        className="h-8 gap-1 px-1.5 sm:px-2 text-xs text-muted-foreground hover:text-foreground"
      >
        <CalendarClock
          className={cn(
            'size-3.5 shrink-0',
            urgent ? 'text-destructive' : 'text-warning/90',
          )}
        />
        <span
          className={cn(
            'tabular-nums font-medium',
            urgent ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          {primary.daysLeft}d
        </span>
      </Button>

      {open && (
        <FloatingPortal>
          <div
            ref={floatingRef}
            style={style}
            role="dialog"
            aria-label="Upcoming exams"
            className="w-[min(16rem,calc(100vw-20px))] max-h-[calc(100dvh-24px)] overflow-y-auto rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg z-50 space-y-2.5"
          >
          <div className="space-y-2.5 divide-y">
            {exams.map(({ plan, daysLeft }, idx) => (
              <div
                key={plan.id}
                className={cn('space-y-1.5', idx > 0 && 'pt-2.5')}
              >
                <div className="text-xs font-medium text-foreground truncate">
                  {plan.title}
                </div>
                <div className="text-[11px] text-muted-foreground tabular-nums capitalize">
                  {daysLeft}d left · {new Date(plan.examDate).toLocaleDateString()}{' '}
                  · {plan.intensity}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 sm:h-7 px-2.5 text-xs"
                  onClick={() => {
                    setOpen(false)
                    onStudyExamPlan(plan)
                  }}
                >
                  Study Exam
                </Button>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 sm:h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => {
                setOpen(false)
                onOpenExam()
              }}
            >
              All Exams
            </Button>
          </div>
          </div>
        </FloatingPortal>
      )}
    </div>
  )
}
