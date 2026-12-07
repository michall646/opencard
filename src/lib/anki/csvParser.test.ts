import { describe, expect, it } from 'vitest'
import { parseAnkiDelimitedText, parseDelimitedRows } from '@/lib/anki/csvParser'

describe('anki csvParser', () => {
  it('parses RFC-4180 CSV rows with quotes, escaped quotes, and embedded newlines', () => {
    const rows = parseDelimitedRows(
      '"First ""quoted""",Second\n"Line 1\nLine 2",Third',
      ',',
    )
    expect(rows).toEqual([
      ['First "quoted"', 'Second'],
      ['Line 1\nLine 2', 'Third'],
    ])
  })

  it('parses Anki 2.1.54+ directive TSV with deck hierarchy, note types, HTML, and tags', () => {
    const tsv = [
      '#separator:tab',
      '#html:true',
      '#notetype column:1',
      '#deck column:2',
      '#tags column:5',
      'Basic\tBiology::Cells\t<b>Nucleus</b>\tStores \\(DNA\\)\tbio::unit1 exam',
      'Basic (and reversed card)\tBiology::Cells\tATP\tAdenosine triphosphate\t',
      'Cloze\tChemistry\tWater is {{c1::H2O::formula}}.<br>Boils at 100C.\tLiquid\tchem',
      'Basic\tChemistry\tEmptyBackOnly\t\tbad',
    ].join('\n')

    const parsed = parseAnkiDelimitedText('export.txt', tsv)
    expect(parsed.sourceKind).toBe('tsv')
    expect(parsed.decks).toEqual(['Biology::Cells', 'Chemistry'])
    expect(parsed.skipped).toHaveLength(1)
    expect(parsed.skipped[0].reason).toBe('Basic row missing back field')

    expect(parsed.notes).toHaveLength(3)
    expect(parsed.notes[0]).toMatchObject({
      deckPath: ['Biology', 'Cells'],
      kind: 'basic',
      front: '**Nucleus**',
      back: 'Stores $DNA$',
      tags: ['bio-unit1', 'exam'],
    })
    expect(parsed.notes[1]).toMatchObject({
      deckPath: ['Biology', 'Cells'],
      kind: 'reversed',
      front: 'ATP',
      back: 'Adenosine triphosphate',
    })
    expect(parsed.notes[2]).toMatchObject({
      deckPath: ['Chemistry'],
      kind: 'cloze',
      front: 'Water is {{c1::H2O}}.\nBoils at 100C.',
      back: '',
      extra: 'Liquid',
      tags: ['chem'],
    })
  })

  it('auto-detects header columns in plain CSV files without directives', () => {
    const csv = [
      'Front,Back,Deck,Tags',
      '"What is FSRS?","Free Spaced Repetition Scheduler",Study::SRS,memory',
    ].join('\n')

    const parsed = parseAnkiDelimitedText('cards.csv', csv)
    expect(parsed.sourceKind).toBe('csv')
    expect(parsed.notes).toHaveLength(1)
    expect(parsed.notes[0]).toMatchObject({
      deckPath: ['Study', 'SRS'],
      kind: 'basic',
      front: 'What is FSRS?',
      back: 'Free Spaced Repetition Scheduler',
      tags: ['memory'],
    })
  })
})
