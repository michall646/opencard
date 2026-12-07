import { describe, expect, it } from 'vitest'
import {
  findNextClozeMatch,
  findNextMathMatch,
  maskMathSpans,
  renderKatex,
} from '@/lib/math'

describe('math helpers', () => {
  it('renders valid inline and display LaTeX via KaTeX', () => {
    const inlineRes = renderKatex('E = mc^2', false)
    expect(inlineRes.ok).toBe(true)
    if (inlineRes.ok) {
      expect(inlineRes.html).toContain('class="katex"')
      expect(inlineRes.html).not.toContain('katex-display')
    }

    const displayRes = renderKatex('\\frac{a}{b}', true)
    expect(displayRes.ok).toBe(true)
    if (displayRes.ok) {
      expect(displayRes.html).toContain('katex-display')
    }
  })

  it('fails gracefully on invalid or empty LaTeX without throwing', () => {
    const bad = renderKatex('\\frac{1}{', false)
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.error.length).toBeGreaterThan(0)
    }

    const empty = renderKatex('   ', false)
    expect(empty.ok).toBe(false)
  })

  it('disables untrusted commands via trust: false', () => {
    const res = renderKatex('\\htmlClass{xss}{x}', false)
    // With strict: 'ignore' and trust: false, htmlClass is rejected/ignored cleanly without emitting htmlClass attribute
    if (res.ok) {
      expect(res.html).not.toContain('class="xss"')
    }
  })

  it('matches inline and display math while ignoring currency values and escaped dollars', () => {
    expect(findNextMathMatch('Energy $E=mc^2$ here')).toEqual({
      start: 7,
      end: 15,
      latex: 'E=mc^2',
      display: false,
    })

    expect(findNextMathMatch('Display $$\\int_0^1 x dx$$ end')).toEqual({
      start: 8,
      end: 25,
      latex: '\\int_0^1 x dx',
      display: true,
    })

    expect(findNextMathMatch('Price is $5')).toBeNull()
    expect(findNextMathMatch('Costs $5 and $10')).toBeNull()
    expect(findNextMathMatch('Range $10-$20')).toBeNull()
    expect(findNextMathMatch('Cost ($5) vs ($10)')).toBeNull()
    expect(findNextMathMatch('Escaped \\$5 and \\$10')).toBeNull()

    expect(findNextMathMatch('Pay $5 for $x^2$')).toEqual({
      start: 11,
      end: 16,
      latex: 'x^2',
      display: false,
    })
  })

  it('masks math spans preserving string indices', () => {
    const src = 'Set $a :: b$ then :: end'
    const masked = maskMathSpans(src)
    expect(masked.length).toBe(src.length)
    expect(masked.indexOf('::')).toBe(src.lastIndexOf('::'))
  })

  it('parses brace-balanced cloze deletions containing nested LaTeX braces', () => {
    const text = 'Formula {{c1::$\\frac{a}{b^{2}}$}} is useful'
    const match = findNextClozeMatch(text, 0)
    expect(match).toEqual({
      start: 8,
      end: 33,
      raw: '{{c1::$\\frac{a}{b^{2}}$}}',
      index: 1,
      inner: '$\\frac{a}{b^{2}}$',
      innerStart: 14,
    })
  })
})
