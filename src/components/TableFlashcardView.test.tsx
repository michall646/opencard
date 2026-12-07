// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { TableFlashcardView } from '@/components/TableFlashcardView'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import type { Card } from '@/types/domain'

function makeTableCard(
  pattern: 'key_to_cell' | 'cell_cloze',
  overrides: Partial<Card> = {},
): Card {
  return {
    id: 'card-table-1',
    remId: 'rem-table-1',
    cardType: 'table',
    direction: 'forward',
    clozeIndex: null,
    stableKey: 'table:r1:c2:forward',
    prompt:
      pattern === 'cell_cloze'
        ? 'NSAIDs · Aspirin × Half-life: [...]'
        : 'Aspirin × Half-life',
    answer: '0.25 h',
    tableMeta: {
      tableTitle: 'NSAIDs',
      rowId: 'r1',
      columnId: 'c2',
      keyColumnId: 'c1',
      rowHeader: 'Aspirin',
      columnHeader: 'Half-life',
      keyColumnHeader: 'Drug',
      pattern,
      rowPreview: [
        {
          columnId: 'c1',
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
  it('renders cell_cloze with a masked target cell before reveal and full answer after reveal', () => {
    const clozeCard = makeTableCard('cell_cloze')
    const hiddenHtml = renderToStaticMarkup(
      <TableFlashcardView card={clozeCard} revealed={false} />,
    )
    expect(hiddenHtml).toContain('NSAIDs')
    expect(hiddenHtml).toContain('[ ... ]')
    expect(hiddenHtml).not.toContain('0.25 h')

    const revealedHtml = renderToStaticMarkup(
      <TableFlashcardView card={clozeCard} revealed={true} />,
    )
    expect(revealedHtml).toContain('0.25 h')
    expect(revealedHtml).not.toContain('[ ... ]')
  })

  it('renders key_to_cell prompt, answer, and row context', () => {
    const card = makeTableCard('key_to_cell')
    const hiddenHtml = renderToStaticMarkup(
      <TableFlashcardView card={card} revealed={false} />,
    )
    expect(hiddenHtml).toContain('Aspirin')
    expect(hiddenHtml).toContain('Half-life')
    expect(hiddenHtml).not.toContain('Row Context')

    const revealedHtml = renderToStaticMarkup(
      <TableFlashcardView card={card} revealed={true} />,
    )
    expect(revealedHtml).toContain('Aspirin')
    expect(revealedHtml).toContain('Half-life')
    expect(revealedHtml).toContain('0.25 h')
    expect(revealedHtml).toContain('Row Context')
    expect(revealedHtml).toContain('Oral')
  })
})
