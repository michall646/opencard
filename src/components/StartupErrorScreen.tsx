import { useEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  Copy,
  DatabaseZap,
  Download,
  ExternalLink,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  buildGitHubBugReportUrl,
  exportEmergencyWorkspaceBackup,
  type EmergencyBackupResult,
} from '@/lib/emergencyBackup'
import { copyTextToClipboard } from '@/lib/exportWorkspace'
import type { StartupErrorInfo } from '@/lib/storageHealth'
import { cn } from '@/lib/utils'

export interface StartupErrorScreenProps {
  error: StartupErrorInfo
  retrying: boolean
  onRetry: () => void
  onReload?: () => void
  onExportBackup?: () => Promise<EmergencyBackupResult>
  onResetDatabase?: () => Promise<void>
}

export function StartupErrorScreen({
  error,
  retrying,
  onRetry,
  onReload = () => window.location.reload(),
  onExportBackup = exportEmergencyWorkspaceBackup,
  onResetDatabase,
}: StartupErrorScreenProps) {
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportFeedback, setExportFeedback] = useState<{
    kind: 'success' | 'error'
    message: string
  } | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetting, setResetting] = useState(false)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const bugReportUrl = buildGitHubBugReportUrl({
    title: `Bug: Startup IndexedDB error (${error.kind})`,
    errorSummary: `${error.title} — ${error.summary}`,
    details: error.technicalDetails,
  })

  async function handleCopyDetails() {
    const ok = await copyTextToClipboard(error.technicalDetails)
    if (ok) {
      setCopied(true)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false)
      }, 2000)
    }
  }

  async function handleExportBackup() {
    setExporting(true)
    setExportFeedback(null)
    try {
      const result = await onExportBackup()
      setExportFeedback({
        kind: 'success',
        message: `Downloaded ${result.filename} (${result.remCount} notes, ${result.cardCount} cards${result.mediaCount > 0 ? `, ${result.mediaCount} images` : ''}).`,
      })
    } catch (err) {
      setExportFeedback({
        kind: 'error',
        message:
          err instanceof Error
            ? `Backup export failed: ${err.message}`
            : 'Could not read local IndexedDB to export a backup.',
      })
    } finally {
      setExporting(false)
    }
  }

  async function handleReset() {
    if (!onResetDatabase) return
    setResetting(true)
    try {
      await onResetDatabase()
    } finally {
      setResetting(false)
      setConfirmReset(false)
    }
  }

  return (
    <div
      role="alert"
      data-testid="startup-error-screen"
      data-error-kind={error.kind}
      className="min-h-dvh w-full bg-background text-foreground flex items-center justify-center p-4 sm:p-6"
    >
      <div className="w-full max-w-lg rounded-xl border border-border bg-card text-card-foreground shadow-lg p-5 sm:p-6 space-y-5">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-destructive/12 p-2.5 text-destructive shrink-0">
            <DatabaseZap className="size-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <h1 className="text-base sm:text-lg font-semibold tracking-tight text-foreground">
              {error.title}
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              {error.summary}
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-border/70 bg-muted/25 p-3.5 space-y-2">
          <div className="text-xs font-semibold text-foreground">
            What you can try
          </div>
          <ul className="list-disc pl-4 space-y-1 text-xs text-muted-foreground leading-relaxed">
            {error.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
        </div>

        {exportFeedback && (
          <div
            role="status"
            className={cn(
              'rounded-lg border px-3 py-2 text-xs leading-relaxed',
              exportFeedback.kind === 'error'
                ? 'border-destructive/40 bg-destructive/10 text-destructive'
                : 'border-success/40 bg-success/10 text-success',
            )}
          >
            {exportFeedback.message}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={retrying || resetting}
            onClick={onRetry}
            className="gap-1.5"
          >
            <RefreshCw className={cn('size-3.5', retrying && 'animate-spin')} />
            <span>{retrying ? 'Retrying...' : 'Retry'}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={retrying || resetting}
            onClick={onReload}
          >
            Reload Page
          </Button>

          {error.canTryExport && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exporting || resetting}
              onClick={() => void handleExportBackup()}
              className="gap-1.5"
            >
              <Download className="size-3.5" />
              <span>
                {exporting ? 'Exporting...' : 'Export Emergency Backup'}
              </span>
            </Button>
          )}

          <a
            href={bugReportUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-input bg-background px-3 h-8 text-xs font-medium shadow-xs hover:bg-accent hover:text-accent-foreground transition-colors"
          >
            <ExternalLink className="size-3.5" />
            <span>Report Bug</span>
          </a>
        </div>

        {error.canResetDatabase && onResetDatabase && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3.5 space-y-2.5">
            {!confirmReset ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="text-xs font-medium text-destructive">
                    Reset local database
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Deletes local IndexedDB data on this device so openCard can
                    recreate a fresh database.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={retrying || resetting}
                  onClick={() => setConfirmReset(true)}
                  className="gap-1.5 border-destructive/50 text-destructive hover:bg-destructive/10 shrink-0"
                >
                  <Trash2 className="size-3.5" />
                  <span>Reset Local Database</span>
                </Button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs text-destructive font-medium leading-relaxed">
                  Are you sure? All local notes, flashcards, media, and review
                  history stored in this browser will be deleted permanently.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={resetting}
                    onClick={() => void handleReset()}
                  >
                    {resetting
                      ? 'Resetting...'
                      : 'Confirm Reset Local Database'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={resetting}
                    onClick={() => setConfirmReset(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="rounded-lg border border-border/70 bg-muted/30 overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <button
              type="button"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <ChevronDown
                className={cn(
                  'size-3.5 transition-transform',
                  detailsOpen && 'rotate-180',
                )}
              />
              <span>Technical details</span>
            </button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void handleCopyDetails()}
              className="h-7 px-2 text-xs gap-1"
            >
              {copied ? (
                <>
                  <Check className="size-3 text-success" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="size-3" />
                  <span>Copy details</span>
                </>
              )}
            </Button>
          </div>

          {detailsOpen && (
            <pre className="border-t border-border/70 bg-background/80 p-3 text-[11px] font-mono text-muted-foreground overflow-x-auto max-h-56 whitespace-pre-wrap break-words">
              {error.technicalDetails}
            </pre>
          )}
        </div>
      </div>
    </div>
  )
}
