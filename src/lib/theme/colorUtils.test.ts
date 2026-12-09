import { describe, expect, it } from 'vitest'
import {
  compositeOver,
  contrastRatio,
  cssColorToHex,
  evaluateThemeContrast,
  isValidCssColor,
  parseCssColorToRgba,
  rgbaToHex,
  wcagGrade,
} from '@/lib/theme/colorUtils'
import { BUILTIN_THEMES } from '@/lib/theme/presets'

describe('theme colorUtils & WCAG contrast', () => {
  it('parses hex, rgb/rgba, hsl/hsla, and oklch colors accurately', () => {
    expect(parseCssColorToRgba('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    expect(parseCssColorToRgba('#10b981')).toEqual({ r: 16, g: 185, b: 129, a: 1 })
    expect(parseCssColorToRgba('rgb(16, 185, 129)')).toEqual({
      r: 16,
      g: 185,
      b: 129,
      a: 1,
    })
    expect(parseCssColorToRgba('rgba(255 0 0 / 50%)')).toEqual({
      r: 255,
      g: 0,
      b: 0,
      a: 0.5,
    })
    expect(parseCssColorToRgba('hsl(120, 100%, 50%)')).toEqual({
      r: 0,
      g: 255,
      b: 0,
      a: 1,
    })

    const whiteOklch = parseCssColorToRgba('oklch(1 0 0)')
    expect(whiteOklch).toEqual({ r: 255, g: 255, b: 255, a: 1 })

    const blackOklch = parseCssColorToRgba('oklch(0 0 0)')
    expect(blackOklch).toEqual({ r: 0, g: 0, b: 0, a: 1 })

    expect(isValidCssColor('oklch(0.596 0.145 163.225)')).toBe(true)
    expect(isValidCssColor('not-a-color')).toBe(false)
    expect(rgbaToHex({ r: 16, g: 185, b: 129 })).toBe('#10b981')
    expect(cssColorToHex('oklch(1 0 0)')).toBe('#ffffff')
  })

  it('computes alpha compositing and WCAG 2.1 contrast ratios', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1)
    expect(wcagGrade(21)).toBe('AAA')
    expect(wcagGrade(4.6)).toBe('AA')
    expect(wcagGrade(3.2)).toBe('AA Large')
    expect(wcagGrade(2.1)).toBe('Fail')

    const composited = compositeOver(
      { r: 0, g: 0, b: 0, a: 0.5 },
      { r: 255, g: 255, b: 255, a: 1 },
    )
    expect(Math.round(composited.r)).toBe(128)
    expect(composited.a).toBe(1)

    const semiContrast = contrastRatio(
      '#000000',
      'rgba(255, 255, 255, 0.5)',
      '#000000',
    )
    expect(semiContrast).toBeGreaterThan(4.5)
  })

  it('verifies all 12 built-in curated presets pass all WCAG AA contrast checks', () => {
    expect(BUILTIN_THEMES).toHaveLength(12)
    for (const preset of BUILTIN_THEMES) {
      const checks = evaluateThemeContrast(preset)
      const failures = checks.filter((c) => !c.passesAA)
      expect(
        failures,
        `Preset ${preset.id} had contrast failures: ${failures.map((f) => `${f.id}=${f.ratio?.toFixed(2)}`).join(', ')}`,
      ).toHaveLength(0)

      if (preset.id.startsWith('high-contrast-')) {
        const body = checks.find((c) => c.id === 'body')!
        const card = checks.find((c) => c.id === 'card')!
        const primary = checks.find((c) => c.id === 'primary')!
        expect(body.grade).toBe('AAA')
        expect(card.grade).toBe('AAA')
        expect(primary.grade).toBe('AAA')
      }
    }
  })
})
