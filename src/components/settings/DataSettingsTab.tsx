import { useRef, useState } from 'react'
import { ChevronDown, Download, Keyboard, Trash2, Upload } from 'lucide-react'
import { AnkiImportModal } from '@/components/AnkiImportModal'
import {
  SettingRow,
  SettingsGroup,
} from '@/components/settings/SettingsPrimitives'
import { Button } from '@/components/ui/button'
import { db } from '@/db/database'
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
  ['[[', 'Link or create Rem'],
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

  return (
    <div className="space-y-6">
      {importFeedback && (
        <div
          role="status"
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
            const extras: string[] = []
            if (res.mediaAssets > 0) extras.push(`${res.mediaAssets} images`)
            if (res.customThemes > 0) extras.push(`${res.customThemes} themes`)
            if (res.cssSnippets > 0) extras.push(`${res.cssSnippets} snippets`)
            setImportFeedback({
              kind: 'success',
              message:
                extras.length > 0
                  ? `Merged ${res.rems} rems, ${res.cards} cards, ${res.reviewLogs} reviews, and ${extras.join(', ')}.`
                  : `Merged ${res.rems} rems, ${res.cards} cards, and ${res.reviewLogs} reviews.`,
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
