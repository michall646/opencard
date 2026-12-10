import { useMemo, useState } from 'react'
import {
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Layers,
  RotateCcw,
  Search,
  Stethoscope,
  X,
} from 'lucide-react'
import { CardDoctorModal } from '@/components/CardDoctorModal'
import { CardKnowledgeMeter } from '@/components/CardKnowledgeMeter'
import { FormattedText } from '@/components/FormattedText'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  resetCardsProgress,
  setCardsSuspendedByIds,
} from '@/db/cardRepository'
import { isLeechCard } from '@/lib/ai/cardGen'
import { useIsAiConfigured } from '@/lib/ai/config'
import { getCardKnowledge } from '@/lib/cardKnowledge'
import { formatCardDueStatus } from '@/lib/docContext'
import { stripBlockPrefix } from '@/lib/markdownParser'
import type { AppSettings } from '@/lib/settingsStore'
import { buildBreadcrumbs, getDisabledDeckRemIds } from '@/lib/tree'
import { cn } from '@/lib/utils'
import type { Card, ExamPlan, Rem } from '@/types/domain'

export interface CardsTabProps {
  allRems: Rem[]
  allCards: Card[]
  examPlans?: ExamPlan[]
  settings: AppSettings
  now: number
  onOpenRem: (remId: string) => void
}

type CardFilterKind = 'all' | 'due' | 'new' | 'leeches' | 'suspended' | 'disabled'

const PAGE_SIZE = 50

export function CardsTab({
  allRems,
  allCards,
  examPlans = [],
  settings,
  now,
  onOpenRem,
}: CardsTabProps) {
  const aiConfigured = useIsAiConfigured()
  const [filterKind, setFilterKind] = useState<CardFilterKind>('all')
  const [query, setQuery] = useState('')
  const [deckDocId, setDeckDocId] = useState<string>('all')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE)
  const [confirmBulkReset, setConfirmBulkReset] = useState(false)
  const [doctorCard, setDoctorCard] = useState<Card | null>(null)
  const [doctorToast, setDoctorToast] = useState<string | null>(null)

  const leechThreshold = settings.scheduler.leechThreshold

  const activeCards = useMemo(
    () => allCards.filter((c) => c.deletedAt === null),
    [allCards],
  )

  const disabledRemIds = useMemo(
    () => getDisabledDeckRemIds(allRems),
    [allRems],
  )

  const cardDocMap = useMemo(() => {
    const map = new Map<string, { docId: string; docTitle: string }>()
    for (const card of activeCards) {
      if (map.has(card.remId)) continue
      const trail = buildBreadcrumbs(allRems, card.remId)
      const doc =
        trail.find((r) => r.type === 'document') ??
        trail[0] ??
        null
      map.set(card.remId, {
        docId: doc?.id ?? '',
        docTitle: doc ? stripBlockPrefix(doc.content) || 'Untitled' : 'Workspace',
      })
    }
    return map
  }, [activeCards, allRems])

  const deckOptions = useMemo(() => {
    const seen = new Map<string, string>()
    for (const info of cardDocMap.values()) {
      if (info.docId && !seen.has(info.docId)) {
        seen.set(info.docId, info.docTitle)
      }
    }
    return [...seen.entries()]
      .map(([id, title]) => ({
        id,
        title: disabledRemIds.has(id) ? `${title} (disabled)` : title,
      }))
      .sort((a, b) => a.title.localeCompare(b.title))
  }, [cardDocMap, disabledRemIds])

  const counts = useMemo(() => {
    let due = 0
    let fresh = 0
    let leeches = 0
    let suspended = 0
    let disabled = 0
    for (const c of activeCards) {
      const isDeckDisabled = disabledRemIds.has(c.remId)
      if (isDeckDisabled) {
        disabled += 1
      }
      if (c.suspended) {
        suspended += 1
      } else if (!isDeckDisabled) {
        if (c.dueAt <= now || c.fsrsState === 'new') due += 1
        if (c.fsrsState === 'new' && c.reps === 0) fresh += 1
      }
      if (leechThreshold > 0 && c.lapses >= leechThreshold) {
        leeches += 1
      }
    }
    return {
      all: activeCards.length,
      due,
      new: fresh,
      leeches,
      suspended,
      disabled,
    }
  }, [activeCards, now, leechThreshold, disabledRemIds])

  const effectiveFilterKind: CardFilterKind =
    filterKind === 'disabled' && counts.disabled === 0 ? 'all' : filterKind

  const filteredCards = useMemo(() => {
    const q = query.trim().toLowerCase()

    return activeCards.filter((card) => {
      const isDeckDisabled = disabledRemIds.has(card.remId)
      if (effectiveFilterKind === 'due') {
        if (
          isDeckDisabled ||
          card.suspended ||
          (card.dueAt > now && card.fsrsState !== 'new')
        ) {
          return false
        }
      } else if (effectiveFilterKind === 'new') {
        if (
          isDeckDisabled ||
          card.suspended ||
          card.fsrsState !== 'new' ||
          card.reps !== 0
        ) {
          return false
        }
      } else if (effectiveFilterKind === 'leeches') {
        if (leechThreshold <= 0 || card.lapses < leechThreshold) {
          return false
        }
      } else if (effectiveFilterKind === 'suspended') {
        if (!card.suspended) return false
      } else if (effectiveFilterKind === 'disabled') {
        if (!isDeckDisabled) return false
      }

      const docInfo = cardDocMap.get(card.remId)
      if (deckDocId !== 'all' && docInfo?.docId !== deckDocId) {
        return false
      }

      if (q) {
        const promptMatch = card.prompt.toLowerCase().includes(q)
        const answerMatch = card.answer.toLowerCase().includes(q)
        const docMatch = (docInfo?.docTitle ?? '').toLowerCase().includes(q)
        if (!promptMatch && !answerMatch && !docMatch) return false
      }

      return true
    })
  }, [
    activeCards,
    effectiveFilterKind,
    now,
    leechThreshold,
    cardDocMap,
    deckDocId,
    query,
    disabledRemIds,
  ])

  const visibleCards = useMemo(
    () => filteredCards.slice(0, visibleLimit),
    [filteredCards, visibleLimit],
  )

  const activeSelectedIds = useMemo(() => {
    const valid = new Set(filteredCards.map((c) => c.id))
    return [...selectedIds].filter((id) => valid.has(id))
  }, [selectedIds, filteredCards])

  function toggleSelect(cardId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(cardId)) next.delete(cardId)
      else next.add(cardId)
      return next
    })
  }

  function toggleSelectAllFiltered() {
    const targetIds = filteredCards.map((c) => c.id)
    const allSelected =
      targetIds.length > 0 && targetIds.every((id) => selectedIds.has(id))
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (allSelected) {
        for (const id of targetIds) next.delete(id)
      } else {
        for (const id of targetIds) next.add(id)
      }
      return next
    })
  }

  if (activeCards.length === 0) {
    return (
      <div className="rounded-2xl border bg-card/40 p-8 text-center space-y-2">
        <Layers className="size-8 mx-auto text-muted-foreground/60" />
        <h2 className="text-base font-semibold">No flashcards yet</h2>
        <p className="text-xs text-muted-foreground max-w-md mx-auto">
          Create flashcards inside any document using{' '}
          <code className="rounded bg-muted px-1 py-0.5">{'>>'}</code> or{' '}
          <code className="rounded bg-muted px-1 py-0.5">{'{{cloze}}'}</code>.
        </p>
      </div>
    )
  }

  const filterPills: Array<{
    id: CardFilterKind
    label: string
    count: number
  }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'due', label: 'Due', count: counts.due },
    { id: 'new', label: 'New', count: counts.new },
    { id: 'leeches', label: 'Leeches', count: counts.leeches },
    { id: 'suspended', label: 'Suspended', count: counts.suspended },
    ...(counts.disabled > 0
      ? [{ id: 'disabled' as const, label: 'Disabled Deck', count: counts.disabled }]
      : []),
  ]

  const allFilteredSelected =
    filteredCards.length > 0 &&
    filteredCards.every((c) => selectedIds.has(c.id))
  const someFilteredSelected = filteredCards.some((c) => selectedIds.has(c.id))
  const headerChecked: boolean | 'indeterminate' = allFilteredSelected
    ? true
    : someFilteredSelected
      ? 'indeterminate'
      : false

  return (
    <div className="space-y-4">
      {doctorToast && (
        <div className="rounded-xl border bg-card px-3.5 py-2 text-xs flex items-center justify-between gap-2">
          <span>{doctorToast}</span>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => setDoctorToast(null)}
            className="rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}
      {/* Filter Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {filterPills.map((pill) => (
          <button
            key={pill.id}
            type="button"
            onClick={() => {
              setFilterKind(pill.id)
              setVisibleLimit(PAGE_SIZE)
              setSelectedIds(new Set())
            }}
            className={cn(
              'inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg border px-2.5 py-1.5 sm:py-1 text-xs font-medium transition-colors cursor-pointer',
              effectiveFilterKind === pill.id
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-card/40 text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            <span>{pill.label}</span>
            <span
              className={cn(
                'text-[11px] tabular-nums',
                effectiveFilterKind === pill.id
                  ? 'text-primary-foreground/80'
                  : 'text-muted-foreground/80',
              )}
            >
              {pill.count}
            </span>
          </button>
        ))}
      </div>

      {/* Search & Deck Filter */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
        <div className="relative flex-1 max-w-md">
          <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setVisibleLimit(PAGE_SIZE)
            }}
            placeholder="Search cards..."
            aria-label="Search cards"
            className="h-10 sm:h-8 w-full rounded-md border border-input bg-background pl-8 pr-3 text-base sm:text-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <select
          aria-label="Filter by document"
          value={deckDocId}
          onChange={(e) => {
            setDeckDocId(e.target.value)
            setVisibleLimit(PAGE_SIZE)
          }}
          className="h-10 sm:h-8 w-full sm:w-auto sm:max-w-xs rounded-md border border-input bg-background px-2.5 text-base sm:text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="all">All documents ({deckOptions.length})</option>
          {deckOptions.map((d) => (
            <option key={d.id} value={d.id}>
              {d.title}
            </option>
          ))}
        </select>
      </div>

      {/* Bulk Action Bar */}
      {activeSelectedIds.length > 0 && (
        <div className="rounded-xl border bg-card/60 px-3 sm:px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium tabular-nums">
            {activeSelectedIds.length} selected
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 sm:h-7 px-2.5 text-xs gap-1"
              onClick={async () => {
                await setCardsSuspendedByIds(activeSelectedIds, false)
                setSelectedIds(new Set())
              }}
            >
              <CheckCircle2 className="size-3" />
              <span>Unsuspend</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 sm:h-7 px-2.5 text-xs gap-1"
              onClick={async () => {
                await setCardsSuspendedByIds(activeSelectedIds, true)
                setSelectedIds(new Set())
              }}
            >
              <Ban className="size-3" />
              <span>Suspend</span>
            </Button>
            {!confirmBulkReset ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 sm:h-7 px-2.5 text-xs gap-1 text-destructive border-destructive/40 hover:bg-destructive/10"
                onClick={() => setConfirmBulkReset(true)}
              >
                <RotateCcw className="size-3" />
                <span>Reset Progress</span>
              </Button>
            ) : (
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  className="h-8 sm:h-7 px-2 text-xs"
                  onClick={async () => {
                    await resetCardsProgress(activeSelectedIds)
                    setConfirmBulkReset(false)
                    setSelectedIds(new Set())
                  }}
                >
                  Confirm Reset
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 sm:h-7 px-2 text-xs"
                  onClick={() => setConfirmBulkReset(false)}
                >
                  Cancel
                </Button>
              </div>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 sm:h-7 px-2 text-xs text-muted-foreground"
              onClick={() => {
                setConfirmBulkReset(false)
                setSelectedIds(new Set())
              }}
            >
              Clear
            </Button>
          </div>
        </div>
      )}

      {/* Card List */}
      {filteredCards.length === 0 ? (
        <div className="rounded-xl border bg-card/30 p-8 text-center text-xs text-muted-foreground">
          No cards match the current filter.
        </div>
      ) : (
        <div className="space-y-3">
          <div className="rounded-xl border divide-y bg-card/30 overflow-hidden">
            {/* Select All Header Row */}
            <div className="flex items-center justify-between px-3 sm:px-4 py-2 bg-muted/20 text-[11px] text-muted-foreground">
              <div className="inline-flex items-center gap-2.5">
                <Checkbox
                  id="cards-select-all"
                  aria-label="Select all matching cards"
                  checked={headerChecked}
                  onCheckedChange={toggleSelectAllFiltered}
                />
                <label
                  htmlFor="cards-select-all"
                  className="cursor-pointer select-none"
                >
                  Showing {visibleCards.length} of {filteredCards.length} cards
                </label>
              </div>
              <span className="hidden sm:inline pr-28">Knowledge</span>
            </div>

            {visibleCards.map((card) => {
              const docInfo = cardDocMap.get(card.remId)
              const isDeckDisabled = disabledRemIds.has(card.remId)
              const knowledge = getCardKnowledge(card, now)
              const dueStatus = formatCardDueStatus(card, now)
              const isLeech = isLeechCard(card, leechThreshold)
              const isSelected = selectedIds.has(card.id)
              const isUnseen = card.reps === 0 && card.fsrsState === 'new'
              const dueLabel = isUnseen ? 'Ready' : dueStatus.label
              const cleanPrompt =
                stripBlockPrefix(card.prompt) || card.prompt || 'Empty prompt'
              const cleanAnswer =
                stripBlockPrefix(card.answer.replace(/\n+/g, ' · ')) ||
                card.answer

              return (
                <div
                  key={card.id}
                  className={cn(
                    'group flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 px-3 sm:px-4 py-3 transition-colors hover:bg-accent/25',
                    isSelected && 'bg-primary/5',
                  )}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <Checkbox
                      aria-label={`Select card ${cleanPrompt}`}
                      checked={isSelected}
                      onCheckedChange={() => toggleSelect(card.id)}
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                        <span
                          className={cn(
                            'text-sm font-medium leading-snug break-words sm:truncate min-w-0 max-w-full',
                            (card.suspended || isDeckDisabled) &&
                              'text-muted-foreground',
                          )}
                        >
                          <FormattedText
                            text={cleanPrompt}
                            interactive={false}
                            compact
                          />
                        </span>
                        {card.suspended && (
                          <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            Suspended
                          </span>
                        )}
                        {isDeckDisabled && (
                          <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            Deck disabled
                          </span>
                        )}
                        {isLeech && (
                          <span className="shrink-0 rounded-md bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive">
                            Leech
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-muted-foreground/85 truncate">
                        <FormattedText
                          text={cleanAnswer}
                          interactive={false}
                          compact
                        />
                      </p>

                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
                        <span className="truncate max-w-44">
                          {docInfo?.docTitle ?? 'Workspace'}
                        </span>
                        {!card.suspended && !isDeckDisabled && (
                          <>
                            <span>·</span>
                            <span
                              className={cn(
                                'tabular-nums',
                                dueStatus.isOverdue
                                  ? 'text-destructive font-medium'
                                  : dueStatus.isDue && !isUnseen
                                    ? 'text-foreground/90 font-medium'
                                    : '',
                              )}
                            >
                              {dueLabel}
                            </span>
                          </>
                        )}
                        {card.reps > 0 && (
                          <span className="tabular-nums">
                            · {card.reps}{' '}
                            {card.reps === 1 ? 'review' : 'reviews'}
                            {card.lapses > 0
                              ? ` · ${card.lapses} ${card.lapses === 1 ? 'lapse' : 'lapses'}`
                              : ''}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pl-7 sm:pl-0">
                    <CardKnowledgeMeter
                      knowledge={knowledge}
                      suspended={card.suspended}
                      className="items-start sm:items-end sm:w-28"
                    />

                    <div className="flex items-center gap-0.5 sm:border-l border-border/60 sm:pl-2">
                      {aiConfigured && isLeech && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          data-testid={`card-doctor-btn-${card.id}`}
                          className="size-8 sm:size-7 text-destructive/80 hover:text-destructive hover:bg-destructive/10"
                          title="Card Doctor — diagnose & split leech card"
                          aria-label={`Open Card Doctor for ${cleanPrompt}`}
                          onClick={() => setDoctorCard(card)}
                        >
                          <Stethoscope className="size-3.5" />
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-8 sm:size-7 text-muted-foreground/70 group-hover:text-muted-foreground hover:text-foreground"
                        title="Open in note"
                        aria-label={`Open note for ${cleanPrompt}`}
                        onClick={() => onOpenRem(card.remId)}
                      >
                        <ArrowUpRight className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className={cn(
                          'size-8 sm:size-7 text-muted-foreground/70 group-hover:text-muted-foreground',
                          card.suspended
                            ? 'hover:text-success'
                            : 'hover:text-foreground',
                        )}
                        title={
                          card.suspended ? 'Unsuspend card' : 'Suspend card'
                        }
                        aria-label={
                          card.suspended ? 'Unsuspend card' : 'Suspend card'
                        }
                        onClick={() =>
                          void setCardsSuspendedByIds(
                            [card.id],
                            !card.suspended,
                          )
                        }
                      >
                        {card.suspended ? (
                          <CheckCircle2 className="size-3.5" />
                        ) : (
                          <Ban className="size-3.5" />
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-8 sm:size-7 text-muted-foreground/70 group-hover:text-muted-foreground hover:text-destructive"
                        title="Reset FSRS progress"
                        aria-label="Reset FSRS progress"
                        onClick={() => void resetCardsProgress([card.id])}
                      >
                        <RotateCcw className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {filteredCards.length > visibleLimit && (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-xs"
                onClick={() => setVisibleLimit((v) => v + PAGE_SIZE)}
              >
                Load more (+{Math.min(PAGE_SIZE, filteredCards.length - visibleLimit)})
              </Button>
            </div>
          )}
        </div>
      )}

      {aiConfigured && doctorCard && (
        <CardDoctorModal
          open
          onClose={() => setDoctorCard(null)}
          card={doctorCard}
          rem={
            allRems.find(
              (r) => r.id === doctorCard.remId && r.deletedAt === null,
            ) ?? null
          }
          allRems={allRems}
          examPlans={examPlans}
          settings={settings}
          now={now}
          onApplied={(res) => {
            if (res.replaced) {
              setDoctorToast(
                res.insertedCount > 0
                  ? `Card rewritten + ${res.insertedCount} split card${res.insertedCount === 1 ? '' : 's'} added.`
                  : 'Card rewritten with Card Doctor.',
              )
            } else {
              setDoctorToast(
                res.mode === 'insert_and_suspend'
                  ? `Added ${res.insertedCount} atomic card${res.insertedCount === 1 ? '' : 's'} and suspended original leech.`
                  : `Added ${res.insertedCount} atomic card${res.insertedCount === 1 ? '' : 's'}.`,
              )
            }
          }}
        />
      )}
    </div>
  )
}
