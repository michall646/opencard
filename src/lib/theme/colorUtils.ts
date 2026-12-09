import type { ThemeDefinition } from '@/lib/theme/types'
import { HIGHLIGHT_COLORS } from '@/lib/highlights'

export interface RgbaColor {
  r: number
  g: number
  b: number
  a: number
}

export type WcagGrade = 'AAA' | 'AA' | 'AA Large' | 'Fail'

export interface ThemeContrastCheck {
  id: string
  label: string
  fgToken: string
  bgToken: string
  ratio: number | null
  grade: WcagGrade
  passesAA: boolean
  targetRatio: number
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)))
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n))
}

function parseAlpha(raw: string | undefined): number | null {
  if (!raw) return 1
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'none') return 0
  if (trimmed.endsWith('%')) {
    const pct = Number(trimmed.slice(0, -1))
    return Number.isFinite(pct) ? clamp01(pct / 100) : null
  }
  const num = Number(trimmed)
  return Number.isFinite(num) ? clamp01(num) : null
}

function parseHexColor(trimmed: string): RgbaColor | null {
  if (!trimmed.startsWith('#')) return null
  const hex = trimmed.slice(1)
  if (!/^[0-9a-f]+$/i.test(hex)) return null
  if (hex.length === 3 || hex.length === 4) {
    const r = Number.parseInt(hex[0] + hex[0], 16)
    const g = Number.parseInt(hex[1] + hex[1], 16)
    const b = Number.parseInt(hex[2] + hex[2], 16)
    const a = hex.length === 4 ? Number.parseInt(hex[3] + hex[3], 16) / 255 : 1
    return { r, g, b, a }
  }
  if (hex.length === 6 || hex.length === 8) {
    const r = Number.parseInt(hex.slice(0, 2), 16)
    const g = Number.parseInt(hex.slice(2, 4), 16)
    const b = Number.parseInt(hex.slice(4, 6), 16)
    const a =
      hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1
    return { r, g, b, a }
  }
  return null
}

function parseRgbChannel(raw: string): number | null {
  const s = raw.trim()
  if (s.endsWith('%')) {
    const pct = Number(s.slice(0, -1))
    return Number.isFinite(pct) ? clampByte((pct / 100) * 255) : null
  }
  const n = Number(s)
  return Number.isFinite(n) ? clampByte(n) : null
}

function parseRgbFunction(trimmed: string): RgbaColor | null {
  const match = trimmed.match(/^rgba?\((.+)\)$/i)
  if (!match) return null
  const inner = match[1].trim()
  if (inner.includes(',')) {
    const parts = inner.split(',').map((p) => p.trim())
    if (parts.length !== 3 && parts.length !== 4) return null
    const r = parseRgbChannel(parts[0])
    const g = parseRgbChannel(parts[1])
    const b = parseRgbChannel(parts[2])
    const a = parts[3] !== undefined ? parseAlpha(parts[3]) : 1
    if (r === null || g === null || b === null || a === null) return null
    return { r, g, b, a }
  }
  const [rgbPart, alphaPart] = inner.split('/').map((p) => p.trim())
  const channels = rgbPart.split(/\s+/).filter(Boolean)
  if (channels.length !== 3) return null
  const r = parseRgbChannel(channels[0])
  const g = parseRgbChannel(channels[1])
  const b = parseRgbChannel(channels[2])
  const a = alphaPart !== undefined ? parseAlpha(alphaPart) : 1
  if (r === null || g === null || b === null || a === null) return null
  return { r, g, b, a }
}

function hueToRgb(p: number, q: number, t: number): number {
  let nt = t
  if (nt < 0) nt += 1
  if (nt > 1) nt -= 1
  if (nt < 1 / 6) return p + (q - p) * 6 * nt
  if (nt < 1 / 2) return q
  if (nt < 2 / 3) return p + (q - p) * (2 / 3 - nt) * 6
  return p
}

function parseHueDeg(raw: string): number | null {
  const s = raw.trim().toLowerCase()
  if (s === 'none') return 0
  if (s.endsWith('deg')) {
    const n = Number(s.slice(0, -3))
    return Number.isFinite(n) ? n : null
  }
  if (s.endsWith('rad')) {
    const n = Number(s.slice(0, -3))
    return Number.isFinite(n) ? (n * 180) / Math.PI : null
  }
  if (s.endsWith('turn')) {
    const n = Number(s.slice(0, -4))
    return Number.isFinite(n) ? n * 360 : null
  }
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function parseHslFunction(trimmed: string): RgbaColor | null {
  const match = trimmed.match(/^hsla?\((.+)\)$/i)
  if (!match) return null
  const inner = match[1].trim()
  let hRaw: string
  let sRaw: string
  let lRaw: string
  let aRaw: string | undefined

  if (inner.includes(',')) {
    const parts = inner.split(',').map((p) => p.trim())
    if (parts.length !== 3 && parts.length !== 4) return null
    ;[hRaw, sRaw, lRaw, aRaw] = parts
  } else {
    const [hslPart, alphaPart] = inner.split('/').map((p) => p.trim())
    const channels = hslPart.split(/\s+/).filter(Boolean)
    if (channels.length !== 3) return null
    ;[hRaw, sRaw, lRaw] = channels
    aRaw = alphaPart
  }

  const hDeg = parseHueDeg(hRaw)
  const sPct = sRaw.endsWith('%') ? Number(sRaw.slice(0, -1)) : Number(sRaw)
  const lPct = lRaw.endsWith('%') ? Number(lRaw.slice(0, -1)) : Number(lRaw)
  const a = aRaw !== undefined ? parseAlpha(aRaw) : 1

  if (
    hDeg === null ||
    !Number.isFinite(sPct) ||
    !Number.isFinite(lPct) ||
    a === null
  ) {
    return null
  }

  const h = (((hDeg % 360) + 360) % 360) / 360
  const s = clamp01(sPct / 100)
  const l = clamp01(lPct / 100)

  if (s === 0) {
    const gray = clampByte(l * 255)
    return { r: gray, g: gray, b: gray, a }
  }

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return {
    r: clampByte(hueToRgb(p, q, h + 1 / 3) * 255),
    g: clampByte(hueToRgb(p, q, h) * 255),
    b: clampByte(hueToRgb(p, q, h - 1 / 3) * 255),
    a,
  }
}

function linearToSrgbChannel(c: number): number {
  const clamped = clamp01(c)
  if (clamped <= 0.0031308) return 12.92 * clamped
  return 1.055 * clamped ** (1 / 2.4) - 0.055
}

function parseOklchFunction(trimmed: string): RgbaColor | null {
  const match = trimmed.match(/^oklch\((.+)\)$/i)
  if (!match) return null
  const inner = match[1].trim()
  const [lchPart, alphaPart] = inner.split('/').map((p) => p.trim())
  const channels = lchPart.split(/\s+/).filter(Boolean)
  if (channels.length !== 3) return null

  const lRaw = channels[0]
  const L = lRaw.endsWith('%')
    ? Number(lRaw.slice(0, -1)) / 100
    : Number(lRaw)
  const C = channels[1] === 'none' ? 0 : Number(channels[1])
  const H = parseHueDeg(channels[2])
  const a = alphaPart !== undefined ? parseAlpha(alphaPart) : 1

  if (!Number.isFinite(L) || !Number.isFinite(C) || H === null || a === null) {
    return null
  }

  const hRad = (H * Math.PI) / 180
  const okA = C * Math.cos(hRad)
  const okB = C * Math.sin(hRad)

  // OKLab -> LMS (Ottosson)
  const l_ = L + 0.3963377774 * okA + 0.2158037573 * okB
  const m_ = L - 0.1055613458 * okA - 0.0638541728 * okB
  const s_ = L - 0.0894841775 * okA - 1.291485548 * okB

  const l = l_ * l_ * l_
  const m = m_ * m_ * m_
  const s = s_ * s_ * s_

  const rLin = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
  const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
  const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s

  return {
    r: clampByte(linearToSrgbChannel(rLin) * 255),
    g: clampByte(linearToSrgbChannel(gLin) * 255),
    b: clampByte(linearToSrgbChannel(bLin) * 255),
    a,
  }
}

export function parseCssColorToRgba(input: string): RgbaColor | null {
  if (typeof input !== 'string') return null
  const trimmed = input.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('#')) return parseHexColor(trimmed)
  if (/^rgba?\(/i.test(trimmed)) return parseRgbFunction(trimmed)
  if (/^hsla?\(/i.test(trimmed)) return parseHslFunction(trimmed)
  if (/^oklch\(/i.test(trimmed)) return parseOklchFunction(trimmed)
  return null
}

export function isValidCssColor(input: string): boolean {
  return parseCssColorToRgba(input) !== null
}

export function rgbaToHex(rgba: Pick<RgbaColor, 'r' | 'g' | 'b'>): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0')
  return `#${toHex(rgba.r)}${toHex(rgba.g)}${toHex(rgba.b)}`
}

export function cssColorToHex(input: string, fallback = '#000000'): string {
  const parsed = parseCssColorToRgba(input)
  if (!parsed) return fallback
  return rgbaToHex(parsed)
}

export function withAlphaRgba(
  cssColor: string,
  alpha: number,
  fallback: string,
): string {
  const parsed = parseCssColorToRgba(cssColor)
  if (!parsed) return fallback
  const a = clamp01(alpha)
  return `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${Number(a.toFixed(3))})`
}

export function pickBestForeground(
  bgCss: string,
  lightCandidate = '#ffffff',
  darkCandidate = '#11111b',
): string {
  const lightRatio = contrastRatio(lightCandidate, bgCss) ?? 0
  const darkRatio = contrastRatio(darkCandidate, bgCss) ?? 0
  return lightRatio >= darkRatio ? lightCandidate : darkCandidate
}

export function compositeOver(fg: RgbaColor, bg: RgbaColor): RgbaColor {
  const a = fg.a + bg.a * (1 - fg.a)
  if (a <= 0) return { r: 0, g: 0, b: 0, a: 0 }
  return {
    r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
    g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
    b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
    a,
  }
}

export function relativeLuminance(rgb: {
  r: number
  g: number
  b: number
}): number {
  const toLin = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const r = toLin(rgb.r)
  const g = toLin(rgb.g)
  const b = toLin(rgb.b)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(
  fgCss: string,
  bgCss: string,
  backdropCss?: string,
): number | null {
  const fgParsed = parseCssColorToRgba(fgCss)
  const bgParsed = parseCssColorToRgba(bgCss)
  if (!fgParsed || !bgParsed) return null

  let resolvedBg = bgParsed
  if (backdropCss) {
    const backdropParsed = parseCssColorToRgba(backdropCss)
    if (backdropParsed) {
      resolvedBg = compositeOver(bgParsed, backdropParsed)
    }
  }
  const resolvedFg =
    fgParsed.a < 1 ? compositeOver(fgParsed, resolvedBg) : fgParsed

  const l1 = relativeLuminance(resolvedFg)
  const l2 = relativeLuminance(resolvedBg)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

export function wcagGrade(ratio: number | null): WcagGrade {
  if (ratio === null) return 'Fail'
  if (ratio >= 7) return 'AAA'
  if (ratio >= 4.5) return 'AA'
  if (ratio >= 3) return 'AA Large'
  return 'Fail'
}

function makeCheck(params: {
  id: string
  label: string
  fgToken: string
  bgToken: string
  fgCss: string
  bgCss: string
  backdropCss?: string
  targetRatio?: number
}): ThemeContrastCheck {
  const ratio = contrastRatio(params.fgCss, params.bgCss, params.backdropCss)
  const targetRatio = params.targetRatio ?? 4.5
  return {
    id: params.id,
    label: params.label,
    fgToken: params.fgToken,
    bgToken: params.bgToken,
    ratio,
    grade: wcagGrade(ratio),
    passesAA: ratio !== null && ratio >= targetRatio,
    targetRatio,
  }
}

export function evaluateThemeContrast(
  theme: ThemeDefinition,
): ThemeContrastCheck[] {
  const { colors, study, highlights } = theme
  const checks: ThemeContrastCheck[] = [
    makeCheck({
      id: 'body',
      label: 'Canvas Text',
      fgToken: 'foreground',
      bgToken: 'background',
      fgCss: colors.foreground,
      bgCss: colors.background,
    }),
    makeCheck({
      id: 'card',
      label: 'Card Text',
      fgToken: 'cardForeground',
      bgToken: 'card',
      fgCss: colors.cardForeground,
      bgCss: colors.card,
      backdropCss: colors.background,
    }),
    makeCheck({
      id: 'sidebar',
      label: 'Sidebar Text',
      fgToken: 'sidebarForeground',
      bgToken: 'sidebar',
      fgCss: colors.sidebarForeground,
      bgCss: colors.sidebar,
      backdropCss: colors.background,
    }),
    makeCheck({
      id: 'primary',
      label: 'Primary Button',
      fgToken: 'primaryForeground',
      bgToken: 'primary',
      fgCss: colors.primaryForeground,
      bgCss: colors.primary,
      backdropCss: colors.background,
    }),
    makeCheck({
      id: 'muted',
      label: 'Muted Text',
      fgToken: 'mutedForeground',
      bgToken: 'background',
      fgCss: colors.mutedForeground,
      bgCss: colors.background,
    }),
    makeCheck({
      id: 'destructive',
      label: 'Destructive Button',
      fgToken: 'destructiveForeground',
      bgToken: 'destructive',
      fgCss: colors.destructiveForeground,
      bgCss: colors.destructive,
      backdropCss: colors.background,
    }),
    makeCheck({
      id: 'cloze-revealed',
      label: 'Revealed Cloze',
      fgToken: 'clozeRevealedFg',
      bgToken: 'clozeRevealedBg',
      fgCss: study.clozeRevealedFg,
      bgCss: study.clozeRevealedBg,
      backdropCss: colors.card,
    }),
  ]

  for (const cfg of HIGHLIGHT_COLORS) {
    const token = highlights[cfg.id]
    checks.push(
      makeCheck({
        id: `hl-${cfg.id}`,
        label: `${cfg.label} Highlight`,
        fgToken: `highlights.${cfg.id}.inlineFg`,
        bgToken: `highlights.${cfg.id}.inlineBg`,
        fgCss: token.inlineFg,
        bgCss: token.inlineBg,
        backdropCss: colors.background,
      }),
    )
  }

  return checks
}
