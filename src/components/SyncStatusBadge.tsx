import {
  Cloud,
  CloudAlert,
  CloudOff,
  CloudUpload,
  Link2Off,
  RefreshCw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { t, type TranslationKey } from '@/lib/i18n'
import type { SupportedLocale } from '@/lib/settingsStore'
import type { SyncProviderId } from '@/lib/sync/registry'
import type { SyncStatusKind } from '@/lib/sync/types'
import { cn } from '@/lib/utils'

interface SyncStatusBadgeProps {
  status: SyncStatusKind
  hasPendingChanges: boolean
  lastSyncedAt: number | null
  syncError: string | null
  providerId: SyncProviderId | null
  language: SupportedLocale
  onClick: () => void
}

const STATUS_LABEL_KEY: Record<SyncStatusKind, TranslationKey> = {
  local: 'sync.local',
  unlinked: 'sync.relink',
  syncing: 'sync.syncing',
  error: 'sync.error',
  offline: 'sync.offline',
  pending: 'sync.pending',
  synced: 'sync.synced',
}

function buildTooltip(params: {
  status: SyncStatusKind
  hasPendingChanges: boolean
  lastSyncedAt: number | null
  syncError: string | null
  providerId: SyncProviderId | null
}): string {
  const providerLabel =
    params.providerId === 'github'
      ? 'GitHub'
      : params.providerId === 'local-file'
        ? 'Cloud Folder'
        : 'Local'
  const lastSyncStr = params.lastSyncedAt
    ? ` · Last synced ${new Date(params.lastSyncedAt).toLocaleString()}`
    : ''

  switch (params.status) {
    case 'local':
      return 'Local Only (IndexedDB) — Click to configure BYOS Sync'
    case 'unlinked':
      return `${providerLabel} sync needs setup or relinking — Click to configure`
    case 'syncing':
      return `Syncing with ${providerLabel}...`
    case 'error':
      return `Sync error: ${params.syncError ?? 'Unknown error'} — Click for details`
    case 'offline':
      return params.hasPendingChanges
        ? `Offline with unsynced changes — will sync to ${providerLabel} when back online`
        : `Offline — waiting for network connection (${providerLabel})`
    case 'pending':
      return `Unsynced local changes — autosyncing to ${providerLabel} shortly${lastSyncStr}`
    case 'synced':
      return `Synced with ${providerLabel}${lastSyncStr}`
  }
}

export function SyncStatusBadge({
  status,
  hasPendingChanges,
  lastSyncedAt,
  syncError,
  providerId,
  language,
  onClick,
}: SyncStatusBadgeProps) {
  const label = t(language, STATUS_LABEL_KEY[status])
  const tooltip = buildTooltip({
    status,
    hasPendingChanges,
    lastSyncedAt,
    syncError,
    providerId,
  })

  return (
    <Button
      variant="outline"
      size="sm"
      data-sync-status={status}
      className={cn(
        'size-9 px-0 border-transparent bg-transparent shadow-none sm:h-8 sm:w-auto sm:px-2.5 sm:border-input sm:bg-background sm:shadow-xs gap-1.5 text-xs',
        status === 'error' && 'text-destructive sm:border-destructive/40',
        (status === 'pending' || status === 'unlinked') &&
          'sm:border-warning/40',
      )}
      title={tooltip}
      aria-label={`${label} — ${tooltip}`}
      onClick={onClick}
    >
      {status === 'syncing' ? (
        <RefreshCw className="size-3.5 animate-spin text-info" />
      ) : status === 'error' ? (
        <CloudAlert className="size-3.5 text-destructive" />
      ) : status === 'unlinked' ? (
        <Link2Off className="size-3.5 text-warning" />
      ) : status === 'offline' ? (
        <span className="relative inline-flex items-center">
          <CloudOff
            className={cn(
              'size-3.5',
              hasPendingChanges ? 'text-warning' : 'text-muted-foreground',
            )}
          />
          {hasPendingChanges && (
            <span className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-warning" />
          )}
        </span>
      ) : status === 'pending' ? (
        <span className="relative inline-flex items-center">
          <CloudUpload className="size-3.5 text-warning" />
          <span className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-warning animate-pulse" />
        </span>
      ) : status === 'synced' ? (
        <Cloud className="size-3.5 text-success" />
      ) : (
        <Cloud className="size-3.5 text-muted-foreground" />
      )}
      <span className="hidden sm:inline">{label}</span>
    </Button>
  )
}
