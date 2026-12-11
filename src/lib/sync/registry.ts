import {
  safeLocalStorageGet,
  safeLocalStorageRemove,
  safeLocalStorageSet,
} from '@/lib/storageHealth'
import { createGitHubSyncAdapter } from '@/lib/sync/adapters/githubAdapter'
import { createLocalFileSyncAdapter } from '@/lib/sync/adapters/localFileAdapter'
import { notifySyncConfigChange } from '@/lib/sync/syncEvents'
import type { SyncAdapter } from '@/lib/sync/types'

export type SyncProviderId = 'github' | 'local-file'

const ACTIVE_PROVIDER_KEY = 'opencard-active-sync-provider'

export function getSyncAdapters(): SyncAdapter[] {
  return [createGitHubSyncAdapter(), createLocalFileSyncAdapter()]
}

export function getSyncAdapterById(id: string | null): SyncAdapter | null {
  if (!id) return null
  return getSyncAdapters().find((a) => a.id === id) ?? null
}

export function getActiveSyncProviderId(): SyncProviderId | null {
  const val = safeLocalStorageGet(ACTIVE_PROVIDER_KEY)
  if (val === 'github' || val === 'local-file') return val
  return null
}

export function setActiveSyncProviderId(id: SyncProviderId | null): void {
  if (id) {
    safeLocalStorageSet(ACTIVE_PROVIDER_KEY, id)
  } else {
    safeLocalStorageRemove(ACTIVE_PROVIDER_KEY)
  }
  notifySyncConfigChange()
}

export interface PlannedSyncProviderMeta {
  id: string
  name: string
  description: string
}

/**
 * Extensible registry metadata for upcoming BYOS SyncAdapter implementations.
 */
export const UPCOMING_SYNC_PROVIDERS: PlannedSyncProviderMeta[] = [
  {
    id: 'google-drive',
    name: 'Google Drive (OAuth)',
    description:
      'Direct Google Drive appDataFolder adapter (currently supported via Google Drive desktop folder).',
  },
  {
    id: 'dropbox',
    name: 'Dropbox (OAuth)',
    description:
      'Direct Dropbox API adapter (currently supported via Dropbox desktop folder).',
  },
  {
    id: 'webdav',
    name: 'WebDAV / Nextcloud',
    description:
      'Direct Nextcloud, ownCloud, or NAS WebDAV endpoint using the SyncAdapter interface.',
  },
]
