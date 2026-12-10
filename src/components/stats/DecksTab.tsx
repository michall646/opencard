import { useEffect, useMemo, useState } from 'react'
import {
  ArrowUpRight,
  BarChart3,
  Brain,
  ChevronDown,
  ChevronRight,
  Folder,
  MoreHorizontal,
  PauseCircle,
  PlayCircle,
  Search,
} from 'lucide-react'
import { FloatingPortal } from '@/components/FloatingPortal'
import { RemIcon } from '@/components/RemIcon'
import { StudySplitButton } from '@/components/StudySplitButton'
import { Button } from '@/components/ui/button'
import type { DeckKnowledgeStat } from '@/lib/detailedStats'
import { rectFromDOMRect, type RectLike } from '@/lib/floatingPosition'
import type { ReviewOrder } from '@/lib/settingsStore'
import { useFloatingPosition } from '@/lib/useFloatingPosition'
import { cn } from '@/lib/utils'

export interface DecksTabProps {
  decks: DeckKnowledgeStat[]
  onStartStudy: (
    scopeRemId: string | null,
    cram?: boolean,
    order?: ReviewOrder,
  ) => void
  onViewDeckStats: (remId: string) => void
  onOpenRem?: (remId: string) => void
  onToggleDeckDisabled?: (remId: string, disabled: boolean) => void
}

type DeckSortKey = 'due' | 'knowledge_asc' | 'knowledge_desc' | 'cards' | 'name'
type DeckStatusFilter = 'all' | 'active' | 'disabled'

type OverflowMenuState =
  | { kind: 'deck'; deck: DeckKnowledgeStat; anchorRect: RectLike }
  | {
      kind: 'folder'
      folderRemId: string
      folderName: string
      selfDisabled: boolean
      inheritedFromTitle: string | null
      anchorRect: RectLike
    }
  | null

export function DecksTab({
  decks,
  onStartStudy,
  onViewDeckStats,
  onOpenRem,
  onToggleDeckDisabled,
}: DecksTabProps) {
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<DeckStatusFilter>('all')
  const [sortBy, setSortBy] = useState<DeckSortKey>('due')
  const [groupByFolder, setGroupByFolder] = useState(true)
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({})
  const [menuState, setMenuState] = useState<OverflowMenuState>(null)

  const { floatingRef: menuRef, style: menuStyle } = useFloatingPosition({
    open: menuState !== null,
    anchorRect: menuState?.anchorRect ?? null,
    preferredPlacement: 'bottom',
    align: 'end',
    offset: 6,
    margin: 10,
    fallbackWidth: 224,
    fallbackHeight: 96,
  })

  useEffect(() => {
    if (!menuState) return
    function handleDown(e: MouseEvent) {
      const target = e.target as HTMLElement | null
      if (!target) return
      if (menuRef.current?.contains(target)) return
      if (target.closest?.('[data-deck-menu-trigger="true"]')) return
      setMenuState(null)
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMenuState(null)
      }
    }
    document.addEventListener('mousedown', handleDown)
    window.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleDown)
      window.removeEventListener('keydown', handleKey)
    }
  }, [menuState, menuRef])

  const disabledDeckCount = useMemo(
    () => decks.filter((d) => d.isDisabled).length,
    [decks],
  )
  const activeDeckCount = decks.length - disabledDeckCount
  const effectiveStatusFilter: DeckStatusFilter =
    statusFilter === 'disabled' && disabledDeckCount === 0 ? 'all' : statusFilter

  const hasFolders = useMemo(
    () => decks.some((d) => d.folderPath.length > 0),
    [decks],
  )

  const filteredAndSorted = useMemo(() => {
    const q = query.trim().toLowerCase()
    const filtered = decks.filter((d) => {
      if (effectiveStatusFilter === 'active' && d.isDisabled) return false
      if (effectiveStatusFilter === 'disabled' && !d.isDisabled) return false
      if (!q) return true
      return (
        d.title.toLowerCase().includes(q) ||
        d.folderPath.some((part) => part.toLowerCase().includes(q))
      )
    })

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'due':
          if (a.isDisabled !== b.isDisabled) {
            return Number(a.isDisabled) - Number(b.isDisabled)
          }
          if (b.dueCount !== a.dueCount) return b.dueCount - a.dueCount
          return a.title.localeCompare(b.title)
        case 'knowledge_asc':
          if (a.knowledgeScorePercent !== b.knowledgeScorePercent) {
            return a.knowledgeScorePercent - b.knowledgeScorePercent
          }
          return b.totalCards - a.totalCards
        case 'knowledge_desc':
          if (b.knowledgeScorePercent !== a.knowledgeScorePercent) {
            return b.knowledgeScorePercent - a.knowledgeScorePercent
          }
          return b.totalCards - a.totalCards
        case 'cards':
          if (b.totalCards !== a.totalCards) return b.totalCards - a.totalCards
          return a.title.localeCompare(b.title)
        case 'name':
          return a.title.localeCompare(b.title)
      }
    })
  }, [decks, query, effectiveStatusFilter, sortBy])

  const grouped = useMemo(() => {
    const map = new Map<string, DeckKnowledgeStat[]>()
    for (const deck of filteredAndSorted) {
      const folderKey =
        groupByFolder && deck.folderPath.length > 0
          ? deck.folderPath.join(' / ')
          : 'Other'
      const list = map.get(folderKey) ?? []
      list.push(deck)
      map.set(folderKey, list)
    }
    return Array.from(map.entries())
  }, [filteredAndSorted, groupByFolder])

  const totals = useMemo(() => {
    if (decks.length === 0) {
      return { deckCount: 0, activeDeckCount: 0, disabledDeckCount: 0, totalDue: 0, avgKnowledge: 0 }
    }
    const pool = activeDeckCount > 0 ? decks.filter((d) => !d.isDisabled) : decks
    let totalDue = 0
    let knowledgeSum = 0
    let activeWeightSum = 0
    for (const d of pool) {
      totalDue += d.dueCount
      const w = Math.max(1, d.totalCards - d.suspendedCount)
      knowledgeSum += d.knowledgeScorePercent * w
      activeWeightSum += w
    }
    return {
      deckCount: decks.length,
      activeDeckCount,
      disabledDeckCount,
      totalDue,
      avgKnowledge: Math.round(knowledgeSum / Math.max(1, activeWeightSum)),
    }
  }, [decks, activeDeckCount, disabledDeckCount])

  if (decks.length === 0) {
    return (
      <div className="rounded-2xl border bg-card/40 p-8 text-center space-y-2">
        <Brain className="size-8 mx-auto text-muted-foreground/60" />
        <h2 className="text-base font-semibold">No flashcard decks yet</h2>
        <p className="text-xs text-muted-foreground max-w-md mx-auto">
          Create flashcards inside any document using{' '}
          <code className="rounded bg-muted px-1 py-0.5">{'>>'}</code> or{' '}
          <code className="rounded bg-muted px-1 py-0.5">{'{{cloze}}'}</code>.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Compact Summary Strip */}
      <section className="grid grid-cols-3 divide-x rounded-xl border bg-card/30">
        <div className="px-3 sm:px-4 py-2.5 sm:py-3 space-y-0.5">
          <div className="text-[11px] font-medium text-muted-foreground">
            Decks
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-base font-semibold tabular-nums">
              {totals.activeDeckCount}
            </span>
            {totals.disabledDeckCount > 0 && (
              <span className="text-[11px] text-muted-foreground tabular-nums">
                of {totals.deckCount} active
              </span>
            )}
          </div>
        </div>
        <div className="px-3 sm:px-4 py-2.5 sm:py-3 space-y-0.5">
          <div className="text-[11px] font-medium text-muted-foreground">
            Total Due
          </div>
          <div className="text-base font-semibold tabular-nums">
            {totals.totalDue}
          </div>
        </div>
        <div className="px-3 sm:px-4 py-2.5 sm:py-3 space-y-0.5">
          <div className="text-[11px] font-medium text-muted-foreground">
            Avg Known
          </div>
          <div className="text-base font-semibold tabular-nums">
            {totals.avgKnowledge}%
          </div>
        </div>
      </section>

      {/* Filter & Sort Controls */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-44 max-w-sm">
            <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter decks..."
              aria-label="Filter decks"
              className="h-10 sm:h-8 w-full rounded-md border border-input bg-background pl-8 pr-3 text-base sm:text-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          {disabledDeckCount > 0 && (
            <div className="inline-flex items-center gap-1 rounded-lg border bg-card/40 p-0.5">
              {(
                [
                  { id: 'all', label: 'All', count: decks.length },
                  { id: 'active', label: 'Active', count: activeDeckCount },
                  { id: 'disabled', label: 'Disabled', count: disabledDeckCount },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStatusFilter(pill.id)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                    effectiveStatusFilter === pill.id
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <span>{pill.label}</span>
                  <span className="opacity-75 tabular-nums">{pill.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {hasFolders && (
            <Button
              type="button"
              variant={groupByFolder ? 'secondary' : 'outline'}
              size="sm"
              className="h-10 sm:h-8 text-xs gap-1.5"
              onClick={() => setGroupByFolder((v) => !v)}
            >
              <Folder className="size-3.5" />
              <span>Folders</span>
            </Button>
          )}

          <select
            aria-label="Sort decks"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as DeckSortKey)}
            className="h-10 sm:h-8 flex-1 sm:flex-initial rounded-md border border-input bg-background px-2.5 text-base sm:text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="due">Due first</option>
            <option value="knowledge_asc">Lowest known</option>
            <option value="knowledge_desc">Highest known</option>
            <option value="cards">Most cards</option>
            <option value="name">Name (A–Z)</option>
          </select>
        </div>
      </div>

      {filteredAndSorted.length === 0 ? (
        <div className="rounded-xl border bg-card/30 p-6 text-center text-xs text-muted-foreground">
          No decks match &ldquo;{query}&rdquo;.
        </div>
      ) : (
        <div className="space-y-4">
          {grouped.map(([groupName, groupDecks]) => {
            const showGroupHeader = groupByFolder && hasFolders
            const isCollapsed =
              showGroupHeader && !query.trim() && Boolean(collapsedFolders[groupName])
            const groupDue = groupDecks.reduce((sum, d) => sum + d.dueCount, 0)
            const folderRemId = groupDecks[0]?.folderRemId ?? null
            const folderSelfDisabled = groupDecks[0]?.folderSelfDisabled ?? false
            const folderInheritedFromTitle =
              groupDecks[0]?.folderInheritedDisabledFromTitle ?? null
            const isFolderDisabled =
              folderSelfDisabled || Boolean(folderInheritedFromTitle)

            return (
              <section key={groupName} className="space-y-1.5">
                {showGroupHeader && (
                  <div className="group flex items-center justify-between gap-2 px-1 py-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedFolders((prev) => ({
                          ...prev,
                          [groupName]: !prev[groupName],
                        }))
                      }
                      className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer min-w-0"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="size-3.5 shrink-0" />
                      ) : (
                        <ChevronDown className="size-3.5 shrink-0" />
                      )}
                      <RemIcon
                        rem={{
                          type: 'folder',
                          icon: null,
                          iconColor: groupDecks[0]?.folderColor ?? null,
                        }}
                        className={cn(
                          'size-3.5 shrink-0',
                          isFolderDisabled && 'opacity-55',
                        )}
                      />
                      <span className={cn('truncate', isFolderDisabled && 'opacity-70')}>
                        {groupName}
                      </span>
                      <span className="text-[11px] opacity-70 tabular-nums shrink-0">
                        ({groupDecks.length}
                        {groupDue > 0 ? ` · ${groupDue} due` : ''})
                      </span>
                      {isFolderDisabled && (
                        <span className="rounded-full border border-border bg-muted/60 text-muted-foreground px-1.5 py-0 text-[10px] font-medium shrink-0">
                          {folderInheritedFromTitle ? 'Parent off' : 'Disabled'}
                        </span>
                      )}
                    </button>

                    {onToggleDeckDisabled && folderRemId && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        data-deck-menu-trigger="true"
                        data-testid={`folder-more-${folderRemId}`}
                        aria-label={`Folder options for ${groupName}`}
                        aria-haspopup="menu"
                        aria-expanded={
                          menuState?.kind === 'folder' &&
                          menuState.folderRemId === folderRemId
                        }
                        title="Folder options"
                        onClick={(e) => {
                          const rect = rectFromDOMRect(
                            e.currentTarget.getBoundingClientRect(),
                          )
                          setMenuState((prev) =>
                            prev?.kind === 'folder' &&
                            prev.folderRemId === folderRemId
                              ? null
                              : {
                                  kind: 'folder',
                                  folderRemId,
                                  folderName: groupName,
                                  selfDisabled: folderSelfDisabled,
                                  inheritedFromTitle: folderInheritedFromTitle,
                                  anchorRect: rect,
                                },
                          )
                        }}
                        className={cn(
                          'size-6 text-muted-foreground hover:text-foreground shrink-0 transition-opacity',
                          !isFolderDisabled &&
                            !(
                              menuState?.kind === 'folder' &&
                              menuState.folderRemId === folderRemId
                            ) &&
                            'sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100',
                        )}
                      >
                        <MoreHorizontal className="size-3.5" />
                      </Button>
                    )}
                  </div>
                )}

                {!isCollapsed && (
                  <div className="rounded-xl border divide-y bg-card/30 overflow-hidden">
                    {groupDecks.map((deck) => {
                      const hasDue = deck.dueCount > 0
                      const knownPct = Math.round(deck.knowledgeScorePercent)

                      return (
                        <div
                          key={deck.remId}
                          className={cn(
                            'flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 px-3 sm:px-4 py-3 sm:py-2.5 hover:bg-accent/35 transition-colors',
                            deck.isDisabled && 'bg-muted/15',
                          )}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <RemIcon
                              rem={{
                                type: 'document',
                                icon: deck.icon ?? null,
                                iconColor: deck.iconColor ?? null,
                              }}
                              className={cn(
                                'size-4 shrink-0',
                                deck.isDisabled && 'opacity-55',
                              )}
                            />
                            <div className="min-w-0 flex-1">
                              <div
                                className={cn(
                                  'text-sm font-medium truncate',
                                  deck.isDisabled && 'text-muted-foreground',
                                )}
                              >
                                {deck.title}
                              </div>
                              {!showGroupHeader && deck.folderPath.length > 0 && (
                                <div className="text-[11px] text-muted-foreground truncate">
                                  {deck.folderPath.join(' / ')}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 sm:gap-3 shrink-0 pl-6.5 sm:pl-0">
                            <div className="flex items-center gap-2 sm:gap-3">
                              <span className="hidden sm:inline text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                                {deck.totalCards}{' '}
                                {deck.totalCards === 1 ? 'card' : 'cards'}
                              </span>

                              <span
                                className={cn(
                                  'text-xs tabular-nums whitespace-nowrap sm:w-20 sm:text-right',
                                  deck.isDisabled
                                    ? 'text-muted-foreground/75'
                                    : knownPct >= 80
                                      ? 'text-success'
                                      : knownPct >= 50
                                        ? 'text-warning'
                                        : 'text-muted-foreground',
                                )}
                                title="Composite knowledge score"
                              >
                                {knownPct}% known
                              </span>

                              <div className="sm:w-24 flex sm:justify-end">
                                {deck.isDisabled ? (
                                  deck.disabledByFolderTitle ? (
                                    <span
                                      title={`Disabled via folder "${deck.disabledByFolderTitle}"`}
                                      className="rounded-full border border-border bg-muted/60 text-muted-foreground px-2 py-0.5 text-[11px] font-medium whitespace-nowrap"
                                    >
                                      Via folder
                                    </span>
                                  ) : (
                                    <span className="rounded-full border border-border bg-muted/60 text-muted-foreground px-2 py-0.5 text-[11px] font-medium whitespace-nowrap">
                                      Disabled
                                    </span>
                                  )
                                ) : hasDue ? (
                                  <span className="rounded-full bg-primary/12 text-foreground px-2 py-0.5 text-[11px] font-medium tabular-nums whitespace-nowrap">
                                    {deck.dueCount} due
                                  </span>
                                ) : deck.deferralReason === 'exam_scheduled' ? (
                                  <span
                                    title={`${deck.deferredByExamCount} cards queued for later exam prep days`}
                                    className="rounded-full border border-border bg-muted/60 text-muted-foreground px-2 py-0.5 text-[11px] font-medium tabular-nums whitespace-nowrap"
                                  >
                                    {deck.deferredByExamCount} queued
                                  </span>
                                ) : deck.deferralReason === 'daily_limit' ? (
                                  <span
                                    title={`${deck.deferredByDailyLimitCount} cards capped by daily limit`}
                                    className="text-[11px] text-muted-foreground whitespace-nowrap"
                                  >
                                    Daily limit
                                  </span>
                                ) : deck.deferralReason === 'all_suspended' ? (
                                  <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                                    Suspended
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                                    Caught up
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1">
                              {onOpenRem && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="size-8 sm:size-7 text-muted-foreground hover:text-foreground"
                                  title="Open note"
                                  aria-label={`Open note ${deck.title}`}
                                  onClick={() => onOpenRem(deck.remId)}
                                >
                                  <ArrowUpRight className="size-3.5" />
                                </Button>
                              )}

                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-8 sm:size-7 text-muted-foreground hover:text-foreground"
                                title="View stats"
                                aria-label={`View stats for ${deck.title}`}
                                onClick={() => onViewDeckStats(deck.remId)}
                              >
                                <BarChart3 className="size-3.5" />
                              </Button>

                              {!deck.isDisabled && deck.activeCards > 0 && (
                                <StudySplitButton
                                  dueCount={deck.dueCount}
                                  totalCards={deck.activeCards}
                                  onStudy={(cram, order) =>
                                    onStartStudy(deck.remId, cram, order)
                                  }
                                  label="Study"
                                  practiceLabel="Practice"
                                  size="xs"
                                  icon="play"
                                />
                              )}

                              {onToggleDeckDisabled && deck.selfDisabled && !deck.disabledByFolderId && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  data-testid={`deck-enable-${deck.remId}`}
                                  className="h-7 px-2.5 text-xs"
                                  onClick={() =>
                                    onToggleDeckDisabled(deck.remId, false)
                                  }
                                >
                                  Enable
                                </Button>
                              )}

                              {onToggleDeckDisabled && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  data-deck-menu-trigger="true"
                                  data-testid={`deck-more-${deck.remId}`}
                                  aria-label={`Deck options for ${deck.title}`}
                                  aria-haspopup="menu"
                                  aria-expanded={
                                    menuState?.kind === 'deck' &&
                                    menuState.deck.remId === deck.remId
                                  }
                                  title="Deck options"
                                  onClick={(e) => {
                                    const rect = rectFromDOMRect(
                                      e.currentTarget.getBoundingClientRect(),
                                    )
                                    setMenuState((prev) =>
                                      prev?.kind === 'deck' &&
                                      prev.deck.remId === deck.remId
                                        ? null
                                        : { kind: 'deck', deck, anchorRect: rect },
                                    )
                                  }}
                                  className="size-7 text-muted-foreground hover:text-foreground"
                                >
                                  <MoreHorizontal className="size-3.5" />
                                </Button>
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}

      {menuState && onToggleDeckDisabled && (
        <FloatingPortal>
          <div
            ref={menuRef}
            role="menu"
            data-testid="decks-overflow-menu"
            style={menuStyle}
            className="w-56 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-xl z-50 space-y-0.5"
          >
            {menuState.kind === 'deck' ? (
              menuState.deck.disabledByFolderId ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onToggleDeckDisabled(menuState.deck.disabledByFolderId!, false)
                    setMenuState(null)
                  }}
                  className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                >
                  <PlayCircle className="size-3.5 mt-0.5 text-muted-foreground shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium truncate">
                      Enable folder &ldquo;
                      {menuState.deck.disabledByFolderTitle || 'Untitled'}
                      &rdquo;
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Disabled via parent folder
                    </div>
                  </div>
                </button>
              ) : menuState.deck.selfDisabled ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onToggleDeckDisabled(menuState.deck.remId, false)
                    setMenuState(null)
                  }}
                  className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                >
                  <PlayCircle className="size-3.5 mt-0.5 text-muted-foreground shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium">Enable deck</div>
                    <div className="text-[11px] text-muted-foreground">
                      Resume in study queues
                    </div>
                  </div>
                </button>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onToggleDeckDisabled(menuState.deck.remId, true)
                    setMenuState(null)
                  }}
                  className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                >
                  <PauseCircle className="size-3.5 mt-0.5 text-muted-foreground shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium">Disable deck</div>
                    <div className="text-[11px] text-muted-foreground">
                      Pause from study queues
                    </div>
                  </div>
                </button>
              )
            ) : menuState.inheritedFromTitle ? (
              <div className="px-2.5 py-2 text-xs text-muted-foreground">
                Disabled via &ldquo;{menuState.inheritedFromTitle}&rdquo;
              </div>
            ) : menuState.selfDisabled ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onToggleDeckDisabled(menuState.folderRemId, false)
                  setMenuState(null)
                }}
                className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
              >
                <PlayCircle className="size-3.5 mt-0.5 text-muted-foreground shrink-0" />
                <div className="min-w-0">
                  <div className="font-medium">Enable folder</div>
                  <div className="text-[11px] text-muted-foreground">
                    Resume all decks in folder
                  </div>
                </div>
              </button>
            ) : (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onToggleDeckDisabled(menuState.folderRemId, true)
                  setMenuState(null)
                }}
                className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
              >
                <PauseCircle className="size-3.5 mt-0.5 text-muted-foreground shrink-0" />
                <div className="min-w-0">
                  <div className="font-medium">Disable folder</div>
                  <div className="text-[11px] text-muted-foreground">
                    Pause all decks in folder
                  </div>
                </div>
              </button>
            )}
          </div>
        </FloatingPortal>
      )}
    </div>
  )
}
