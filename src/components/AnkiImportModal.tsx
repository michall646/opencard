import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileArchive, FolderTree, Image as ImageIcon, Loader2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { AnkiImportOptions, ParsedAnkiImport } from '@/lib/anki/types'

interface AnkiImportModalProps {
  parsed: ParsedAnkiImport | null
  importing: boolean
  error: string | null
  onCancel: () => void
  onConfirm: (options: AnkiImportOptions) => Promise<void>
}

export function AnkiImportModal({
  parsed,
  importing,
  error,
  onCancel,
  onConfirm,
}: AnkiImportModalProps) {
  const [preserveScheduling, setPreserveScheduling] = useState(
    Boolean(parsed?.hasSchedulingData),
  )
  const [showSkippedDetails, setShowSkippedDetails] = useState(false)

  useEffect(() => {
    if (!parsed) return
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !importing) {
        e.preventDefault()
        onCancel()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [parsed, importing, onCancel])

  const breakdown = useMemo(() => {
    if (!parsed) {
      return {
        basic: 0,
        reversed: 0,
        cloze: 0,
        estimatedCards: 0,
        referencedMediaCount: 0,
      }
    }
    let basic = 0
    let reversed = 0
    let cloze = 0
    let estimatedCards = 0
    const referencedMedia = new Set<string>()

    for (const note of parsed.notes) {
      for (const f of note.mediaFilenames) {
        if (parsed.mediaFiles.has(f)) referencedMedia.add(f)
      }
      if (note.kind === 'reversed') {
        reversed += 1
        estimatedCards += 2
      } else if (note.kind === 'cloze') {
        cloze += 1
        const matches = [...note.front.matchAll(/\{\{c(\d+)::/g)]
        const uniqueClozes = new Set(matches.map((m) => m[1]))
        estimatedCards += Math.max(1, uniqueClozes.size)
      } else {
        basic += 1
        estimatedCards += 1
      }
    }

    return {
      basic,
      reversed,
      cloze,
      estimatedCards,
      referencedMediaCount: referencedMedia.size,
    }
  }, [parsed])

  if (!parsed) return null

  const formatLabel =
    parsed.sourceKind === 'apkg'
      ? '.apkg package'
      : parsed.sourceKind === 'tsv'
        ? 'TSV deck'
        : 'CSV deck'

  const previewNotes = parsed.notes.slice(0, 3)
  const visibleDecks = parsed.decks.slice(0, 8)
  const extraDeckCount = Math.max(0, parsed.decks.length - visibleDecks.length)

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        if (!importing) onCancel()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Anki Import Preview"
        className="w-full max-w-xl max-h-[92dvh] sm:max-h-[85dvh] rounded-t-2xl sm:rounded-xl border bg-popover text-popover-foreground shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b px-4 sm:px-5 py-3 sm:py-3.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <FileArchive className="size-4 text-primary shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold truncate">
                Import Anki Deck
              </h3>
              <p className="text-[11px] text-muted-foreground truncate">
                {parsed.sourceFilename} · {formatLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close Anki import preview"
            disabled={importing}
            onClick={onCancel}
            className="rounded p-1.5 sm:p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40 cursor-pointer shrink-0"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-lg border bg-card/60 p-2.5">
              <div className="text-[11px] text-muted-foreground">Decks</div>
              <div className="text-base font-semibold tabular-nums mt-0.5">
                {parsed.decks.length}
              </div>
            </div>
            <div className="rounded-lg border bg-card/60 p-2.5">
              <div className="text-[11px] text-muted-foreground">Notes</div>
              <div className="text-base font-semibold tabular-nums mt-0.5">
                {parsed.notes.length}
              </div>
            </div>
            <div className="rounded-lg border bg-card/60 p-2.5">
              <div className="text-[11px] text-muted-foreground">Cards</div>
              <div className="text-base font-semibold tabular-nums mt-0.5">
                {breakdown.estimatedCards}
              </div>
            </div>
            <div className="rounded-lg border bg-card/60 p-2.5">
              <div className="text-[11px] text-muted-foreground">Skipped</div>
              <div className="text-base font-semibold tabular-nums mt-0.5">
                {parsed.skipped.length}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            {breakdown.basic > 0 && (
              <span className="rounded border bg-background px-2 py-0.5">
                Basic: {breakdown.basic}
              </span>
            )}
            {breakdown.reversed > 0 && (
              <span className="rounded border bg-background px-2 py-0.5">
                Reversed: {breakdown.reversed}
              </span>
            )}
            {breakdown.cloze > 0 && (
              <span className="rounded border bg-background px-2 py-0.5">
                Cloze: {breakdown.cloze}
              </span>
            )}
            {breakdown.referencedMediaCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded border bg-background px-2 py-0.5">
                <ImageIcon className="size-3" />
                {breakdown.referencedMediaCount} image
                {breakdown.referencedMediaCount === 1 ? '' : 's'}
              </span>
            )}
          </div>

          {parsed.decks.length > 0 && (
            <div className="rounded-lg border bg-card/40 p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <FolderTree className="size-3.5" />
                <span>Deck Mapping (Folders &amp; Documents)</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {visibleDecks.map((deck) => (
                  <span
                    key={deck}
                    className="rounded bg-accent/70 px-2 py-0.5 text-[11px] text-foreground break-words max-w-full"
                  >
                    {deck}
                  </span>
                ))}
                {extraDeckCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[11px] text-muted-foreground">
                    +{extraDeckCount} more
                  </span>
                )}
              </div>
            </div>
          )}

          {previewNotes.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Preview
              </div>
              <div className="space-y-1.5">
                {previewNotes.map((note, idx) => (
                  <div
                    key={idx}
                    className="rounded-md border bg-background/70 px-3 py-2 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span className="truncate">{note.deckPath.join(' / ')}</span>
                      <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] uppercase shrink-0">
                        {note.kind}
                      </span>
                    </div>
                    <div className="text-foreground break-words line-clamp-2">
                      {note.kind === 'cloze'
                        ? note.front
                        : `${note.front} ${note.kind === 'reversed' ? '<>' : '::'} ${note.back}`}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {parsed.skipped.length > 0 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-300 font-medium">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  {parsed.skipped.length} item
                  {parsed.skipped.length === 1 ? '' : 's'} will be skipped
                </span>
                <button
                  type="button"
                  onClick={() => setShowSkippedDetails((s) => !s)}
                  className="text-[11px] underline underline-offset-2 cursor-pointer py-0.5"
                >
                  {showSkippedDetails ? 'Hide details' : 'Show details'}
                </button>
              </div>
              {showSkippedDetails && (
                <ul className="space-y-1 text-[11px] text-muted-foreground max-h-28 overflow-y-auto pl-4 list-disc">
                  {parsed.skipped.slice(0, 20).map((item, idx) => (
                    <li key={idx}>
                      {item.reason}
                      {item.detail ? ` (${item.detail})` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <label className="flex items-start gap-2.5 rounded-lg border bg-card/40 p-3 cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5 size-5 sm:size-4 shrink-0 rounded border-border accent-primary"
              disabled={!parsed.hasSchedulingData || importing}
              checked={parsed.hasSchedulingData ? preserveScheduling : false}
              onChange={(e) => setPreserveScheduling(e.target.checked)}
            />
            <span className="space-y-0.5 min-w-0">
              <span className="block font-medium text-foreground">
                Preserve Anki review scheduling / FSRS state
              </span>
              <span className="block text-[11px] text-muted-foreground">
                {parsed.hasSchedulingData
                  ? 'Keep intervals, due dates, reps, lapses, and suspended flags from this .apkg package.'
                  : 'No prior review history found — cards will be created fresh in New state.'}
              </span>
            </span>
          </label>

          {error && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive">
              {error}
            </div>
          )}
        </div>

        <div className="border-t px-4 sm:px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] flex flex-wrap items-center justify-end gap-2 shrink-0 bg-card/30">
          <Button
            variant="ghost"
            size="sm"
            className="h-9 sm:h-8"
            disabled={importing}
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={importing || parsed.notes.length === 0}
            className="h-9 sm:h-8 gap-1.5"
            onClick={() =>
              void onConfirm({
                preserveScheduling:
                  parsed.hasSchedulingData && preserveScheduling,
              })
            }
          >
            {importing ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                <span>Importing...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="size-3.5" />
                <span>Import {parsed.notes.length} Notes</span>
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}
