import { useMemo, useState } from 'react'
import { Check, Search, X } from 'lucide-react'
import { RemIcon } from '@/components/RemIcon'
import {
  buildBreadcrumbs,
  collectSubtreeIds,
  getDisabledDeckRemIds,
} from '@/lib/tree'
import { cn } from '@/lib/utils'
import type { Card, Rem } from '@/types/domain'

interface ScopePickerProps {
  allRems: Rem[]
  allCards?: Card[]
  selectedIds: string[]
  onChange: (nextIds: string[]) => void
  label?: string
  placeholder?: string
  expanded?: boolean
  required?: boolean
  emptyHint?: string
}

type TypeFilter = 'all' | 'folder' | 'document'

export function ScopePicker({
  allRems,
  allCards,
  selectedIds,
  onChange,
  label = 'Folders & Documents',
  placeholder = 'Search notes...',
  expanded = false,
  required = false,
  emptyHint = 'Select at least one folder or document.',
}: ScopePickerProps) {
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')

  const disabledRemIds = useMemo(
    () => getDisabledDeckRemIds(allRems),
    [allRems],
  )

  const cardCountByRemId = useMemo(() => {
    if (!allCards) return null
    const directCount = new Map<string, number>()
    for (const card of allCards) {
      if (
        card.deletedAt !== null ||
        card.suspended ||
        disabledRemIds.has(card.remId)
      ) {
        continue
      }
      directCount.set(card.remId, (directCount.get(card.remId) ?? 0) + 1)
    }
    const result = new Map<string, number>()
    for (const rem of allRems) {
      if (
        rem.deletedAt !== null &&
        (rem.type === 'folder' || rem.type === 'document')
      ) {
        continue
      }
      if (rem.type !== 'folder' && rem.type !== 'document') continue
      let total = 0
      for (const subId of collectSubtreeIds(allRems, rem.id)) {
        total += directCount.get(subId) ?? 0
      }
      result.set(rem.id, total)
    }
    return result
  }, [allRems, allCards, disabledRemIds])

  const candidates = useMemo(() => {
    return allRems
      .filter(
        (r) =>
          r.deletedAt === null &&
          (r.type === 'folder' || r.type === 'document'),
      )
      .map((rem) => {
        const trail = buildBreadcrumbs(allRems, rem.id).slice(0, -1)
        const parentPath = trail.map((t) => t.content || 'Untitled').join(' / ')
        return {
          rem,
          title: rem.content || 'Untitled',
          parentPath,
          cardCount: cardCountByRemId?.get(rem.id) ?? null,
        }
      })
  }, [allRems, cardCountByRemId])

  const candidateById = useMemo(
    () => new Map(candidates.map((c) => [c.rem.id, c])),
    [candidates],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return candidates.filter((c) => {
      if (expanded && typeFilter !== 'all' && c.rem.type !== typeFilter) {
        return false
      }
      if (!q) return true
      return (
        c.title.toLowerCase().includes(q) ||
        c.parentPath.toLowerCase().includes(q)
      )
    })
  }, [candidates, query, expanded, typeFilter])

  function toggleId(id: string) {
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((item) => item !== id))
    } else {
      onChange([...selectedIds, id])
    }
  }

  return (
    <div className={cn(expanded ? 'space-y-3' : 'space-y-2')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="text-xs font-medium text-muted-foreground">
            {label}
          </span>
          {required && (
            <span className="text-[10px] font-medium text-amber-600 dark:text-amber-400">
              (required)
            </span>
          )}
          {selectedIds.length > 0 && (
            <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium leading-none tabular-nums text-foreground">
              {selectedIds.length}
            </span>
          )}
        </div>
        {selectedIds.length > 0 && (
          <button
            type="button"
            onClick={() => onChange([])}
            className="text-xs text-muted-foreground hover:text-foreground px-1 py-0.5 cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>

      {required && selectedIds.length === 0 && (
        <div className="rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
          {emptyHint}
        </div>
      )}

      {selectedIds.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selectedIds.map((id) => {
            const item = candidateById.get(id)
            if (!item) return null
            return (
              <span
                key={id}
                className="inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-foreground max-w-full min-w-0"
              >
                <RemIcon rem={item.rem} className="size-3 shrink-0" />
                <span className="truncate max-w-[10.5rem] sm:max-w-44">
                  {item.title}
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${item.title}`}
                  onClick={() => toggleId(id)}
                  className="rounded p-1 sm:p-0.5 -mr-0.5 text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                >
                  <X className="size-3" />
                </button>
              </span>
            )
          })}
        </div>
      )}

      <div className={cn(expanded ? 'space-y-2' : 'space-y-1.5')}>
        <div className="relative">
          <Search
            className={cn(
              'text-muted-foreground absolute top-1/2 -translate-y-1/2 pointer-events-none',
              expanded ? 'size-4 left-3' : 'size-3.5 left-2.5',
            )}
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className={cn(
              'w-full rounded-lg border border-input bg-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              expanded
                ? 'h-10 pl-9 pr-9 text-base sm:text-sm'
                : 'h-10 sm:h-8 pl-8 pr-8 text-base sm:text-xs',
            )}
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 sm:p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        {expanded && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full">
              {(
                [
                  ['all', 'All'],
                  ['folder', 'Folders'],
                  ['document', 'Documents'],
                ] as const
              ).map(([kind, text]) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setTypeFilter(kind)}
                  className={cn(
                    'rounded-md border px-2.5 py-1.5 sm:py-1 text-xs sm:text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                    typeFilter === kind
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background text-muted-foreground hover:bg-accent hover:text-foreground',
                  )}
                >
                  {text}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {filtered.length}{' '}
              {filtered.length === 1 ? 'result' : 'results'}
            </span>
          </div>
        )}
      </div>

      <div
        className={cn(
          'overflow-y-auto rounded-lg border bg-background/60 divide-y',
          expanded ? 'max-h-[40dvh] sm:max-h-72' : 'max-h-[34dvh] sm:max-h-48',
        )}
      >
        {filtered.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-muted-foreground">
            No matching folders or documents
          </div>
        ) : (
          filtered.map(({ rem, title, parentPath, cardCount }) => {
            const selected = selectedIds.includes(rem.id)
            const isDisabled = disabledRemIds.has(rem.id)
            return (
              <button
                key={rem.id}
                type="button"
                onClick={() => toggleId(rem.id)}
                className={cn(
                  'w-full flex items-center justify-between gap-3 text-left transition-colors cursor-pointer',
                  expanded ? 'px-3.5 py-3 sm:py-2.5' : 'px-3 py-2.5 sm:py-2',
                  selected
                    ? 'bg-primary/10 text-foreground'
                    : 'text-foreground/90 hover:bg-accent/50',
                )}
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <RemIcon
                    rem={rem}
                    className={cn('size-4 mt-0.5 shrink-0', isDisabled && 'opacity-55')}
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className={cn(
                        'truncate font-medium',
                        expanded ? 'text-sm' : 'text-xs',
                        isDisabled && 'text-muted-foreground',
                      )}
                    >
                      {title}
                    </div>
                    {parentPath && (
                      <div className="truncate text-[11px] text-muted-foreground">
                        {parentPath}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  {isDisabled && (
                    <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      Disabled
                    </span>
                  )}
                  {cardCount !== null && (
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {cardCount} {cardCount === 1 ? 'card' : 'cards'}
                    </span>
                  )}
                  <span
                    className={cn(
                      'size-5 sm:size-4 rounded border flex items-center justify-center transition-colors',
                      selected
                        ? 'bg-primary border-primary text-primary-foreground'
                        : 'border-muted-foreground/40',
                    )}
                  >
                    {selected && <Check className="size-3 stroke-[2.5]" />}
                  </span>
                </div>
              </button>
            )
          })
        )}
      </div>
    </div>
  )
}
