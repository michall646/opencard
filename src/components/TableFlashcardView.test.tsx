// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { TableFlashcardView } from '@/components/TableFlashcardView'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import type { Card } from '@/types/domain'

function makeTableCard(
  direction: 'forward' | 'reverse' = 'forward',
  overrides: Partial<Card> = {},
): Card {
  return {
    id: 'card-table-1',
    remId: 'rem-table-1',
    cardType: 'table',
    direction,
    clozeIndex: null,
    stableKey: `table:r1:c2:${direction}`,
    prompt: direction === 'reverse' ? 'Half-life: 0.25 h' : 'Aspirin × Half-life',
    answer: direction === 'reverse' ? 'Aspirin' : '0.25 h',
    tableMeta: {
      tableTitle: 'NSAIDs',
      rowId: 'r1',
      columnId: 'c2',
      keyColumnId: '__row_label__',
      rowHeader: 'Aspirin',
      columnHeader: 'Half-life',
      keyColumnHeader: 'Drug',
      pattern: 'key_to_cell',
      rowPreview: [
        {
          columnId: '__row_label__',
          columnHeader: 'Drug',
          value: 'Aspirin',
          isTarget: false,
          isKey: true,
        },
        {
          columnId: 'c2',
          columnHeader: 'Half-life',
          value: '0.25 h',
          isTarget: true,
          isKey: false,
        },
        {
          columnId: 'c3',
          columnHeader: 'Route',
          value: 'Oral',
          isTarget: false,
          isKey: false,
        },
      ],
      columnDistractors: ['2 h', '5 h'],
    },
    ...createInitialCardSchedule(1_700_000_000_000),
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
    ...overrides,
  }
}

describe('TableFlashcardView', () => {
  it('renders only Row label + Column label on the front and the square answer on the back (no full table or row context)', () => {
    const card = makeTableCard('forward')
    const hiddenHtml = renderToStaticMarkup(
      <TableFlashcardView card={card} revealed={false} />,
    )
    expect(hiddenHtml).toContain('NSAIDs')
    expect(hiddenHtml).toContain('Aspirin')
    expect(hiddenHtml).toContain('Half-life')
    expect(hiddenHtml).not.toContain('<table')
    expect(hiddenHtml).not.toContain('Row Context')
    expect(hiddenHtml).not.toContain('0.25 h')

    const revealedHtml = renderToStaticMarkup(
      <TableFlashcardView card={card} revealed={true} />,
    )
    expect(revealedHtml).toContain('0.25 h')
    expect(revealedHtml).not.toContain('<table')
    expect(revealedHtml).not.toContain('Row Context')
  })

  it('renders reverse table flashcards with column label + cell value on front and row label on back', () => {
    const revCard = makeTableCard('reverse')
    const hiddenHtml = renderToStaticMarkup(
      <TableFlashcardView card={revCard} revealed={false} />,
    )
    expect(hiddenHtml).toContain('Half-life')
    expect(hiddenHtml).toContain('0.25 h')
    expect(hiddenHtml).not.toContain('Aspirin')

    const revealedHtml = renderToStaticMarkup(
      <TableFlashcardView card={revCard} revealed={true} />,
    )
    expect(revealedHtml).toContain('Aspirin')
  })
})
