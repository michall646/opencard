import { useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  Upload,
} from 'lucide-react'
import {
  SettingRow,
  SettingsGroup,
  SettingsSelect,
  UnsavedChangesBar,
} from '@/components/settings/SettingsPrimitives'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { triggerFileDownload } from '@/lib/exportWorkspace'
import {
  DEFAULT_GITHUB_COMMIT_AUTHOR_EMAIL,
  DEFAULT_GITHUB_COMMIT_AUTHOR_NAME,
  loadGitHubConfig,
  saveGitHubConfig,
  testGitHubConnection,
  type GitHubSyncConfig,
} from '@/lib/sync/adapters/githubAdapter'
import {
  createAndLinkSyncFile,
  getLinkedFileStatus,
  linkExistingSyncFile,
  supportsFileSystemAccess,
  unlinkSyncFile,
} from '@/lib/sync/adapters/localFileAdapter'
import {
  getActiveSyncProviderId,
  setActiveSyncProviderId,
  UPCOMING_SYNC_PROVIDERS,
} from '@/lib/sync/registry'
import {
  exportLocalSnapshot,
  mergeIncomingSnapshotJson,
} from '@/lib/sync/syncEngine'
import type { SyncResult, SyncStatusKind } from '@/lib/sync/types'
import { cn } from '@/lib/utils'

interface SyncSettingsPanelProps {
  syncing: boolean
  syncStatus: SyncStatusKind
  hasPendingChanges: boolean
  lastSyncedAt: number | null
  lastError: string | null
  onRunSync: () => Promise<SyncResult | void>
  onClearError?: () => void
  onDirtyChange?: (dirty: boolean) => void
  highlightedSettingId?: string | null
}

type ProviderTab = 'github' | 'folder' | 'more'

function areGitHubConfigsEqual(a: GitHubSyncConfig, b: GitHubSyncConfig): boolean {
  return (
    a.owner.trim() === b.owner.trim() &&
    a.repo.trim() === b.repo.trim() &&
    a.branch.trim() === b.branch.trim() &&
    a.path.trim() === b.path.trim() &&
    a.token.trim() === b.token.trim() &&
    Boolean(a.excludeFromContributionStats) ===
      Boolean(b.excludeFromContributionStats) &&
    (a.commitAuthorName ?? '').trim() === (b.commitAuthorName ?? '').trim() &&
    (a.commitAuthorEmail ?? '').trim() === (b.commitAuthorEmail ?? '').trim()
  )
}

export function SyncSettingsPanel({
  syncing,
  syncStatus,
  hasPendingChanges,
  lastSyncedAt,
  lastError,
  onRunSync,
  onClearError,
  onDirtyChange,
  highlightedSettingId,
}: SyncSettingsPanelProps) {
  const [tab, setTab] = useState<ProviderTab>(() =>
    getActiveSyncProviderId() === 'local-file' ? 'folder' : 'github',
  )
  const [savedGhConfig, setSavedGhConfig] =
    useState<GitHubSyncConfig>(loadGitHubConfig)
  const [ghConfig, setGhConfig] = useState<GitHubSyncConfig>(loadGitHubConfig)
  const [testResult, setTestResult] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const [localFeedback, setLocalFeedback] = useState<{
    kind: 'success' | 'error'
    text: string
  } | null>(null)
  const [linkedFile, setLinkedFile] = useState(getLinkedFileStatus)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const activeProvider = getActiveSyncProviderId()
  const fsSupported = supportsFileSystemAccess()

  const hasUnsavedGitHubChanges = !areGitHubConfigsEqual(ghConfig, savedGhConfig)

  useEffect(() => {
    onDirtyChange?.(hasUnsavedGitHubChanges)
  }, [hasUnsavedGitHubChanges, onDirtyChange])

  useEffect(() => {
    return () => {
      onDirtyChange?.(false)
    }
  }, [onDirtyChange])

  async function handleTestGitHub() {
    setTesting(true)
    setTestResult(null)
    setLocalFeedback(null)
    onClearError?.()
    try {
      const info = await testGitHubConnection(ghConfig)
      setTestResult(
        `Connected to ${info.fullName} (${info.isPrivate ? 'Private' : 'Public'})`,
      )
    } catch (err) {
      setLocalFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Connection failed.',
      })
    } finally {
      setTesting(false)
    }
  }

  async function handleSaveAndSyncGitHub(e: React.FormEvent) {
    e.preventDefault()
    setLocalFeedback(null)
    onClearError?.()
    saveGitHubConfig(ghConfig)
    setSavedGhConfig(ghConfig)
    setActiveSyncProviderId('github')
    await onRunSync()
  }

  function handleDiscardGitHub() {
    setGhConfig(savedGhConfig)
    setTestResult(null)
    setLocalFeedback(null)
  }

  async function handleExportSnapshot() {
    setLocalFeedback(null)
    try {
      const snapshot = await exportLocalSnapshot({ includeMedia: true })
      triggerFileDownload(
        'opencard-sync.json',
        JSON.stringify(snapshot, null, 2),
        'application/json;charset=utf-8',
      )
      onClearError?.()
      const mediaCount = snapshot.mediaAssets?.length ?? 0
      setLocalFeedback({
        kind: 'success',
        text:
          mediaCount > 0
            ? `Exported opencard-sync.json (${mediaCount} ${mediaCount === 1 ? 'image' : 'images'}).`
            : 'Exported opencard-sync.json',
      })
    } catch (err) {
      setLocalFeedback({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Failed to export sync snapshot.',
      })
    }
  }

  async function handleImportMergeFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      const res = await mergeIncomingSnapshotJson(text)
      onClearError?.()
      setLocalFeedback({
        kind: 'success',
        text: `Merged successfully (${res.mergedCounts.rems} notes, ${res.mergedCounts.cards} cards).`,
      })
    } catch (err) {
      setLocalFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to merge file.',
      })
    } finally {
      e.target.value = ''
    }
  }

  const manualSnapshotCard = (
    <SettingsGroup
      title="Manual Snapshot Merge"
      description="Download or merge an opencard-sync.json file via Google Drive, Dropbox, iCloud, or AirDrop without overwriting newer edits."
    >
      <div className="p-3.5 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5 min-h-10 sm:min-h-8 flex-1 sm:flex-none"
          onClick={() => void handleExportSnapshot()}
        >
          <Download className="size-3.5" />
          <span>Export Sync Snapshot</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5 min-h-10 sm:min-h-8 flex-1 sm:flex-none"
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload className="size-3.5" />
          <span>Merge Sync Snapshot</span>
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={(e) => void handleImportMergeFile(e)}
          className="hidden"
        />
      </div>
    </SettingsGroup>
  )

  const cloudFolderCard = fsSupported ? (
    <SettingsGroup
      title="Sync via Cloud Folder (Google Drive / Dropbox / iCloud)"
      description="Link an opencard-sync.json file inside any cloud-synced folder on your computer for 1-click two-way HLC merge."
    >
      <div className="p-3.5 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-10 sm:min-h-8"
          onClick={async () => {
            setLocalFeedback(null)
            try {
              const ok = await linkExistingSyncFile()
              if (ok) {
                setLinkedFile(true)
                setActiveSyncProviderId('local-file')
                onClearError?.()
                await onRunSync()
              }
            } catch (err) {
              setLocalFeedback({
                kind: 'error',
                text:
                  err instanceof Error
                    ? err.message
                    : 'Failed to link sync file.',
              })
            }
          }}
        >
          Link Existing File
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-10 sm:min-h-8"
          onClick={async () => {
            setLocalFeedback(null)
            try {
              const ok = await createAndLinkSyncFile()
              if (ok) {
                setLinkedFile(true)
                setActiveSyncProviderId('local-file')
                onClearError?.()
                await onRunSync()
              }
            } catch (err) {
              setLocalFeedback({
                kind: 'error',
                text:
                  err instanceof Error
                    ? err.message
                    : 'Failed to create sync file.',
              })
            }
          }}
        >
          Create New Sync File
        </Button>
        {linkedFile && (
          <>
            <Button
              type="button"
              size="sm"
              disabled={syncing}
              onClick={() => void onRunSync()}
              className="gap-1.5 min-h-10 sm:min-h-8"
            >
              <RefreshCw
                className={cn('size-3.5', syncing && 'animate-spin')}
              />
              <span>Sync File Now</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-10 sm:min-h-8"
              onClick={() => {
                unlinkSyncFile()
                setLinkedFile(false)
                if (activeProvider === 'local-file') {
                  setActiveSyncProviderId(null)
                }
              }}
            >
              Unlink
            </Button>
          </>
        )}
      </div>
    </SettingsGroup>
  ) : (
    <div className="rounded-lg border bg-card/45 px-3.5 py-2.5 text-xs text-muted-foreground">
      Direct folder linking requires a Chromium desktop browser. Use Manual
      Snapshot Merge above on mobile, Firefox, or Safari.
    </div>
  )

  return (
    <div className="space-y-5">
      {/* Current Sync Summary Card */}
      <div className="rounded-lg border bg-card/60 p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium">
            Active Provider:{' '}
            {activeProvider === 'github'
              ? 'GitHub Repository'
              : activeProvider === 'local-file'
                ? 'Cloud Folder File'
                : 'Local Only (IndexedDB)'}
          </span>
          <span
            className={cn(
              'rounded border px-2 py-0.5 text-[11px] font-medium capitalize',
              syncStatus === 'synced' && 'border-success/40 text-success',
              syncStatus === 'error' &&
                'border-destructive/40 text-destructive',
              (syncStatus === 'pending' ||
                syncStatus === 'unlinked' ||
                syncStatus === 'offline') &&
                'border-warning/40 text-warning',
              (syncStatus === 'syncing' || syncStatus === 'local') &&
                'text-muted-foreground',
            )}
          >
            {syncStatus === 'unlinked' ? 'Needs relink' : syncStatus}
          </span>
        </div>

        <p className="text-xs text-muted-foreground">
          {lastSyncedAt
            ? `Last synced ${new Date(lastSyncedAt).toLocaleString()}`
            : 'Not synced with an external provider yet.'}
          {hasPendingChanges && activeProvider
            ? ' · Unsynced local changes queued.'
            : ''}
        </p>

        {activeProvider && (
          <div className="pt-0.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={syncing || syncStatus === 'offline'}
              onClick={() => void onRunSync()}
              className="gap-1.5 min-h-10 sm:min-h-8"
            >
              <RefreshCw
                className={cn('size-3.5', syncing && 'animate-spin')}
              />
              <span>{syncing ? 'Syncing...' : 'Sync Now'}</span>
            </Button>
          </div>
        )}
      </div>

      {/* Provider Selector */}
      <SettingsGroup
        settingId="sync-provider"
        highlighted={highlightedSettingId === 'sync-provider'}
      >
        <SettingRow
          label="Sync Provider"
          htmlFor="sync-provider-select"
          description="Bring your own storage backend without sending notes to a third-party server."
        >
          <SettingsSelect
            id="sync-provider-select"
            aria-label="Sync Provider"
            value={tab}
            onChange={(e) => setTab(e.target.value as ProviderTab)}
          >
            <option value="github">GitHub Repository</option>
            <option value="folder">Cloud Folder &amp; Snapshot</option>
            <option value="more">Upcoming Providers</option>
          </SettingsSelect>
        </SettingRow>
      </SettingsGroup>

      {tab === 'github' && (
        <form onSubmit={handleSaveAndSyncGitHub} className="space-y-4">
          <div className="rounded-lg border bg-card/45 p-3.5 text-xs text-muted-foreground space-y-1.5">
            <p className="font-medium text-foreground">
              Sync to your own private GitHub repository
            </p>
            <p>
              1. Create a private repo on GitHub (e.g.{' '}
              <code>opencard-notes</code>). 2. Generate a{' '}
              <a
                href="https://github.com/settings/personal-access-tokens/new"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 text-primary underline underline-offset-2"
              >
                Fine-grained Token
                <ExternalLink className="size-3" />
              </a>{' '}
              with <strong>Contents: Read &amp; Write</strong> on that repo.
            </p>
            <p className="text-[11px]">
              Uses incremental delta files (<code>sync/deltas/</code>) with
              automatic compaction into <code>sync/base.json</code> and{' '}
              <code>304</code> caching so only changed records are
              transferred. Your token stays only in this browser&apos;s
              localStorage.
            </p>
          </div>

          <SettingsGroup
            title="Repository Configuration"
            settingId="github-sync-config"
            highlighted={highlightedSettingId === 'github-sync-config'}
          >
            <div className="p-3.5 space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    GitHub Username / Owner
                  </span>
                  <input
                    required
                    value={ghConfig.owner}
                    onChange={(e) =>
                      setGhConfig((p) => ({ ...p, owner: e.target.value }))
                    }
                    placeholder="e.g. octocat"
                    className="w-full rounded-md border border-input bg-background px-3 py-1.5 min-h-10 sm:min-h-8 text-sm sm:text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    Repository Name
                  </span>
                  <input
                    required
                    value={ghConfig.repo}
                    onChange={(e) =>
                      setGhConfig((p) => ({ ...p, repo: e.target.value }))
                    }
                    placeholder="e.g. opencard-notes"
                    className="w-full rounded-md border border-input bg-background px-3 py-1.5 min-h-10 sm:min-h-8 text-sm sm:text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </label>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    Branch
                  </span>
                  <input
                    required
                    value={ghConfig.branch}
                    onChange={(e) =>
                      setGhConfig((p) => ({ ...p, branch: e.target.value }))
                    }
                    placeholder="main"
                    className="w-full rounded-md border border-input bg-background px-3 py-1.5 min-h-10 sm:min-h-8 text-sm sm:text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    File Path
                  </span>
                  <input
                    required
                    value={ghConfig.path}
                    onChange={(e) =>
                      setGhConfig((p) => ({ ...p, path: e.target.value }))
                    }
                    placeholder="opencard-sync.json"
                    className="w-full rounded-md border border-input bg-background px-3 py-1.5 min-h-10 sm:min-h-8 text-sm sm:text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  Personal Access Token
                </span>
                <input
                  required
                  type="password"
                  value={ghConfig.token}
                  onChange={(e) =>
                    setGhConfig((p) => ({ ...p, token: e.target.value }))
                  }
                  placeholder="github_pat_..."
                  className="w-full rounded-md border border-input bg-background px-3 py-1.5 min-h-10 sm:min-h-8 text-sm sm:text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
            </div>

            <SettingRow
              label="Exclude sync commits from GitHub contribution stats"
              htmlFor="sync-exclude-contrib"
              inlineControl
              description="Authors sync commits with an email not linked to your GitHub account so frequent note syncs don't clutter your profile contribution graph."
            >
              <Switch
                id="sync-exclude-contrib"
                aria-label="Exclude sync commits from GitHub contribution stats"
                checked={Boolean(ghConfig.excludeFromContributionStats)}
                onCheckedChange={(checked) =>
                  setGhConfig((p) => ({
                    ...p,
                    excludeFromContributionStats: checked,
                  }))
                }
              />
            </SettingRow>

            {ghConfig.excludeFromContributionStats && (
              <div className="p-3.5 grid sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    Commit Author Name (optional)
                  </span>
                  <input
                    type="text"
                    value={ghConfig.commitAuthorName ?? ''}
                    onChange={(e) =>
                      setGhConfig((p) => ({
                        ...p,
                        commitAuthorName: e.target.value,
                      }))
                    }
                    placeholder={DEFAULT_GITHUB_COMMIT_AUTHOR_NAME}
                    className="w-full rounded-md border border-input bg-background px-3 py-1.5 min-h-10 sm:min-h-8 text-sm sm:text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    Commit Author Email (optional)
                  </span>
                  <input
                    type="email"
                    value={ghConfig.commitAuthorEmail ?? ''}
                    onChange={(e) =>
                      setGhConfig((p) => ({
                        ...p,
                        commitAuthorEmail: e.target.value,
                      }))
                    }
                    placeholder={DEFAULT_GITHUB_COMMIT_AUTHOR_EMAIL}
                    className="w-full rounded-md border border-input bg-background px-3 py-1.5 min-h-10 sm:min-h-8 text-sm sm:text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </label>
              </div>
            )}
          </SettingsGroup>

          {testResult && (
            <div className="flex items-center gap-1.5 text-xs text-success">
              <CheckCircle2 className="size-3.5" />
              <span>{testResult}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-10 sm:min-h-8"
                disabled={
                  testing ||
                  !ghConfig.owner ||
                  !ghConfig.repo ||
                  !ghConfig.token
                }
                onClick={() => void handleTestGitHub()}
              >
                {testing ? 'Testing...' : 'Test Connection'}
              </Button>

              {activeProvider === 'github' && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-10 sm:min-h-8"
                  onClick={() => {
                    setActiveSyncProviderId(null)
                    onClearError?.()
                    setLocalFeedback({
                      kind: 'success',
                      text: 'Switched to Local Only',
                    })
                  }}
                >
                  Disconnect
                </Button>
              )}
            </div>

            <Button
              type="submit"
              size="sm"
              disabled={syncing}
              className="gap-1.5 min-h-10 sm:min-h-8"
            >
              <RefreshCw
                className={cn('size-3.5', syncing && 'animate-spin')}
              />
              <span>{syncing ? 'Syncing...' : 'Save & Sync Now'}</span>
            </Button>
          </div>

          <UnsavedChangesBar
            visible={hasUnsavedGitHubChanges}
            saving={syncing}
            saveLabel={syncing ? 'Syncing...' : 'Save & Sync Now'}
            onDiscard={handleDiscardGitHub}
          />
        </form>
      )}

      {tab === 'folder' && (
        <div className="space-y-4">
          {fsSupported ? (
            <>
              {cloudFolderCard}
              {manualSnapshotCard}
            </>
          ) : (
            <>
              {manualSnapshotCard}
              {cloudFolderCard}
            </>
          )}
        </div>
      )}

      {tab === 'more' && (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            openCard uses a modular <code>SyncAdapter</code> interface so
            contributors can plug in additional storage backends without touching
            the outliner or FSRS engine:
          </p>
          <div className="space-y-2">
            {UPCOMING_SYNC_PROVIDERS.map((provider) => (
              <div
                key={provider.id}
                className="rounded-lg border bg-card/50 p-3 space-y-1"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">{provider.name}</span>
                  <span className="text-[10px] rounded border px-1.5 py-0.5 text-muted-foreground">
                    Extensible Adapter
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {provider.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {(localFeedback ||
        lastError ||
        syncStatus === 'pending' ||
        syncStatus === 'offline' ||
        syncStatus === 'unlinked') && (
        <div className="border-t pt-3 space-y-1 text-xs">
          {(localFeedback || lastError) && (
            <p
              className={cn(
                lastError || localFeedback?.kind === 'error'
                  ? 'text-destructive'
                  : 'text-success',
              )}
            >
              {lastError || localFeedback?.text}
            </p>
          )}
          {!lastError && syncStatus === 'unlinked' && (
            <p className="text-warning">
              {activeProvider === 'local-file'
                ? 'Browser file handle resets on reload — click Link Existing File to resume autosync.'
                : 'Active sync provider needs configuration before autosync can run.'}
            </p>
          )}
          {!lastError && syncStatus === 'offline' && (
            <p className="text-warning">
              {hasPendingChanges
                ? 'Offline with unsynced changes — autosync will run when back online.'
                : 'Offline — waiting for network connection.'}
            </p>
          )}
          {!lastError && syncStatus === 'pending' && (
            <p className="text-warning">
              Unsynced changes detected — autosyncing shortly.
            </p>
          )}
        </div>
      )}
    </div>
  )
}
