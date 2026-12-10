import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  ChevronRight,
  FilePlus,
  Folder,
  FolderPlus,
  GraduationCap,
} from 'lucide-react'
import { ExamIndicator } from '@/components/ExamIndicator'
import { RemAppearancePicker } from '@/components/RemAppearancePicker'
import { RemIcon } from '@/components/RemIcon'
import { StudySplitButton } from '@/components/StudySplitButton'
import { Button } from '@/components/ui/button'
import { useIsAiConfigured } from '@/lib/ai/config'
import type { TeachBackScope } from '@/lib/ai/teachBack'
import {
  getCardsInScope,
  getScopeQueueStatus,
  type QueueDeferralReason,
} from '@/db/cardRepository'
import {
  createRem,
  updateRemAppearance,
  updateRemContent,
} from '@/db/remRepository'
import { getUpcomingExamsForRem } from '@/lib/docContext'
import { useBuriedCardIds } from '@/lib/buriedCards'
import { t } from '@/lib/i18n'
import { getRemColorConfig } from '@/lib/remAppearance'
import type { AppSettings, ReviewOrder } from '@/lib/settingsStore'
import {
  buildBreadcrumbs,
  collectSubtreeIds,
  getActiveChildren,
} from '@/lib/tree'
import { cn } from '@/lib/utils'
import type { Card, ExamPlan, Rem, ReviewLog } from '@/types/domain'

interface FolderViewProps {
  folder: Rem
  allRems: Rem[]
  allCards: Card[]
  examPlans: ExamPlan[]
  reviewLogs: ReviewLog[]
  settings: AppSettings
  onSelectRem: (id: string) => void
  onStudyScope: (remId: string, cram?: boolean, order?: ReviewOrder) => void
  onStudyExamPlan: (plan: ExamPlan) => void
  onStartTeachBack?: (scope: TeachBackScope) => void
  onOpenExam: () => void
}

function FolderTitleInput({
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

  useEffect(() => {
    if (!focusedRef.current && content !== lastCommittedRef.current) {
      latestRef.current = content
      lastCommittedRef.current = content
      setDraft(content)
    }
  }, [content])

  return (
    <input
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
      onChange={(e) => {
        const next = e.target.value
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
      placeholder="Untitled Folder"
      className="flex-1 min-w-0 bg-transparent text-2xl sm:text-3xl font-semibold tracking-tight outline-none placeholder:text-muted-foreground/40"
    />
  )
}

export function FolderView({
  folder,
  allRems,
  allCards,
  examPlans,
  reviewLogs,
  settings,
  onSelectRem,
  onStudyScope,
  onStudyExamPlan,
  onStartTeachBack,
  onOpenExam,
}: FolderViewProps) {
  const aiConfigured = useIsAiConfigured()
  const { buriedIds } = useBuriedCardIds(settings.scheduler.dayStartHour)
  const [now, setNow] = useState(() => Date.now())
  const [creatingSubfolder, setCreatingSubfolder] = useState(false)
  const [subfolderTitle, setSubfolderTitle] = useState('')
  const [appearancePicker, setAppearancePicker] = useState<{
    remId: string
    anchorEl: HTMLElement
  } | null>(null)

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
  }, [folder.id, allCards, examPlans, reviewLogs])

  const breadcrumbs = useMemo(
    () => buildBreadcrumbs(allRems, folder.id),
    [allRems, folder.id],
  )

  const activeExamPlans = useMemo(
    () => examPlans.filter((p) => p.isActive),
    [examPlans],
  )

  const folderSubtreeIds = useMemo(
    () => collectSubtreeIds(allRems, folder.id),
    [allRems, folder.id],
  )

  const descendantDocCount = useMemo(() => {
    const set = new Set(folderSubtreeIds)
    return allRems.filter(
      (r) => r.deletedAt === null && r.type === 'document' && set.has(r.id),
    ).length
  }, [allRems, folderSubtreeIds])

  const folderActiveCards = useMemo(
    () => getCardsInScope(allRems, allCards, [folder.id]),
    [allRems, allCards, folder.id],
  )

  const folderSuspendedCount = useMemo(() => {
    const set = new Set(folderSubtreeIds)
    let count = 0
    for (const c of allCards) {
      if (c.deletedAt === null && c.suspended && set.has(c.remId)) {
        count += 1
      }
    }
    return count
  }, [allCards, folderSubtreeIds])

  const folderQueueStatus = useMemo(
    () =>
      getScopeQueueStatus({
        allRems,
        allCards,
        scopeRemId: folder.id,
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
      }),
    [
      allRems,
      allCards,
      folder.id,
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
    ],
  )

  const upcomingExams = useMemo(
    () => getUpcomingExamsForRem(folder.id, allRems, examPlans, now),
    [folder.id, allRems, examPlans, now],
  )

  const directChildren = useMemo(
    () =>
      getActiveChildren(allRems, folder.id).filter(
        (r) => r.type === 'folder' || r.type === 'document',
      ),
    [allRems, folder.id],
  )

  const childSummaries = useMemo(() => {
    const map = new Map<
      string,
      {
        docCount: number
        totalCards: number
        dueCount: number
        deferralReason: QueueDeferralReason
        deferredByExamCount: number
        deferredByDailyLimitCount: number
      }
    >()
    for (const child of directChildren) {
      const subIds = collectSubtreeIds(allRems, child.id)
      const subSet = new Set(subIds)
      const docCount =
        child.type === 'folder'
          ? allRems.filter(
              (r) =>
                r.deletedAt === null &&
                r.type === 'document' &&
                subSet.has(r.id),
            ).length
          : 0
      const totalCards = getCardsInScope(allRems, allCards, [child.id]).length
      const status = getScopeQueueStatus({
        allRems,
        allCards,
        scopeRemId: child.id,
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

      map.set(child.id, {
        docCount,
        totalCards,
        dueCount: status.dueCount,
        deferralReason: status.deferralReason,
        deferredByExamCount: status.deferredByExamCount,
        deferredByDailyLimitCount: status.deferredByDailyLimitCount,
      })
    }
    return map
  }, [
    directChildren,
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

  async function handleCreateDocument() {
    const doc = await createRem({
      parentId: folder.id,
      type: 'document',
      content: 'Untitled Document',
    })
    await createRem({
      parentId: doc.id,
      type: 'bullet',
      content: '',
    })
    onSelectRem(doc.id)
  }

  async function handleCreateSubfolder(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = subfolderTitle.trim()
    if (!trimmed) {
      setCreatingSubfolder(false)
      return
    }
    await createRem({
      parentId: folder.id,
      type: 'folder',
      content: trimmed,
    })
    setSubfolderTitle('')
    setCreatingSubfolder(false)
  }

  const totalCards = folderActiveCards.length
  const dueCount = folderQueueStatus.dueCount
  const deferralReason = folderQueueStatus.deferralReason
  const deferredByExamCount = folderQueueStatus.deferredByExamCount
  const deferredByDailyLimitCount = folderQueueStatus.deferredByDailyLimitCount

  return (
    <main className="flex-1 overflow-y-auto px-3.5 sm:px-10 py-4 sm:py-6 pb-24">
      <div className="max-w-3xl mx-auto space-y-5">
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

        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <button
              type="button"
              data-testid="folder-appearance-trigger"
              title="Change folder color"
              aria-label="Change folder color"
              onClick={(e) => {
                const el = e.currentTarget
                setAppearancePicker((cur) =>
                  cur?.remId === folder.id
                    ? null
                    : { remId: folder.id, anchorEl: el },
                )
              }}
              className={cn(
                'size-9 sm:size-10 rounded-lg border flex items-center justify-center shrink-0 transition-colors cursor-pointer',
                getRemColorConfig(folder.iconColor)?.badgeBgClass ??
                  'border-transparent hover:border-border hover:bg-accent',
              )}
            >
              <RemIcon rem={folder} className="size-5 sm:size-6" />
            </button>
            <FolderTitleInput
              key={folder.id}
              remId={folder.id}
              content={folder.content}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end shrink-0">
            <ExamIndicator
              exams={upcomingExams}
              onStudyExamPlan={onStudyExamPlan}
              onOpenExam={onOpenExam}
            />

            {aiConfigured && onStartTeachBack && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="folder-teach-back-btn"
                title="Practice explaining concepts from this folder with Feynman Teach-Back"
                onClick={() =>
                  onStartTeachBack({ kind: 'folder', remId: folder.id })
                }
                className="h-9 w-9 px-0 sm:w-auto sm:h-8 sm:px-2.5 gap-1.5"
              >
                <GraduationCap className="size-4 sm:size-3.5 text-primary" />
                <span className="hidden sm:inline">Teach-Back</span>
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 w-9 px-0 sm:w-auto sm:h-8 sm:px-2.5 gap-1.5"
              aria-label="New Document"
              onClick={() => void handleCreateDocument()}
            >
              <FilePlus className="size-4 sm:size-3.5" />
              <span className="hidden sm:inline">New Document</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 w-9 px-0 sm:w-auto sm:h-8 sm:px-2.5 gap-1.5"
              aria-label="New Folder"
              onClick={() => {
                setCreatingSubfolder(true)
                setSubfolderTitle('')
              }}
            >
              <FolderPlus className="size-4 sm:size-3.5" />
              <span className="hidden sm:inline">New Folder</span>
            </Button>

            {totalCards === 0 ? (
              <Button
                variant="outline"
                size="sm"
                disabled
                className="h-9 sm:h-8 gap-1.5 text-muted-foreground"
                title={
                  folderSuspendedCount > 0
                    ? `0 active cards (${folderSuspendedCount} suspended)`
                    : 'Add flashcards inside documents in this folder'
                }
              >
                <BookOpen className="size-3.5" />
                <span className="tabular-nums">0 cards</span>
              </Button>
            ) : (
              <StudySplitButton
                dueCount={dueCount}
                totalCards={totalCards}
                onStudy={(cram, order) => onStudyScope(folder.id, cram, order)}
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
                    ? `${dueCount} due out of ${totalCards} active flashcards in this folder`
                    : deferralReason === 'exam_scheduled'
                      ? `${deferredByExamCount} ${deferredByExamCount === 1 ? 'card' : 'cards'} scheduled for later exam prep days — click to practice ahead`
                      : deferralReason === 'daily_limit'
                        ? `Daily study limit reached (${deferredByDailyLimitCount} remaining) — click to practice ahead`
                        : `All ${totalCards} cards caught up — click to practice ahead`
                }
              />
            )}
          </div>
        </div>

        {/* Compact 3-Stat Strip */}
        <section className="grid grid-cols-3 divide-x rounded-xl border bg-card/30">
          <div className="px-2.5 py-2.5 sm:px-4 sm:py-3 space-y-0.5 min-w-0">
            <div className="text-[11px] font-medium text-muted-foreground truncate">
              Documents
            </div>
            <div className="text-base sm:text-lg font-semibold tabular-nums">
              {descendantDocCount}
            </div>
          </div>
          <div className="px-2.5 py-2.5 sm:px-4 sm:py-3 space-y-0.5 min-w-0">
            <div className="text-[11px] font-medium text-muted-foreground truncate">
              Flashcards
            </div>
            <div className="text-base sm:text-lg font-semibold tabular-nums">
              {totalCards}
            </div>
          </div>
          <div className="px-2.5 py-2.5 sm:px-4 sm:py-3 space-y-0.5 min-w-0">
            <div className="text-[11px] font-medium text-muted-foreground truncate">
              Due Today
            </div>
            <div className="text-base sm:text-lg font-semibold tabular-nums">{dueCount}</div>
          </div>
        </section>

        {creatingSubfolder && (
          <form
            onSubmit={(e) => void handleCreateSubfolder(e)}
            className="rounded-xl border bg-card/40 p-3 flex flex-wrap sm:flex-nowrap items-center gap-2"
          >
            <Folder className="size-4 text-muted-foreground shrink-0" />
            <input
              autoFocus
              value={subfolderTitle}
              onChange={(e) => setSubfolderTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setCreatingSubfolder(false)
              }}
              placeholder="New subfolder name..."
              className="flex-1 min-w-[140px] rounded border bg-background px-2.5 py-1.5 text-base sm:text-sm outline-none focus:ring-1 focus:ring-ring"
            />
            <Button type="submit" size="sm" className="h-9 sm:h-8 text-xs">
              Create
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 sm:h-8 text-xs"
              onClick={() => setCreatingSubfolder(false)}
            >
              Cancel
            </Button>
          </form>
        )}

        {/* Folder Contents */}
        <section className="space-y-2">
          <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground px-0.5">
            Contents ({directChildren.length})
          </div>

          {directChildren.length === 0 ? (
            <div className="rounded-xl border border-dashed bg-card/20 p-6 sm:p-8 text-center space-y-3">
              <p className="text-sm text-muted-foreground">
                This folder is empty.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 sm:h-8 gap-1.5"
                  onClick={() => void handleCreateDocument()}
                >
                  <FilePlus className="size-3.5" />
                  <span>New Document</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 sm:h-8 gap-1.5"
                  onClick={() => {
                    setCreatingSubfolder(true)
                    setSubfolderTitle('')
                  }}
                >
                  <FolderPlus className="size-3.5" />
                  <span>New Folder</span>
                </Button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border divide-y bg-card/30 overflow-hidden">
              {directChildren.map((child) => {
                const summary = childSummaries.get(child.id) ?? {
                  docCount: 0,
                  totalCards: 0,
                  dueCount: 0,
                  deferralReason: 'caught_up' as const,
                  deferredByExamCount: 0,
                  deferredByDailyLimitCount: 0,
                }
                const isChildFolder = child.type === 'folder'

                return (
                  <div
                    key={child.id}
                    onClick={() => onSelectRem(child.id)}
                    className="group flex items-center justify-between gap-2.5 sm:gap-3 px-3 sm:px-4 py-2.5 hover:bg-accent/50 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                      <RemIcon rem={child} className="size-4 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium truncate">
                          {child.content || 'Untitled'}
                        </div>
                        <div className="text-[11px] text-muted-foreground tabular-nums">
                          {isChildFolder
                            ? `${summary.docCount} ${summary.docCount === 1 ? 'doc' : 'docs'} · ${summary.totalCards} ${summary.totalCards === 1 ? 'card' : 'cards'}`
                            : `${summary.totalCards} ${summary.totalCards === 1 ? 'card' : 'cards'}`}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                      {summary.dueCount > 0 ? (
                        <span className="rounded-full bg-primary/12 text-foreground px-2 py-0.5 text-[11px] font-medium tabular-nums">
                          {summary.dueCount} due
                        </span>
                      ) : summary.totalCards > 0 &&
                        summary.deferralReason === 'exam_scheduled' ? (
                        <span className="rounded-full border border-border bg-muted/60 text-muted-foreground px-2 py-0.5 text-[11px] font-medium tabular-nums">
                          {summary.deferredByExamCount} queued
                        </span>
                      ) : summary.totalCards > 0 &&
                        summary.deferralReason === 'daily_limit' ? (
                        <span className="rounded-full border border-border bg-muted/60 text-muted-foreground px-2 py-0.5 text-[11px] font-medium whitespace-nowrap">
                          Daily limit
                        </span>
                      ) : null}

                      {summary.totalCards > 0 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 sm:h-7 px-2.5 sm:px-2 text-xs sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                          onClick={(e) => {
                            e.stopPropagation()
                            onStudyScope(child.id, summary.dueCount === 0)
                          }}
                        >
                          {summary.dueCount > 0 ? 'Study' : 'Practice'}
                        </Button>
                      )}

                      <ChevronRight className="size-4 text-muted-foreground" />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {appearancePicker && appearancePicker.remId === folder.id && (
        <RemAppearancePicker
          open
          anchorEl={appearancePicker.anchorEl}
          rem={folder}
          onSelect={(patch) => void updateRemAppearance(folder.id, patch)}
          onClose={() => setAppearancePicker(null)}
        />
      )}
    </main>
  )
}
