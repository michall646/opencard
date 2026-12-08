import { Fragment, useEffect, useState, type ReactNode } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckSquare,
  Copy,
  Info,
  Lightbulb,
  ShieldAlert,
  Square,
} from 'lucide-react'
import { FormattedText } from '@/components/FormattedText'
import { MathFormula } from '@/components/MathFormula'
import {
  normalizeInlineLatex,
  parseTutorMarkdown,
  type TutorCalloutKind,
  type TutorMarkdownBlock,
  type TutorMarkdownListItem,
} from '@/lib/ai/tutorMarkdownParser'
import { cn } from '@/lib/utils'

function renderInline(text: string, compact = false): ReactNode {
  return (
    <FormattedText
      text={normalizeInlineLatex(text)}
      interactive={false}
      compact={compact}
    />
  )
}

function renderMultilineFormatted(text: string): ReactNode {
  const parts = text.split('\n')
  return parts.map((part, idx) => (
    <Fragment key={idx}>
      {idx > 0 && <br />}
      {renderInline(part)}
    </Fragment>
  ))
}

function CodeBlockView({
  lang,
  code,
  isCardSyntax,
}: {
  lang: string
  code: string
  isCardSyntax: boolean
}) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1500)
    return () => window.clearTimeout(timer)
  }, [copied])

  function handleCopy() {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(code).catch(() => {})
    }
    setCopied(true)
  }

  const label = isCardSyntax ? 'openCard syntax' : lang || 'code'

  return (
    <div
      className={cn(
        'rounded-lg border overflow-hidden',
        isCardSyntax
          ? 'border-primary/30 bg-primary/5'
          : 'border-border/80 bg-muted/45',
      )}
    >
      <div
        className={cn(
          'flex items-center justify-between gap-2 px-3 py-1.5 border-b text-[11px]',
          isCardSyntax
            ? 'border-primary/20 text-primary'
            : 'border-border/60 text-muted-foreground',
        )}
      >
        <span className="font-mono font-medium truncate">{label}</span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? 'Copied code' : 'Copy code'}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-accent hover:text-foreground transition-colors cursor-pointer shrink-0"
        >
          {copied ? (
            <>
              <Check className="size-3 text-emerald-500" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="size-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 font-mono text-xs leading-relaxed overflow-x-auto whitespace-pre text-foreground">
        <code>{code}</code>
      </pre>
    </div>
  )
}

const CALLOUT_META: Record<
  TutorCalloutKind,
  {
    label: string
    Icon: typeof Info
    containerClass: string
    labelClass: string
  }
> = {
  note: {
    label: 'Note',
    Icon: Info,
    containerClass: 'border-sky-500/30 bg-sky-500/5',
    labelClass: 'text-sky-600 dark:text-sky-400',
  },
  tip: {
    label: 'Tip',
    Icon: Lightbulb,
    containerClass: 'border-emerald-500/30 bg-emerald-500/5',
    labelClass: 'text-emerald-600 dark:text-emerald-400',
  },
  important: {
    label: 'Important',
    Icon: AlertCircle,
    containerClass: 'border-primary/30 bg-primary/5',
    labelClass: 'text-primary',
  },
  warning: {
    label: 'Warning',
    Icon: AlertTriangle,
    containerClass: 'border-amber-500/30 bg-amber-500/5',
    labelClass: 'text-amber-600 dark:text-amber-400',
  },
  caution: {
    label: 'Caution',
    Icon: ShieldAlert,
    containerClass: 'border-destructive/30 bg-destructive/5',
    labelClass: 'text-destructive',
  },
}

function renderListItems(
  items: TutorMarkdownListItem[],
  ordered: boolean,
  depth = 0,
): ReactNode {
  const isTaskList = items.some((i) => i.checked !== undefined)
  const Tag = ordered ? 'ol' : 'ul'
  return (
    <Tag
      className={cn(
        'space-y-1.5',
        depth > 0 ? 'mt-1.5' : '',
        isTaskList
          ? 'list-none pl-1'
          : ordered
            ? 'list-decimal pl-5'
            : 'list-disc pl-5',
      )}
    >
      {items.map((item, idx) => (
        <li key={idx} className="leading-relaxed">
          {item.checked !== undefined ? (
            <div className="flex items-start gap-2">
              {item.checked ? (
                <CheckSquare className="size-3.5 mt-1 text-primary shrink-0" />
              ) : (
                <Square className="size-3.5 mt-1 text-muted-foreground shrink-0" />
              )}
              <span
                className={cn(
                  'min-w-0 flex-1',
                  item.checked && 'line-through text-muted-foreground',
                )}
              >
                {renderMultilineFormatted(item.text)}
              </span>
            </div>
          ) : (
            <span>{renderMultilineFormatted(item.text)}</span>
          )}
          {item.children.length > 0 &&
            renderListItems(item.children, ordered, depth + 1)}
        </li>
      ))}
    </Tag>
  )
}

function renderBlock(block: TutorMarkdownBlock, idx: number): ReactNode {
  switch (block.kind) {
    case 'heading': {
      const cls =
        block.level === 1
          ? 'text-base font-semibold tracking-tight pt-1.5'
          : block.level === 2
            ? 'text-[15px] font-semibold tracking-tight pt-1'
            : block.level === 3
              ? 'text-sm font-semibold pt-0.5'
              : 'text-xs font-semibold uppercase tracking-wide text-muted-foreground pt-0.5'
      return (
        <div key={idx} className={cls}>
          {renderInline(block.text)}
        </div>
      )
    }

    case 'hr':
      return <hr key={idx} className="my-2 border-t border-border/70" />

    case 'math':
      return (
        <div
          key={idx}
          className="overflow-x-auto rounded-lg bg-muted/30 px-3 py-2 text-center"
        >
          <MathFormula latex={block.latex} displayMode />
        </div>
      )

    case 'table':
      return (
        <div
          key={idx}
          className="overflow-x-auto rounded-lg border border-border/80 bg-background/70"
        >
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-border/80 bg-muted/45">
                {block.headers.map((header, colIdx) => {
                  const align = block.alignments[colIdx] ?? 'left'
                  return (
                    <th
                      key={colIdx}
                      className={cn(
                        'px-3 py-2 font-semibold text-foreground whitespace-nowrap',
                        align === 'center'
                          ? 'text-center'
                          : align === 'right'
                            ? 'text-right'
                            : 'text-left',
                      )}
                    >
                      {renderInline(header, true)}
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {block.rows.map((row, rowIdx) => (
                <tr key={rowIdx} className="hover:bg-muted/25 transition-colors">
                  {row.map((cell, colIdx) => {
                    const align = block.alignments[colIdx] ?? 'left'
                    return (
                      <td
                        key={colIdx}
                        className={cn(
                          'px-3 py-2 align-top text-foreground/90',
                          align === 'center'
                            ? 'text-center'
                            : align === 'right'
                              ? 'text-right'
                              : 'text-left',
                        )}
                      >
                        {renderInline(cell, true)}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )

    case 'quote': {
      if (block.callout) {
        const meta = CALLOUT_META[block.callout]
        const Icon = meta.Icon
        return (
          <div
            key={idx}
            className={cn(
              'rounded-lg border px-3 py-2.5 space-y-1.5',
              meta.containerClass,
            )}
          >
            <div
              className={cn(
                'flex items-center gap-1.5 text-xs font-semibold',
                meta.labelClass,
              )}
            >
              <Icon className="size-3.5 shrink-0" />
              <span>{meta.label}</span>
            </div>
            <div className="space-y-2 text-sm text-foreground/90">
              {block.blocks.map((child, cIdx) => renderBlock(child, cIdx))}
            </div>
          </div>
        )
      }
      return (
        <blockquote
          key={idx}
          className="border-l border-border pl-3.5 text-muted-foreground space-y-2 italic"
        >
          {block.blocks.map((child, cIdx) => renderBlock(child, cIdx))}
        </blockquote>
      )
    }

    case 'ul':
      return <Fragment key={idx}>{renderListItems(block.items, false)}</Fragment>

    case 'ol':
      return <Fragment key={idx}>{renderListItems(block.items, true)}</Fragment>

    case 'code':
      return (
        <CodeBlockView
          key={idx}
          lang={block.lang}
          code={block.code}
          isCardSyntax={block.isCardSyntax}
        />
      )

    case 'paragraph':
      return (
        <p key={idx} className="whitespace-pre-wrap leading-relaxed">
          {renderMultilineFormatted(block.text)}
        </p>
      )
  }
}

interface TutorMarkdownProps {
  content: string
}

export function TutorMarkdown({ content }: TutorMarkdownProps) {
  const blocks = parseTutorMarkdown(content)

  return (
    <div className="space-y-2.5 text-sm leading-relaxed break-words">
      {blocks.map((block, idx) => renderBlock(block, idx))}
    </div>
  )
}
