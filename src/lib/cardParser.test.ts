import { describe, expect, it } from 'vitest'
import {
  extractCardDelimiter,
  parseRemToCards,
  rewriteCardDirection,
  swapCardSides,
} from '@/lib/cardParser'
import type { Rem } from '@/types/domain'

function makeRem(content: string, overrides: Partial<Rem> = {}): Rem {
  return {
    id: 'r1',
    parentId: 'doc1',
    orderKey: 'a0',
    type: 'bullet',
    content,
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '0',
    deletedAt: null,
    ...overrides,
  }
}

describe('cardParser', () => {
  it('parses ::, >>, and == as forward basic cards', () => {
    for (const op of ['::', '>>', '==']) {
      const specs = parseRemToCards(makeRem(`Mitochondria ${op} Powerhouse`))
      expect(specs).toEqual([
        {
          cardType: 'basic',
          direction: 'forward',
          clozeIndex: null,
          prompt: 'Mitochondria',
          answer: 'Powerhouse',
        },
      ])
    }
  })

  it('parses << as a reverse card', () => {
    const specs = parseRemToCards(makeRem('ATP << Energy currency'))
    expect(specs).toEqual([
      {
        cardType: 'basic',
        direction: 'reverse',
        clozeIndex: null,
        prompt: 'Energy currency',
        answer: 'ATP',
      },
    ])
  })

  it('parses <> as bidirectional forward and reverse cards', () => {
    const specs = parseRemToCards(makeRem('H2O <> Water'))
    expect(specs).toHaveLength(2)
    expect(specs[0]).toMatchObject({
      direction: 'forward',
      prompt: 'H2O',
      answer: 'Water',
    })
    expect(specs[1]).toMatchObject({
      direction: 'reverse',
      prompt: 'Water',
      answer: 'H2O',
    })
  })

  it('parses ::: multiline cards using non-empty child bullets', () => {
    const parent = makeRem('Three domains of life :::')
    const children = [
      makeRem('Bacteria', { id: 'c1', parentId: 'r1' }),
      makeRem('   ', { id: 'c2', parentId: 'r1' }),
      makeRem('Archaea', { id: 'c3', parentId: 'r1' }),
      makeRem('Eukarya', { id: 'c4', parentId: 'r1' }),
    ]
    const specs = parseRemToCards(parent, children)
    expect(specs).toEqual([
      {
        cardType: 'multiline',
        direction: 'forward',
        clozeIndex: null,
        prompt: 'Three domains of life',
        answer: 'Bacteria\nArchaea\nEukarya',
      },
    ])
  })

  it('parses grouped and separate cloze deletions', () => {
    const specs = parseRemToCards(
      makeRem('{{c1::DNA}} is transcribed into {{c2::RNA}} by {{c1::polymerase}}'),
    )
    expect(specs).toHaveLength(2)
    expect(specs[0]).toEqual({
      cardType: 'cloze',
      direction: 'forward',
      clozeIndex: 1,
      prompt: '[...] is transcribed into RNA by [...]',
      answer: 'DNA, polymerase',
    })
    expect(specs[1]).toEqual({
      cardType: 'cloze',
      direction: 'forward',
      clozeIndex: 2,
      prompt: 'DNA is transcribed into [...] by polymerase',
      answer: 'RNA',
    })
  })

  it('extracts delimiter and rewrites direction cleanly', () => {
    const info = extractCardDelimiter('Mitochondria == Powerhouse')
    expect(info).toMatchObject({
      operator: '==',
      left: 'Mitochondria',
      right: 'Powerhouse',
      direction: 'forward',
    })

    expect(
      rewriteCardDirection('Mitochondria == Powerhouse', 'bidirectional'),
    ).toBe('Mitochondria <> Powerhouse')
    expect(
      rewriteCardDirection('Mitochondria <> Powerhouse', 'reverse'),
    ).toBe('Mitochondria << Powerhouse')
    expect(
      rewriteCardDirection('Mitochondria << Powerhouse', 'forward'),
    ).toBe('Mitochondria :: Powerhouse')
  })

  it('parses RemNote exported Unicode arrows (→, ←, ↔, ↓)', () => {
    expect(parseRemToCards(makeRem('Axon → Carries impulse away'))).toEqual([
      {
        cardType: 'basic',
        direction: 'forward',
        clozeIndex: null,
        prompt: 'Axon',
        answer: 'Carries impulse away',
      },
    ])

    expect(parseRemToCards(makeRem('Dendrite ← Receives signal'))).toEqual([
      {
        cardType: 'basic',
        direction: 'reverse',
        clozeIndex: null,
        prompt: 'Receives signal',
        answer: 'Dendrite',
      },
    ])

    expect(parseRemToCards(makeRem('Synapse ↔ Junction'))).toHaveLength(2)

    const parent = makeRem('Glial cells ↓')
    const children = [
      makeRem('Astrocytes', { id: 'c1', parentId: 'r1' }),
      makeRem('Oligodendrocytes', { id: 'c2', parentId: 'r1' }),
    ]
    expect(parseRemToCards(parent, children)).toEqual([
      {
        cardType: 'multiline',
        direction: 'forward',
        clozeIndex: null,
        prompt: 'Glial cells',
        answer: 'Astrocytes\nOligodendrocytes',
      },
    ])
  })

  it('does not confuse ==highlight== or inline code spans with == card delimiters', () => {
    expect(parseRemToCards(makeRem('This is ==important=='))).toEqual([])
    expect(parseRemToCards(makeRem('Use ==blue:colored== highlights'))).toEqual([])
    expect(parseRemToCards(makeRem('In JS, `a == b` checks equality'))).toEqual([])

    expect(
      parseRemToCards(makeRem('ATP :: ==Energy currency== of the cell')),
    ).toEqual([
      {
        cardType: 'basic',
        direction: 'forward',
        clozeIndex: null,
        prompt: 'ATP',
        answer: '==Energy currency== of the cell',
      },
    ])

    expect(
      parseRemToCards(makeRem('`a == b` :: loose equality check')),
    ).toEqual([
      {
        cardType: 'basic',
        direction: 'forward',
        clozeIndex: null,
        prompt: '`a == b`',
        answer: 'loose equality check',
      },
    ])
  })

  it('handles ===, :::, wikilinks with ::, block prefixes, and swapping card sides', () => {
    expect(parseRemToCards(makeRem('In JS `a === b` checks strict equality'))).toEqual([])
    expect(parseRemToCards(makeRem('See [[Doc :: Sub]] for details'))).toEqual([])
    expect(parseRemToCards(makeRem('## Heading :: Answer'))).toEqual([
      {
        cardType: 'basic',
        direction: 'forward',
        clozeIndex: null,
        prompt: 'Heading',
        answer: 'Answer',
      },
    ])
    expect(swapCardSides('## Front :: Back')).toBe('## Back :: Front')
    expect(swapCardSides('Left << Right')).toBe('Right << Left')
  })

  it('parses flashcards containing LaTeX math and ignores delimiters inside math spans', () => {
    expect(
      parseRemToCards(makeRem('Euler identity :: $e^{i\\pi} + 1 = 0$')),
    ).toEqual([
      {
        cardType: 'basic',
        direction: 'forward',
        clozeIndex: null,
        prompt: 'Euler identity',
        answer: '$e^{i\\pi} + 1 = 0$',
      },
    ])

    expect(
      parseRemToCards(makeRem('$$a^2$$ <> $$b^2$$')),
    ).toHaveLength(2)

    expect(
      parseRemToCards(makeRem('Inequality $a << b$ and $f :: A \\to B$ and $x == y$')),
    ).toEqual([])

    expect(
      parseRemToCards(
        makeRem('Area of circle is {{c1::$\\pi r^{2}$}} where $r$ is radius'),
      ),
    ).toEqual([
      {
        cardType: 'cloze',
        direction: 'forward',
        clozeIndex: 1,
        prompt: 'Area of circle is [...] where $r$ is radius',
        answer: '$\\pi r^{2}$',
      },
    ])

    expect(
      parseRemToCards(
        makeRem('Fraction {{c1::$\\frac{a}{b^{2}}$}}'),
      ),
    ).toEqual([
      {
        cardType: 'cloze',
        direction: 'forward',
        clozeIndex: 1,
        prompt: 'Fraction [...]',
        answer: '$\\frac{a}{b^{2}}$',
      },
    ])
  })

  it('parses cards with embedded local images and ignores delimiters inside image alt text', () => {
    expect(
      parseRemToCards(makeRem('![Heart::diagram](media:heart1)')),
    ).toEqual([])

    expect(
      parseRemToCards(makeRem('What is this? ![Diagram|320](media:d1) :: Atrium')),
    ).toEqual([
      {
        cardType: 'basic',
        direction: 'forward',
        clozeIndex: null,
        prompt: 'What is this? ![Diagram|320](media:d1)',
        answer: 'Atrium',
      },
    ])
  })
})
