export type TutorTableAlign = 'left' | 'center' | 'right'

export type TutorCalloutKind =
  | 'note'
  | 'tip'
  | 'important'
  | 'warning'
  | 'caution'

export interface TutorMarkdownListItem {
  text: string
  checked?: boolean
  children: TutorMarkdownListItem[]
}

export type TutorMarkdownBlock =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { kind: 'hr' }
  | { kind: 'math'; latex: string }
  | {
      kind: 'table'
      headers: string[]
      alignments: TutorTableAlign[]
      rows: string[][]
    }
  | {
      kind: 'quote'
      callout?: TutorCalloutKind
      blocks: TutorMarkdownBlock[]
    }
  | { kind: 'ul'; items: TutorMarkdownListItem[] }
  | { kind: 'ol'; start: number; items: TutorMarkdownListItem[] }
  | { kind: 'code'; lang: string; code: string; isCardSyntax: boolean }
  | { kind: 'paragraph'; text: string }

/**
 * Converts LaTeX delimiters `\( ... \)` and single-line `\[ ... \]` into
 * `$ ... $` / `$$ ... $$` outside inline backtick code spans so `FormattedText`
 * renders them with KaTeX.
 */
export function normalizeInlineLatex(text: string): string {
  if (!text.includes('\\(') && !text.includes('\\[')) {
    return text
  }

  let out = ''
  let i = 0

  while (i < text.length) {
    if (text[i] === '`') {
      let tickCount = 1
      while (i + tickCount < text.length && text[i + tickCount] === '`') {
        tickCount += 1
      }
      const fence = '`'.repeat(tickCount)
      const closeIdx = text.indexOf(fence, i + tickCount)
      if (closeIdx === -1) {
        out += text.slice(i)
        break
      }
      out += text.slice(i, closeIdx + tickCount)
      i = closeIdx + tickCount
      continue
    }

    const nextTick = text.indexOf('`', i)
    const segment = nextTick === -1 ? text.slice(i) : text.slice(i, nextTick)
    const converted = segment
      .replace(/\\\[([^\n]+?)\\\]/g, (_m, inner: string) => {
        const trimmed = inner.trim()
        return trimmed ? `$$${trimmed}$$` : _m
      })
      .replace(/\\\(([^\n]+?)\\\)/g, (_m, inner: string) => {
        const trimmed = inner.trim()
        return trimmed ? `$${trimmed}$` : _m
      })
    out += converted
    if (nextTick === -1) break
    i = nextTick
  }

  return out
}

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*$/
const HR_RE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/
const FENCE_RE = /^(\s*)(`{3,}|~{3,})([a-zA-Z0-9_-]*)\s*$/
const QUOTE_RE = /^>\s?(.*)$/
const LIST_ITEM_RE = /^(\s*)(?:([-*•])|(\d+)[.)])\s+(.*)$/
const TASK_PREFIX_RE = /^\[([ xX])\]\s+(.*)$/

function measureIndent(rawIndent: string): number {
  let count = 0
  for (const ch of rawIndent) {
    count += ch === '\t' ? 2 : 1
  }
  return count
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim()
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1)
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
    trimmed = trimmed.slice(0, -1)
  }

  const cells: string[] = []
  let current = ''
  let inCode = false
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]
    if (ch === '\\' && i + 1 < trimmed.length && trimmed[i + 1] === '|') {
      current += '|'
      i += 1
      continue
    }
    if (ch === '`') {
      inCode = !inCode
      current += ch
      continue
    }
    if (ch === '|' && !inCode) {
      cells.push(current.trim())
      current = ''
      continue
    }
    current += ch
  }
  cells.push(current.trim())
  return cells
}

function parseTableSeparator(line: string): TutorTableAlign[] | null {
  if (!line.includes('|') && !line.trim().startsWith('-')) return null
  const cells = splitTableRow(line)
  if (cells.length === 0) return null
  const alignments: TutorTableAlign[] = []
  for (const cell of cells) {
    const trimmed = cell.trim()
    if (!/^:?-{3,}:?$/.test(trimmed)) {
      return null
    }
    if (trimmed.startsWith(':') && trimmed.endsWith(':')) {
      alignments.push('center')
    } else if (trimmed.endsWith(':')) {
      alignments.push('right')
    } else {
      alignments.push('left')
    }
  }
  return alignments
}

function isTableStart(lines: string[], idx: number): boolean {
  if (idx + 1 >= lines.length) return false
  const headerLine = lines[idx]
  const sepLine = lines[idx + 1]
  if (!headerLine.includes('|')) return false
  const alignments = parseTableSeparator(sepLine)
  if (!alignments) return false
  const headers = splitTableRow(headerLine)
  return headers.length === alignments.length && headers.length > 0
}

function isBlockStart(lines: string[], idx: number): boolean {
  const line = lines[idx]
  const trimmed = line.trim()
  if (!trimmed) return true
  if (FENCE_RE.test(line)) return true
  if (trimmed.startsWith('$$') || trimmed.startsWith('\\[')) return true
  if (HEADING_RE.test(trimmed)) return true
  if (HR_RE.test(trimmed)) return true
  if (QUOTE_RE.test(trimmed)) return true
  if (LIST_ITEM_RE.test(line)) return true
  if (isTableStart(lines, idx)) return true
  return false
}

function parseListBlock(
  lines: string[],
  startIdx: number,
): { block: TutorMarkdownBlock; nextIdx: number } {
  const firstMatch = lines[startIdx].match(LIST_ITEM_RE)!
  const rootOrdered = firstMatch[3] !== undefined
  const rootStart = rootOrdered ? Number(firstMatch[3]) || 1 : 1
  const rootItems: TutorMarkdownListItem[] = []

  interface StackFrame {
    indent: number
    items: TutorMarkdownListItem[]
  }
  const stack: StackFrame[] = [
    { indent: measureIndent(firstMatch[1]), items: rootItems },
  ]

  let i = startIdx
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      // Allow a single blank line only if next line is another list item at >= root indent
      if (i + 1 < lines.length && LIST_ITEM_RE.test(lines[i + 1])) {
        const nextMatch = lines[i + 1].match(LIST_ITEM_RE)!
        const nextOrdered = nextMatch[3] !== undefined
        const nextIndent = measureIndent(nextMatch[1])
        if (nextIndent > stack[0].indent || nextOrdered === rootOrdered) {
          i += 1
          continue
        }
      }
      break
    }

    const match = line.match(LIST_ITEM_RE)
    if (!match) {
      // Soft continuation line belonging to the most recent list item
      if (!isBlockStart(lines, i)) {
        const lastList = stack[stack.length - 1].items
        const lastItem = lastList[lastList.length - 1]
        if (lastItem) {
          lastItem.text = `${lastItem.text}\n${line.trim()}`
          i += 1
          continue
        }
      }
      break
    }

    const indent = measureIndent(match[1])
    const isOrdered = match[3] !== undefined

    // If top-level list switches between unordered and ordered, split into separate blocks
    if (indent <= stack[0].indent && isOrdered !== rootOrdered) {
      break
    }

    let rawText = match[4].trim()
    let checked: boolean | undefined
    const taskMatch = rawText.match(TASK_PREFIX_RE)
    if (taskMatch) {
      checked = taskMatch[1].toLowerCase() === 'x'
      rawText = taskMatch[2].trim()
    }

    const newItem: TutorMarkdownListItem = {
      text: rawText,
      ...(checked !== undefined ? { checked } : {}),
      children: [],
    }

    if (indent > stack[stack.length - 1].indent) {
      const parentItems = stack[stack.length - 1].items
      const parentItem = parentItems[parentItems.length - 1]
      if (parentItem) {
        stack.push({ indent, items: parentItem.children })
      }
    } else {
      while (stack.length > 1 && indent < stack[stack.length - 1].indent) {
        stack.pop()
      }
    }

    stack[stack.length - 1].items.push(newItem)
    i += 1
  }

  return {
    block: rootOrdered
      ? { kind: 'ol', start: rootStart, items: rootItems }
      : { kind: 'ul', items: rootItems },
    nextIdx: i,
  }
}

const CALLOUT_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i

export function parseTutorMarkdown(markdown: string): TutorMarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const blocks: TutorMarkdownBlock[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      i += 1
      continue
    }

    // 1. Fenced code block (` ``` ` or `~~~`, tolerates unclosed fence during streaming)
    const fenceMatch = line.match(FENCE_RE)
    if (fenceMatch) {
      const fenceChars = fenceMatch[2]
      const fenceChar = fenceChars[0]
      const minLen = fenceChars.length
      const lang = fenceMatch[3].toLowerCase()
      const codeLines: string[] = []
      i += 1
      const closeRe = new RegExp(`^\\s*${fenceChar}{${minLen},}\\s*$`)
      while (i < lines.length && !closeRe.test(lines[i])) {
        codeLines.push(lines[i])
        i += 1
      }
      if (i < lines.length && closeRe.test(lines[i])) {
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

    // 2. Display math block: $$...$$ or \[...\]
    if (trimmed.startsWith('$$')) {
      const rest = trimmed.slice(2)
      const sameLineClose = rest.indexOf('$$')
      if (sameLineClose !== -1 && rest.slice(sameLineClose + 2).trim() === '') {
        const latex = rest.slice(0, sameLineClose).trim()
        if (latex) {
          blocks.push({ kind: 'math', latex })
        }
        i += 1
        continue
      }
      const mathLines: string[] = []
      if (rest.trim()) mathLines.push(rest)
      i += 1
      while (i < lines.length) {
        const curTrim = lines[i].trim()
        const endIdx = curTrim.indexOf('$$')
        if (endIdx !== -1) {
          const before = curTrim.slice(0, endIdx).trim()
          if (before) mathLines.push(before)
          i += 1
          break
        }
        mathLines.push(lines[i])
        i += 1
      }
      const latex = mathLines.join('\n').trim()
      if (latex) {
        blocks.push({ kind: 'math', latex })
      }
      continue
    }

    if (trimmed.startsWith('\\[')) {
      const rest = trimmed.slice(2)
      const sameLineClose = rest.indexOf('\\]')
      if (sameLineClose !== -1 && rest.slice(sameLineClose + 2).trim() === '') {
        const latex = rest.slice(0, sameLineClose).trim()
        if (latex) {
          blocks.push({ kind: 'math', latex })
        }
        i += 1
        continue
      }
      const mathLines: string[] = []
      if (rest.trim()) mathLines.push(rest)
      i += 1
      while (i < lines.length) {
        const curTrim = lines[i].trim()
        const endIdx = curTrim.indexOf('\\]')
        if (endIdx !== -1) {
          const before = curTrim.slice(0, endIdx).trim()
          if (before) mathLines.push(before)
          i += 1
          break
        }
        mathLines.push(lines[i])
        i += 1
      }
      const latex = mathLines.join('\n').trim()
      if (latex) {
        blocks.push({ kind: 'math', latex })
      }
      continue
    }

    // 3. GFM Table
    if (isTableStart(lines, i)) {
      const headers = splitTableRow(lines[i])
      const alignments = parseTableSeparator(lines[i + 1])!
      i += 2
      const rows: string[][] = []
      while (i < lines.length) {
        const rowTrim = lines[i].trim()
        if (!rowTrim || !rowTrim.includes('|')) break
        if (isBlockStart(lines, i) && !rowTrim.startsWith('|')) break
        const parsedCells = splitTableRow(lines[i])
        const normalized = headers.map((_, colIdx) => parsedCells[colIdx] ?? '')
        rows.push(normalized)
        i += 1
      }
      blocks.push({ kind: 'table', headers, alignments, rows })
      continue
    }

    // 4. Headings h1-h6
    const headingMatch = trimmed.match(HEADING_RE)
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6
      blocks.push({ kind: 'heading', level, text: headingMatch[2].trim() })
      i += 1
      continue
    }

    // 5. Horizontal rule
    if (HR_RE.test(trimmed)) {
      blocks.push({ kind: 'hr' })
      i += 1
      continue
    }

    // 6. Blockquote / GitHub Callout
    if (QUOTE_RE.test(trimmed)) {
      const innerLines: string[] = []
      while (i < lines.length) {
        const qMatch = lines[i].trim().match(QUOTE_RE)
        if (!qMatch) break
        innerLines.push(qMatch[1])
        i += 1
      }
      let callout: TutorCalloutKind | undefined
      if (innerLines.length > 0) {
        const calloutMatch = innerLines[0].trim().match(CALLOUT_RE)
        if (calloutMatch) {
          callout = calloutMatch[1].toLowerCase() as TutorCalloutKind
          const remainder = calloutMatch[2].trim()
          if (remainder) {
            innerLines[0] = remainder
          } else {
            innerLines.shift()
          }
        }
      }
      const nestedBlocks = parseTutorMarkdown(innerLines.join('\n'))
      blocks.push({
        kind: 'quote',
        ...(callout ? { callout } : {}),
        blocks: nestedBlocks,
      })
      continue
    }

    // 7. Nested Unordered / Ordered Lists & Task Lists
    if (LIST_ITEM_RE.test(line)) {
      const parsed = parseListBlock(lines, i)
      blocks.push(parsed.block)
      i = parsed.nextIdx
      continue
    }

    // 8. Paragraph (coalesce contiguous plain lines)
    const paraLines: string[] = []
    while (i < lines.length && !isBlockStart(lines, i)) {
      paraLines.push(lines[i])
      i += 1
    }
    if (paraLines.length > 0) {
      blocks.push({ kind: 'paragraph', text: paraLines.join('\n') })
    } else {
      paraLines.push(lines[i])
      blocks.push({ kind: 'paragraph', text: paraLines.join('\n') })
      i += 1
    }
  }

  return blocks
}
