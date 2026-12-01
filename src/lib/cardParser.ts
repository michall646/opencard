import type { CardDirection, CardType, Rem } from '@/types/domain'

export interface ParsedCardSpec {
  cardType: CardType
  direction: CardDirection
  clozeIndex: number | null
  prompt: string
  answer: string
}

const CLOZE_REGEX = /\{\{(?:c(\d+)::)?([\s\S]+?)\}\}/g

/**
 * Strips cloze wrappers from text, optionally replacing a specific cloze index
 * (or all clozes if targetIndex is null) with `[...]`.
 */
function renderClozePrompt(text: string, targetIndex: number): string {
  let autoIndex = 0
  return text.replace(CLOZE_REGEX, (_match, rawIdx: string | undefined, inner: string) => {
    autoIndex += 1
    const idx = rawIdx ? Number.parseInt(rawIdx, 10) : autoIndex
    return idx === targetIndex ? '[...]' : inner
  })
}

export function parseClozeCards(content: string): ParsedCardSpec[] {
  const matches: Array<{ index: number; answer: string }> = []
  let autoIndex = 0

  for (const match of content.matchAll(CLOZE_REGEX)) {
    autoIndex += 1
    const idx = match[1] ? Number.parseInt(match[1], 10) : autoIndex
    const answer = match[2].trim()
    if (answer) {
      matches.push({ index: idx, answer })
    }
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

interface DelimiterMatch {
  operator: ':::' | '<>' | '<<' | '::' | '>>' | '=='
  index: number
}

export interface BasicDelimiterInfo {
  operator: ':::' | '<>' | '<<' | '::' | '>>' | '=='
  index: number
  left: string
  right: string
  direction: CardDirection
}

function findFirstDelimiter(content: string): DelimiterMatch | null {
  const trimmed = content.trimEnd()
  if (trimmed.endsWith(':::')) {
    return { operator: ':::', index: trimmed.length - 3 }
  }

  const operators: Array<'<>' | '<<' | '::' | '>>' | '=='> = [
    '<>',
    '<<',
    '::',
    '>>',
    '==',
  ]

  let best: DelimiterMatch | null = null
  for (const op of operators) {
    const idx = content.indexOf(op)
    if (idx !== -1 && (best === null || idx < best.index)) {
      best = { operator: op, index: idx }
    }
  }
  return best
}

export function extractCardDelimiter(content: string): BasicDelimiterInfo | null {
  const match = findFirstDelimiter(content)
  if (!match) return null

  const left = content.slice(0, match.index).trim()
  const right = content.slice(match.index + match.operator.length).trim()
  if (!left) return null
  if (match.operator !== ':::' && !right) return null

  let direction: CardDirection = 'forward'
  if (match.operator === '<<') direction = 'reverse'
  if (match.operator === '<>') direction = 'bidirectional'

  return {
    operator: match.operator,
    index: match.index,
    left,
    right,
    direction,
  }
}

export function rewriteCardDirection(
  content: string,
  newDirection: CardDirection,
): string {
  const info = extractCardDelimiter(content)
  if (!info || info.operator === ':::') return content

  const nextOp =
    newDirection === 'reverse'
      ? '<<'
      : newDirection === 'bidirectional'
        ? '<>'
        : info.operator === '>>' || info.operator === '=='
          ? info.operator
          : '::'

  return `${info.left} ${nextOp} ${info.right}`
}

export function parseRemToCards(rem: Rem, childRems: Rem[] = []): ParsedCardSpec[] {
  if (rem.deletedAt !== null || rem.type !== 'bullet') return []
  const content = rem.content.trim()
  if (!content) return []

  const clozeCards = parseClozeCards(content)
  if (clozeCards.length > 0) {
    return clozeCards
  }

  const delim = findFirstDelimiter(content)
  if (!delim) return []

  if (delim.operator === ':::') {
    const prompt = content.slice(0, delim.index).trim()
    const nonEmptyChildren = childRems
      .filter((c) => c.deletedAt === null && c.content.trim().length > 0)
      .map((c) => c.content.trim())

    if (!prompt || nonEmptyChildren.length === 0) return []
    return [
      {
        cardType: 'multiline',
        direction: 'forward',
        clozeIndex: null,
        prompt,
        answer: nonEmptyChildren.join('\n'),
      },
    ]
  }

  const left = content.slice(0, delim.index).trim()
  const right = content.slice(delim.index + delim.operator.length).trim()
  if (!left || !right) return []

  if (delim.operator === '<>') {
    return [
      {
        cardType: 'basic',
        direction: 'forward',
        clozeIndex: null,
        prompt: left,
        answer: right,
      },
      {
        cardType: 'basic',
        direction: 'reverse',
        clozeIndex: null,
        prompt: right,
        answer: left,
      },
    ]
  }

  if (delim.operator === '<<') {
    return [
      {
        cardType: 'basic',
        direction: 'reverse',
        clozeIndex: null,
        prompt: right,
        answer: left,
      },
    ]
  }

  // '::', '>>', '=='
  return [
    {
      cardType: 'basic',
      direction: 'forward',
      clozeIndex: null,
      prompt: left,
      answer: right,
    },
  ]
}
