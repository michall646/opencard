import { isHighlightColor } from '@/lib/highlights'
import type { HighlightColor } from '@/types/domain'

export type BulletBlock =
  | { kind: 'paragraph'; text: string }
  | { kind: 'h1' | 'h2' | 'h3'; text: string }
  | { kind: 'todo'; checked: boolean; text: string }
  | { kind: 'quote'; text: string }
  | { kind: 'divider'; text: '' }
  | { kind: 'code'; language: string; text: string }

export type InlineNode =
  | { type: 'text'; value: string; rawStart?: number; rawEnd?: number }
  | { type: 'code'; value: string; rawStart?: number; rawEnd?: number }
  | { type: 'cloze'; raw: string; value: string; rawStart?: number; rawEnd?: number }
  | { type: 'wikilink'; title: string; rawStart?: number; rawEnd?: number }
  | { type: 'tag'; name: string; rawStart?: number; rawEnd?: number }
  | { type: 'link'; label: string; url: string; rawStart?: number; rawEnd?: number }
  | { type: 'highlight'; color: HighlightColor; children: InlineNode[]; rawStart?: number; rawEnd?: number }
  | { type: 'bold'; children: InlineNode[]; rawStart?: number; rawEnd?: number }
  | { type: 'italic'; children: InlineNode[]; rawStart?: number; rawEnd?: number }
  | { type: 'bolditalic'; children: InlineNode[]; rawStart?: number; rawEnd?: number }
  | { type: 'strike'; children: InlineNode[]; rawStart?: number; rawEnd?: number }

const FENCED_CODE_REGEX = /^```([a-zA-Z0-9_+-]*)\n([\s\S]*?)\n?```$/
const DIVIDER_REGEX = /^(?:---+|\*\*\*+)\s*$/
const TODO_REGEX = /^(-\s+\[([ xX])\]\s*)([\s\S]*)$/
const HEADING_REGEX = /^((#{1,3})\s+)([\s\S]*)$/
const QUOTE_REGEX = /^(>\s+)([\s\S]*)$/
const BLOCK_PREFIX_REGEX = /^(?:#{1,3}\s+|-\s+\[[ xX]\]\s*|>\s+)/

export function parseBulletBlockWithOffset(content: string): {
  block: BulletBlock
  textOffset: number
} {
  const codeMatch = content.match(FENCED_CODE_REGEX)
  if (codeMatch) {
    const lang = codeMatch[1] ?? ''
    return {
      block: {
        kind: 'code',
        language: lang,
        text: codeMatch[2] ?? '',
      },
      textOffset: 3 + lang.length + 1,
    }
  }

  if (DIVIDER_REGEX.test(content)) {
    return { block: { kind: 'divider', text: '' }, textOffset: 0 }
  }

  const todoMatch = content.match(TODO_REGEX)
  if (todoMatch) {
    return {
      block: {
        kind: 'todo',
        checked: todoMatch[2].toLowerCase() === 'x',
        text: todoMatch[3] ?? '',
      },
      textOffset: todoMatch[1].length,
    }
  }

  const headingMatch = content.match(HEADING_REGEX)
  if (headingMatch) {
    const level = headingMatch[2].length
    const kind = level === 1 ? 'h1' : level === 2 ? 'h2' : 'h3'
    return {
      block: { kind, text: headingMatch[3] ?? '' },
      textOffset: headingMatch[1].length,
    }
  }

  const quoteMatch = content.match(QUOTE_REGEX)
  if (quoteMatch) {
    return {
      block: { kind: 'quote', text: quoteMatch[2] ?? '' },
      textOffset: quoteMatch[1].length,
    }
  }

  return { block: { kind: 'paragraph', text: content }, textOffset: 0 }
}

export function parseBulletBlock(content: string): BulletBlock {
  return parseBulletBlockWithOffset(content).block
}

export function stripBlockPrefix(content: string): string {
  return content.replace(BLOCK_PREFIX_REGEX, '')
}

export function setBlockPrefix(content: string, prefix: string): string {
  const stripped = stripBlockPrefix(content)
  if (!prefix) return stripped
  return `${prefix}${stripped}`
}

export function toggleTodoLine(content: string): string {
  const match = content.match(TODO_REGEX)
  if (!match) {
    return `- [ ] ${stripBlockPrefix(content)}`
  }
  const nextMark = match[2].toLowerCase() === 'x' ? ' ' : 'x'
  return `- [${nextMark}] ${match[3] ?? ''}`
}

export function isSafeLinkUrl(url: string): boolean {
  const trimmed = url.trim().toLowerCase()
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('mailto:')
  )
}

interface TokenMatch {
  start: number
  end: number
  node: InlineNode
}

function findNextInlineMatch(
  text: string,
  fromIndex: number,
  depth: number,
  baseOffset: number,
): TokenMatch | null {
  let best: TokenMatch | null = null

  const consider = (candidate: TokenMatch | null) => {
    if (!candidate) return
    if (!best || candidate.start < best.start) {
      best = candidate
    }
  }

  // 1. Inline code: `...`
  const codeRe = /`([^`\n]+)`/g
  codeRe.lastIndex = fromIndex
  const codeMatch = codeRe.exec(text)
  if (codeMatch) {
    const innerStart = baseOffset + codeMatch.index + 1
    consider({
      start: codeMatch.index,
      end: codeMatch.index + codeMatch[0].length,
      node: {
        type: 'code',
        value: codeMatch[1],
        rawStart: innerStart,
        rawEnd: innerStart + codeMatch[1].length,
      },
    })
  }

  // 2. Cloze: {{c1::...}} or {{...}}
  const clozeRe = /\{\{(?:c\d+::)?([\s\S]+?)\}\}/g
  clozeRe.lastIndex = fromIndex
  const clozeMatch = clozeRe.exec(text)
  if (clozeMatch) {
    const prefixLen = clozeMatch[0].length - 2 - clozeMatch[1].length
    const innerStart = baseOffset + clozeMatch.index + prefixLen
    consider({
      start: clozeMatch.index,
      end: clozeMatch.index + clozeMatch[0].length,
      node: {
        type: 'cloze',
        raw: clozeMatch[0],
        value: clozeMatch[1],
        rawStart: innerStart,
        rawEnd: innerStart + clozeMatch[1].length,
      },
    })
  }

  // 3. Wikilink: [[...]]
  const wikiRe = /\[\[([^\]]+)\]\]/g
  wikiRe.lastIndex = fromIndex
  const wikiMatch = wikiRe.exec(text)
  if (wikiMatch) {
    const innerStart = baseOffset + wikiMatch.index + 2
    consider({
      start: wikiMatch.index,
      end: wikiMatch.index + wikiMatch[0].length,
      node: {
        type: 'wikilink',
        title: wikiMatch[1].trim(),
        rawStart: innerStart,
        rawEnd: innerStart + wikiMatch[1].length,
      },
    })
  }

  // 4. Markdown link: [label](url)
  const linkRe = /\[([^\]]+)\]\(([^)\s]+)\)/g
  linkRe.lastIndex = fromIndex
  const linkMatch = linkRe.exec(text)
  if (linkMatch && isSafeLinkUrl(linkMatch[2])) {
    const labelStart = baseOffset + linkMatch.index + 1
    consider({
      start: linkMatch.index,
      end: linkMatch.index + linkMatch[0].length,
      node: {
        type: 'link',
        label: linkMatch[1],
        url: linkMatch[2].trim(),
        rawStart: labelStart,
        rawEnd: labelStart + linkMatch[1].length,
      },
    })
  }

  // 5. Colored highlight: ==text== or ==color:text==
  const hlRe =
    /==(?:(yellow|red|green|blue|purple|orange):)?(\S|\S[^=\n]*?\S)==/g
  hlRe.lastIndex = fromIndex
  const hlMatch = hlRe.exec(text)
  if (hlMatch) {
    const rawColor = hlMatch[1] ?? 'yellow'
    const color: HighlightColor = isHighlightColor(rawColor)
      ? rawColor
      : 'yellow'
    const inner = hlMatch[2]
    const prefixLen = hlMatch[1] ? 2 + hlMatch[1].length + 1 : 2
    const innerOffset = baseOffset + hlMatch.index + prefixLen
    consider({
      start: hlMatch.index,
      end: hlMatch.index + hlMatch[0].length,
      node: {
        type: 'highlight',
        color,
        rawStart: baseOffset + hlMatch.index,
        rawEnd: baseOffset + hlMatch.index + hlMatch[0].length,
        children:
          depth < 4
            ? parseInlineMarkdown(inner, depth + 1, innerOffset)
            : [{ type: 'text', value: inner, rawStart: innerOffset, rawEnd: innerOffset + inner.length }],
      },
    })
  }

  // 6. Bold + Italic: ***text***
  const biRe = /\*\*\*(\S|\S[^*\n]*?\S)\*\*\*/g
  biRe.lastIndex = fromIndex
  const biMatch = biRe.exec(text)
  if (biMatch) {
    const inner = biMatch[1]
    const innerOffset = baseOffset + biMatch.index + 3
    consider({
      start: biMatch.index,
      end: biMatch.index + biMatch[0].length,
      node: {
        type: 'bolditalic',
        rawStart: baseOffset + biMatch.index,
        rawEnd: baseOffset + biMatch.index + biMatch[0].length,
        children:
          depth < 4
            ? parseInlineMarkdown(inner, depth + 1, innerOffset)
            : [{ type: 'text', value: inner, rawStart: innerOffset, rawEnd: innerOffset + inner.length }],
      },
    })
  }

  // 7. Bold: **text** or __text__
  const boldRe = /(\*\*|__)(\S|\S[^\n]*?\S)\1/g
  boldRe.lastIndex = fromIndex
  const boldMatch = boldRe.exec(text)
  if (boldMatch) {
    let inner = boldMatch[2]
    let end = boldMatch.index + boldMatch[0].length
    // Heal swapped closing delimiters like **==blue:World**==
    if (
      inner.startsWith('==') &&
      !inner.includes('==', 2) &&
      text.startsWith('==', end)
    ) {
      inner = `${inner}==`
      end += 2
    }
    const innerOffset = baseOffset + boldMatch.index + 2
    consider({
      start: boldMatch.index,
      end,
      node: {
        type: 'bold',
        rawStart: baseOffset + boldMatch.index,
        rawEnd: baseOffset + end,
        children:
          depth < 4
            ? parseInlineMarkdown(inner, depth + 1, innerOffset)
            : [{ type: 'text', value: inner, rawStart: innerOffset, rawEnd: innerOffset + inner.length }],
      },
    })
  }

  // 8. Strikethrough: ~~text~~
  const strikeRe = /~~(\S|\S[^~\n]*?\S)~~/g
  strikeRe.lastIndex = fromIndex
  const strikeMatch = strikeRe.exec(text)
  if (strikeMatch) {
    const inner = strikeMatch[1]
    const innerOffset = baseOffset + strikeMatch.index + 2
    consider({
      start: strikeMatch.index,
      end: strikeMatch.index + strikeMatch[0].length,
      node: {
        type: 'strike',
        rawStart: baseOffset + strikeMatch.index,
        rawEnd: baseOffset + strikeMatch.index + strikeMatch[0].length,
        children:
          depth < 4
            ? parseInlineMarkdown(inner, depth + 1, innerOffset)
            : [{ type: 'text', value: inner, rawStart: innerOffset, rawEnd: innerOffset + inner.length }],
      },
    })
  }

  // 9. Italic: *text* or _text_
  const italicRe = /(?<![a-zA-Z0-9])(\*|_)(\S|\S[^\n]*?\S)\1(?![a-zA-Z0-9])/g
  italicRe.lastIndex = fromIndex
  const italicMatch = italicRe.exec(text)
  if (italicMatch) {
    const marker = italicMatch[1]
    const inner = italicMatch[2]
    if (!inner.startsWith(marker)) {
      const innerOffset = baseOffset + italicMatch.index + 1
      consider({
        start: italicMatch.index,
        end: italicMatch.index + italicMatch[0].length,
        node: {
          type: 'italic',
          rawStart: baseOffset + italicMatch.index,
          rawEnd: baseOffset + italicMatch.index + italicMatch[0].length,
          children:
            depth < 4
              ? parseInlineMarkdown(inner, depth + 1, innerOffset)
              : [{ type: 'text', value: inner, rawStart: innerOffset, rawEnd: innerOffset + inner.length }],
        },
      })
    }
  }

  // 10. Tag: #tag at start or preceded by whitespace
  const tagRe = /(^|\s)#([a-zA-Z0-9_-]+)/g
  tagRe.lastIndex = fromIndex
  const tagMatch = tagRe.exec(text)
  if (tagMatch) {
    const leadLen = tagMatch[1].length
    const tagStart = tagMatch.index + leadLen
    const absStart = baseOffset + tagStart
    consider({
      start: tagStart,
      end: tagMatch.index + tagMatch[0].length,
      node: {
        type: 'tag',
        name: tagMatch[2],
        rawStart: absStart,
        rawEnd: absStart + 1 + tagMatch[2].length,
      },
    })
  }

  return best
}

export function parseInlineMarkdown(
  text: string,
  depth = 0,
  baseOffset = 0,
): InlineNode[] {
  if (!text) return []
  const nodes: InlineNode[] = []
  let pos = 0

  while (pos < text.length) {
    const match = findNextInlineMatch(text, pos, depth, baseOffset)
    if (!match) {
      nodes.push({
        type: 'text',
        value: text.slice(pos),
        rawStart: baseOffset + pos,
        rawEnd: baseOffset + text.length,
      })
      break
    }
    if (match.start > pos) {
      nodes.push({
        type: 'text',
        value: text.slice(pos, match.start),
        rawStart: baseOffset + pos,
        rawEnd: baseOffset + match.start,
      })
    }
    nodes.push(match.node)
    pos = match.end
  }

  return nodes
}
