import type { RemTableData } from '@/types/domain'

export interface ParsedOutlineLine {
  depth: number
  content: string
  table?: RemTableData
}

const BULLET_PREFIX_REGEX = /^(?:[-*•+]|\d+[.)])\s+/

/**
 * Parses multi-line text copied from outliners, Markdown, or plain indented lists
 * into normalized relative-depth outline items.
 */
export function parseOutlinePaste(rawText: string): ParsedOutlineLine[] {
  const normalized = rawText.replace(/\r\n?/g, '\n')
  const rawLines = normalized.split('\n')

  const nonEmpty: Array<{ indentCols: number; content: string }> = []

  for (const rawLine of rawLines) {
    if (!rawLine.trim()) continue

    let indentCols = 0
    let pos = 0
    while (pos < rawLine.length) {
      const ch = rawLine[pos]
      if (ch === '\t') {
        indentCols += 2
        pos += 1
      } else if (ch === ' ') {
        indentCols += 1
        pos += 1
      } else {
        break
      }
    }

    const stripped = rawLine.slice(pos).replace(BULLET_PREFIX_REGEX, '').trim()
    if (!stripped) continue

    nonEmpty.push({ indentCols, content: stripped })
  }

  if (nonEmpty.length === 0) return []

  const result: ParsedOutlineLine[] = []
  const indentStack: number[] = [nonEmpty[0].indentCols]

  for (const item of nonEmpty) {
    const top = indentStack[indentStack.length - 1]
    if (item.indentCols > top) {
      indentStack.push(item.indentCols)
    } else if (item.indentCols < top) {
      while (
        indentStack.length > 1 &&
        indentStack[indentStack.length - 1] > item.indentCols
      ) {
        indentStack.pop()
      }
    }

    result.push({
      depth: indentStack.length - 1,
      content: item.content,
    })
  }

  return result
}
