import { Fragment, type ReactNode } from 'react'
import { FormattedText } from '@/components/FormattedText'

type MarkdownBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'quote'; lines: string[] }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'code'; lang: string; code: string; isCardSyntax: boolean }
  | { kind: 'paragraph'; text: string }

function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const blocks: MarkdownBlock[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]

    if (!line.trim()) {
      i += 1
      continue
    }

    // Fenced code block (tolerates unclosed fence during streaming)
    const fenceMatch = line.trim().match(/^```([a-zA-Z0-9_-]*)/)
    if (fenceMatch) {
      const lang = fenceMatch[1]?.toLowerCase() ?? ''
      const codeLines: string[] = []
      i += 1
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i])
        i += 1
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) {
        i += 1
      }
      blocks.push({
        kind: 'code',
        lang,
        code: codeLines.join('\n'),
        isCardSyntax:
          lang === 'opencard-card' || lang === 'opencard' || lang === 'card',
      })
      continue
    }

    // Headings
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/)
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3
      blocks.push({ kind: 'heading', level, text: headingMatch[2].trim() })
      i += 1
      continue
    }

    // Blockquote
    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^>\s?/, ''))
        i += 1
      }
      blocks.push({ kind: 'quote', lines: quoteLines })
      continue
    }

    // Unordered list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, '').trim())
        i += 1
      }
      blocks.push({ kind: 'ul', items })
      continue
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, '').trim())
        i += 1
      }
      blocks.push({ kind: 'ol', items })
      continue
    }

    // Paragraph (coalesce contiguous plain lines)
    const paraLines: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !/^(#{1,3})\s+/.test(lines[i]) &&
      !/^>\s?/.test(lines[i]) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i])
      i += 1
    }
    blocks.push({ kind: 'paragraph', text: paraLines.join('\n') })
  }

  return blocks
}

function renderMultilineFormatted(text: string): ReactNode {
  const parts = text.split('\n')
  return parts.map((part, idx) => (
    <Fragment key={idx}>
      {idx > 0 && <br />}
      <FormattedText text={part} interactive={false} />
    </Fragment>
  ))
}

interface TutorMarkdownProps {
  content: string
}

export function TutorMarkdown({ content }: TutorMarkdownProps) {
  const blocks = parseMarkdownBlocks(content)

  return (
    <div className="space-y-2 text-sm leading-relaxed break-words">
      {blocks.map((block, idx) => {
        switch (block.kind) {
          case 'heading': {
            const cls =
              block.level === 1
                ? 'text-base font-semibold tracking-tight'
                : block.level === 2
                  ? 'text-sm font-semibold'
                  : 'text-xs font-semibold uppercase tracking-wide text-muted-foreground'
            return (
              <div key={idx} className={cls}>
                <FormattedText text={block.text} interactive={false} />
              </div>
            )
          }

          case 'quote':
            return (
              <blockquote
                key={idx}
                className="border-l-2 border-primary/40 pl-3 italic text-muted-foreground space-y-1"
              >
                {block.lines.map((line, lineIdx) => (
                  <p key={lineIdx}>
                    <FormattedText text={line} interactive={false} />
                  </p>
                ))}
              </blockquote>
            )

          case 'ul':
            return (
              <ul key={idx} className="list-disc pl-5 space-y-1">
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx}>
                    <FormattedText text={item} interactive={false} />
                  </li>
                ))}
              </ul>
            )

          case 'ol':
            return (
              <ol key={idx} className="list-decimal pl-5 space-y-1">
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx}>
                    <FormattedText text={item} interactive={false} />
                  </li>
                ))}
              </ol>
            )

          case 'code':
            if (block.isCardSyntax) {
              return (
                <div
                  key={idx}
                  className="rounded-lg border border-primary/30 bg-primary/5 p-2.5 space-y-1"
                >
                  <div className="text-[10px] font-medium uppercase tracking-wider text-primary">
                    openCard syntax
                  </div>
                  <pre className="font-mono text-xs whitespace-pre-wrap break-words text-foreground">
                    <code>{block.code}</code>
                  </pre>
                </div>
              )
            }
            return (
              <pre
                key={idx}
                className="rounded-lg border bg-muted/65 p-2.5 font-mono text-xs leading-relaxed overflow-x-auto"
              >
                <code>{block.code}</code>
              </pre>
            )

          case 'paragraph':
            return (
              <p key={idx} className="whitespace-pre-wrap">
                {renderMultilineFormatted(block.text)}
              </p>
            )
        }
      })}
    </div>
  )
}
