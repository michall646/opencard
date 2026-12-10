import { memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FilePlus,
  Folder,
  FolderPlus,
  GraduationCap,
  Link2,
  MoreHorizontal,
  Palette,
  PauseCircle,
  Pin,
  PlayCircle,
  Share2,
} from 'lucide-react'
import { ExamIndicator } from '@/components/ExamIndicator'
import { FloatingPortal } from '@/components/FloatingPortal'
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
  setRemDeckDisabled,
  toggleRemPinned,
  updateRemAppearance,
  updateRemContent,
} from '@/db/remRepository'
import { getUpcomingExamsForRem } from '@/lib/docContext'
import { useBuriedCardIds } from '@/lib/buriedCards'
import {
  canUseNativeShare,
  copyTextToClipboard,
  exportCardsToAnkiDelimited,
  exportFolderToMarkdown,
  shareMarkdownContent,
  triggerFileDownload,
} from '@/lib/exportWorkspace'
import { formatHashRoute } from '@/lib/hashRoute'
import { t } from '@/lib/i18n'
import { getRemColorConfig } from '@/lib/remAppearance'
import type { AppSettings, ReviewOrder } from '@/lib/settingsStore'
import {
  buildActiveChildrenMap,
  buildBreadcrumbs,
  collectSubtreeIds,
  getActiveChildren,
  getDeckDisabledState,
  getDisabledDeckRemIds,
} from '@/lib/tree'
import { useFloatingPosition } from '@/lib/useFloatingPosition'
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

export const FolderView = memo(function FolderView({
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
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const [moreMenuPage, setMoreMenuPage] = useState<'root' | 'share' | 'export'>('root')
  const [toast, setToast] = useState<string | null>(null)
  const moreBtnRef = useRef<HTMLDivElement>(null)
  const appearanceBtnRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3000)
    return () => window.clearTimeout(timer)
  }, [toast])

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
    if (!moreMenuOpen) return
    function handleDown(e: MouseEvent) {
      const target = e.target as Node
      if (
        !moreMenuRef.current?.contains(target) &&
        !moreBtnRef.current?.contains(target)
      ) {
        setMoreMenuOpen(false)
        setMoreMenuPage('root')
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMoreMenuOpen(false)
        setMoreMenuPage('root')
      }
    }
    document.addEventListener('mousedown', handleDown)
    window.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleDown)
      window.removeEventListener('keydown', handleKey)
    }
  }, [moreMenuOpen, moreMenuRef])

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

  const folderDisabledState = useMemo(
    () => getDeckDisabledState(allRems, folder.id),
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
    const activeChildrenMap = buildActiveChildrenMap(allRems)
    const disabledRemIds = getDisabledDeckRemIds(allRems)
    for (const child of directChildren) {
      const subIds = collectSubtreeIds(allRems, child.id, activeChildrenMap)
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
      const totalCards = getCardsInScope(
        allRems,
        allCards,
        [child.id],
        activeChildrenMap,
        disabledRemIds,
      ).length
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
        childrenByParent: activeChildrenMap,
        disabledRemIds,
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
              ref={appearanceBtnRef}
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

            {!folderDisabledState.isDisabled &&
              (totalCards === 0 ? (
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
              ))}

            <div ref={moreBtnRef} className="inline-flex">
              <Button
                type="button"
                variant={moreMenuOpen ? 'secondary' : 'ghost'}
                size="icon"
                className="size-8 text-muted-foreground hover:text-foreground"
                data-testid="folder-more-menu-btn"
                aria-label="More folder options"
                aria-haspopup="menu"
                aria-expanded={moreMenuOpen}
                title="More folder options"
                onClick={() => {
                  setMoreMenuPage('root')
                  setMoreMenuOpen((prev) => !prev)
                }}
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </div>

            {moreMenuOpen && (
              <FloatingPortal>
                <div
                  ref={moreMenuRef}
                  role="menu"
                  data-testid="folder-more-menu"
                  style={moreMenuStyle}
                  className="w-60 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-xl z-40 space-y-0.5"
                >
                  {moreMenuPage === 'root' && (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          void toggleRemPinned(folder.id)
                          setMoreMenuOpen(false)
                          setMoreMenuPage('root')
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                      >
                        <Pin className="size-3.5 text-muted-foreground shrink-0" />
                        <span>
                          {folder.isPinned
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
                              remId: folder.id,
                              anchorEl: anchor,
                            })
                          }
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                      >
                        <Palette className="size-3.5 text-muted-foreground shrink-0" />
                        <span>Change folder color</span>
                      </button>

                      <div className="my-1 border-t border-border/60" />

                      <button
                        type="button"
                        role="menuitem"
                        data-testid="folder-menu-share"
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
                        data-testid="folder-menu-export"
                        onClick={() => setMoreMenuPage('export')}
                        className="flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5">
                          <Download className="size-3.5 text-muted-foreground shrink-0" />
                          <span>Export</span>
                        </span>
                        <ChevronRight className="size-3.5 text-muted-foreground shrink-0" />
                      </button>

                      <div className="my-1 border-t border-border/60" />

                      {folderDisabledState.inheritedFrom ? (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            void setRemDeckDisabled(
                              folderDisabledState.inheritedFrom!.id,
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
                              Enable &ldquo;
                              {folderDisabledState.inheritedFrom.content ||
                                'Untitled'}
                              &rdquo;
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              Re-enable parent folder
                            </div>
                          </div>
                        </button>
                      ) : folderDisabledState.selfDisabled ? (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            void setRemDeckDisabled(folder.id, false)
                            setMoreMenuOpen(false)
                            setMoreMenuPage('root')
                          }}
                          className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                        >
                          <PlayCircle className="size-3.5 mt-0.5 text-muted-foreground shrink-0" />
                          <div className="min-w-0">
                            <div className="font-medium">Enable folder</div>
                            <div className="text-[11px] text-muted-foreground">
                              Include decks in study queues
                            </div>
                          </div>
                        </button>
                      ) : (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            void setRemDeckDisabled(folder.id, true)
                            setMoreMenuOpen(false)
                            setMoreMenuPage('root')
                          }}
                          className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                        >
                          <PauseCircle className="size-3.5 mt-0.5 text-muted-foreground shrink-0" />
                          <div className="min-w-0">
                            <div className="font-medium">Disable folder</div>
                            <div className="text-[11px] text-muted-foreground">
                              Pause all decks in this folder
                            </div>
                          </div>
                        </button>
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
                            const md = exportFolderToMarkdown(allRems, folder)
                            const slug =
                              folder.content
                                .trim()
                                .toLowerCase()
                                .replace(/[^a-z0-9]+/g, '-') || 'folder'
                            setMoreMenuOpen(false)
                            setMoreMenuPage('root')
                            const outcome = await shareMarkdownContent({
                              title:
                                folder.content.trim() || 'Untitled Folder',
                              filename: `${slug}.md`,
                              markdown: md,
                            })
                            if (outcome === 'copied') {
                              setToast('Copied folder as Markdown')
                            } else if (outcome === 'failed') {
                              setToast('Could not share folder')
                            }
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                        >
                          <Share2 className="size-3.5 text-muted-foreground shrink-0" />
                          <span>Share folder&hellip;</span>
                        </button>
                      )}

                      <button
                        type="button"
                        role="menuitem"
                        onClick={async () => {
                          const md = exportFolderToMarkdown(allRems, folder)
                          const ok = await copyTextToClipboard(md)
                          setMoreMenuOpen(false)
                          setMoreMenuPage('root')
                          setToast(
                            ok
                              ? 'Copied folder as Markdown'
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
                            scopeRemIds: [folder.id],
                            format: 'tsv',
                          })
                          setMoreMenuOpen(false)
                          setMoreMenuPage('root')
                          if (res.cardCount === 0) {
                            setToast('No flashcards in this folder')
                            return
                          }
                          const ok = await copyTextToClipboard(res.content)
                          setToast(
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
                          const url = `${window.location.origin}${window.location.pathname}${formatHashRoute({ kind: 'rem', remId: folder.id })}`
                          const ok = await copyTextToClipboard(url)
                          setMoreMenuOpen(false)
                          setMoreMenuPage('root')
                          setToast(
                            ok
                              ? 'Copied folder link'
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
                          const md = exportFolderToMarkdown(allRems, folder)
                          const slug =
                            folder.content
                              .trim()
                              .toLowerCase()
                              .replace(/[^a-z0-9]+/g, '-') || 'folder'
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
                        Folder as Markdown (.md)
                      </button>

                      <div className="my-1 border-t border-border/60" />

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          const res = exportCardsToAnkiDelimited({
                            allRems,
                            allCards,
                            scopeRemIds: [folder.id],
                            format: 'tsv',
                          })
                          setMoreMenuOpen(false)
                          setMoreMenuPage('root')
                          if (res.cardCount === 0) {
                            setToast('No flashcards to export')
                            return
                          }
                          const slug =
                            folder.content
                              .trim()
                              .toLowerCase()
                              .replace(/[^a-z0-9]+/g, '-') || 'folder'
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
                            scopeRemIds: [folder.id],
                            format: 'csv',
                          })
                          setMoreMenuOpen(false)
                          setMoreMenuPage('root')
                          if (res.cardCount === 0) {
                            setToast('No flashcards to export')
                            return
                          }
                          const slug =
                            folder.content
                              .trim()
                              .toLowerCase()
                              .replace(/[^a-z0-9]+/g, '-') || 'folder'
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

        {folderDisabledState.isDisabled && (
          <div
            data-testid="folder-deck-disabled-banner"
            className="rounded-xl border border-border bg-muted/40 px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
          >
            <div className="flex items-center gap-2 min-w-0 text-muted-foreground">
              <PauseCircle className="size-4 shrink-0" />
              <span className="truncate">
                {folderDisabledState.inheritedFrom
                  ? `Disabled via folder "${folderDisabledState.inheritedFrom.content || 'Untitled'}". Decks in this folder are paused from study queues.`
                  : 'This folder is disabled. All decks inside are paused and excluded from study queues.'}
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-[11px] shrink-0"
              onClick={() => {
                const targetId = folderDisabledState.inheritedFrom
                  ? folderDisabledState.inheritedFrom.id
                  : folder.id
                void setRemDeckDisabled(targetId, false)
              }}
            >
              {folderDisabledState.inheritedFrom
                ? `Enable ${folderDisabledState.inheritedFrom.content || 'Parent'}`
                : 'Enable Folder'}
            </Button>
          </div>
        )}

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
                const childDisabled = getDeckDisabledState(allRems, child.id).isDisabled

                return (
                  <div
                    key={child.id}
                    onClick={() => onSelectRem(child.id)}
                    className="group flex items-center justify-between gap-2.5 sm:gap-3 px-3 sm:px-4 py-2.5 hover:bg-accent/50 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                      <RemIcon
                        rem={child}
                        className={cn('size-4 shrink-0', childDisabled && 'opacity-55')}
                      />
                      <div className="min-w-0 flex-1">
                        <div
                          className={cn(
                            'text-sm font-medium truncate',
                            childDisabled && 'text-muted-foreground',
                          )}
                        >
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
                      {childDisabled ? (
                        <span className="rounded-full border border-border bg-muted/60 text-muted-foreground px-2 py-0.5 text-[11px] font-medium whitespace-nowrap">
                          Disabled
                        </span>
                      ) : summary.dueCount > 0 ? (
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

                      {!childDisabled && summary.totalCards > 0 && (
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

      {toast && (
        <div className="fixed bottom-4 right-4 z-50 rounded-lg border bg-popover px-3.5 py-2 text-xs text-popover-foreground shadow-lg">
          {toast}
        </div>
      )}
    </main>
  )
})
