import { buildOcclusionCardSpecs } from '@/lib/imageOcclusion'
import {
  findNextClozeMatch,
  maskClozeSpans,
  maskMathSpans,
} from '@/lib/math'
import type {
  CardDirection,
  CardOcclusionMeta,
  CardType,
  Rem,
} from '@/types/domain'

export interface ParsedCardSpec {
  cardType: CardType
  direction: CardDirection
  clozeIndex: number | null
  prompt: string
  answer: string
  occlusion?: CardOcclusionMeta | null
}

function renderClozePrompt(text: string, targetIndex: number): string {
  let out = ''
  let pos = 0
  let autoIndex = 0
  while (pos < text.length) {
    const match = findNextClozeMatch(text, pos)
    if (!match) {
      out += text.slice(pos)
      break
    }
    out += text.slice(pos, match.start)
    autoIndex += 1
    const idx = match.index ?? autoIndex
    out += idx === targetIndex ? '[...]' : match.inner
    pos = match.end
  }
  return out
}

export function parseClozeCards(content: string): ParsedCardSpec[] {
  const matches: Array<{ index: number; answer: string }> = []
  let autoIndex = 0
  let pos = 0

  while (pos < content.length) {
    const match = findNextClozeMatch(content, pos)
    if (!match) break
    autoIndex += 1
    const idx = match.index ?? autoIndex
    const answer = match.inner.trim()
    if (answer) {
      matches.push({ index: idx, answer })
    }
    pos = match.end
  }

  if (matches.length === 0) return []

  const grouped = new Map<number, string[]>()
  for (const m of matches) {
    const list = grouped.get(m.index) ?? []
    list.push(m.answer)
    grouped.set(m.index, list)
  }

  const specs: ParsedCardSpec[] = []
  for (const [clozeIndex, answers] of [...grouped.entries()].sort((a, b) => a[0] - b[0])) {
    specs.push({
      cardType: 'cloze',
      direction: 'forward',
      clozeIndex,
      prompt: renderClozePrompt(content, clozeIndex).trim(),
      answer: answers.join(', '),
    })
  }
  return specs
}

export type CardOperator =
  | ':::'
  | '↓'
  | '<>'
  | '↔'
  | '⇔'
  | '<<'
  | '←'
  | '⇐'
  | '::'
  | '>>'
  | '=='
  | '→'
  | '⇒'

interface DelimiterMatch {
  operator: CardOperator
  index: number
}

export interface BasicDelimiterInfo {
  operator: CardOperator
  index: number
  left: string
  right: string
  direction: CardDirection
  isMultiline: boolean
}

const MULTILINE_OPS: ReadonlyArray<CardOperator> = [':::', '↓']
const BIDI_OPS: ReadonlyArray<CardOperator> = ['<>', '↔', '⇔']
const REVERSE_OPS: ReadonlyArray<CardOperator> = ['<<', '←', '⇐']
const FORWARD_OPS: ReadonlyArray<CardOperator> = ['::', '>>', '==', '→', '⇒']
const INLINE_OPS: ReadonlyArray<CardOperator> = [
  ...BIDI_OPS,
  ...REVERSE_OPS,
  ...FORWARD_OPS,
]

const CODE_SPAN_MASK_REGEX = /```[\s\S]*?```|`[^`\n]+`/g
const HIGHLIGHT_SPAN_MASK_REGEX =
  /==(?:(?:yellow|red|green|blue|purple|orange):)?(?:\S|\S[^=\n]*?\S)==/g
const WIKILINK_MASK_REGEX = /\[\[[^\]]+\]\]/g
const IMAGE_SPAN_MASK_REGEX = /!\[[^\]]*\]\([^)\s]+\)/g
const MD_LINK_MASK_REGEX = /\[[^\]]+\]\([^)\s]+\)/g
const BLOCK_PREFIX_STRIP_REGEX = /^(?:#{1,3}\s+|-\s+\[[ xX]\]\s*|>\s+)/

function maskNonDelimiterSpans(content: string): string {
  let masked = content.replace(CODE_SPAN_MASK_REGEX, (m) => ' '.repeat(m.length))
  masked = maskMathSpans(masked)
  masked = masked.replace(HIGHLIGHT_SPAN_MASK_REGEX, (m) => ' '.repeat(m.length))
  masked = maskClozeSpans(masked)
  return masked
    .replace(WIKILINK_MASK_REGEX, (m) => ' '.repeat(m.length))
    .replace(IMAGE_SPAN_MASK_REGEX, (m) => ' '.repeat(m.length))
    .replace(MD_LINK_MASK_REGEX, (m) => ' '.repeat(m.length))
}

function isIsolatedOperator(
  masked: string,
  idx: number,
  op: CardOperator,
): boolean {
  const prev = idx > 0 ? masked[idx - 1] : ''
  const next = idx + op.length < masked.length ? masked[idx + op.length] : ''
  if (op === '::' && (prev === ':' || next === ':')) return false
  if (op === '==' && (prev === '=' || next === '=')) return false
  if (op === '<<' && (prev === '<' || next === '<')) return false
  if (op === '>>' && (prev === '>' || next === '>')) return false
  return true
}

function findFirstDelimiter(content: string): DelimiterMatch | null {
  const masked = maskNonDelimiterSpans(content)
  const trimmed = masked.trimEnd()
  for (const multiOp of MULTILINE_OPS) {
    if (trimmed.endsWith(multiOp)) {
      return { operator: multiOp, index: trimmed.length - multiOp.length }
    }
  }

  let best: DelimiterMatch | null = null
  for (const op of INLINE_OPS) {
    let from = 0
    while (from < masked.length) {
      const idx = masked.indexOf(op, from)
      if (idx === -1) break
      if (isIsolatedOperator(masked, idx, op)) {
        if (best === null || idx < best.index) {
          best = { operator: op, index: idx }
        }
        break
      }
      from = idx + 1
    }
  }
  return best
}

export function extractCardDelimiter(content: string): BasicDelimiterInfo | null {
  return extractDelimiterInternal(content, false)
}

export function extractEditorCardDelimiter(
  content: string,
): BasicDelimiterInfo | null {
  return extractDelimiterInternal(content, true)
}

function extractDelimiterInternal(
  content: string,
  allowEmptyRight: boolean,
): BasicDelimiterInfo | null {
  const match = findFirstDelimiter(content)
  if (!match) return null

  const isMultiline = MULTILINE_OPS.includes(match.operator)
  const left = content.slice(0, match.index).trim()
  const right = content.slice(match.index + match.operator.length).trim()
  if (!left) return null
  if (!isMultiline && !allowEmptyRight && !right) return null

  let direction: CardDirection = 'forward'
  if (REVERSE_OPS.includes(match.operator)) direction = 'reverse'
  if (BIDI_OPS.includes(match.operator)) direction = 'bidirectional'

  return {
    operator: match.operator,
    index: match.index,
    left,
    right,
    direction,
    isMultiline,
  }
}

export function rewriteCardDirection(
  content: string,
  newDirection: CardDirection,
): string {
  const info = extractCardDelimiter(content)
  if (!info || info.isMultiline) return content

  const nextOp =
    newDirection === 'reverse'
      ? '<<'
      : newDirection === 'bidirectional'
        ? '<>'
        : info.operator === '>>' || info.operator === '==' || info.operator === '→'
          ? info.operator
          : '::'

  return `${info.left} ${nextOp} ${info.right}`
}

export function swapCardSides(content: string): string {
  const info = extractCardDelimiter(content)
  if (!info || info.isMultiline) return content
  const blockMatch = info.left.match(BLOCK_PREFIX_STRIP_REGEX)
  const prefix = blockMatch ? blockMatch[0] : ''
  const cleanLeft = prefix ? info.left.slice(prefix.length).trim() : info.left
  if (!cleanLeft || !info.right) return content
  return `${prefix}${info.right} ${info.operator} ${cleanLeft}`
}

export function parseRemToCards(rem: Rem, childRems: Rem[] = []): ParsedCardSpec[] {
  if (rem.deletedAt !== null || rem.type !== 'bullet') return []

  const occlusionSpecs = buildOcclusionCardSpecs(rem)
  const content = rem.content.trim()
  if (!content) return occlusionSpecs

  const clozeCards = parseClozeCards(content)
  if (clozeCards.length > 0) {
    return [...clozeCards, ...occlusionSpecs]
  }

  const delim = extractCardDelimiter(content)
  if (!delim) return occlusionSpecs

  const cleanLeft = delim.left.replace(BLOCK_PREFIX_STRIP_REGEX, '').trim()
  if (!cleanLeft) return occlusionSpecs

  if (delim.isMultiline) {
    const nonEmptyChildren = childRems
      .filter((c) => c.deletedAt === null && c.content.trim().length > 0)
      .map((c) => c.content.trim().replace(BLOCK_PREFIX_STRIP_REGEX, '').trim())
      .filter(Boolean)

    if (nonEmptyChildren.length === 0) return occlusionSpecs
    return [
      {
        cardType: 'multiline',
        direction: 'forward',
        clozeIndex: null,
        prompt: cleanLeft,
        answer: nonEmptyChildren.join('\n'),
      },
      ...occlusionSpecs,
    ]
  }

  if (delim.direction === 'bidirectional') {
    return [
      {
        cardType: 'basic',
        direction: 'forward',
        clozeIndex: null,
        prompt: cleanLeft,
        answer: delim.right,
      },
      {
        cardType: 'basic',
        direction: 'reverse',
        clozeIndex: null,
        prompt: delim.right,
        answer: cleanLeft,
      },
      ...occlusionSpecs,
    ]
  }

  if (delim.direction === 'reverse') {
    return [
      {
        cardType: 'basic',
        direction: 'reverse',
        clozeIndex: null,
        prompt: delim.right,
        answer: cleanLeft,
      },
      ...occlusionSpecs,
    ]
  }

  return [
    {
      cardType: 'basic',
      direction: 'forward',
      clozeIndex: null,
      prompt: cleanLeft,
      answer: delim.right,
    },
    ...occlusionSpecs,
  ]
}
