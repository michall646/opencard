import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  Download,
  HardDrive,
  Keyboard,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react'
import { AnkiImportModal } from '@/components/AnkiImportModal'
import {
  SettingRow,
  SettingsGroup,
} from '@/components/settings/SettingsPrimitives'
import { Button } from '@/components/ui/button'
import { db } from '@/db/database'
import { garbageCollectOrphanedMedia } from '@/db/mediaRepository'
import { ensureWorkspaceSeed } from '@/db/remRepository'
import {
  exportCardsToAnkiDelimited,
  exportWorkspaceToMarkdown,
  exportWorkspaceWithMediaToJson,
  triggerFileDownload,
} from '@/lib/exportWorkspace'
import {
  commitAnkiImport,
  importJsonBackup,
  importMarkdownFile,
  parseAnkiFile,
  type ParsedAnkiImport,
} from '@/lib/importWorkspace'
import type { SupportedLocale } from '@/lib/settingsStore'
import {
  formatBytes,
  getStorageStatus,
  requestPersistentStorage,
  type StorageStatusSnapshot,
} from '@/lib/storageHealth'
import { clearGitHubDeltaState } from '@/lib/sync/adapters/githubAdapter'
import { unlinkSyncFile } from '@/lib/sync/adapters/localFileAdapter'
import { flushPendingOutboxWrites } from '@/lib/sync/outbox'
import { setActiveSyncProviderId } from '@/lib/sync/registry'
import { clearStoredSyncMetadata } from '@/lib/sync/useAutoSync'
import {
  loadActiveCssSnippets,
  loadActiveCustomThemes,
} from '@/lib/theme/themeStore'
import type { CssSnippetRecord, CustomThemeRecord } from '@/lib/theme/types'
import { cn } from '@/lib/utils'
import type { Card, ExamPlan, PomodoroLog, Rem, ReviewLog } from '@/types/domain'

export interface DataSettingsTabProps {
  language: SupportedLocale
  allRems: Rem[]
  allCards: Card[]
  examPlans: ExamPlan[]
  reviewLogs: ReviewLog[]
  pomoLogs: PomodoroLog[]
  customThemes?: CustomThemeRecord[]
  cssSnippets?: CssSnippetRecord[]
  highlightedSettingId?: string | null
  onResetComplete: (newDocId: string) => void
  onSelectRem?: (id: string) => void
  onClose: () => void
}

const SHORTCUT_ITEMS: Array<[string, string]> = [
  ['Ctrl / Cmd + ,', 'Open Settings'],
  ['Ctrl / Cmd + K', 'Command palette & search'],
  ['Tab / Shift + Tab', 'Indent / Outdent bullet'],
  ['Alt + ↑ / ↓', 'Move bullet up / down'],
  ['Ctrl + Shift + C', 'Wrap selection as cloze'],
  ['[[', 'Link or create note'],
  ['Space / 1–4', 'Reveal & rate flashcard'],
  ['B / ← / E', 'Hide card / Previous / Edit'],
]

export function DataSettingsTab({
  language,
  allRems,
  allCards,
  examPlans,
  reviewLogs,
  pomoLogs,
  customThemes,
  cssSnippets,
  highlightedSettingId,
  onResetComplete,
  onSelectRem,
  onClose,
}: DataSettingsTabProps) {
  const [confirmReset, setConfirmReset] = useState(false)
  const [importing, setImporting] = useState(false)
  const [importFeedback, setImportFeedback] = useState<{
    kind: 'success' | 'error'
    message: string
    importedDocId?: string
  } | null>(null)
  const [ankiPreview, setAnkiPreview] = useState<ParsedAnkiImport | null>(null)
  const [ankiImportError, setAnkiImportError] = useState<string | null>(null)
  const [storageStatus, setStorageStatus] =
    useState<StorageStatusSnapshot | null>(null)
  const [requestingPersistence, setRequestingPersistence] = useState(false)
  const [cleaningMedia, setCleaningMedia] = useState(false)
  const [persistenceHint, setPersistenceHint] = useState<string | null>(null)
  const [shortcutsExpanded, setShortcutsExpanded] = useState(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(min-width: 768px)').matches
    }
    return true
  })

  const jsonInputRef = useRef<HTMLInputElement>(null)
  const mdInputRef = useRef<HTMLInputElement>(null)
  const ankiInputRef = useRef<HTMLInputElement>(null)

  const shortcutsOpen =
    shortcutsExpanded || highlightedSettingId === 'shortcuts'

  const refreshStorageStatus = useCallback(async () => {
    const next = await getStorageStatus({ includeMediaBreakdown: true })
    setStorageStatus(next)
  }, [])

  useEffect(() => {
    let cancelled = false
    void getStorageStatus({ includeMediaBreakdown: true }).then((next) => {
      if (!cancelled) {
        setStorageStatus(next)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  async function handleRequestPersistence() {
    setRequestingPersistence(true)
    setPersistenceHint(null)
    try {
      const granted = await requestPersistentStorage()
      await refreshStorageStatus()
      if (granted === false) {
        setPersistenceHint(
          'Browser kept storage as best-effort. Keep periodic JSON backups or sync enabled.',
        )
      }
    } finally {
      setRequestingPersistence(false)
    }
  }

  async function handleCleanupOrphanedMedia() {
    setCleaningMedia(true)
    try {
      const removed = await garbageCollectOrphanedMedia()
      await refreshStorageStatus()
      setImportFeedback({
        kind: 'success',
        message:
          removed > 0
            ? `Removed ${removed} unused ${removed === 1 ? 'image' : 'images'} from local storage.`
            : 'No unused images found.',
      })
    } catch (err) {
      setImportFeedback({
        kind: 'error',
        message:
          err instanceof Error ? err.message : 'Failed to clean up media.',
      })
    } finally {
      setCleaningMedia(false)
    }
  }

  async function handleResetWorkspace() {
    unlinkSyncFile()
    clearGitHubDeltaState()
    clearStoredSyncMetadata()
    setActiveSyncProviderId(null)
    await flushPendingOutboxWrites()
    await db.transaction(
      'rw',
      [
        db.rems,
        db.remRefs,
        db.cards,
        db.reviewLogs,
        db.exams,
        db.examItems,
        db.examPlans,
        db.pomoLogs,
        db.syncOutbox,
        db.mediaAssets,
      ],
      async () => {
        await Promise.all([
          db.rems.clear(),
          db.remRefs.clear(),
          db.cards.clear(),
          db.reviewLogs.clear(),
          db.exams.clear(),
          db.examItems.clear(),
          db.examPlans.clear(),
          db.pomoLogs.clear(),
          db.syncOutbox.clear(),
          db.mediaAssets.clear(),
        ])
      },
    )
    const defaultId = await ensureWorkspaceSeed({ locale: language })
    await refreshStorageStatus()
    setConfirmReset(false)
    onResetComplete(defaultId)
    onClose()
  }

  function handleExportAnki(format: 'tsv' | 'csv') {
    const res = exportCardsToAnkiDelimited({
      allRems,
      allCards,
      format,
    })
    if (res.cardCount === 0) {
      setImportFeedback({
        kind: 'error',
        message:
          res.skippedCount > 0
            ? `No text flashcards to export (${res.skippedCount} image occlusion card(s) skipped).`
            : 'No active flashcards to export yet.',
      })
      return
    }
    triggerFileDownload(
      `opencard-anki.${format}`,
      res.content,
      format === 'tsv'
        ? 'text/tab-separated-values;charset=utf-8'
        : 'text/csv;charset=utf-8',
    )
    if (res.skippedCount > 0) {
      setImportFeedback({
        kind: 'success',
        message: `Exported ${res.cardCount} cards to Anki ${format.toUpperCase()} (${res.skippedCount} image occlusion card(s) skipped).`,
      })
    }
  }

  const usagePct =
    storageStatus?.usageRatio !== null && storageStatus?.usageRatio !== undefined
      ? Math.round(storageStatus.usageRatio * 100)
      : null

  return (
    <div className="space-y-6">
      {importFeedback && (
        <div
          role={importFeedback.kind === 'error' ? 'alert' : 'status'}
          className={cn(
            'flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs',
            importFeedback.kind === 'error'
              ? 'border-destructive/40 bg-destructive/10 text-destructive'
              : 'border-success/40 bg-success/10 text-success',
          )}
        >
          <span>{importFeedback.message}</span>
          {importFeedback.importedDocId && onSelectRem && (
            <button
              type="button"
              onClick={() => {
                onSelectRem(importFeedback.importedDocId!)
                onClose()
              }}
              className="font-medium underline underline-offset-2 shrink-0 cursor-pointer"
            >
              Open Note
            </button>
          )}
        </div>
      )}

      {/* Local Storage */}
      <SettingsGroup
        title="Local Storage"
        description="Browser IndexedDB usage and eviction protection on this device."
        settingId="local-storage"
        highlighted={highlightedSettingId === 'local-storage'}
      >
        <SettingRow
          label={
            <span className="inline-flex items-center gap-1.5">
              <HardDrive className="size-3.5 text-muted-foreground" />
              <span>Storage Usage</span>
            </span>
          }
          description={
            <div className="space-y-1.5">
              {storageStatus === null ? (
                <span>Checking browser storage estimate...</span>
              ) : storageStatus.usageBytes !== null &&
                storageStatus.quotaBytes !== null ? (
                <span>
                  {formatBytes(storageStatus.usageBytes)} used of{' '}
                  {formatBytes(storageStatus.quotaBytes)}
                  {usagePct !== null ? ` (${usagePct}%)` : ''}
                </span>
              ) : storageStatus.usageBytes !== null ? (
                <span>{formatBytes(storageStatus.usageBytes)} used</span>
              ) : (
                <span>Usage estimate unavailable in this browser.</span>
              )}

              {storageStatus?.usageRatio !== null &&
                storageStatus?.usageRatio !== undefined && (
                  <div className="h-1.5 w-full max-w-xs rounded-full bg-muted overflow-hidden">
                    <div
                      className={cn(
                        'h-full rounded-full transition-all',
                        storageStatus.usageRatio >= 0.92
                          ? 'bg-destructive'
                          : storageStatus.usageRatio >= 0.8
                            ? 'bg-warning'
                            : 'bg-primary',
                      )}
                      style={{
                        width: `${Math.max(2, Math.round(storageStatus.usageRatio * 100))}%`,
                      }}
                    />
                  </div>
                )}

              {storageStatus?.mediaCount !== null &&
                storageStatus?.mediaCount !== undefined &&
                storageStatus.mediaCount > 0 && (
                  <div className="text-[11px] text-muted-foreground">
                    Includes {storageStatus.mediaCount} embedded{' '}
                    {storageStatus.mediaCount === 1 ? 'image' : 'images'} (
                    {formatBytes(storageStatus.mediaBytes ?? 0)})
                  </div>
                )}
            </div>
          }
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={cleaningMedia}
            className="gap-1.5 min-h-10 sm:min-h-8 w-full sm:w-auto"
            onClick={() => void handleCleanupOrphanedMedia()}
          >
            <Trash2 className="size-3.5" />
            <span>
              {cleaningMedia ? 'Cleaning...' : 'Clean Up Unused Media'}
            </span>
          </Button>
        </SettingRow>

        <SettingRow
          label={
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="size-3.5 text-muted-foreground" />
              <span>Persistent Storage</span>
            </span>
          }
          badge={
            storageStatus && (
              <span
                data-testid="storage-persistence-status"
                className={cn(
                  'inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium',
                  storageStatus.persisted === true
                    ? 'bg-success/15 text-success'
                    : storageStatus.persisted === false
                      ? 'bg-warning/15 text-warning'
                      : 'bg-muted text-muted-foreground',
                )}
              >
                {storageStatus.persisted === true
                  ? 'Protected'
                  : storageStatus.persisted === false
                    ? 'Best-effort'
                    : 'Unsupported'}
              </span>
            )
          }
          description={
            <div className="space-y-1">
              {storageStatus === null ? (
                <span>Checking storage persistence status...</span>
              ) : storageStatus.persisted === true ? (
                <span>
                  Browser granted persistent storage to reduce automatic eviction
                  under disk pressure.
                </span>
              ) : storageStatus.persisted === false ? (
                <span>
                  Browser may evict local data if device storage runs low.
                  Request persistent storage or keep regular backups.
                </span>
              ) : (
                <span>
                  Persistent Storage API is unavailable in this browser; keep
                  periodic JSON backups or enable sync.
                </span>
              )}
              {persistenceHint && (
                <div className="text-[11px] text-warning">{persistenceHint}</div>
              )}
            </div>
          }
        >
          {storageStatus?.persisted === false &&
          storageStatus.persistSupported ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={requestingPersistence}
              className="min-h-10 sm:min-h-8 w-full sm:w-auto"
              onClick={() => void handleRequestPersistence()}
            >
              {requestingPersistence
                ? 'Requesting...'
                : 'Request Persistence'}
            </Button>
          ) : null}
        </SettingRow>
      </SettingsGroup>

      {/* Export */}
      <SettingsGroup
        title="Export"
        description="Download portable backups or study decks from your local workspace."
        settingId="export"
        highlighted={highlightedSettingId === 'export'}
      >
        <SettingRow
          label="Full JSON Backup"
          description="Notes, flashcards, review history, exam plans, embedded images, custom themes, and CSS snippets."
        >
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 min-h-10 sm:min-h-8 w-full sm:w-auto"
            onClick={async () => {
              const json = await exportWorkspaceWithMediaToJson({
                rems: allRems,
                cards: allCards,
                examPlans,
                reviewLogs,
                pomoLogs,
                customThemes: customThemes ?? loadActiveCustomThemes(),
                cssSnippets: cssSnippets ?? loadActiveCssSnippets(),
              })
              triggerFileDownload(
                'opencard-backup.json',
                json,
                'application/json;charset=utf-8',
              )
            }}
          >
            <Download className="size-3.5" />
            <span>Export JSON</span>
          </Button>
        </SettingRow>

        <SettingRow
          label="Markdown Notes (.md)"
          description="Clean plain-text hierarchy of all active documents."
        >
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 min-h-10 sm:min-h-8 w-full sm:w-auto"
            onClick={() => {
              const md = exportWorkspaceToMarkdown(allRems)
              triggerFileDownload(
                'opencard-workspace.md',
                md,
                'text/markdown;charset=utf-8',
              )
            }}
          >
            <Download className="size-3.5" />
            <span>Export Markdown</span>
          </Button>
        </SettingRow>

        <SettingRow
          label="Anki Flashcards"
          description="Export text flashcards in Anki-compatible tab or comma separated formats."
        >
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 min-h-10 sm:min-h-8 flex-1 sm:flex-none"
              onClick={() => handleExportAnki('tsv')}
            >
              <Download className="size-3.5" />
              <span>TSV</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 min-h-10 sm:min-h-8 flex-1 sm:flex-none"
              onClick={() => handleExportAnki('csv')}
            >
              <Download className="size-3.5" />
              <span>CSV</span>
            </Button>
          </div>
        </SettingRow>
      </SettingsGroup>

      {/* Import */}
      <SettingsGroup
        title="Import"
        description="Bring in existing backups, notes, or Anki decks without overwriting unrelated items."
        settingId="import"
        highlighted={highlightedSettingId === 'import'}
      >
        <SettingRow
          label="JSON Backup (Merge)"
          description="Safely merges notes, cards, media, themes, and snippets from an openCard JSON backup."
        >
          <Button
            variant="outline"
            size="sm"
            disabled={importing}
            className="gap-1.5 min-h-10 sm:min-h-8 w-full sm:w-auto"
            onClick={() => jsonInputRef.current?.click()}
          >
            <Upload className="size-3.5" />
            <span>Import JSON</span>
          </Button>
        </SettingRow>

        <SettingRow
          label="Markdown Notes (.md)"
          description="Creates new documents from one or more .md / .txt files."
        >
          <Button
            variant="outline"
            size="sm"
            disabled={importing}
            className="gap-1.5 min-h-10 sm:min-h-8 w-full sm:w-auto"
            onClick={() => mdInputRef.current?.click()}
          >
            <Upload className="size-3.5" />
            <span>Import Markdown</span>
          </Button>
        </SettingRow>

        <SettingRow
          label="Anki Deck (.apkg / CSV / TSV)"
          description="Preview and import cards, decks, and media from Anki exports."
        >
          <Button
            variant="outline"
            size="sm"
            disabled={importing}
            className="gap-1.5 min-h-10 sm:min-h-8 w-full sm:w-auto"
            onClick={() => ankiInputRef.current?.click()}
          >
            <Upload className="size-3.5" />
            <span>Import Anki</span>
          </Button>
        </SettingRow>
      </SettingsGroup>

      {/* Hidden file inputs */}
      <input
        ref={jsonInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          if (!file) return
          setImporting(true)
          setImportFeedback(null)
          try {
            const text = await file.text()
            const res = await importJsonBackup(text, 'merge')
            await refreshStorageStatus()
            const extras: string[] = []
            if (res.mediaAssets > 0) extras.push(`${res.mediaAssets} images`)
            if (res.customThemes > 0) extras.push(`${res.customThemes} themes`)
            if (res.cssSnippets > 0) extras.push(`${res.cssSnippets} snippets`)
            setImportFeedback({
              kind: 'success',
              message:
                extras.length > 0
                  ? `Merged ${res.rems} notes, ${res.cards} cards, ${res.reviewLogs} reviews, and ${extras.join(', ')}.`
                  : `Merged ${res.rems} notes, ${res.cards} cards, and ${res.reviewLogs} reviews.`,
            })
          } catch (err) {
            setImportFeedback({
              kind: 'error',
              message:
                err instanceof Error
                  ? err.message
                  : 'Failed to import JSON backup.',
            })
          } finally {
            setImporting(false)
            e.target.value = ''
          }
        }}
      />

      <input
        ref={mdInputRef}
        type="file"
        accept=".md,.markdown,.txt"
        multiple
        className="hidden"
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? [])
          if (files.length === 0) return
          setImporting(true)
          setImportFeedback(null)
          try {
            let lastDocId: string | undefined
            let totalBullets = 0
            for (const file of files) {
              const text = await file.text()
              const res = await importMarkdownFile(file.name, text)
              lastDocId = res.docId
              totalBullets += res.bulletCount
            }
            await refreshStorageStatus()
            setImportFeedback({
              kind: 'success',
              message:
                files.length === 1
                  ? `Imported note with ${totalBullets} bullets.`
                  : `Imported ${files.length} Markdown notes (${totalBullets} bullets).`,
              importedDocId: lastDocId,
            })
          } catch (err) {
            setImportFeedback({
              kind: 'error',
              message:
                err instanceof Error
                  ? err.message
                  : 'Failed to import Markdown file.',
            })
          } finally {
            setImporting(false)
            e.target.value = ''
          }
        }}
      />

      <input
        ref={ankiInputRef}
        type="file"
        accept=".apkg,.csv,.tsv,.txt"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          if (!file) return
          setImporting(true)
          setImportFeedback(null)
          setAnkiImportError(null)
          try {
            const parsed = await parseAnkiFile(file)
            setAnkiPreview(parsed)
          } catch (err) {
            setImportFeedback({
              kind: 'error',
              message:
                err instanceof Error ? err.message : 'Failed to parse Anki file.',
            })
          } finally {
            setImporting(false)
            e.target.value = ''
          }
        }}
      />

      {/* Keyboard Shortcuts (collapsible, collapsed by default on mobile) */}
      <SettingsGroup
        settingId="shortcuts"
        highlighted={highlightedSettingId === 'shortcuts'}
      >
        <button
          type="button"
          aria-expanded={shortcutsOpen}
          onClick={() => setShortcutsExpanded((v) => !v)}
          className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:bg-accent/35 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Keyboard className="size-4 text-muted-foreground shrink-0" />
            <div>
              <div className="text-xs font-medium text-foreground">
                Keyboard Shortcuts
              </div>
              <div className="text-[11px] text-muted-foreground">
                Navigation, outliner editing, and flashcard review keys
              </div>
            </div>
          </div>
          <ChevronDown
            className={cn(
              'size-4 text-muted-foreground transition-transform shrink-0',
              shortcutsOpen && 'rotate-180',
            )}
          />
        </button>

        {shortcutsOpen && (
          <div className="p-3.5 grid sm:grid-cols-2 gap-1.5 text-xs">
            {SHORTCUT_ITEMS.map(([keys, desc]) => (
              <div
                key={keys}
                className="flex items-center justify-between rounded-md border bg-background/70 px-2.5 py-1.5 gap-2"
              >
                <kbd className="text-[11px] font-mono text-foreground shrink-0">
                  {keys}
                </kbd>
                <span className="text-muted-foreground truncate text-right">
                  {desc}
                </span>
              </div>
            ))}
          </div>
        )}
      </SettingsGroup>

      {/* Danger Zone */}
      <SettingsGroup
        title="Danger Zone"
        variant="danger"
        settingId="danger-zone"
        highlighted={highlightedSettingId === 'danger-zone'}
      >
        <div className="p-3.5 space-y-3">
          <p className="text-xs text-muted-foreground leading-relaxed">
            Clear all local IndexedDB notes, cards, media, and exam schedules on
            this device, disconnect active sync, and reset to the starter
            document. Remote files in your GitHub repository or cloud folder are
            not deleted.
          </p>
          {!confirmReset ? (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 border-destructive/50 text-destructive hover:bg-destructive/10 min-h-10 sm:min-h-8"
              onClick={() => setConfirmReset(true)}
            >
              <Trash2 className="size-3.5" />
              <span>Clear Local Workspace</span>
            </Button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="destructive"
                size="sm"
                className="min-h-10 sm:min-h-8"
                onClick={() => void handleResetWorkspace()}
              >
                Confirm Delete All Local Data
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="min-h-10 sm:min-h-8"
                onClick={() => setConfirmReset(false)}
              >
                Cancel
              </Button>
            </div>
          )}
        </div>
      </SettingsGroup>

      <AnkiImportModal
        key={ankiPreview?.sourceFilename ?? 'none'}
        parsed={ankiPreview}
        importing={importing}
        error={ankiImportError}
        onCancel={() => {
          setAnkiPreview(null)
          setAnkiImportError(null)
        }}
        onConfirm={async (options) => {
          if (!ankiPreview) return
          setImporting(true)
          setAnkiImportError(null)
          try {
            const summary = await commitAnkiImport(ankiPreview, options)
            await refreshStorageStatus()
            setAnkiPreview(null)
            const parts = [
              `Imported ${summary.notesImported} notes (${summary.cardsCreated} cards) across ${summary.documentsCreated} deck document${summary.documentsCreated === 1 ? '' : 's'}`,
            ]
            if (summary.mediaImported > 0) {
              parts.push(`${summary.mediaImported} images`)
            }
            if (summary.skippedCount > 0) {
              parts.push(`${summary.skippedCount} skipped`)
            }
            setImportFeedback({
              kind: 'success',
              message: `${parts.join(', ')}.`,
              importedDocId: summary.firstDocId ?? undefined,
            })
          } catch (err) {
            setAnkiImportError(
              err instanceof Error
                ? err.message
                : 'Failed to import Anki deck.',
            )
          } finally {
            setImporting(false)
          }
        }}
      />
    </div>
  )
}
