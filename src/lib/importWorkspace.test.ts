import { describe, expect, it } from 'vitest'
import {
  parseJsonBackup,
  parseMarkdownToDocument,
} from '@/lib/importWorkspace'

describe('parseJsonBackup', () => {
  it('parses valid openCard JSON backups with optional logs', () => {
    const payload = parseJsonBackup(
      JSON.stringify({
        app: 'openCard',
        version: 1,
        rems: [{ id: 'r1' }],
        cards: [{ id: 'c1' }],
        examPlans: [{ id: 'p1' }],
        reviewLogs: [{ id: 'l1' }],
        pomoLogs: [{ id: 'm1' }],
      }),
    )
    expect(payload.rems).toHaveLength(1)
    expect(payload.cards).toHaveLength(1)
    expect(payload.examPlans).toHaveLength(1)
    expect(payload.reviewLogs).toHaveLength(1)
    expect(payload.pomoLogs).toHaveLength(1)
    expect(payload.mediaAssets).toEqual([])
  })

  it('parses mediaAssets from openCard JSON backups when present', () => {
    const payload = parseJsonBackup(
      JSON.stringify({
        app: 'openCard',
        version: 1,
        rems: [],
        cards: [],
        mediaAssets: [
          {
            id: 'm1',
            mimeType: 'image/webp',
            dataBase64: 'AQID',
            size: 3,
            width: 200,
            height: 150,
            createdAt: 10,
          },
        ],
      }),
    )
    expect(payload.mediaAssets).toHaveLength(1)
    expect(payload.mediaAssets[0].id).toBe('m1')
  })

  it('parses sync snapshot format missing reviewLogs/pomoLogs gracefully', () => {
    const payload = parseJsonBackup(
      JSON.stringify({
        app: 'openCard',
        rems: [],
        cards: [],
      }),
    )
    expect(payload.examPlans).toEqual([])
    expect(payload.reviewLogs).toEqual([])
    expect(payload.pomoLogs).toEqual([])
  })

  it('rejects malformed or non-openCard JSON', () => {
    expect(() => parseJsonBackup('{bad json')).toThrow('Invalid JSON file.')
    expect(() =>
      parseJsonBackup(JSON.stringify({ app: 'other', rems: [], cards: [] })),
    ).toThrow('Not a valid openCard JSON backup')
  })
})

describe('parseMarkdownToDocument', () => {
  it('extracts H1 title, preserves headings/todos/cards/code blocks, and computes nested depths', () => {
    const md = [
      '# Cellular Biology',
      '',
      '## Organelles',
      '- Mitochondria :: Powerhouse of the cell',
      '  - Produces ATP via oxidative phosphorylation',
      '    - Inner membrane folds :: Cristae',
      '- [ ] Review Krebs cycle',
      '* [x] Read chapter 4',
      '> Important exam note',
      '```ts',
      'const atp = 32',
      '```',
    ].join('\n')

    const parsed = parseMarkdownToDocument('cellular-bio.md', md)
    expect(parsed.title).toBe('Cellular Biology')
    expect(parsed.lines).toEqual([
      { depth: 0, content: '## Organelles' },
      { depth: 0, content: 'Mitochondria :: Powerhouse of the cell' },
      { depth: 1, content: 'Produces ATP via oxidative phosphorylation' },
      { depth: 2, content: 'Inner membrane folds :: Cristae' },
      { depth: 0, content: '- [ ] Review Krebs cycle' },
      { depth: 0, content: '- [x] Read chapter 4' },
      { depth: 0, content: '> Important exam note' },
      { depth: 0, content: '```ts\nconst atp = 32\n```' },
    ])
  })

  it('falls back to filename when no H1 heading is present', () => {
    const parsed = parseMarkdownToDocument('neuro_notes.md', '- Axon :: Output fiber')
    expect(parsed.title).toBe('neuro_notes')
    expect(parsed.lines).toEqual([{ depth: 0, content: 'Axon :: Output fiber' }])
  })

  it('preserves inline and multi-line display LaTeX math blocks in Markdown import', () => {
    const md = [
      '# Calculus',
      '- Derivative :: $f\'(x)$',
      '- $$',
      '\\int_0^1 x^2 dx = \\frac{1}{3}',
      '$$',
      '  - $$a^2 + b^2 = c^2$$',
    ].join('\n')

    const parsed = parseMarkdownToDocument('calc.md', md)
    expect(parsed.title).toBe('Calculus')
    expect(parsed.lines).toEqual([
      { depth: 0, content: "Derivative :: $f'(x)$" },
      { depth: 0, content: '$$\n\\int_0^1 x^2 dx = \\frac{1}{3}\n$$' },
      { depth: 1, content: '$$a^2 + b^2 = c^2$$' },
    ])
  })
})
