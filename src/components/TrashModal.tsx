import { useMemo, useState } from 'react'
import { FileText, Folder, RotateCcw, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  emptyTrash,
  permanentlyDeleteRemSubtree,
  restoreRemSubtree,
} from '@/db/remRepository'
import { formatRelativeTime } from '@/lib/docContext'
import { getTopLevelTrashedRems } from '@/lib/sidebarTree'
import type { Rem } from '@/types/domain'

interface TrashModalProps {
  open: boolean
  onClose: () => void
  allRems: Rem[]
  onRestored: (remId: string) => void
}

export function TrashModal({
  open,
  onClose,
  allRems,
  onRestored,
}: TrashModalProps) {
  const [confirmEmpty, setConfirmEmpty] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [emptying, setEmptying] = useState(false)

  const items = useMemo(() => getTopLevelTrashedRems(allRems), [allRems])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Trash"
        className="w-full max-w-lg max-h-[88dvh] sm:max-h-[80dvh] rounded-t-2xl sm:rounded-xl border bg-popover text-popover-foreground shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b px-4 sm:px-5 py-3 sm:py-3.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Trash2 className="size-4 shrink-0 text-muted-foreground" />
            <h2 className="text-sm font-semibold truncate">
              Trash {items.length > 0 ? `(${items.length})` : ''}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {items.length > 0 && !confirmEmpty && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 sm:h-7 px-2.5 text-xs text-destructive border-destructive/40 hover:bg-destructive/10"
                onClick={() => setConfirmEmpty(true)}
              >
                Empty Trash
              </Button>
            )}
            {items.length > 0 && confirmEmpty && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={emptying}
                  className="h-8 sm:h-7 px-2.5 text-xs"
                  onClick={async () => {
                    setEmptying(true)
                    try {
                      await emptyTrash()
                      setConfirmEmpty(false)
                    } finally {
                      setEmptying(false)
                    }
                  }}
                >
                  {emptying ? 'Emptying...' : 'Confirm Empty'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 sm:h-7 px-2 text-xs"
                  onClick={() => setConfirmEmpty(false)}
                >
                  Cancel
                </Button>
              </div>
            )}
            <button
              type="button"
              aria-label="Close trash"
              onClick={onClose}
              className="rounded p-1.5 sm:p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-3.5 pt-3.5 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:p-4">
          {items.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Trash2 className="size-8 mx-auto text-muted-foreground/50" />
              <p className="text-sm font-medium">Trash is empty</p>
              <p className="text-xs text-muted-foreground">
                Deleted folders and documents appear here so you can restore
                them anytime.
              </p>
            </div>
          ) : (
            <div className="rounded-lg border divide-y bg-card/30 overflow-hidden">
              {items.map(({ rem, childItemCount }) => {
                const isFolder = rem.type === 'folder'
                const isBusy = busyId === rem.id

                return (
                  <div
                    key={rem.id}
                    className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3 px-3 sm:px-3.5 py-2.5 min-w-0"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {isFolder ? (
                        <Folder className="size-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <FileText className="size-4 shrink-0 text-muted-foreground" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium truncate">
                          {rem.content || 'Untitled'}
                        </div>
                        <div className="text-[11px] text-muted-foreground tabular-nums truncate">
                          Deleted {formatRelativeTime(rem.deletedAt)}
                          {childItemCount > 0 &&
                            ` · +${childItemCount} ${childItemCount === 1 ? 'item' : 'items'}`}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isBusy}
                        className="h-8 sm:h-7 px-2.5 text-xs gap-1"
                        onClick={async () => {
                          setBusyId(rem.id)
                          try {
                            const ok = await restoreRemSubtree(rem.id)
                            if (ok) {
                              onRestored(rem.id)
                            }
                          } finally {
                            setBusyId(null)
                          }
                        }}
                      >
                        <RotateCcw className="size-3" />
                        <span>Restore</span>
                      </Button>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={isBusy}
                        title="Delete forever"
                        aria-label={`Delete ${rem.content || 'Untitled'} forever`}
                        className="size-8 sm:size-7 text-muted-foreground hover:text-destructive"
                        onClick={async () => {
                          setBusyId(rem.id)
                          try {
                            await permanentlyDeleteRemSubtree(rem.id)
                          } finally {
                            setBusyId(null)
                          }
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
