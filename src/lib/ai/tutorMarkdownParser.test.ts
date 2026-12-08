import { describe, expect, it } from 'vitest'
import {
  normalizeInlineLatex,
  parseTutorMarkdown,
} from '@/lib/ai/tutorMarkdownParser'

describe('tutorMarkdownParser', () => {
  it('normalizes inline LaTeX \\(...\\) and \\[...\\] outside backtick code spans', () => {
    const input =
      'Use \\(E = mc^2\\) and keep `\\(literal_code\\)` plus `` \\(a+b\\) `` intact.'
    expect(normalizeInlineLatex(input)).toBe(
      'Use $E = mc^2$ and keep `\\(literal_code\\)` plus `` \\(a+b\\) `` intact.',
    )

    expect(normalizeInlineLatex('Inline \\[x^2 + y^2 = r^2\\] formula')).toBe(
      'Inline $$x^2 + y^2 = r^2$$ formula',
    )
  })

  it('parses headings h1-h6, horizontal rules, and paragraphs', () => {
    const md = [
      '# Title',
      '#### Subheading Four',
      '---',
      'Line one',
      'Line two',
    ].join('\n')

    expect(parseTutorMarkdown(md)).toEqual([
      { kind: 'heading', level: 1, text: 'Title' },
      { kind: 'heading', level: 4, text: 'Subheading Four' },
      { kind: 'hr' },
      { kind: 'paragraph', text: 'Line one\nLine two' },
    ])
  })

  it('parses GFM pipe tables with alignments and escaped pipes', () => {
    const md = [
      '| Ion | Charge | Direction |',
      '| :--- | :---: | ---: |',
      '| Na+ | +1 | Influx \\| Fast |',
      '| K+ | +1 | Efflux |',
    ].join('\n')

    expect(parseTutorMarkdown(md)).toEqual([
      {
        kind: 'table',
        headers: ['Ion', 'Charge', 'Direction'],
        alignments: ['left', 'center', 'right'],
        rows: [
          ['Na+', '+1', 'Influx | Fast'],
          ['K+', '+1', 'Efflux'],
        ],
      },
    ])
  })

  it('parses nested unordered/ordered lists and task checkboxes', () => {
    const md = [
      '- [x] Glycolysis',
      '  1. Glucose -> G6P',
      '  2. F6P -> F1,6BP',
      '- [ ] Krebs cycle',
      '  - Acetyl-CoA enters',
    ].join('\n')

    expect(parseTutorMarkdown(md)).toEqual([
      {
        kind: 'ul',
        items: [
          {
            text: 'Glycolysis',
            checked: true,
            children: [
              { text: 'Glucose -> G6P', children: [] },
              { text: 'F6P -> F1,6BP', children: [] },
            ],
          },
          {
            text: 'Krebs cycle',
            checked: false,
            children: [{ text: 'Acetyl-CoA enters', children: [] }],
          },
        ],
      },
    ])
  })

  it('parses multiline $$...$$ and \\[...\\] display math blocks', () => {
    const md = [
      '$$',
      '\\Delta G = \\Delta H - T\\Delta S',
      '$$',
      '',
      '\\[',
      'K_d = \\frac{[L][R]}{[LR]}',
      '\\]',
    ].join('\n')

    expect(parseTutorMarkdown(md)).toEqual([
      { kind: 'math', latex: '\\Delta G = \\Delta H - T\\Delta S' },
      { kind: 'math', latex: 'K_d = \\frac{[L][R]}{[LR]}' },
    ])
  })

  it('parses fenced code blocks (backticks, tildes, unclosed streaming) and callout blockquotes', () => {
    const md = [
      '> [!TIP] Memory hook',
      '> - Think of ATP as cellular currency',
      '',
      '~~~python',
      'def atp():',
      '    return 32',
      '~~~',
      '',
      '```opencard-card',
      'ATP synthase :: Produces ATP',
    ].join('\n')

    expect(parseTutorMarkdown(md)).toEqual([
      {
        kind: 'quote',
        callout: 'tip',
        blocks: [
          { kind: 'paragraph', text: 'Memory hook' },
          {
            kind: 'ul',
            items: [{ text: 'Think of ATP as cellular currency', children: [] }],
          },
        ],
      },
      {
        kind: 'code',
        lang: 'python',
        code: 'def atp():\n    return 32',
        isCardSyntax: false,
      },
      {
        kind: 'code',
        lang: 'opencard-card',
        code: 'ATP synthase :: Produces ATP',
        isCardSyntax: true,
      },
    ])
  })
})
