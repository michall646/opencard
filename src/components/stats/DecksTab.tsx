import { useMemo, useState } from 'react'
import {
  ArrowUpRight,
  BarChart3,
  Brain,
  ChevronDown,
  ChevronRight,
  Folder,
  Search,
} from 'lucide-react'
import { RemIcon } from '@/components/RemIcon'
import { StudySplitButton } from '@/components/StudySplitButton'
import { Button } from '@/components/ui/button'
import type { DeckKnowledgeStat } from '@/lib/detailedStats'
import type { ReviewOrder } from '@/lib/settingsStore'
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
}

type DeckSortKey = 'due' | 'knowledge_asc' | 'knowledge_desc' | 'cards' | 'name'

export function DecksTab({
  decks,
  onStartStudy,
  onViewDeckStats,
  onOpenRem,
}: DecksTabProps) {
  const [query, setQuery] = useState('')
  const [sortBy, setSortBy] = useState<DeckSortKey>('due')
  const [groupByFolder, setGroupByFolder] = useState(true)
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({})

  const hasFolders = useMemo(
    () => decks.some((d) => d.folderPath.length > 0),
    [decks],
  )

  const filteredAndSorted = useMemo(() => {
    const q = query.trim().toLowerCase()
    const filtered = q
      ? decks.filter(
          (d) =>
            d.title.toLowerCase().includes(q) ||
            d.folderPath.some((part) => part.toLowerCase().includes(q)),
        )
      : decks

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'due':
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
  }, [decks, query, sortBy])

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
      return { deckCount: 0, totalDue: 0, avgKnowledge: 0 }
    }
    let totalDue = 0
    let knowledgeSum = 0
    let activeWeightSum = 0
    for (const d of decks) {
      totalDue += d.dueCount
      const w = Math.max(1, d.activeCards)
      knowledgeSum += d.knowledgeScorePercent * w
      activeWeightSum += w
    }
    return {
      deckCount: decks.length,
      totalDue,
      avgKnowledge: Math.round(knowledgeSum / Math.max(1, activeWeightSum)),
    }
  }, [decks])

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
          <div className="text-base font-semibold tabular-nums">
            {totals.deckCount}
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
        <div className="relative flex-1 max-w-sm">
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

            return (
              <section key={groupName} className="space-y-1.5">
                {showGroupHeader && (
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedFolders((prev) => ({
                        ...prev,
                        [groupName]: !prev[groupName],
                      }))
                    }
                    className="flex items-center gap-1.5 px-1 py-0.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="size-3.5" />
                    ) : (
                      <ChevronDown className="size-3.5" />
                    )}
                    <RemIcon
                      rem={{
                        type: 'folder',
                        icon: null,
                        iconColor: groupDecks[0]?.folderColor ?? null,
                      }}
                      className="size-3.5 shrink-0"
                    />
                    <span>{groupName}</span>
                    <span className="text-[11px] opacity-70 tabular-nums">
                      ({groupDecks.length}
                      {groupDue > 0 ? ` · ${groupDue} due` : ''})
                    </span>
                  </button>
                )}

                {!isCollapsed && (
                  <div className="rounded-xl border divide-y bg-card/30 overflow-hidden">
                    {groupDecks.map((deck) => {
                      const hasDue = deck.dueCount > 0
                      const knownPct = Math.round(deck.knowledgeScorePercent)

                      return (
                        <div
                          key={deck.remId}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 px-3 sm:px-4 py-3 sm:py-2.5 hover:bg-accent/35 transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <RemIcon
                              rem={{
                                type: 'document',
                                icon: deck.icon ?? null,
                                iconColor: deck.iconColor ?? null,
                              }}
                              className="size-4 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-medium truncate">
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
                                  knownPct >= 80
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
                                {hasDue ? (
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

                              {deck.activeCards > 0 && (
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
    </div>
  )
}
