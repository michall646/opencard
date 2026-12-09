import type { EditorDensity, ThemeMode } from '@/lib/settingsStore'
import type { HighlightColor } from '@/types/domain'

export const THEME_SCHEMA_VERSION = 1 as const

export type ThemeColorScheme = 'light' | 'dark'

export interface ThemeSurfaceTokens {
  background: string
  foreground: string
  sidebar: string
  sidebarForeground: string
  sidebarBorder: string
  card: string
  cardForeground: string
  popover: string
  popoverForeground: string
  primary: string
  primaryForeground: string
  secondary: string
  secondaryForeground: string
  muted: string
  mutedForeground: string
  accent: string
  accentForeground: string
  destructive: string
  destructiveForeground: string
  success?: string
  warning?: string
  info?: string
  border: string
  input: string
  ring: string
}

export interface ThemeStudyTokens {
  ratingForgot: string
  ratingHard: string
  ratingGood: string
  ratingEasy: string
  clozeBg: string
  clozeFg: string
  clozeBorder: string
  clozeRevealedBg: string
  clozeRevealedFg: string
  clozeRevealedBorder: string
}

export interface ThemeHighlightToken {
  swatch: string
  inlineBg: string
  inlineFg: string
  blockBg: string
}

export type ThemeHighlightTokens = Record<HighlightColor, ThemeHighlightToken>

export interface ThemeChartTokens {
  chart1: string
  chart2: string
  chart3: string
  chart4: string
  chart5: string
}

export interface ThemeLayoutOverrides {
  uiFont?: string
  editorFont?: string
  monoFont?: string
  baseFontSizePx?: number
  lineHeight?: number
  editorMaxWidthPx?: number
  density?: EditorDensity
}

export interface ThemeAccentOption {
  id: string
  label: string
  color: string
  foreground?: string
}

export type SidebarSurfaceStyle = 'default' | 'flat' | 'tinted'

export interface ThemeQuickOptions {
  accentColor?: string
  radius?: string
  sidebarStyle?: SidebarSurfaceStyle
}

export interface ThemeDefinition {
  schemaVersion: typeof THEME_SCHEMA_VERSION
  id: string
  name: string
  description?: string
  author?: string
  colorScheme: ThemeColorScheme
  builtIn?: boolean
  basedOn?: string
  radius: string
  colors: ThemeSurfaceTokens
  study: ThemeStudyTokens
  highlights: ThemeHighlightTokens
  charts: ThemeChartTokens
  layout?: ThemeLayoutOverrides
  accentOptions?: ReadonlyArray<ThemeAccentOption>
}

export interface CustomThemeRecord extends ThemeDefinition {
  builtIn?: false
  createdAt: number
  updatedHlc: string
  deletedAt: number | null
}

export interface CssSnippetRecord {
  id: string
  name: string
  css: string
  enabled: boolean
  order: number
  createdAt: number
  updatedHlc: string
  deletedAt: number | null
}

export interface ThemeExportEnvelope {
  app: 'openCard'
  kind: 'theme'
  schemaVersion: typeof THEME_SCHEMA_VERSION
  exportedAt: string
  theme: ThemeDefinition
}

export interface CssSnippetsExportEnvelope {
  app: 'openCard'
  kind: 'css-snippets'
  schemaVersion: typeof THEME_SCHEMA_VERSION
  exportedAt: string
  snippets: Array<{
    name: string
    css: string
    enabled: boolean
  }>
}

export interface ThemeBootSlot {
  themeId: string
  isDark: boolean
  themeColorHex: string
  vars: Record<string, string>
}

export interface ThemeBootCache {
  version: 1
  mode: ThemeMode
  light: ThemeBootSlot
  dark: ThemeBootSlot
  snippetsCss: string
  safeMode: boolean
  googleFontsUrl: string | null
}
