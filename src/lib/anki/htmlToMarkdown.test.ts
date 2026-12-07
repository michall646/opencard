import { describe, expect, it } from 'vitest'
import {
  convertAnkiClozeHints,
  convertAnkiHtmlToMarkdown,
  decodeHtmlEntities,
  extractAnkiMediaFilenames,
  parseAnkiTags,
  resolveAnkiMediaPlaceholders,
  sanitizeAnkiCardSide,
} from '@/lib/anki/htmlToMarkdown'

describe('anki htmlToMarkdown', () => {
  it('converts common HTML formatting, strips styles/scripts, and decodes entities', () => {
    const html = [
      '<style>.card { font-size: 20px; }</style>',
      '<script>alert(1)</script>',
      '<div><b>Mitochondria</b> &amp; <i>ATP</i><br><code>oxidative</code> &lt; 100 &nbsp;<s>old</s></div>',
      '[sound:pronunciation.mp3]',
    ].join('')

    expect(convertAnkiHtmlToMarkdown(html)).toBe(
      '**Mitochondria** & *ATP*\n`oxidative` < 100 ~~old~~',
    )
    expect(convertAnkiHtmlToMarkdown(html, { singleLine: true })).toBe(
      '**Mitochondria** & *ATP*; `oxidative` < 100 ~~old~~',
    )
    expect(decodeHtmlEntities('A &rarr; B &#65; &#x42;')).toBe('A → B A B')
  })

  it('converts Anki MathJax and LaTeX tags into OpenCard math syntax without mangling inner expressions', () => {
    const html =
      'Energy is <b>given</b> by \\(E = mc^2\\) and \\[\\int_0^1 x^2\\,dx &lt; 1\\] plus [$]a * b[/$]'
    expect(convertAnkiHtmlToMarkdown(html, { singleLine: true })).toBe(
      'Energy is **given** by $E = mc^2$ and $$\\int_0^1 x^2\\,dx < 1$$ plus $a * b$',
    )
  })

  it('strips cloze hints while preserving nested LaTeX braces inside answers', () => {
    expect(
      convertAnkiClozeHints(
        'Value is {{c1::$\\frac{1}{2}$::half}} and {{c2::ATP::energy currency}}.',
      ),
    ).toBe('Value is {{c1::$\\frac{1}{2}$}} and {{c2::ATP}}.')
  })

  it('extracts local image filenames and resolves media placeholders', () => {
    const html =
      '<img src="cell%20diagram.png" alt="Cell"> <img src="https://example.com/ok.png">'
    expect(extractAnkiMediaFilenames(html)).toEqual(['cell diagram.png'])

    const md = convertAnkiHtmlToMarkdown(html)
    expect(md).toBe(
      '![Cell](anki-media://cell%20diagram.png) ![](https://example.com/ok.png)',
    )

    const resolved = resolveAnkiMediaPlaceholders(
      md,
      new Map([['cell diagram.png', 'media:sha-abc123']]),
    )
    expect(resolved).toBe(
      '![Cell](media:sha-abc123) ![](https://example.com/ok.png)',
    )
  })

  it('sanitizes card delimiters outside math and inline code spans', () => {
    expect(sanitizeAnkiCardSide('Namespace std::vector :: `$x::y$`')).toBe(
      'Namespace std∶vector ∶ `$x::y$`',
    )
    expect(sanitizeAnkiCardSide('Compare a <> b and $x \\to y$')).toBe(
      'Compare a ‹› b and $x \\to y$',
    )
  })

  it('normalizes hierarchical Anki tags cleanly', () => {
    expect(parseAnkiTags('biology::cell_1 #exam-prep biology::cell_1')).toEqual([
      'biology-cell_1',
      'exam-prep',
    ])
  })
})
