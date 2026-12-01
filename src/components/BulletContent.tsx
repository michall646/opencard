import { ArrowDown, ArrowLeft, ArrowLeftRight, ArrowRight, Ban } from 'lucide-react'
import { extractCardDelimiter } from '@/lib/cardParser'
import { cn } from '@/lib/utils'

interface BulletContentProps {
  content: string
  hasCards: boolean
  isSuspended: boolean
  onStartEdit: () => void
  onOpenConfig: () => void
}

const CLOZE_SPLIT_REGEX = /(\{\{(?:c\d+::)?[\s\S]+?\}\})/g
const CLOZE_INNER_REGEX = /^\{\{(?:c\d+::)?([\s\S]+?)\}\}$/

function renderRichPlainText(
  text: string,
  isSuspended: boolean,
  onOpenConfig: () => void,
) {
  const parts = text.split(CLOZE_SPLIT_REGEX)
  return parts.map((part, idx) => {
    const match = part.match(CLOZE_INNER_REGEX)
    if (!match) {
      return <span key={idx}>{part}</span>
    }
    return (
      <button
        key={idx}
        type="button"
        title="Click to configure cloze card"
        onClick={(e) => {
          e.stopPropagation()
          onOpenConfig()
        }}
        className={cn(
          'inline rounded px-1 py-0.5 mx-0.5 font-medium transition-colors cursor-pointer',
          isSuspended
            ? 'bg-muted text-muted-foreground line-through'
            : 'bg-primary/15 text-foreground hover:bg-primary/25 border border-primary/30',
        )}
      >
        {match[1]}
      </button>
    )
  })
}

export function BulletContent({
  content,
  hasCards,
  isSuspended,
  onStartEdit,
  onOpenConfig,
}: BulletContentProps) {
  if (!content) {
    return (
      <div
        onClick={onStartEdit}
        className="flex-1 py-1 text-[15px] leading-relaxed text-muted-foreground/40 cursor-text select-none"
      >
        Type a bullet...
      </div>
    )
  }

  const delim = extractCardDelimiter(content)

  if (delim && hasCards) {
    const Icon =
      delim.operator === ':::'
        ? ArrowDown
        : delim.operator === '<<'
          ? ArrowLeft
          : delim.operator === '<>'
            ? ArrowLeftRight
            : ArrowRight

    return (
      <div
        onClick={onStartEdit}
        className="flex-1 py-1 text-[15px] leading-relaxed cursor-text whitespace-pre-wrap break-words"
      >
        <span>{delim.left}</span>{' '}
        <button
          type="button"
          title={
            isSuspended
              ? 'Card disabled — click to configure'
              : 'Click to configure card direction or disable'
          }
          onClick={(e) => {
            e.stopPropagation()
            onOpenConfig()
          }}
          className={cn(
            'inline-flex items-center justify-center gap-0.5 align-middle rounded-md border px-1.5 py-0.5 mx-0.5 text-xs transition-colors cursor-pointer',
            isSuspended
              ? 'border-border/60 bg-muted/50 text-muted-foreground opacity-60'
              : 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/20',
          )}
        >
          {isSuspended ? (
            <Ban className="size-3" />
          ) : (
            <Icon className="size-3.5" />
          )}
        </button>
        {delim.right && <span> {delim.right}</span>}
      </div>
    )
  }

  return (
    <div
      onClick={onStartEdit}
      className="flex-1 py-1 text-[15px] leading-relaxed cursor-text whitespace-pre-wrap break-words"
    >
      {renderRichPlainText(content, isSuspended, onOpenConfig)}
    </div>
  )
}
