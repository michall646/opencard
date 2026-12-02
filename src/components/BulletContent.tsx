import { ArrowDown, ArrowLeft, ArrowLeftRight, ArrowRight, Ban } from 'lucide-react'
import { extractCardDelimiter } from '@/lib/cardParser'
import { cn } from '@/lib/utils'

interface BulletContentProps {
  content: string
  hasCards: boolean
  isSuspended: boolean
  onStartEdit: () => void
  onOpenConfig: () => void
  onOpenReference?: (title: string) => void
}

const TOKEN_SPLIT_REGEX =
  /(\{\{(?:c\d+::)?[\s\S]+?\}\}|\[\[[^\]]+\]\]|(?:^|\s)#[a-zA-Z0-9_-]+)/g
const CLOZE_INNER_REGEX = /^\{\{(?:c\d+::)?([\s\S]+?)\}\}$/
const WIKILINK_INNER_REGEX = /^\[\[([^\]]+)\]\]$/
const TAG_INNER_REGEX = /^(\s*)#([a-zA-Z0-9_-]+)$/

function renderInlineTokens(
  text: string,
  isSuspended: boolean,
  onOpenConfig: () => void,
  onOpenReference?: (title: string) => void,
) {
  const parts = text.split(TOKEN_SPLIT_REGEX)
  return parts.map((part, idx) => {
    if (!part) return null

    const clozeMatch = part.match(CLOZE_INNER_REGEX)
    if (clozeMatch) {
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
          {clozeMatch[1]}
        </button>
      )
    }

    const linkMatch = part.match(WIKILINK_INNER_REGEX)
    if (linkMatch) {
      const title = linkMatch[1].trim()
      return (
        <button
          key={idx}
          type="button"
          title={`Open [[${title}]]`}
          onClick={(e) => {
            e.stopPropagation()
            onOpenReference?.(title)
          }}
          className="inline rounded px-1 py-0.5 mx-0.5 bg-sky-500/15 text-sky-400 hover:bg-sky-500/25 border border-sky-500/30 font-medium transition-colors cursor-pointer"
        >
          {title}
        </button>
      )
    }

    const tagMatch = part.match(TAG_INNER_REGEX)
    if (tagMatch) {
      return (
        <span key={idx}>
          {tagMatch[1]}
          <span className="inline rounded px-1 py-0.5 bg-muted text-muted-foreground text-xs font-medium">
            #{tagMatch[2]}
          </span>
        </span>
      )
    }

    return <span key={idx}>{part}</span>
  })
}

export function BulletContent({
  content,
  hasCards,
  isSuspended,
  onStartEdit,
  onOpenConfig,
  onOpenReference,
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
    const Icon = delim.isMultiline
      ? ArrowDown
      : delim.direction === 'reverse'
        ? ArrowLeft
        : delim.direction === 'bidirectional'
          ? ArrowLeftRight
          : ArrowRight

    return (
      <div
        onClick={onStartEdit}
        className="flex-1 py-1 text-[15px] leading-relaxed cursor-text whitespace-pre-wrap break-words"
      >
        <span>
          {renderInlineTokens(
            delim.left,
            isSuspended,
            onOpenConfig,
            onOpenReference,
          )}
        </span>{' '}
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
        {delim.right && (
          <span>
            {' '}
            {renderInlineTokens(
              delim.right,
              isSuspended,
              onOpenConfig,
              onOpenReference,
            )}
          </span>
        )}
      </div>
    )
  }

  return (
    <div
      onClick={onStartEdit}
      className="flex-1 py-1 text-[15px] leading-relaxed cursor-text whitespace-pre-wrap break-words"
    >
      {renderInlineTokens(content, isSuspended, onOpenConfig, onOpenReference)}
    </div>
  )
}
