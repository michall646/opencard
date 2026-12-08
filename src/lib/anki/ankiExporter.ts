import { findNextMathMatch } from '@/lib/math'
import type { AnkiExportFormat, AnkiExportResult } from '@/lib/anki/types'
import { collectSubtreeIds } from '@/lib/tree'
import type { Card, Rem } from '@/types/domain'

export function convertOpenCardMathToAnki(text: string): string {
  if (!text) return ''
  let out = ''
  let pos = 0

  while (pos < text.length) {
    const match = findNextMathMatch(text, pos)
    if (!match) {
      out += text.slice(pos)
      break
    }
    out += text.slice(pos, match.start)
    out += match.display ? `\\[${match.latex}\\]` : `\\(${match.latex}\\)`
    pos = match.end
  }

  return out
}

export function escapeDelimitedField(value: string, delimiter: string): string {
  const needsQuote =
    value.includes(delimiter) ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r')
  if (!needsQuote) return value
  return `"${value.replace(/"/g, '""')}"`
}

function buildDeckPath(rem: Rem, remById: Map<string, Rem>): string {
  const segments: string[] = []
  let currentId = rem.parentId
  const visited = new Set<string>()

  while (currentId && !visited.has(currentId)) {
    visited.add(currentId)
    const ancestor = remById.get(currentId)
    if (!ancestor) break
    if (ancestor.type === 'folder' || ancestor.type === 'document') {
      const name = ancestor.content.trim()
      if (name) segments.unshift(name)
    }
    currentId = ancestor.parentId
  }

  return segments.length > 0 ? segments.join('::') : 'openCard'
}

export function exportCardsToAnkiDelimited(params: {
  allRems: Rem[]
  allCards: Card[]
  scopeRemIds?: string[]
  format?: AnkiExportFormat
  includeHeaders?: boolean
}): AnkiExportResult {
  const format = params.format ?? 'tsv'
  const delimiter = format === 'csv' ? ',' : '\t'
  const includeHeaders = params.includeHeaders ?? true

  const remById = new Map(params.allRems.map((r) => [r.id, r]))

  let allowedRemIds: Set<string> | null = null
  if (params.scopeRemIds && params.scopeRemIds.length > 0) {
    allowedRemIds = new Set<string>()
    for (const id of params.scopeRemIds) {
      for (const subId of collectSubtreeIds(params.allRems, id)) {
        allowedRemIds.add(subId)
      }
    }
  }

  const activeCards = params.allCards.filter((c) => {
    if (c.deletedAt !== null) return false
    if (allowedRemIds && !allowedRemIds.has(c.remId)) return false
    const rem = remById.get(c.remId)
    return Boolean(rem && rem.deletedAt === null)
  })

  const cardsByRem = new Map<string, Card[]>()
  for (const card of activeCards) {
    const list = cardsByRem.get(card.remId) ?? []
    list.push(card)
    cardsByRem.set(card.remId, list)
  }

  const rows: string[] = []
  if (includeHeaders) {
    rows.push(format === 'csv' ? '#separator:comma' : '#separator:tab')
    rows.push('#html:true')
    rows.push('#notetype column:1')
    rows.push('#deck column:2')
    rows.push('#tags column:5')
  }

  let cardCount = 0
  let skippedCount = 0

  const pushRow = (
    noteType: string,
    deck: string,
    front: string,
    back: string,
    tags: string[],
  ) => {
    const serializedTags = tags
      .map((t) => t.trim())
      .filter(Boolean)
      .join(' ')
    const cols = [noteType, deck, front, back, serializedTags].map((col) =>
      escapeDelimitedField(col, delimiter),
    )
    rows.push(cols.join(delimiter))
  }

  for (const [remId, cards] of cardsByRem.entries()) {
    const rem = remById.get(remId)
    if (!rem) continue

    const exportable = cards.filter((c) => c.cardType !== 'image_occlusion')
    skippedCount += cards.length - exportable.length
    if (exportable.length === 0) continue

    const deck = buildDeckPath(rem, remById)
    const tags = rem.tags ?? []

    const clozeCards = exportable.filter((c) => c.cardType === 'cloze')
    if (clozeCards.length > 0) {
      const front = convertOpenCardMathToAnki(rem.content.trim())
      pushRow('Cloze', deck, front, '', tags)
      cardCount += clozeCards.length
    }

    const basicCards = exportable.filter((c) => c.cardType === 'basic')
    if (basicCards.length > 0) {
      const forward = basicCards.find((c) => c.direction === 'forward')
      const reverse = basicCards.find((c) => c.direction === 'reverse')
      if (forward && reverse) {
        pushRow(
          'Basic (and reversed card)',
          deck,
          convertOpenCardMathToAnki(forward.prompt),
          convertOpenCardMathToAnki(forward.answer),
          tags,
        )
        cardCount += 2
      } else {
        for (const card of basicCards) {
          pushRow(
            'Basic',
            deck,
            convertOpenCardMathToAnki(card.prompt),
            convertOpenCardMathToAnki(card.answer),
            tags,
          )
          cardCount += 1
        }
      }
    }

    const structuredCards = exportable.filter(
      (c) =>
        c.cardType === 'multiline' ||
        c.cardType === 'list' ||
        c.cardType === 'ordered_list',
    )
    if (structuredCards.length > 0) {
      const forward = structuredCards.find((c) => c.direction === 'forward')
      const reverse = structuredCards.find((c) => c.direction === 'reverse')
      const sample = forward ?? structuredCards[0]
      const noteType =
        forward && reverse ? 'Basic (and reversed card)' : 'Basic'
      const rawPrompt = forward ? forward.prompt : sample.answer
      const rawAnswerLines = (forward ? forward.answer : sample.prompt)
        .split('\n')
        .filter((l) => l.trim().length > 0)
      const backHtml =
        sample.cardType === 'ordered_list'
          ? rawAnswerLines
              .map((line, i) => `${i + 1}. ${convertOpenCardMathToAnki(line.trim())}`)
              .join('<br>')
          : rawAnswerLines
              .map((line) => convertOpenCardMathToAnki(line.trim()))
              .join('<br>')

      pushRow(
        noteType,
        deck,
        convertOpenCardMathToAnki(rawPrompt),
        backHtml,
        tags,
      )
      cardCount += forward && reverse ? 2 : structuredCards.length
    }

    const tableCards = exportable.filter((c) => c.cardType === 'table')
    if (tableCards.length > 0) {
      const groupedByStableBase = new Map<string, Card[]>()
      for (const tc of tableCards) {
        const key = tc.tableMeta
          ? `${tc.tableMeta.rowId}:${tc.tableMeta.columnId}`
          : tc.id
        const list = groupedByStableBase.get(key) ?? []
        list.push(tc)
        groupedByStableBase.set(key, list)
      }
      for (const group of groupedByStableBase.values()) {
        const fwd = group.find((c) => c.direction === 'forward')
        const rev = group.find((c) => c.direction === 'reverse')
        if (fwd && rev) {
          pushRow(
            'Basic (and reversed card)',
            deck,
            convertOpenCardMathToAnki(fwd.prompt),
            convertOpenCardMathToAnki(fwd.answer),
            tags,
          )
          cardCount += 2
        } else {
          for (const card of group) {
            pushRow(
              'Basic',
              deck,
              convertOpenCardMathToAnki(card.prompt),
              convertOpenCardMathToAnki(card.answer),
              tags,
            )
            cardCount += 1
          }
        }
      }
    }
  }

  return {
    content: rows.join('\n'),
    cardCount,
    skippedCount,
  }
}
