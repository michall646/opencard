import {
  Component,
  useEffect,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  buildGitHubBugReportUrl,
  buildSafeModeUrl,
  exportEmergencyWorkspaceBackup,
  type EmergencyBackupResult,
} from '@/lib/emergencyBackup'
import { copyTextToClipboard } from '@/lib/exportWorkspace'
import { cn } from '@/lib/utils'

export interface ErrorBoundaryProps {
  children: ReactNode
  variant?: 'app' | 'panel'
  panelName?: string
  resetKey?: string | number
  modal?: boolean
  exitLabel?: string
  onExitPanel?: () => void
  onReload?: () => void
  onOpenSafeMode?: () => void
  onExportBackup?: () => Promise<EmergencyBackupResult>
}

interface ErrorBoundaryState {
  hasError: boolean
  error: Error | null
  componentStack: string
}

function buildTechnicalDetails(error: Error | null, componentStack: string): string {
  const parts: string[] = []
  if (error) {
    const label = error.name ? `${error.name}: ${error.message}` : error.message
    parts.push(label || 'Unknown rendering error')
    if (error.stack) {
      parts.push(`\nStack:\n${error.stack}`)
    }
  } else {
    parts.push('Unknown rendering error')
  }
  if (componentStack.trim()) {
    parts.push(`\nComponent Stack:${componentStack}`)
  }
  return parts.join('\n')
}

function ErrorFallbackView({
  variant,
  panelName,
  modal,
  exitLabel,
  error,
  componentStack,
  onReset,
  onExitPanel,
  onReload,
  onOpenSafeMode,
  onExportBackup,
}: {
  variant: 'app' | 'panel'
  panelName?: string
  modal?: boolean
  exitLabel?: string
  error: Error | null
  componentStack: string
  onReset: () => void
  onExitPanel?: () => void
  onReload: () => void
  onOpenSafeMode: () => void
  onExportBackup: () => Promise<EmergencyBackupResult>
}) {
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportFeedback, setExportFeedback] = useState<{
    kind: 'success' | 'error'
    message: string
  } | null>(null)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const errorMessage =
    error?.message?.trim() || 'An unexpected rendering error occurred.'
  const technicalDetails = buildTechnicalDetails(error, componentStack)
  const bugReportUrl = buildGitHubBugReportUrl({
    title: panelName
      ? `Bug: Render error in ${panelName}`
      : 'Bug: Application render error',
    errorSummary: errorMessage,
    details: technicalDetails,
  })

  async function handleCopyDetails() {
    const ok = await copyTextToClipboard(technicalDetails)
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
            : 'Backup export failed. IndexedDB may be unavailable.',
      })
    } finally {
      setExporting(false)
    }
  }

  const cardContent = (
    <div
      role="alert"
      data-testid={variant === 'app' ? 'app-error-fallback' : 'panel-error-fallback'}
      className={cn(
        'w-full rounded-xl border border-border bg-card text-card-foreground shadow-lg p-5 sm:p-6 space-y-5',
        variant === 'app' ? 'max-w-lg' : 'max-w-md',
      )}
    >
      <div className="flex items-start gap-3">
        <div className="rounded-lg bg-destructive/12 p-2.5 text-destructive shrink-0">
          <AlertTriangle className="size-5" />
        </div>
        <div className="min-w-0 space-y-1">
          <h1 className="text-base sm:text-lg font-semibold tracking-tight text-foreground">
            {variant === 'app'
              ? 'Something went wrong'
              : `${panelName || 'This view'} ran into an error`}
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed break-words">
            {errorMessage}
          </p>
        </div>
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
        {variant === 'app' ? (
          <Button
            type="button"
            size="sm"
            onClick={onReload}
            className="gap-1.5"
          >
            <RefreshCw className="size-3.5" />
            <span>Reload app</span>
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            onClick={onReset}
            className="gap-1.5"
          >
            <RefreshCw className="size-3.5" />
            <span>Try Again</span>
          </Button>
        )}

        {variant === 'panel' && onExitPanel && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onReset()
              onExitPanel()
            }}
            className="gap-1.5"
          >
            <ArrowLeft className="size-3.5" />
            <span>{exitLabel || 'Back to Notes'}</span>
          </Button>
        )}

        {variant === 'app' && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenSafeMode}
            className="gap-1.5"
          >
            <ShieldAlert className="size-3.5" />
            <span>Open in Safe Mode</span>
          </Button>
        )}

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={exporting}
          onClick={() => void handleExportBackup()}
          className="gap-1.5"
        >
          <Download className="size-3.5" />
          <span>
            {exporting ? 'Exporting...' : 'Export Emergency JSON Backup'}
          </span>
        </Button>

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
            {technicalDetails}
          </pre>
        )}
      </div>
    </div>
  )

  if (variant === 'panel' && modal) {
    return (
      <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
        {cardContent}
      </div>
    )
  }

  return (
    <div
      className={cn(
        'w-full flex items-center justify-center p-4 sm:p-6',
        variant === 'app'
          ? 'min-h-dvh bg-background text-foreground'
          : 'flex-1 min-h-0 overflow-y-auto bg-background text-foreground',
      )}
    >
      {cardContent}
    </div>
  )
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    error: null,
    componentStack: '',
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      error,
    }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('Uncaught React render error:', error, errorInfo)
    this.setState({
      componentStack: errorInfo.componentStack ?? '',
    })
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.handleReset()
    }
  }

  private handleReset = (): void => {
    this.setState({
      hasError: false,
      error: null,
      componentStack: '',
    })
  }

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children
    }

    const {
      variant = 'app',
      panelName,
      modal,
      exitLabel,
      onExitPanel,
      onReload = () => window.location.reload(),
      onOpenSafeMode = () => window.location.assign(buildSafeModeUrl()),
      onExportBackup = exportEmergencyWorkspaceBackup,
    } = this.props

    return (
      <ErrorFallbackView
        variant={variant}
        panelName={panelName}
        modal={modal}
        exitLabel={exitLabel}
        error={this.state.error}
        componentStack={this.state.componentStack}
        onReset={this.handleReset}
        onExitPanel={onExitPanel}
        onReload={onReload}
        onOpenSafeMode={onOpenSafeMode}
        onExportBackup={onExportBackup}
      />
    )
  }
}
