import { HIGHLIGHT_COLORS } from '@/lib/highlights'
import type { AppSettings, EditorDensity } from '@/lib/settingsStore'
import {
  compositeOver,
  cssColorToHex,
  isValidCssColor,
  parseCssColorToRgba,
  pickBestForeground,
  rgbaToHex,
  withAlphaRgba,
} from '@/lib/theme/colorUtils'
import {
  buildGoogleFontsStylesheetUrl,
  resolveFontStack,
} from '@/lib/theme/fonts'
import {
  BUILTIN_THEME_MAP,
  DEFAULT_DARK_THEME_ID,
  DEFAULT_LIGHT_THEME_ID,
  getAccentOptionsForTheme,
} from '@/lib/theme/presets'
import {
  cloneThemeDefinition,
  writeThemeBootCache,
} from '@/lib/theme/themeStore'
import {
  THEME_SCHEMA_VERSION,
  type CssSnippetRecord,
  type CssSnippetsExportEnvelope,
  type CustomThemeRecord,
  type ThemeBootSlot,
  type ThemeChartTokens,
  type ThemeColorScheme,
  type ThemeDefinition,
  type ThemeExportEnvelope,
  type ThemeHighlightTokens,
  type ThemeLayoutOverrides,
  type ThemeQuickOptions,
  type ThemeStudyTokens,
  type ThemeSurfaceTokens,
} from '@/lib/theme/types'
import { newId, nextHlc } from '@/lib/tree'

const SAFE_RADIUS_REGEX = /^\d+(?:\.\d+)?(?:px|rem|em)?$/i
const SNIPPET_STYLE_ID = 'opencard-custom-snippets'
const GOOGLE_FONTS_LINK_ID = 'opencard-google-fonts'

const SURFACE_KEYS: ReadonlyArray<keyof ThemeSurfaceTokens> = [
  'background',
  'foreground',
  'sidebar',
  'sidebarForeground',
  'sidebarBorder',
  'card',
  'cardForeground',
  'popover',
  'popoverForeground',
  'primary',
  'primaryForeground',
  'secondary',
  'secondaryForeground',
  'muted',
  'mutedForeground',
  'accent',
  'accentForeground',
  'destructive',
  'destructiveForeground',
  'border',
  'input',
  'ring',
]

const STUDY_KEYS: ReadonlyArray<keyof ThemeStudyTokens> = [
  'ratingForgot',
  'ratingHard',
  'ratingGood',
  'ratingEasy',
  'clozeBg',
  'clozeFg',
  'clozeBorder',
  'clozeRevealedBg',
  'clozeRevealedFg',
  'clozeRevealedBorder',
]

const CHART_KEYS: ReadonlyArray<keyof ThemeChartTokens> = [
  'chart1',
  'chart2',
  'chart3',
  'chart4',
  'chart5',
]

export function isValidCssRadius(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  if (!SAFE_RADIUS_REGEX.test(trimmed)) return false
  const num = Number.parseFloat(trimmed)
  if (!Number.isFinite(num) || num < 0) return false
  if (trimmed.endsWith('rem') || trimmed.endsWith('em')) {
    return num <= 2.5
  }
  return num <= 40
}

function findThemeById(
  id: string | undefined,
  customThemes: ThemeDefinition[],
  fallbackId: string,
): ThemeDefinition {
  if (id) {
    const customMatch = customThemes.find((t) => t.id === id)
    if (customMatch) return customMatch
    const builtinMatch = BUILTIN_THEME_MAP.get(id)
    if (builtinMatch) return builtinMatch
  }
  return (
    BUILTIN_THEME_MAP.get(fallbackId) ??
    BUILTIN_THEME_MAP.get(DEFAULT_DARK_THEME_ID)!
  )
}

export function applyAccentColorToTheme<T extends ThemeDefinition>(
  theme: T,
  accentColor: string,
): T {
  if (!isValidCssColor(accentColor)) return theme
  const next = cloneThemeDefinition(theme)
  const trimmed = accentColor.trim()
  const matchedOption = getAccentOptionsForTheme(theme).find(
    (opt) => opt.color.toLowerCase() === trimmed.toLowerCase(),
  )
  next.colors.primary = trimmed
  next.colors.primaryForeground =
    matchedOption?.foreground ??
    pickBestForeground(trimmed, '#ffffff', '#11111b')
  next.colors.ring = trimmed
  next.study.clozeBg = withAlphaRgba(
    trimmed,
    theme.colorScheme === 'dark' ? 0.16 : 0.12,
    theme.study.clozeBg,
  )
  next.study.clozeBorder = withAlphaRgba(
    trimmed,
    0.38,
    theme.study.clozeBorder,
  )
  return next
}

export function applyThemeQuickOptions<T extends ThemeDefinition>(
  theme: T,
  options?: ThemeQuickOptions,
): T {
  if (!options) return theme
  let next =
    options.accentColor && isValidCssColor(options.accentColor)
      ? applyAccentColorToTheme(theme, options.accentColor)
      : cloneThemeDefinition(theme)

  if (options.radius && isValidCssRadius(options.radius)) {
    next.radius = options.radius.trim()
  }

  if (options.sidebarStyle === 'flat') {
    next.colors.sidebar = next.colors.background
    next.colors.sidebarForeground = next.colors.foreground
  } else if (options.sidebarStyle === 'tinted') {
    const primaryRgba = parseCssColorToRgba(next.colors.primary)
    const sidebarRgba = parseCssColorToRgba(next.colors.sidebar)
    if (primaryRgba && sidebarRgba) {
      const tintAlpha = next.colorScheme === 'dark' ? 0.09 : 0.06
      const blended = compositeOver(
        { ...primaryRgba, a: tintAlpha },
        { ...sidebarRgba, a: 1 },
      )
      next.colors.sidebar = rgbaToHex(blended)
    }
  }

  return next
}

export function resolveThemeForSlot(
  slot: ThemeColorScheme,
  appearance: AppSettings['appearance'],
  customThemes: ThemeDefinition[],
): ThemeDefinition {
  const targetId =
    slot === 'dark' ? appearance.darkThemeId : appearance.lightThemeId
  const fallbackId =
    slot === 'dark' ? DEFAULT_DARK_THEME_ID : DEFAULT_LIGHT_THEME_ID
  const baseTheme = findThemeById(targetId, customThemes, fallbackId)
  return applyThemeQuickOptions(
    baseTheme,
    appearance.themeOptionsById?.[baseTheme.id],
  )
}

export function resolveActiveTheme(
  appearance: AppSettings['appearance'],
  customThemes: ThemeDefinition[],
  systemPrefersDark: boolean,
): {
  theme: ThemeDefinition
  isDark: boolean
  slot: ThemeColorScheme
} {
  const slot: ThemeColorScheme =
    appearance.theme === 'dark'
      ? 'dark'
      : appearance.theme === 'light'
        ? 'light'
        : systemPrefersDark
          ? 'dark'
          : 'light'
  const theme = resolveThemeForSlot(slot, appearance, customThemes)
  return {
    theme,
    isDark: theme.colorScheme === 'dark',
    slot,
  }
}

export function resolveEffectiveAppearanceLayout(
  theme: ThemeDefinition,
  appearance: AppSettings['appearance'],
): {
  uiFont: string
  editorFont: string
  monoFont: string
  baseFontSizePx: number | null
  lineHeight: number | null
  editorMaxWidthPx: number
  density: EditorDensity
} {
  const o = theme.layout
  return {
    uiFont: o?.uiFont ?? appearance.uiFont,
    editorFont: o?.editorFont ?? appearance.editorFont,
    monoFont: o?.monoFont ?? appearance.monoFont,
    baseFontSizePx: o?.baseFontSizePx ?? appearance.baseFontSizePx,
    lineHeight: o?.lineHeight ?? appearance.lineHeight,
    editorMaxWidthPx: o?.editorMaxWidthPx ?? appearance.editorMaxWidthPx,
    density: o?.density ?? appearance.density,
  }
}

export function buildThemeCssVars(
  theme: ThemeDefinition,
  appearance: AppSettings['appearance'],
): Record<string, string> {
  const { colors, study, highlights, charts } = theme
  const layout = resolveEffectiveAppearanceLayout(theme, appearance)

  const vars: Record<string, string> = {
    '--radius': theme.radius,
    '--background': colors.background,
    '--foreground': colors.foreground,
    '--sidebar': colors.sidebar,
    '--sidebar-foreground': colors.sidebarForeground,
    '--sidebar-border': colors.sidebarBorder,
    '--card': colors.card,
    '--card-foreground': colors.cardForeground,
    '--popover': colors.popover,
    '--popover-foreground': colors.popoverForeground,
    '--primary': colors.primary,
    '--primary-foreground': colors.primaryForeground,
    '--secondary': colors.secondary,
    '--secondary-foreground': colors.secondaryForeground,
    '--muted': colors.muted,
    '--muted-foreground': colors.mutedForeground,
    '--accent': colors.accent,
    '--accent-foreground': colors.accentForeground,
    '--destructive': colors.destructive,
    '--destructive-foreground': colors.destructiveForeground,
    '--success': colors.success ?? study.ratingGood,
    '--warning': colors.warning ?? study.ratingHard,
    '--info': colors.info ?? study.ratingEasy,
    '--border': colors.border,
    '--input': colors.input,
    '--ring': colors.ring,

    '--rating-forgot': study.ratingForgot,
    '--rating-hard': study.ratingHard,
    '--rating-good': study.ratingGood,
    '--rating-easy': study.ratingEasy,
    '--cloze-bg': study.clozeBg,
    '--cloze-fg': study.clozeFg,
    '--cloze-border': study.clozeBorder,
    '--cloze-revealed-bg': study.clozeRevealedBg,
    '--cloze-revealed-fg': study.clozeRevealedFg,
    '--cloze-revealed-border': study.clozeRevealedBorder,

    '--chart-1': charts.chart1,
    '--chart-2': charts.chart2,
    '--chart-3': charts.chart3,
    '--chart-4': charts.chart4,
    '--chart-5': charts.chart5,

    '--font-ui': resolveFontStack(
      layout.uiFont,
      'ui',
      appearance.allowOnlineFonts,
    ),
    '--font-editor': resolveFontStack(
      layout.editorFont,
      'editor',
      appearance.allowOnlineFonts,
    ),
    '--font-mono-stack': resolveFontStack(
      layout.monoFont,
      'mono',
      appearance.allowOnlineFonts,
    ),
    '--editor-max-width':
      layout.editorMaxWidthPx === 0 ? '100%' : `${layout.editorMaxWidthPx}px`,
  }

  for (const cfg of HIGHLIGHT_COLORS) {
    const hl = highlights[cfg.id]
    vars[`--hl-${cfg.id}-swatch`] = hl.swatch
    vars[`--hl-${cfg.id}-inline-bg`] = hl.inlineBg
    vars[`--hl-${cfg.id}-inline-fg`] = hl.inlineFg
    vars[`--hl-${cfg.id}-block-bg`] = hl.blockBg
  }

  if (layout.baseFontSizePx !== null) {
    vars['--theme-p-font-size'] = `${layout.baseFontSizePx}px`
  }
  if (layout.lineHeight !== null) {
    vars['--theme-p-line-height'] = String(layout.lineHeight)
  }

  return vars
}

export function buildCombinedSnippetsCss(snippets: CssSnippetRecord[]): string {
  return snippets
    .filter((s) => s.deletedAt === null && s.enabled && s.css.trim().length > 0)
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
    .map((s) => `/* Snippet: ${s.name.replace(/\*\//g, '* /')} */\n${s.css}`)
    .join('\n\n')
}

export function isUrlSafeModeActive(search?: string): boolean {
  const raw =
    search ?? (typeof window !== 'undefined' ? window.location.search : '')
  if (!raw) return false
  try {
    const params = new URLSearchParams(raw)
    const safeMode = params.get('safe-mode')
    const noCss = params.get('no-custom-css')
    return (
      safeMode === '1' ||
      safeMode === 'true' ||
      noCss === '1' ||
      noCss === 'true'
    )
  } catch {
    return false
  }
}

export function clearUrlSafeModeParam(): void {
  if (typeof window === 'undefined') return
  try {
    const url = new URL(window.location.href)
    url.searchParams.delete('safe-mode')
    url.searchParams.delete('no-custom-css')
    window.history.replaceState(null, '', url.toString())
  } catch {
    // Ignore invalid URL environments
  }
}

function buildBootSlot(
  theme: ThemeDefinition,
  appearance: AppSettings['appearance'],
): ThemeBootSlot {
  return {
    themeId: theme.id,
    isDark: theme.colorScheme === 'dark',
    themeColorHex: cssColorToHex(
      theme.colors.background,
      theme.colorScheme === 'dark' ? '#18181b' : '#ffffff',
    ),
    vars: buildThemeCssVars(theme, appearance),
  }
}

export function applyThemeToDocument(params: {
  appearance: AppSettings['appearance']
  customThemes: CustomThemeRecord[]
  cssSnippets: CssSnippetRecord[]
  systemPrefersDark: boolean
  urlSafeMode?: boolean
  doc?: Document
}): {
  activeTheme: ThemeDefinition
  isDark: boolean
  effectiveDensity: EditorDensity
  urlSafeMode: boolean
} {
  const activeCustomThemes = params.customThemes.filter(
    (t) => t.deletedAt === null,
  )
  const { theme: activeTheme, isDark } = resolveActiveTheme(
    params.appearance,
    activeCustomThemes,
    params.systemPrefersDark,
  )
  const effectiveLayout = resolveEffectiveAppearanceLayout(
    activeTheme,
    params.appearance,
  )
  const urlSafeMode = params.urlSafeMode ?? isUrlSafeModeActive()
  const safeMode = params.appearance.snippetsSafeMode || urlSafeMode
  const snippetsCss = buildCombinedSnippetsCss(params.cssSnippets)
  const googleFontsUrl = buildGoogleFontsStylesheetUrl(
    [
      effectiveLayout.uiFont,
      effectiveLayout.editorFont,
      effectiveLayout.monoFont,
    ],
    params.appearance.allowOnlineFonts,
  )

  const doc =
    params.doc ?? (typeof document !== 'undefined' ? document : undefined)

  const lightTheme = resolveThemeForSlot(
    'light',
    params.appearance,
    activeCustomThemes,
  )
  const darkTheme = resolveThemeForSlot(
    'dark',
    params.appearance,
    activeCustomThemes,
  )
  const lightSlot = buildBootSlot(lightTheme, params.appearance)
  const darkSlot = buildBootSlot(darkTheme, params.appearance)
  const activeVars = buildThemeCssVars(activeTheme, params.appearance)

  writeThemeBootCache({
    version: 1,
    mode: params.appearance.theme,
    light: lightSlot,
    dark: darkSlot,
    snippetsCss,
    safeMode: params.appearance.snippetsSafeMode,
    googleFontsUrl,
  })

  if (!doc) {
    return {
      activeTheme,
      isDark,
      effectiveDensity: effectiveLayout.density,
      urlSafeMode,
    }
  }

  const root = doc.documentElement
  root.classList.toggle('dark', isDark)
  root.style.colorScheme = isDark ? 'dark' : 'light'
  root.setAttribute('data-theme-id', activeTheme.id)
  root.setAttribute('data-theme-scheme', activeTheme.colorScheme)

  for (const [key, val] of Object.entries(activeVars)) {
    root.style.setProperty(key, val)
  }
  if (!('--theme-p-font-size' in activeVars)) {
    root.style.removeProperty('--theme-p-font-size')
  }
  if (!('--theme-p-line-height' in activeVars)) {
    root.style.removeProperty('--theme-p-line-height')
  }

  const themeColorMeta = doc.querySelector('meta[name="theme-color"]')
  if (themeColorMeta) {
    themeColorMeta.setAttribute(
      'content',
      cssColorToHex(activeTheme.colors.background, isDark ? '#18181b' : '#ffffff'),
    )
  }

  const existingSnippetEl = doc.getElementById(SNIPPET_STYLE_ID)
  if (safeMode || !snippetsCss) {
    existingSnippetEl?.remove()
  } else if (existingSnippetEl) {
    if (existingSnippetEl.textContent !== snippetsCss) {
      existingSnippetEl.textContent = snippetsCss
    }
  } else if (doc.head) {
    const styleEl = doc.createElement('style')
    styleEl.id = SNIPPET_STYLE_ID
    styleEl.textContent = snippetsCss
    doc.head.appendChild(styleEl)
  }

  const existingFontLink = doc.getElementById(GOOGLE_FONTS_LINK_ID)
  if (!googleFontsUrl) {
    existingFontLink?.remove()
  } else if (existingFontLink) {
    if (existingFontLink.getAttribute('href') !== googleFontsUrl) {
      existingFontLink.setAttribute('href', googleFontsUrl)
    }
  } else if (doc.head) {
    const linkEl = doc.createElement('link')
    linkEl.id = GOOGLE_FONTS_LINK_ID
    linkEl.rel = 'stylesheet'
    linkEl.href = googleFontsUrl
    doc.head.appendChild(linkEl)
  }

  return {
    activeTheme,
    isDark,
    effectiveDensity: effectiveLayout.density,
    urlSafeMode,
  }
}

// -----------------------------------------------------------------------------
// Schema Validation & JSON Import/Export
// -----------------------------------------------------------------------------

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function validateLayoutOverrides(
  raw: unknown,
): { ok: true; layout?: ThemeLayoutOverrides } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, layout: undefined }
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Theme layout overrides must be an object.' }
  }
  const out: ThemeLayoutOverrides = {}
  if (typeof raw.uiFont === 'string' && raw.uiFont.trim()) {
    out.uiFont = raw.uiFont.trim().slice(0, 120)
  }
  if (typeof raw.editorFont === 'string' && raw.editorFont.trim()) {
    out.editorFont = raw.editorFont.trim().slice(0, 120)
  }
  if (typeof raw.monoFont === 'string' && raw.monoFont.trim()) {
    out.monoFont = raw.monoFont.trim().slice(0, 120)
  }
  if (typeof raw.baseFontSizePx === 'number' && Number.isFinite(raw.baseFontSizePx)) {
    out.baseFontSizePx = Math.max(12, Math.min(22, Math.round(raw.baseFontSizePx)))
  }
  if (typeof raw.lineHeight === 'number' && Number.isFinite(raw.lineHeight)) {
    out.lineHeight = Math.max(1.2, Math.min(2.2, Number(raw.lineHeight.toFixed(2))))
  }
  if (
    typeof raw.editorMaxWidthPx === 'number' &&
    Number.isFinite(raw.editorMaxWidthPx)
  ) {
    out.editorMaxWidthPx =
      raw.editorMaxWidthPx === 0
        ? 0
        : Math.max(520, Math.min(1400, Math.round(raw.editorMaxWidthPx)))
  }
  if (
    raw.density === 'compact' ||
    raw.density === 'comfortable' ||
    raw.density === 'large'
  ) {
    out.density = raw.density
  }
  return {
    ok: true,
    layout: Object.keys(out).length > 0 ? out : undefined,
  }
}

export function validateThemeDefinition(
  input: unknown,
): { ok: true; theme: ThemeDefinition } | { ok: false; error: string } {
  if (!isPlainObject(input)) {
    return { ok: false, error: 'Theme payload must be an object.' }
  }
  if (input.schemaVersion !== THEME_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported theme schemaVersion: ${String(input.schemaVersion)}. Expected ${THEME_SCHEMA_VERSION}.`,
    }
  }
  if (typeof input.name !== 'string' || !input.name.trim()) {
    return { ok: false, error: 'Theme must include a non-empty name.' }
  }
  if (input.colorScheme !== 'light' && input.colorScheme !== 'dark') {
    return {
      ok: false,
      error: 'Theme colorScheme must be "light" or "dark".',
    }
  }
  if (!isValidCssRadius(input.radius)) {
    return { ok: false, error: 'Theme radius must be a valid CSS length.' }
  }

  if (!isPlainObject(input.colors)) {
    return { ok: false, error: 'Theme is missing colors tokens.' }
  }
  const colors = {} as ThemeSurfaceTokens
  for (const key of SURFACE_KEYS) {
    const val = input.colors[key]
    if (typeof val !== 'string' || !isValidCssColor(val)) {
      return { ok: false, error: `Invalid or missing color token: colors.${key}` }
    }
    colors[key] = val.trim()
  }

  for (const optKey of ['success', 'warning', 'info'] as const) {
    const optVal = input.colors[optKey]
    if (optVal !== undefined) {
      if (typeof optVal !== 'string' || !isValidCssColor(optVal)) {
        return { ok: false, error: `Invalid color token: colors.${optKey}` }
      }
      colors[optKey] = optVal.trim()
    }
  }

  if (!isPlainObject(input.study)) {
    return { ok: false, error: 'Theme is missing study tokens.' }
  }
  const study = {} as ThemeStudyTokens
  for (const key of STUDY_KEYS) {
    const val = input.study[key]
    if (typeof val !== 'string' || !isValidCssColor(val)) {
      return { ok: false, error: `Invalid or missing study token: study.${key}` }
    }
    study[key] = val.trim()
  }

  if (!isPlainObject(input.highlights)) {
    return { ok: false, error: 'Theme is missing highlight tokens.' }
  }
  const highlights = {} as ThemeHighlightTokens
  for (const cfg of HIGHLIGHT_COLORS) {
    const entry = input.highlights[cfg.id]
    if (!isPlainObject(entry)) {
      return {
        ok: false,
        error: `Missing highlight palette for "${cfg.id}".`,
      }
    }
    for (const subKey of ['swatch', 'inlineBg', 'inlineFg', 'blockBg'] as const) {
      const val = entry[subKey]
      if (typeof val !== 'string' || !isValidCssColor(val)) {
        return {
          ok: false,
          error: `Invalid highlight token: highlights.${cfg.id}.${subKey}`,
        }
      }
    }
    highlights[cfg.id] = {
      swatch: (entry.swatch as string).trim(),
      inlineBg: (entry.inlineBg as string).trim(),
      inlineFg: (entry.inlineFg as string).trim(),
      blockBg: (entry.blockBg as string).trim(),
    }
  }

  if (!isPlainObject(input.charts)) {
    return { ok: false, error: 'Theme is missing chart tokens.' }
  }
  const charts = {} as ThemeChartTokens
  for (const key of CHART_KEYS) {
    const val = input.charts[key]
    if (typeof val !== 'string' || !isValidCssColor(val)) {
      return { ok: false, error: `Invalid or missing chart token: charts.${key}` }
    }
    charts[key] = val.trim()
  }

  const layoutCheck = validateLayoutOverrides(input.layout)
  if (!layoutCheck.ok) return layoutCheck

  const id =
    typeof input.id === 'string' && input.id.trim()
      ? input.id.trim().slice(0, 80)
      : newId()

  return {
    ok: true,
    theme: {
      schemaVersion: THEME_SCHEMA_VERSION,
      id,
      name: input.name.trim().slice(0, 80),
      ...(typeof input.description === 'string' && input.description.trim()
        ? { description: input.description.trim().slice(0, 200) }
        : {}),
      ...(typeof input.author === 'string' && input.author.trim()
        ? { author: input.author.trim().slice(0, 80) }
        : {}),
      colorScheme: input.colorScheme,
      ...(typeof input.basedOn === 'string' && input.basedOn.trim()
        ? { basedOn: input.basedOn.trim().slice(0, 80) }
        : {}),
      radius: input.radius.trim(),
      colors: {
        ...colors,
        success: colors.success ?? study.ratingGood,
        warning: colors.warning ?? study.ratingHard,
        info: colors.info ?? study.ratingEasy,
      },
      study,
      highlights,
      charts,
      ...(layoutCheck.layout ? { layout: layoutCheck.layout } : {}),
    },
  }
}

export function validateCustomThemeRecord(
  input: unknown,
): CustomThemeRecord | null {
  if (!isPlainObject(input)) return null
  const validated = validateThemeDefinition(input)
  if (!validated.ok) return null
  const now = Date.now()
  return {
    ...validated.theme,
    builtIn: false,
    createdAt:
      typeof input.createdAt === 'number' && Number.isFinite(input.createdAt)
        ? input.createdAt
        : now,
    updatedHlc:
      typeof input.updatedHlc === 'string' && input.updatedHlc
        ? input.updatedHlc
        : nextHlc(),
    deletedAt:
      typeof input.deletedAt === 'number' && Number.isFinite(input.deletedAt)
        ? input.deletedAt
        : null,
  }
}

export function validateCssSnippetRecord(
  input: unknown,
): CssSnippetRecord | null {
  if (!isPlainObject(input)) return null
  if (typeof input.id !== 'string' || !input.id.trim()) return null
  if (typeof input.name !== 'string' || !input.name.trim()) return null
  if (typeof input.css !== 'string') return null
  const now = Date.now()
  return {
    id: input.id.trim().slice(0, 80),
    name: input.name.trim().slice(0, 80),
    css: input.css,
    enabled: Boolean(input.enabled),
    order:
      typeof input.order === 'number' && Number.isFinite(input.order)
        ? input.order
        : 0,
    createdAt:
      typeof input.createdAt === 'number' && Number.isFinite(input.createdAt)
        ? input.createdAt
        : now,
    updatedHlc:
      typeof input.updatedHlc === 'string' && input.updatedHlc
        ? input.updatedHlc
        : nextHlc(),
    deletedAt:
      typeof input.deletedAt === 'number' && Number.isFinite(input.deletedAt)
        ? input.deletedAt
        : null,
  }
}

export function serializeThemeExportJson(theme: ThemeDefinition): string {
  const cleanTheme: ThemeDefinition = {
    schemaVersion: THEME_SCHEMA_VERSION,
    id: theme.id,
    name: theme.name,
    ...(theme.description ? { description: theme.description } : {}),
    ...(theme.author ? { author: theme.author } : {}),
    colorScheme: theme.colorScheme,
    ...(theme.basedOn ? { basedOn: theme.basedOn } : {}),
    radius: theme.radius,
    colors: { ...theme.colors },
    study: { ...theme.study },
    highlights: {
      yellow: { ...theme.highlights.yellow },
      red: { ...theme.highlights.red },
      green: { ...theme.highlights.green },
      blue: { ...theme.highlights.blue },
      purple: { ...theme.highlights.purple },
      orange: { ...theme.highlights.orange },
    },
    charts: { ...theme.charts },
    ...(theme.layout ? { layout: { ...theme.layout } } : {}),
  }

  const envelope: ThemeExportEnvelope = {
    app: 'openCard',
    kind: 'theme',
    schemaVersion: THEME_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    theme: cleanTheme,
  }
  return JSON.stringify(envelope, null, 2)
}

export function parseAndValidateThemeImportJson(
  raw: string,
): { ok: true; theme: ThemeDefinition } | { ok: false; error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'Invalid JSON file.' }
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'Theme JSON must be an object.' }
  }

  if (parsed.app === 'openCard' && parsed.kind === 'theme') {
    return validateThemeDefinition(parsed.theme)
  }

  if (parsed.app !== undefined && parsed.app !== 'openCard') {
    return { ok: false, error: 'Unrecognized theme file format.' }
  }

  return validateThemeDefinition(parsed)
}

export function serializeSnippetsExportJson(
  snippets: CssSnippetRecord[],
): string {
  const active = snippets
    .filter((s) => s.deletedAt === null)
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
    .map((s) => ({
      name: s.name,
      css: s.css,
      enabled: s.enabled,
    }))

  const envelope: CssSnippetsExportEnvelope = {
    app: 'openCard',
    kind: 'css-snippets',
    schemaVersion: THEME_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    snippets: active,
  }
  return JSON.stringify(envelope, null, 2)
}

export function parseAndValidateSnippetsImportJson(raw: string):
  | {
      ok: true
      snippets: Array<{ name: string; css: string; enabled: boolean }>
    }
  | { ok: false; error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'Invalid JSON file.' }
  }

  if (
    !isPlainObject(parsed) ||
    parsed.app !== 'openCard' ||
    parsed.kind !== 'css-snippets' ||
    !Array.isArray(parsed.snippets)
  ) {
    return { ok: false, error: 'Not a valid openCard CSS snippets file.' }
  }

  const out: Array<{ name: string; css: string; enabled: boolean }> = []
  for (const item of parsed.snippets) {
    if (
      !isPlainObject(item) ||
      typeof item.name !== 'string' ||
      !item.name.trim() ||
      typeof item.css !== 'string'
    ) {
      return {
        ok: false,
        error: 'One or more CSS snippets in file are malformed.',
      }
    }
    out.push({
      name: item.name.trim().slice(0, 80),
      css: item.css,
      enabled: item.enabled !== false,
    })
  }

  return { ok: true, snippets: out }
}
