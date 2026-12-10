import { memo, useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Cloud,
  CloudAlert,
  CloudOff,
  CloudUpload,
  Link2Off,
  RefreshCw,
  Settings,
} from 'lucide-react'
import { FloatingPortal } from '@/components/FloatingPortal'
import { SyncStatusBadge } from '@/components/SyncStatusBadge'
import { Button } from '@/components/ui/button'
import { formatRelativeTime } from '@/lib/docContext'
import type { SupportedLocale } from '@/lib/settingsStore'
import type { SyncProviderId } from '@/lib/sync/registry'
import type { SyncResult, SyncStatusKind } from '@/lib/sync/types'
import { useFloatingPosition } from '@/lib/useFloatingPosition'
import { cn } from '@/lib/utils'

export interface SyncPopoverStats {
  notes: number
  cards: number
  reviews: number
}

interface SyncStatusPopoverProps {
  status: SyncStatusKind
  hasPendingChanges: boolean
  lastSyncedAt: number | null
  syncError: string | null
  providerId: SyncProviderId | null
  syncing: boolean
  pendingCount: number
  stats: SyncPopoverStats
  language: SupportedLocale
  onRunSync: () => Promise<SyncResult | void>
  onOpenSyncSettings: () => void
}

const STATUS_HEADLINE: Record<SyncStatusKind, string> = {
  local: 'Local Only',
  unlinked: 'Needs Relink',
  syncing: 'Syncing…',
  error: 'Sync Error',
  offline: 'Offline',
  pending: 'Changes Pending',
  synced: 'Synced',
}

function getProviderLabel(providerId: SyncProviderId | null): string {
  if (providerId === 'github') return 'GitHub'
  if (providerId === 'local-file') return 'Cloud Folder'
  return 'Local IndexedDB'
}

export const SyncStatusPopover = memo(function SyncStatusPopover({
  status,
  hasPendingChanges,
  lastSyncedAt,
  syncError,
  providerId,
  syncing,
  pendingCount,
  stats,
  language,
  onRunSync,
  onOpenSyncSettings,
}: SyncStatusPopoverProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const { floatingRef, style } = useFloatingPosition({
    open,
    anchorRef: containerRef,
    preferredPlacement: 'bottom',
    align: 'end',
    offset: 8,
    margin: 10,
    fallbackWidth: 320,
    fallbackHeight: 300,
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

  const providerLabel = getProviderLabel(providerId)
  const pendingDisplay =
    pendingCount > 0 ? String(pendingCount) : hasPendingChanges ? 'Queued' : '0'
  const hasPending = pendingCount > 0 || hasPendingChanges

  return (
    <div ref={containerRef} className="relative">
      <SyncStatusBadge
        status={status}
        hasPendingChanges={hasPendingChanges}
        lastSyncedAt={lastSyncedAt}
        syncError={syncError}
        providerId={providerId}
        language={language}
        onClick={() => setOpen((prev) => !prev)}
      />

      {open && (
        <FloatingPortal>
          <div
            ref={floatingRef}
            style={style}
            role="dialog"
            aria-label="Sync status"
            className="w-[min(20rem,calc(100vw-20px))] max-h-[calc(100dvh-24px)] overflow-y-auto rounded-xl border bg-popover text-popover-foreground shadow-xl z-50 p-3.5 sm:p-4 space-y-3"
          >
          {/* Header */}
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-1.5">
                {status === 'syncing' ? (
                  <RefreshCw className="size-3.5 animate-spin text-info shrink-0" />
                ) : status === 'error' ? (
                  <CloudAlert className="size-3.5 text-destructive shrink-0" />
                ) : status === 'unlinked' ? (
                  <Link2Off className="size-3.5 text-warning shrink-0" />
                ) : status === 'offline' ? (
                  <CloudOff className="size-3.5 text-warning shrink-0" />
                ) : status === 'pending' ? (
                  <CloudUpload className="size-3.5 text-warning shrink-0" />
                ) : status === 'synced' ? (
                  <Cloud className="size-3.5 text-success shrink-0" />
                ) : (
                  <Cloud className="size-3.5 text-muted-foreground shrink-0" />
                )}
                <span className="text-sm font-semibold">
                  {STATUS_HEADLINE[status]}
                </span>
              </div>
              <p
                className="text-xs text-muted-foreground"
                title={
                  lastSyncedAt
                    ? new Date(lastSyncedAt).toLocaleString()
                    : undefined
                }
              >
                Last synced: {formatRelativeTime(lastSyncedAt)}
              </p>
            </div>

            <span className="rounded-md border bg-card/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground shrink-0">
              {providerLabel}
            </span>
          </div>

          {/* Conditional Alert */}
          {syncError && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-xs text-destructive break-words">
              {syncError}
            </div>
          )}
          {!syncError && status === 'unlinked' && (
            <div className="rounded-md border border-warning/40 bg-warning/10 px-2.5 py-2 text-xs text-warning">
              {providerId === 'local-file'
                ? 'File handle needs relinking after reload in Sync Settings.'
                : 'Sync provider needs configuration before autosync can run.'}
            </div>
          )}
          {!syncError && status === 'offline' && (
            <div className="rounded-md border border-warning/40 bg-warning/10 px-2.5 py-2 text-xs text-warning">
              {hasPendingChanges
                ? 'Offline with local changes queued — will sync once online.'
                : 'Offline — waiting for network connection.'}
            </div>
          )}

          {/* Sync Stats 2x2 Grid */}
          <div className="grid grid-cols-2 gap-2 rounded-lg border bg-card/50 p-2.5">
            <div className="space-y-0.5">
              <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                Notes
              </div>
              <div className="text-sm font-semibold tabular-nums">
                {stats.notes}
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                Cards
              </div>
              <div className="text-sm font-semibold tabular-nums">
                {stats.cards}
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                Reviews
              </div>
              <div className="text-sm font-semibold tabular-nums">
                {stats.reviews}
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                Pending
              </div>
              <div
                className={cn(
                  'text-sm font-semibold tabular-nums',
                  hasPending && 'text-warning',
                )}
              >
                {pendingDisplay}
              </div>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t">
            {providerId && status !== 'unlinked' ? (
              <Button
                type="button"
                size="sm"
                disabled={syncing || status === 'offline'}
                onClick={() => void onRunSync()}
                className="h-9 sm:h-8 gap-1.5 text-xs"
              >
                <RefreshCw
                  className={cn('size-3.5', syncing && 'animate-spin')}
                />
                <span>{syncing ? 'Syncing…' : 'Sync Now'}</span>
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setOpen(false)
                  onOpenSyncSettings()
                }}
                className="h-9 sm:h-8 gap-1.5 text-xs"
              >
                <Settings className="size-3.5" />
                <span>Configure Sync</span>
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setOpen(false)
                onOpenSyncSettings()
              }}
              className="h-9 sm:h-8 gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <span>Sync Settings</span>
              <ArrowRight className="size-3.5" />
            </Button>
          </div>
          </div>
        </FloatingPortal>
      )}
    </div>
  )
})
