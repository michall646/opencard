import { buildOcclusionCardSpecs } from '@/lib/imageOcclusion'
import { buildTableCardSpecs } from '@/lib/tableData'
import {
  findNextClozeMatch,
  maskClozeSpans,
  maskMathSpans,
} from '@/lib/math'
import type {
  CardDirection,
  CardOcclusionMeta,
  CardTableMeta,
  CardType,
  Rem,
  StructuredCardItem,
} from '@/types/domain'
import { sortRems } from '@/lib/tree'

export interface ParsedCardSpec {
  cardType: CardType
  direction: CardDirection
  clozeIndex: number | null
  prompt: string
  answer: string
  stableKey?: string | null
  items?: StructuredCardItem[] | null
  occlusion?: CardOcclusionMeta | null
  tableMeta?: CardTableMeta | null
}

export type ClozeDisplaySegment =
  | { kind: 'text'; text: string }
  | {
      kind: 'slot'
      clozeIndex: number
      slotIndex: number
      answer: string
      hint: string | null
    }

const CLOZE_CODE_MASK_REGEX = /```[\s\S]*?```|`[^`\n]+`/g
const CLOZE_WIKI_MASK_REGEX = /\[\[[^\]]+\]\]/g

export function splitClozeAnswerAndHint(inner: string): {
  answer: string
  hint: string | null
} {
  let masked = inner.replace(CLOZE_CODE_MASK_REGEX, (m) => ' '.repeat(m.length))
  masked = maskMathSpans(masked)
  masked = masked.replace(CLOZE_WIKI_MASK_REGEX, (m) => ' '.repeat(m.length))

  const sepIdx = masked.indexOf('::')
  if (sepIdx === -1) {
    return { answer: inner.trim(), hint: null }
  }
  const answer = inner.slice(0, sepIdx).trim()
  const hint = inner.slice(sepIdx + 2).trim()
  if (!answer) {
    return { answer: inner.trim(), hint: null }
  }
  return {
    answer,
    hint: hint.length > 0 ? hint : null,
  }
}

function appendTextSegment(segments: ClozeDisplaySegment[], text: string): void {
  if (!text) return
  const prev = segments[segments.length - 1]
  if (prev && prev.kind === 'text') {
    prev.text += text
  } else {
    segments.push({ kind: 'text', text })
  }
}

export function buildClozeSegments(
  sourceText: string,
  targetIndex: number,
): ClozeDisplaySegment[] {
  const segments: ClozeDisplaySegment[] = []
  let pos = 0
  let autoIndex = 0
  let slotIndex = 0

  while (pos < sourceText.length) {
    const match = findNextClozeMatch(sourceText, pos)
    if (!match) {
      appendTextSegment(segments, sourceText.slice(pos))
      break
    }
    appendTextSegment(segments, sourceText.slice(pos, match.start))
    autoIndex += 1
    const idx = match.index ?? autoIndex
    const parsed = splitClozeAnswerAndHint(match.inner)
    if (idx === targetIndex && parsed.answer) {
      segments.push({
        kind: 'slot',
        clozeIndex: targetIndex,
        slotIndex: slotIndex++,
        answer: parsed.answer,
        hint: parsed.hint,
      })
    } else {
      appendTextSegment(segments, parsed.answer)
    }
    pos = match.end
  }

  return segments
}

export function buildClozeSegmentsFromPromptAnswer(
  prompt: string,
  answer: string,
  clozeIndex?: number | null,
): ClozeDisplaySegment[] {
  const parts = prompt.split('[...]')
  const slotCount = parts.length - 1
  if (slotCount <= 0) {
    return [{ kind: 'text', text: prompt }]
  }

  const answerParts =
    slotCount === 1
      ? [answer]
      : answer.split(', ').length === slotCount
        ? answer.split(', ')
        : Array.from({ length: slotCount }, () => answer)

  const segments: ClozeDisplaySegment[] = []
  const idx = clozeIndex ?? 1
  for (let i = 0; i < parts.length; i++) {
    appendTextSegment(segments, parts[i])
    if (i < slotCount) {
      segments.push({
        kind: 'slot',
        clozeIndex: idx,
        slotIndex: i,
        answer: answerParts[i] ?? answer,
        hint: null,
      })
    }
  }
  return segments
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
    const parsed = splitClozeAnswerAndHint(match.inner)
    if (idx === targetIndex) {
      out += parsed.hint ? `[${parsed.hint}]` : '[...]'
    } else {
      out += parsed.answer
    }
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
    const { answer } = splitClozeAnswerAndHint(match.inner)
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

export type ChildCardKind = 'multiline' | 'list' | 'ordered_list'

export type CardOperator =
  | ':::'
  | '>>>'
  | '<<<'
  | '<>>'
  | '::*'
  | '<<*'
  | '<>*'
  | '::1'
  | '<<1'
  | '<>1'
  | '↓'
  | '↑'
  | '↕'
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
  cardKind: 'basic' | ChildCardKind
  isMultiline: boolean
}

const MULTILINE_OPS: ReadonlyArray<CardOperator> = [
  ':::',
  '>>>',
  '<<<',
  '<>>',
  '↓',
  '↑',
  '↕',
]
const UNORDERED_LIST_OPS: ReadonlyArray<CardOperator> = ['::*', '<<*', '<>*']
const ORDERED_LIST_OPS: ReadonlyArray<CardOperator> = ['::1', '<<1', '<>1']
const CHILD_CARD_OPS: ReadonlyArray<CardOperator> = [
  ...MULTILINE_OPS,
  ...UNORDERED_LIST_OPS,
  ...ORDERED_LIST_OPS,
]
const CHILD_REVERSE_OPS: ReadonlyArray<CardOperator> = [
  '<<<',
  '↑',
  '<<*',
  '<<1',
]
const CHILD_BIDI_OPS: ReadonlyArray<CardOperator> = ['<>>', '↕', '<>*', '<>1']

const BIDI_OPS: ReadonlyArray<CardOperator> = ['<>', '↔', '⇔']
const REVERSE_OPS: ReadonlyArray<CardOperator> = ['<<', '←', '⇐']
const FORWARD_OPS: ReadonlyArray<CardOperator> = ['::', '>>', '==', '→', '⇒']
const INLINE_OPS: ReadonlyArray<CardOperator> = [
  ...BIDI_OPS,
  ...REVERSE_OPS,
  ...FORWARD_OPS,
]

export function isChildCardOperator(op: CardOperator): boolean {
  return CHILD_CARD_OPS.includes(op)
}

export function getOperatorCardKind(op: CardOperator): 'basic' | ChildCardKind {
  if (UNORDERED_LIST_OPS.includes(op)) return 'list'
  if (ORDERED_LIST_OPS.includes(op)) return 'ordered_list'
  if (MULTILINE_OPS.includes(op)) return 'multiline'
  return 'basic'
}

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
  if (op === '::' && (prev === ':' || next === ':' || next === '*' || next === '1')) return false
  if (op === '==' && (prev === '=' || next === '=')) return false
  if (op === '<<' && (prev === '<' || next === '<' || next === '*' || next === '1')) return false
  if (op === '>>' && (prev === '>' || next === '>')) return false
  if (op === '<>' && (next === '>' || next === '*' || next === '1')) return false
  return true
}

function findFirstDelimiter(content: string): DelimiterMatch | null {
  const masked = maskNonDelimiterSpans(content)
  const trimmed = masked.trimEnd()
  for (const orderedOp of ORDERED_LIST_OPS) {
    if (trimmed.endsWith(`${orderedOp}.`)) {
      return { operator: orderedOp, index: trimmed.length - orderedOp.length - 1 }
    }
  }
  for (const childOp of CHILD_CARD_OPS) {
    if (trimmed.endsWith(childOp)) {
      return { operator: childOp, index: trimmed.length - childOp.length }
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

  const cardKind = getOperatorCardKind(match.operator)
  const isMultiline = cardKind !== 'basic'
  const left = content.slice(0, match.index).trim()
  const right = content.slice(match.index + match.operator.length).trim()
  if (!left) return null
  if (!isMultiline && !allowEmptyRight && !right) return null

  let direction: CardDirection = 'forward'
  if (
    REVERSE_OPS.includes(match.operator) ||
    CHILD_REVERSE_OPS.includes(match.operator)
  ) {
    direction = 'reverse'
  }
  if (
    BIDI_OPS.includes(match.operator) ||
    CHILD_BIDI_OPS.includes(match.operator)
  ) {
    direction = 'bidirectional'
  }

  return {
    operator: match.operator,
    index: match.index,
    left,
    right,
    direction,
    cardKind,
    isMultiline,
  }
}

function resolveChildOperator(
  kind: ChildCardKind,
  direction: CardDirection,
): CardOperator {
  if (kind === 'list') {
    return direction === 'reverse'
      ? '<<*'
      : direction === 'bidirectional'
        ? '<>*'
        : '::*'
  }
  if (kind === 'ordered_list') {
    return direction === 'reverse'
      ? '<<1'
      : direction === 'bidirectional'
        ? '<>1'
        : '::1'
  }
  return direction === 'reverse'
    ? '<<<'
    : direction === 'bidirectional'
      ? '<>>'
      : ':::'
}

export function rewriteCardKindAndDirection(
  content: string,
  nextKind: ChildCardKind,
  nextDirection: CardDirection,
): string {
  const info = extractCardDelimiter(content)
  if (!info || !info.isMultiline) return content
  const nextOp = resolveChildOperator(nextKind, nextDirection)
  return info.right ? `${info.left} ${nextOp} ${info.right}` : `${info.left} ${nextOp}`
}

export function rewriteCardDirection(
  content: string,
  newDirection: CardDirection,
): string {
  const info = extractCardDelimiter(content)
  if (!info) return content

  if (info.isMultiline && info.cardKind !== 'basic') {
    const nextOp = resolveChildOperator(info.cardKind, newDirection)
    return info.right ? `${info.left} ${nextOp} ${info.right}` : `${info.left} ${nextOp}`
  }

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

function collectStructuredChildItems(
  rootRemId: string,
  subtreeRems: Rem[],
): StructuredCardItem[] {
  const childrenByParent = new Map<string, Rem[]>()
  for (const r of subtreeRems) {
    if (r.deletedAt !== null || !r.parentId || r.type !== 'bullet') continue
    const list = childrenByParent.get(r.parentId) ?? []
    list.push(r)
    childrenByParent.set(r.parentId, list)
  }

  const items: StructuredCardItem[] = []
  const visited = new Set<string>([rootRemId])

  function walk(parentId: string, depth: number) {
    const children = sortRems(childrenByParent.get(parentId) ?? [])
    for (const child of children) {
      if (visited.has(child.id)) continue
      visited.add(child.id)
      const cleaned = child.content.trim().replace(BLOCK_PREFIX_STRIP_REGEX, '').trim()
      if (cleaned) {
        items.push({ remId: child.id, text: cleaned, depth })
        walk(child.id, depth + 1)
      } else {
        walk(child.id, depth)
      }
    }
  }

  walk(rootRemId, 0)
  return items
}

export function parseRemToCards(rem: Rem, childRems: Rem[] = []): ParsedCardSpec[] {
  if (rem.deletedAt !== null || rem.type !== 'bullet') return []

  const tableSpecs = buildTableCardSpecs(rem)
  const occlusionSpecs = buildOcclusionCardSpecs(rem)
  if (rem.table) {
    return [...tableSpecs, ...occlusionSpecs]
  }
  const content = rem.content.trim()
  if (!content) return [...tableSpecs, ...occlusionSpecs]

  const clozeCards = parseClozeCards(content)
  if (clozeCards.length > 0) {
    return [...clozeCards, ...occlusionSpecs]
  }

  const delim = extractCardDelimiter(content)
  if (!delim) return occlusionSpecs

  const cleanLeft = delim.left.replace(BLOCK_PREFIX_STRIP_REGEX, '').trim()
  if (!cleanLeft) return occlusionSpecs

  if (delim.isMultiline && delim.cardKind !== 'basic') {
    const items = collectStructuredChildItems(rem.id, childRems)
    if (items.length === 0) return occlusionSpecs

    const formattedAnswer = items
      .map((item) =>
        item.depth > 0 ? `${'  '.repeat(item.depth)}${item.text}` : item.text,
      )
      .join('\n')

    if (delim.direction === 'bidirectional') {
      return [
        {
          cardType: delim.cardKind,
          direction: 'forward',
          clozeIndex: null,
          prompt: cleanLeft,
          answer: formattedAnswer,
          items,
        },
        {
          cardType: delim.cardKind,
          direction: 'reverse',
          clozeIndex: null,
          prompt: formattedAnswer,
          answer: cleanLeft,
          items,
        },
        ...occlusionSpecs,
      ]
    }

    if (delim.direction === 'reverse') {
      return [
        {
          cardType: delim.cardKind,
          direction: 'reverse',
          clozeIndex: null,
          prompt: formattedAnswer,
          answer: cleanLeft,
          items,
        },
        ...occlusionSpecs,
      ]
    }

    return [
      {
        cardType: delim.cardKind,
        direction: 'forward',
        clozeIndex: null,
        prompt: cleanLeft,
        answer: formattedAnswer,
        items,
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
