import { RefreshCw, X } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface PwaUpdatePromptProps {
  visible: boolean
  updating: boolean
  hasToastBelow?: boolean
  onReload: () => void
  onDismiss: () => void
}

export function PwaUpdatePrompt({
  visible,
  updating,
  hasToastBelow = false,
  onReload,
  onDismiss,
}: PwaUpdatePromptProps) {
  if (!visible) return null

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="pwa-update-toast"
      className={cn(
        'fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] sm:top-auto sm:inset-x-auto sm:right-4 z-50 flex items-center justify-between sm:justify-start gap-3 rounded-lg border bg-popover px-3.5 py-2.5 text-xs text-popover-foreground shadow-xl',
        hasToastBelow ? 'sm:bottom-16' : 'sm:bottom-4',
      )}
    >
      <div className="flex items-center gap-2 min-w-0">
        <RefreshCw
          className={cn(
            'size-3.5 text-primary shrink-0',
            updating && 'animate-spin',
          )}
        />
        <span className="truncate font-medium">Update available</span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          disabled={updating}
          onClick={onReload}
          className="inline-flex items-center rounded px-2 py-1 font-medium text-primary hover:bg-primary/10 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer transition-colors"
        >
          {updating ? 'Reloading...' : 'Reload'}
        </button>
        <button
          type="button"
          aria-label="Dismiss update notice"
          disabled={updating}
          onClick={onDismiss}
          className="rounded p-1.5 -mr-1 text-muted-foreground hover:text-foreground disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  )
}
