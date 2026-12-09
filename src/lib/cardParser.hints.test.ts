import { describe, expect, it } from 'vitest'
import {
  buildClozeSegments,
  buildClozeSegmentsFromPromptAnswer,
  parseClozeCards,
  splitClozeAnswerAndHint,
} from '@/lib/cardParser'

describe('cardParser cloze hints & segments (#42)', () => {
  it('splits {{c1::answer::hint}} cleanly while masking LaTeX math, inline code, and wikilinks', () => {
    expect(splitClozeAnswerAndHint('ATP::energy carrier')).toEqual({
      answer: 'ATP',
      hint: 'energy carrier',
    })

    // LaTeX function notation using :: inside $...$ must NOT be treated as a hint
    expect(splitClozeAnswerAndHint('$f :: A \\to B$')).toEqual({
      answer: '$f :: A \\to B$',
      hint: null,
    })

    // LaTeX math containing :: plus an explicit hint after the closing delimiter
    expect(
      splitClozeAnswerAndHint('$f :: A \\to B$::function signature'),
    ).toEqual({
      answer: '$f :: A \\to B$',
      hint: 'function signature',
    })

    // Inline code and wikilinks containing ::
    expect(splitClozeAnswerAndHint('`std::vector`::C++ container')).toEqual({
      answer: '`std::vector`',
      hint: 'C++ container',
    })
    expect(splitClozeAnswerAndHint('[[Bio::Cell]]')).toEqual({
      answer: '[[Bio::Cell]]',
      hint: null,
    })
  })

  it('builds cloze cards and renders [hint] prompt placeholders without losing answer', () => {
    const cards = parseClozeCards(
      'Primary enzyme: {{c1::Hexokinase::first glycolysis step}} and {{c2::PFK-1}}',
    )
    expect(cards).toHaveLength(2)
    expect(cards[0].clozeIndex).toBe(1)
    expect(cards[0].prompt).toBe(
      'Primary enzyme: [first glycolysis step] and PFK-1',
    )
    expect(cards[0].answer).toBe('Hexokinase')

    expect(cards[1].clozeIndex).toBe(2)
    expect(cards[1].prompt).toBe(
      'Primary enzyme: Hexokinase and [...]',
    )
    expect(cards[1].answer).toBe('PFK-1')
  })

  it('builds structured inline segments from raw cloze text and prompt/answer fallback', () => {
    const segs = buildClozeSegments(
      'In {{c1::mitochondria::organelle}}, {{c1::ATP::molecule}} fuels {{c2::active transport}}.',
      1,
    )
    const slots = segs.filter((s) => s.kind === 'slot')
    expect(slots).toHaveLength(2)
    expect(slots[0]).toMatchObject({
      kind: 'slot',
      clozeIndex: 1,
      answer: 'mitochondria',
      hint: 'organelle',
    })
    expect(slots[1]).toMatchObject({
      kind: 'slot',
      clozeIndex: 1,
      answer: 'ATP',
      hint: 'molecule',
    })
    expect(
      segs
        .filter((s) => s.kind === 'text')
        .map((s) => s.text)
        .join(''),
    ).toContain('active transport')

    const fallbackSegs = buildClozeSegmentsFromPromptAnswer(
      'The [...] pumps protons.',
      'proton pump',
      1,
    )
    expect(fallbackSegs.some((s) => s.kind === 'slot' && s.answer === 'proton pump')).toBe(
      true,
    )
  })
})
