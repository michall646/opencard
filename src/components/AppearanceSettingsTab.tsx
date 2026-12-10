import { useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Palette,
  Plus,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Upload,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { triggerFileDownload } from '@/lib/exportWorkspace'
import { HIGHLIGHT_COLORS } from '@/lib/highlights'
import {
  BULLET_DOTS_OPTIONS,
  INSERT_TOOLBAR_OPTIONS,
  OUTLINER_INDENT_VARS,
  type AppSettings,
  type BulletDotsMode,
  type EditorDensity,
  type InsertToolbarMode,
  type OutlinerIndent,
  type ThemeMode,
} from '@/lib/settingsStore'
import {
  cssColorToHex,
  evaluateThemeContrast,
  isValidCssColor,
  type ThemeContrastCheck,
} from '@/lib/theme/colorUtils'
import {
  FONT_OPTIONS,
  fontIdToLegacyEditorFont,
  getFontOptionsForCategory,
  type FontCategory,
} from '@/lib/theme/fonts'
import {
  BUILTIN_THEMES,
  DEFAULT_DARK_THEME_ID,
  DEFAULT_LIGHT_THEME_ID,
  getAccentOptionsForTheme,
  getBuiltinTheme,
} from '@/lib/theme/presets'
import {
  applyAccentColorToTheme,
  applyThemeQuickOptions,
  parseAndValidateSnippetsImportJson,
  parseAndValidateThemeImportJson,
  resolveActiveTheme,
  serializeSnippetsExportJson,
  serializeThemeExportJson,
} from '@/lib/theme/themeEngine'
import {
  cloneThemeDefinition,
  createCssSnippet,
  forkThemeToCustom,
  softDeleteCssSnippet,
  softDeleteCustomTheme,
  upsertCssSnippet,
  upsertCustomTheme,
} from '@/lib/theme/themeStore'
import type {
  CssSnippetRecord,
  CustomThemeRecord,
  SidebarSurfaceStyle,
  ThemeChartTokens,
  ThemeColorScheme,
  ThemeDefinition,
  ThemeHighlightToken,
  ThemeQuickOptions,
  ThemeStudyTokens,
  ThemeSurfaceTokens,
} from '@/lib/theme/types'
import { cn } from '@/lib/utils'
import type { HighlightColor } from '@/types/domain'

type AppearanceSubTab = 'themes' | 'customize' | 'layout' | 'snippets'

interface AppearanceSettingsTabProps {
  appearance: AppSettings['appearance']
  onChangeAppearance: (next: AppSettings['appearance']) => void
  customThemes: CustomThemeRecord[]
  cssSnippets: CssSnippetRecord[]
  systemPrefersDark: boolean
  urlSafeMode?: boolean
  onExitUrlSafeMode?: () => void
}

const SURFACE_TOKEN_GROUPS: Array<{
  id: string
  title: string
  tokens: Array<{ key: keyof ThemeSurfaceTokens; label: string }>
}> = [
  {
    id: 'surfaces',
    title: 'Surfaces & Chrome',
    tokens: [
      { key: 'background', label: 'Canvas Background' },
      { key: 'foreground', label: 'Canvas Text' },
      { key: 'sidebar', label: 'Sidebar Background' },
      { key: 'sidebarForeground', label: 'Sidebar Text' },
      { key: 'sidebarBorder', label: 'Sidebar Border' },
      { key: 'card', label: 'Card Surface' },
      { key: 'cardForeground', label: 'Card Text' },
      { key: 'popover', label: 'Popover Surface' },
      { key: 'popoverForeground', label: 'Popover Text' },
      { key: 'border', label: 'Border' },
      { key: 'input', label: 'Input Border' },
      { key: 'ring', label: 'Focus Ring' },
    ],
  },
  {
    id: 'semantic',
    title: 'Semantic & Accents',
    tokens: [
      { key: 'primary', label: 'Primary Accent' },
      { key: 'primaryForeground', label: 'Primary Text' },
      { key: 'secondary', label: 'Secondary Surface' },
      { key: 'secondaryForeground', label: 'Secondary Text' },
      { key: 'muted', label: 'Muted Surface' },
      { key: 'mutedForeground', label: 'Muted Text' },
      { key: 'accent', label: 'Hover Surface' },
      { key: 'accentForeground', label: 'Hover Text' },
      { key: 'destructive', label: 'Destructive Accent' },
      { key: 'destructiveForeground', label: 'Destructive Text' },
      { key: 'success', label: 'Success Status' },
      { key: 'warning', label: 'Warning Status' },
      { key: 'info', label: 'Info Status' },
    ],
  },
]

const STUDY_TOKEN_LABELS: Array<{ key: keyof ThemeStudyTokens; label: string }> = [
  { key: 'ratingForgot', label: 'Rating: Forgot' },
  { key: 'ratingHard', label: 'Rating: Hard' },
  { key: 'ratingGood', label: 'Rating: Good' },
  { key: 'ratingEasy', label: 'Rating: Easy' },
  { key: 'clozeBg', label: 'Cloze Background' },
  { key: 'clozeFg', label: 'Cloze Text' },
  { key: 'clozeBorder', label: 'Cloze Border' },
  { key: 'clozeRevealedBg', label: 'Revealed Background' },
  { key: 'clozeRevealedFg', label: 'Revealed Text' },
  { key: 'clozeRevealedBorder', label: 'Revealed Border' },
]

const CHART_TOKEN_LABELS: Array<{ key: keyof ThemeChartTokens; label: string }> = [
  { key: 'chart1', label: 'Chart 1 (Primary)' },
  { key: 'chart2', label: 'Chart 2 (Secondary)' },
  { key: 'chart3', label: 'Chart 3 (Tertiary)' },
  { key: 'chart4', label: 'Chart 4 (Quaternary)' },
  { key: 'chart5', label: 'Chart 5 (Alert)' },
]

const RADIUS_PRESETS = [
  { label: 'Sharp', value: '0px' },
  { label: 'Subtle', value: '0.25rem' },
  { label: 'Default', value: '0.5rem' },
  { label: 'Rounded', value: '0.75rem' },
  { label: 'Soft', value: '1rem' },
]

const SIDEBAR_STYLE_OPTIONS: Array<{
  value: SidebarSurfaceStyle
  label: string
}> = [
  { value: 'default', label: 'Default' },
  { value: 'flat', label: 'Flat' },
  { value: 'tinted', label: 'Tinted' },
]

function getBasePresetForTheme(theme: ThemeDefinition): ThemeDefinition {
  if (theme.basedOn) {
    const base = getBuiltinTheme(theme.basedOn)
    if (base) return base
  }
  return getBuiltinTheme(
    theme.colorScheme === 'dark' ? DEFAULT_DARK_THEME_ID : DEFAULT_LIGHT_THEME_ID,
  )!
}

function resolveSurfaceTokenValue(
  theme: ThemeDefinition,
  key: keyof ThemeSurfaceTokens,
): string {
  const direct = theme.colors[key]
  if (direct) return direct
  if (key === 'success') return theme.study.ratingGood
  if (key === 'warning') return theme.study.ratingHard
  if (key === 'info') return theme.study.ratingEasy
  return ''
}

function ColorTokenControl({
  label,
  value,
  baseValue,
  contrastCheck,
  onChange,
  onReset,
}: {
  label: string
  value: string
  baseValue?: string
  contrastCheck?: ThemeContrastCheck
  onChange: (nextValue: string) => void
  onReset?: () => void
}) {
  const [draft, setDraft] = useState(value)
  const [focused, setFocused] = useState(false)

  const displayValue = focused ? draft : value
  const valid = isValidCssColor(displayValue)
  const hexValue = cssColorToHex(value, '#71717a')
  const isModified = baseValue !== undefined && baseValue.trim() !== value.trim()

  return (
    <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-accent/35 transition-colors">
      <div className="min-w-0 flex-1 flex items-center gap-1.5">
        <span className="text-xs text-foreground/90 truncate">{label}</span>
        {contrastCheck && contrastCheck.ratio !== null && (
          <span
            title={`${contrastCheck.label}: ${contrastCheck.ratio.toFixed(1)}:1 (${contrastCheck.grade})`}
            className={cn(
              'inline-flex items-center rounded px-1 py-0.2 text-[10px] font-medium tabular-nums shrink-0',
              contrastCheck.passesAA
                ? 'bg-success/12 text-success'
                : 'bg-warning/20 text-warning',
            )}
          >
            {contrastCheck.ratio.toFixed(1)}:1 {contrastCheck.grade}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <label
          className="relative size-7 sm:size-6 rounded-md border border-foreground/15 shadow-2xs shrink-0 cursor-pointer overflow-hidden focus-within:ring-2 focus-within:ring-ring"
          style={{ backgroundColor: valid ? value : hexValue }}
          title={`Pick ${label}`}
        >
          <input
            type="color"
            aria-label={`${label} color picker`}
            value={hexValue}
            onChange={(e) => {
              const next = e.target.value
              setDraft(next)
              onChange(next)
            }}
            className="absolute inset-0 opacity-0 cursor-pointer"
          />
        </label>
        <input
          type="text"
          aria-label={`${label} color value`}
          value={displayValue}
          onFocus={() => {
            setDraft(value)
            setFocused(true)
          }}
          onBlur={() => {
            setFocused(false)
            if (isValidCssColor(draft)) {
              onChange(draft.trim())
            } else {
              setDraft(value)
            }
          }}
          onChange={(e) => {
            const next = e.target.value
            setDraft(next)
            if (isValidCssColor(next)) {
              onChange(next.trim())
            }
          }}
          className={cn(
            'w-[108px] h-9 sm:h-7 rounded-md border border-transparent bg-muted/50 hover:bg-muted/80 focus:border-ring focus:bg-background px-2 py-1 text-base sm:text-[11px] font-mono outline-none transition-colors',
            !valid && 'border-destructive focus:border-destructive',
          )}
        />
        {isModified && onReset && (
          <button
            type="button"
            title={`Reset ${label} to base (${baseValue})`}
            aria-label={`Reset ${label}`}
            onClick={() => {
              setDraft(baseValue)
              onReset()
            }}
            className="rounded p-1.5 sm:p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
          >
            <RotateCcw className="size-3.5 sm:size-3" />
          </button>
        )}
      </div>
    </div>
  )
}

function FontSelector({
  label,
  category,
  value,
  allowOnlineFonts,
  onChange,
}: {
  label: string
  category: FontCategory
  value: string
  allowOnlineFonts: boolean
  onChange: (next: string) => void
}) {
  const options = useMemo(() => getFontOptionsForCategory(category), [category])
  const isPreset = options.some((o) => o.id === value)
  const [customMode, setCustomMode] = useState(!isPreset)
  const selectedPreset = FONT_OPTIONS.find((o) => o.id === value)

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium">{label}</span>
        {selectedPreset?.online && !allowOnlineFonts && (
          <span className="text-[10px] text-warning">
            Online off (fallback)
          </span>
        )}
      </div>

      <select
        aria-label={label}
        title={selectedPreset?.description}
        value={customMode ? '__custom__' : isPreset ? value : '__custom__'}
        onChange={(e) => {
          const val = e.target.value
          if (val === '__custom__') {
            setCustomMode(true)
          } else {
            setCustomMode(false)
            onChange(val)
          }
        }}
        className="w-full h-10 sm:h-9 rounded-md border bg-background px-2.5 py-1.5 text-base sm:text-xs outline-none focus:ring-2 focus:ring-ring"
      >
        <optgroup label="Local / System (Offline-safe)">
          {options
            .filter((o) => !o.online)
            .map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
        </optgroup>
        <optgroup label="Google Fonts (Opt-in)">
          {options
            .filter((o) => o.online)
            .map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label} (Google)
              </option>
            ))}
        </optgroup>
        <option value="__custom__">Custom CSS font-family...</option>
      </select>

      {(customMode || !isPreset) && (
        <input
          type="text"
          placeholder='e.g. "Berkeley Mono", monospace'
          value={isPreset ? '' : value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full h-10 sm:h-9 rounded-md border bg-background px-2.5 py-1.5 text-base sm:text-xs font-mono outline-none focus:ring-2 focus:ring-ring"
        />
      )}
    </div>
  )
}

function ThemePreviewCard({
  theme,
  isActive,
  slotBadge,
  onApply,
  onFork,
}: {
  theme: ThemeDefinition
  isActive: boolean
  slotBadge?: string | null
  onApply: () => void
  onFork: () => void
}) {
  return (
    <div
      className={cn(
        'group rounded-lg border p-2.5 transition-all flex flex-col gap-2',
        isActive
          ? 'border-primary ring-2 ring-primary/25 bg-accent/25'
          : 'bg-card/30 hover:border-foreground/30',
      )}
    >
      <button
        type="button"
        onClick={onApply}
        className="w-full text-left space-y-2 cursor-pointer"
      >
        <div
          className="h-14 rounded-md border overflow-hidden flex shadow-2xs"
          style={{
            backgroundColor: theme.colors.background,
            borderColor: theme.colors.border,
            borderRadius: theme.radius,
          }}
        >
          <div
            className="w-1/4 h-full border-r p-1.5 flex flex-col gap-1"
            style={{
              backgroundColor: theme.colors.sidebar,
              borderColor: theme.colors.sidebarBorder,
            }}
          >
            <div
              className="h-1.5 w-full rounded-full opacity-75"
              style={{ backgroundColor: theme.colors.sidebarForeground }}
            />
            <div
              className="h-1 w-3/4 rounded-full opacity-40"
              style={{ backgroundColor: theme.colors.sidebarForeground }}
            />
          </div>
          <div className="flex-1 p-1.5 flex flex-col justify-between">
            <div
              className="rounded px-1.5 py-0.5 border flex items-center justify-between"
              style={{
                backgroundColor: theme.colors.card,
                borderColor: theme.colors.border,
              }}
            >
              <span
                className="text-[9px] font-semibold truncate"
                style={{ color: theme.colors.cardForeground }}
              >
                Aa
              </span>
              <span
                className="px-1.5 py-0.5 rounded text-[8px] font-medium"
                style={{
                  backgroundColor: theme.colors.primary,
                  color: theme.colors.primaryForeground,
                }}
              >
                Study
              </span>
            </div>
            <div className="flex items-center gap-1">
              {(['yellow', 'red', 'green', 'blue'] as HighlightColor[]).map(
                (c) => (
                  <span
                    key={c}
                    className="size-1.5 rounded-full"
                    style={{ backgroundColor: theme.highlights[c].swatch }}
                  />
                ),
              )}
              <span
                className="ml-auto text-[8px] font-medium"
                style={{ color: theme.study.ratingGood }}
              >
                Good
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-start justify-between gap-1.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <span className="text-xs font-semibold truncate">
                {theme.name}
              </span>
              {isActive && <Check className="size-3 text-primary shrink-0" />}
            </div>
            {theme.description && (
              <p className="text-[10px] text-muted-foreground truncate">
                {theme.description}
              </p>
            )}
          </div>
          {slotBadge && (
            <span className="rounded bg-muted/70 px-1.5 py-0.5 text-[9px] font-medium capitalize text-muted-foreground shrink-0">
              {slotBadge}
            </span>
          )}
        </div>
      </button>

      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={onFork}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-primary transition-colors cursor-pointer"
        >
          <Copy className="size-2.5" />
          <span>Fork</span>
        </button>
      </div>
    </div>
  )
}

export function AppearanceSettingsTab({
  appearance,
  onChangeAppearance,
  customThemes,
  cssSnippets,
  systemPrefersDark,
  urlSafeMode = false,
  onExitUrlSafeMode,
}: AppearanceSettingsTabProps) {
  const [subTab, setSubTab] = useState<AppearanceSubTab>('themes')
  const [presetFilter, setPresetFilter] = useState<'all' | 'light' | 'dark'>(
    'all',
  )
  const [editingThemeId, setEditingThemeId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [showPairedSlots, setShowPairedSlots] = useState(false)
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    surfaces: true,
    semantic: true,
    study: false,
    highlights: false,
    charts: false,
    radiusLayout: false,
  })
  const [showContrastDetails, setShowContrastDetails] = useState(false)
  const [themeFeedback, setThemeFeedback] = useState<{
    kind: 'success' | 'error'
    message: string
  } | null>(null)
  const [snippetFeedback, setSnippetFeedback] = useState<{
    kind: 'success' | 'error'
    message: string
  } | null>(null)
  const [newSnippetName, setNewSnippetName] = useState('')

  const themeImportRef = useRef<HTMLInputElement>(null)
  const snippetsImportRef = useRef<HTMLInputElement>(null)

  const activeCustomThemes = useMemo(
    () => customThemes.filter((t) => t.deletedAt === null),
    [customThemes],
  )
  const activeSnippets = useMemo(
    () =>
      cssSnippets
        .filter((s) => s.deletedAt === null)
        .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt),
    [cssSnippets],
  )

  const { theme: activeTheme } = useMemo(
    () => resolveActiveTheme(appearance, activeCustomThemes, systemPrefersDark),
    [appearance, activeCustomThemes, systemPrefersDark],
  )

  const baseActiveTheme = useMemo(() => {
    const customMatch = activeCustomThemes.find((t) => t.id === activeTheme.id)
    if (customMatch) return customMatch
    return getBuiltinTheme(activeTheme.id) ?? activeTheme
  }, [activeCustomThemes, activeTheme])

  const allLightThemes = useMemo(
    () => [
      ...BUILTIN_THEMES.filter((t) => t.colorScheme === 'light'),
      ...activeCustomThemes.filter((t) => t.colorScheme === 'light'),
    ],
    [activeCustomThemes],
  )
  const allDarkThemes = useMemo(
    () => [
      ...BUILTIN_THEMES.filter((t) => t.colorScheme === 'dark'),
      ...activeCustomThemes.filter((t) => t.colorScheme === 'dark'),
    ],
    [activeCustomThemes],
  )

  const filteredBuiltins = useMemo(() => {
    if (presetFilter === 'all') return BUILTIN_THEMES
    return BUILTIN_THEMES.filter((t) => t.colorScheme === presetFilter)
  }, [presetFilter])

  const editingTheme = useMemo(() => {
    if (editingThemeId) {
      const found = activeCustomThemes.find((t) => t.id === editingThemeId)
      if (found) return found
    }
    if (!activeTheme.builtIn) {
      const found = activeCustomThemes.find((t) => t.id === activeTheme.id)
      if (found) return found
    }
    return null
  }, [editingThemeId, activeCustomThemes, activeTheme])

  const contrastChecks = useMemo(
    () => evaluateThemeContrast(editingTheme ?? activeTheme),
    [editingTheme, activeTheme],
  )

  const contrastWarnings = useMemo(
    () => contrastChecks.filter((c) => !c.passesAA),
    [contrastChecks],
  )

  const contrastByFgToken = useMemo(() => {
    const map = new Map<string, ThemeContrastCheck>()
    for (const check of contrastChecks) {
      map.set(check.fgToken, check)
    }
    return map
  }, [contrastChecks])

  function applyTheme(theme: ThemeDefinition) {
    if (theme.colorScheme === 'dark') {
      onChangeAppearance({
        ...appearance,
        theme: 'dark',
        darkThemeId: theme.id,
      })
    } else {
      onChangeAppearance({
        ...appearance,
        theme: 'light',
        lightThemeId: theme.id,
      })
    }
  }

  function handleForkAndCustomize(source: ThemeDefinition) {
    const resolvedSource = applyThemeQuickOptions(
      source,
      appearance.themeOptionsById?.[source.id],
    )
    const forked = forkThemeToCustom(resolvedSource)
    setEditingThemeId(forked.id)
    setConfirmDeleteId(null)
    applyTheme(forked)
    setSubTab('customize')
    setThemeFeedback({
      kind: 'success',
      message: `Created custom theme "${forked.name}".`,
    })
  }

  function handleDeleteCustomTheme(theme: CustomThemeRecord) {
    softDeleteCustomTheme(theme.id)
    setConfirmDeleteId(null)
    if (editingThemeId === theme.id) {
      setEditingThemeId(null)
    }
    const nextOptions = { ...appearance.themeOptionsById }
    delete nextOptions[theme.id]
    const nextPatch: Partial<AppSettings['appearance']> = {
      themeOptionsById: nextOptions,
    }
    if (appearance.lightThemeId === theme.id) {
      nextPatch.lightThemeId = DEFAULT_LIGHT_THEME_ID
    }
    if (appearance.darkThemeId === theme.id) {
      nextPatch.darkThemeId = DEFAULT_DARK_THEME_ID
    }
    onChangeAppearance({ ...appearance, ...nextPatch })
    setThemeFeedback({
      kind: 'success',
      message: `Deleted custom theme "${theme.name}".`,
    })
  }

  function updateThemeQuickOptions(
    themeId: string,
    patch: Partial<ThemeQuickOptions>,
  ) {
    const current = appearance.themeOptionsById?.[themeId] ?? {}
    const merged: ThemeQuickOptions = { ...current, ...patch }
    if (!merged.accentColor) delete merged.accentColor
    if (!merged.radius) delete merged.radius
    if (!merged.sidebarStyle || merged.sidebarStyle === 'default') {
      delete merged.sidebarStyle
    }

    const nextMap = { ...appearance.themeOptionsById }
    if (Object.keys(merged).length === 0) {
      delete nextMap[themeId]
    } else {
      nextMap[themeId] = merged
    }
    onChangeAppearance({ ...appearance, themeOptionsById: nextMap })
  }

  function resetThemeQuickOptions(themeId: string) {
    if (!appearance.themeOptionsById?.[themeId]) return
    const nextMap = { ...appearance.themeOptionsById }
    delete nextMap[themeId]
    onChangeAppearance({ ...appearance, themeOptionsById: nextMap })
  }

  function updateEditingTheme(mutator: (draft: CustomThemeRecord) => void) {
    if (!editingTheme) return
    const next = cloneThemeDefinition(editingTheme)
    mutator(next)
    upsertCustomTheme(next)
  }

  function toggleGroup(id: string) {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const subTabs: Array<{
    id: AppearanceSubTab
    label: string
    icon: typeof Palette
  }> = [
    { id: 'themes', label: 'Themes', icon: Palette },
    { id: 'customize', label: 'Customize', icon: SlidersHorizontal },
    { id: 'layout', label: 'Typography & Layout', icon: Type },
    { id: 'snippets', label: 'CSS Snippets', icon: Code2 },
  ]

  const previewTheme = editingTheme ?? activeTheme
  const activeQuickOptions = appearance.themeOptionsById?.[baseActiveTheme.id]
  const activeAccentOptions = getAccentOptionsForTheme(baseActiveTheme)
  const hasQuickOverrides = Boolean(
    activeQuickOptions &&
      (activeQuickOptions.accentColor ||
        activeQuickOptions.radius ||
        activeQuickOptions.sidebarStyle),
  )

  return (
    <div className="space-y-5">
      {/* Sub-tab navigation */}
      <div className="grid grid-cols-4 sm:flex sm:flex-wrap gap-1 rounded-lg bg-muted/50 p-1">
        {subTabs.map((item) => {
          const Icon = item.icon
          const active = subTab === item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={cn(
                'sm:flex-1 min-w-fit flex items-center justify-center gap-1.5 rounded-md px-1.5 sm:px-2.5 py-2 sm:py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                active
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon className="hidden sm:inline size-3.5 shrink-0" />
              {item.id === 'layout' ? (
                <>
                  <span className="sm:hidden">Layout</span>
                  <span className="hidden sm:inline">Typography & Layout</span>
                </>
              ) : item.id === 'snippets' ? (
                <span>
                  CSS<span className="sr-only sm:not-sr-only"> Snippets</span>
                </span>
              ) : (
                <span>{item.label}</span>
              )}
            </button>
          )
        })}
      </div>

      {/* -------------------------------------------------------------------- */}
      {/* 1. THEMES                                                            */}
      {/* -------------------------------------------------------------------- */}
      {subTab === 'themes' && (
        <div className="space-y-5">
          {/* Color Mode & Paired System Slots */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold">Color Mode</span>
              <span className="text-[11px] text-muted-foreground">
                Active:{' '}
                <strong className="text-foreground">{activeTheme.name}</strong>
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['light', 'Light'],
                  ['dark', 'Dark'],
                  ['system', 'System'],
                ] as Array<[ThemeMode, string]>
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() =>
                    onChangeAppearance({ ...appearance, theme: val })
                  }
                  className={cn(
                    'rounded-md border py-2 sm:py-1.5 text-xs font-medium transition-colors cursor-pointer',
                    appearance.theme === val
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background text-muted-foreground hover:bg-accent',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {appearance.theme !== 'system' && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground pt-0.5">
                <span className="min-w-0">
                  Quick toggle pairs{' '}
                  <strong className="text-foreground">
                    {allLightThemes.find((t) => t.id === appearance.lightThemeId)
                      ?.name ?? 'Default Light'}
                  </strong>{' '}
                  &amp;{' '}
                  <strong className="text-foreground">
                    {allDarkThemes.find((t) => t.id === appearance.darkThemeId)
                      ?.name ?? 'Default Dark'}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setShowPairedSlots((p) => !p)}
                  className="text-primary hover:underline cursor-pointer shrink-0 py-0.5"
                >
                  {showPairedSlots ? 'Hide pairing' : 'Change pairing'}
                </button>
              </div>
            )}

            {(appearance.theme === 'system' || showPairedSlots) && (
              <div className="grid sm:grid-cols-2 gap-2.5 pt-1">
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Paired Light Theme
                  </span>
                  <select
                    aria-label="Paired Light Theme"
                    value={appearance.lightThemeId}
                    onChange={(e) =>
                      onChangeAppearance({
                        ...appearance,
                        lightThemeId: e.target.value,
                      })
                    }
                    className="w-full h-10 sm:h-9 rounded-md border bg-background px-2.5 py-1.5 text-base sm:text-xs outline-none focus:ring-2 focus:ring-ring"
                  >
                    {allLightThemes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                        {!t.builtIn ? ' (Custom)' : ''}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Paired Dark Theme
                  </span>
                  <select
                    aria-label="Paired Dark Theme"
                    value={appearance.darkThemeId}
                    onChange={(e) =>
                      onChangeAppearance({
                        ...appearance,
                        darkThemeId: e.target.value,
                      })
                    }
                    className="w-full h-10 sm:h-9 rounded-md border bg-background px-2.5 py-1.5 text-base sm:text-xs outline-none focus:ring-2 focus:ring-ring"
                  >
                    {allDarkThemes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                        {!t.builtIn ? ' (Custom)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>

          {/* Theme Quick Options (per-theme accent, radius, sidebar style without hex editing) */}
          <div className="pt-4 border-t space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold truncate">
                Theme Options · {baseActiveTheme.name}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {hasQuickOverrides && (
                  <button
                    type="button"
                    title="Reset theme options"
                    onClick={() => resetThemeQuickOptions(baseActiveTheme.id)}
                    className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <RotateCcw className="size-3" />
                    <span>Reset</span>
                  </button>
                )}
                {baseActiveTheme.builtIn && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1.5 text-[11px]"
                    onClick={() => handleForkAndCustomize(baseActiveTheme)}
                  >
                    <Copy className="size-3" />
                    <span>Fork &amp; Customize</span>
                  </Button>
                )}
              </div>
            </div>

            {/* Accent swatches */}
            <div className="space-y-2">
              <span className="block text-[11px] font-medium text-muted-foreground">
                Accent Color
              </span>
              {(() => {
                const isPresetAccent = activeAccentOptions.some(
                  (opt) =>
                    opt.color.toLowerCase() ===
                    activeTheme.colors.primary.toLowerCase(),
                )
                const customPickerBg = !isPresetAccent
                  ? (activeQuickOptions?.accentColor ??
                    (!baseActiveTheme.builtIn
                      ? activeTheme.colors.primary
                      : undefined))
                  : undefined
                return (
                  <div className="flex flex-wrap items-center gap-2.5 py-0.5 px-0.5">
                    {activeAccentOptions.map((opt) => {
                      const selected =
                        activeTheme.colors.primary.toLowerCase() ===
                        opt.color.toLowerCase()
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          title={opt.label}
                          aria-label={`Accent ${opt.label}`}
                          onClick={() => {
                            if (!baseActiveTheme.builtIn) {
                              const custom = activeCustomThemes.find(
                                (t) => t.id === baseActiveTheme.id,
                              )
                              if (custom) {
                                upsertCustomTheme(
                                  applyAccentColorToTheme(custom, opt.color),
                                )
                                return
                              }
                            }
                            updateThemeQuickOptions(baseActiveTheme.id, {
                              accentColor: opt.color,
                            })
                          }}
                          className={cn(
                            'size-5 rounded-full border border-foreground/15 transition-shadow cursor-pointer flex items-center justify-center',
                            selected &&
                              'ring-2 ring-ring ring-offset-2 ring-offset-background',
                          )}
                          style={{ backgroundColor: opt.color }}
                        >
                          {selected && (
                            <Check
                              className="size-3"
                              style={{
                                color:
                                  opt.foreground ??
                                  activeTheme.colors.primaryForeground,
                              }}
                            />
                          )}
                        </button>
                      )
                    })}
                    <label
                      title="Custom accent color"
                      className={cn(
                        'relative size-5 rounded-full border border-dashed border-foreground/30 flex items-center justify-center cursor-pointer overflow-hidden hover:border-foreground/60 transition-shadow',
                        !customPickerBg && 'bg-muted/50',
                        customPickerBg &&
                          'border-solid border-foreground/15 ring-2 ring-ring ring-offset-2 ring-offset-background',
                      )}
                      style={
                        customPickerBg
                          ? { backgroundColor: customPickerBg }
                          : undefined
                      }
                    >
                      <Plus
                        className="size-3"
                        style={
                          customPickerBg
                            ? { color: activeTheme.colors.primaryForeground }
                            : undefined
                        }
                      />
                      <input
                        type="color"
                        aria-label="Custom accent color picker"
                        value={cssColorToHex(
                          activeTheme.colors.primary,
                          '#10b981',
                        )}
                        onChange={(e) => {
                          const nextColor = e.target.value
                          if (!baseActiveTheme.builtIn) {
                            const custom = activeCustomThemes.find(
                              (t) => t.id === baseActiveTheme.id,
                            )
                            if (custom) {
                              upsertCustomTheme(
                                applyAccentColorToTheme(custom, nextColor),
                              )
                              return
                            }
                          }
                          updateThemeQuickOptions(baseActiveTheme.id, {
                            accentColor: nextColor,
                          })
                        }}
                        className="absolute inset-0 opacity-0 cursor-pointer"
                      />
                    </label>
                  </div>
                )
              })()}
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="block text-[11px] font-medium text-muted-foreground">
                  Corner Radius
                </span>
                <div className="inline-flex flex-wrap rounded-lg bg-muted/50 p-0.5">
                  {RADIUS_PRESETS.map((rp) => {
                    const selected = activeTheme.radius === rp.value
                    return (
                      <button
                        key={rp.value}
                        type="button"
                        onClick={() => {
                          if (!baseActiveTheme.builtIn) {
                            const custom = activeCustomThemes.find(
                              (t) => t.id === baseActiveTheme.id,
                            )
                            if (custom) {
                              upsertCustomTheme({ ...custom, radius: rp.value })
                              return
                            }
                          }
                          updateThemeQuickOptions(baseActiveTheme.id, {
                            radius: rp.value,
                          })
                        }}
                        className={cn(
                          'rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer transition-all',
                          selected
                            ? 'bg-background text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {rp.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-[11px] font-medium text-muted-foreground">
                  Sidebar Surface
                </span>
                <div className="inline-flex flex-wrap rounded-lg bg-muted/50 p-0.5">
                  {SIDEBAR_STYLE_OPTIONS.map((opt) => {
                    const currentStyle =
                      activeQuickOptions?.sidebarStyle ?? 'default'
                    const selected = currentStyle === opt.value
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          updateThemeQuickOptions(baseActiveTheme.id, {
                            sidebarStyle: opt.value,
                          })
                        }
                        className={cn(
                          'rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-all',
                          selected
                            ? 'bg-background text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {opt.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>

          {themeFeedback && (
            <div
              className={cn(
                'rounded-md border px-3 py-2 text-xs',
                themeFeedback.kind === 'error'
                  ? 'border-destructive/40 bg-destructive/10 text-destructive'
                  : 'border-success/40 bg-success/10 text-success',
              )}
            >
              {themeFeedback.message}
            </div>
          )}

          {/* Custom Themes (promoted above presets when user has created any) */}
          {activeCustomThemes.length > 0 && (
            <div className="pt-4 border-t space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold">
                  Your Custom Themes ({activeCustomThemes.length})
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1.5 text-xs"
                    onClick={() => handleForkAndCustomize(activeTheme)}
                  >
                    <Plus className="size-3.5" />
                    <span>Fork Active</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1.5 text-xs"
                    onClick={() => themeImportRef.current?.click()}
                  >
                    <Upload className="size-3.5" />
                    <span>Import JSON</span>
                  </Button>
                </div>
              </div>

              <div className="divide-y rounded-lg border bg-card/30">
                {activeCustomThemes.map((ct) => {
                  const isActive = activeTheme.id === ct.id
                  const isConfirming = confirmDeleteId === ct.id
                  return (
                    <div
                      key={ct.id}
                      className={cn(
                        'flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 transition-colors',
                        isActive && 'bg-accent/30',
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex items-center -space-x-1 shrink-0">
                          {[
                            ct.colors.background,
                            ct.colors.sidebar,
                            ct.colors.primary,
                            ct.study.ratingGood,
                          ].map((c, idx) => (
                            <span
                              key={idx}
                              className="size-3.5 rounded-full border border-foreground/15"
                              style={{ backgroundColor: c }}
                            />
                          ))}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold truncate">
                              {ct.name}
                            </span>
                            {isActive && (
                              <span className="rounded bg-primary/15 text-primary px-1.5 py-0.2 text-[10px] font-medium">
                                Active
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-muted-foreground capitalize">
                            {ct.colorScheme}
                            {ct.basedOn ? ` · Based on ${ct.basedOn}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {isConfirming ? (
                          <>
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              className="h-7 px-2 text-[11px]"
                              onClick={() => handleDeleteCustomTheme(ct)}
                            >
                              Confirm Delete
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-[11px]"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <>
                            {!isActive && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 px-2 text-[11px]"
                                onClick={() => applyTheme(ct)}
                              >
                                Apply
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-[11px]"
                              onClick={() => {
                                setEditingThemeId(ct.id)
                                setConfirmDeleteId(null)
                                setSubTab('customize')
                              }}
                            >
                              Edit
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-7"
                              title="Duplicate theme"
                              onClick={() => handleForkAndCustomize(ct)}
                            >
                              <Copy className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-7"
                              title="Export theme JSON"
                              onClick={() => {
                                const slug =
                                  ct.name
                                    .toLowerCase()
                                    .replace(/[^a-z0-9]+/g, '-')
                                    .replace(/^-|-$/g, '') || 'custom-theme'
                                triggerFileDownload(
                                  `${slug}.opencard-theme.json`,
                                  serializeThemeExportJson(ct),
                                  'application/json;charset=utf-8',
                                )
                              }}
                            >
                              <Download className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-7 text-destructive hover:text-destructive"
                              aria-label={`Delete ${ct.name}`}
                              title="Delete custom theme"
                              onClick={() => setConfirmDeleteId(ct.id)}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Built-in Presets */}
          <div className="pt-4 border-t space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold">
                Curated Presets ({BUILTIN_THEMES.length})
              </span>
              <div className="flex items-center gap-2">
                {activeCustomThemes.length === 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1.5 text-xs"
                    onClick={() => themeImportRef.current?.click()}
                  >
                    <Upload className="size-3.5" />
                    <span>Import JSON</span>
                  </Button>
                )}
                <div className="inline-flex rounded-md border bg-background p-0.5 gap-0.5">
                  {(['all', 'light', 'dark'] as const).map((filter) => (
                    <button
                      key={filter}
                      type="button"
                      onClick={() => setPresetFilter(filter)}
                      className={cn(
                        'rounded px-2 py-0.5 text-[11px] font-medium capitalize cursor-pointer',
                        presetFilter === filter
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {filter}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {filteredBuiltins.map((preset) => {
                const isActive = activeTheme.id === preset.id
                const isPaired =
                  (preset.colorScheme === 'light' &&
                    appearance.lightThemeId === preset.id) ||
                  (preset.colorScheme === 'dark' &&
                    appearance.darkThemeId === preset.id)
                const resolvedPreset = applyThemeQuickOptions(
                  preset,
                  appearance.themeOptionsById?.[preset.id],
                )
                return (
                  <ThemePreviewCard
                    key={preset.id}
                    theme={resolvedPreset}
                    isActive={isActive}
                    slotBadge={
                      isActive
                        ? 'Active'
                        : isPaired
                          ? `Paired ${preset.colorScheme}`
                          : preset.colorScheme
                    }
                    onApply={() => applyTheme(preset)}
                    onFork={() => handleForkAndCustomize(preset)}
                  />
                )
              })}
            </div>
          </div>

          <input
            ref={themeImportRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (!file) return
              setThemeFeedback(null)
              try {
                const raw = await file.text()
                const res = parseAndValidateThemeImportJson(raw)
                if (!res.ok) {
                  setThemeFeedback({ kind: 'error', message: res.error })
                  return
                }
                const created = forkThemeToCustom(res.theme, res.theme.name)
                setEditingThemeId(created.id)
                applyTheme(created)
                setThemeFeedback({
                  kind: 'success',
                  message: `Imported custom theme "${created.name}".`,
                })
              } catch {
                setThemeFeedback({
                  kind: 'error',
                  message: 'Failed to read theme JSON file.',
                })
              } finally {
                e.target.value = ''
              }
            }}
          />
        </div>
      )}

      {/* -------------------------------------------------------------------- */}
      {/* 2. CUSTOMIZE                                                         */}
      {/* -------------------------------------------------------------------- */}
      {subTab === 'customize' && (
        <div className="space-y-4">
          {/* Live Preview Strip */}
          <div className="sticky top-0 z-10 rounded-lg border bg-popover/95 backdrop-blur-xs p-2.5 shadow-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Sparkles className="size-3.5 text-primary shrink-0" />
                <span className="text-xs font-semibold truncate">
                  Preview · {previewTheme.name}
                </span>
                {editingTheme && editingTheme.id !== activeTheme.id && (
                  <span className="rounded bg-muted px-1.5 py-0.2 text-[10px] font-medium text-muted-foreground shrink-0">
                    Not active
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowContrastDetails((p) => !p)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium cursor-pointer',
                  contrastWarnings.length === 0
                    ? 'border-success/40 bg-success/10 text-success'
                    : 'border-warning/50 bg-warning/15 text-warning',
                )}
              >
                {contrastWarnings.length > 0 && (
                  <AlertTriangle className="size-3" />
                )}
                <span>
                  {contrastWarnings.length === 0
                    ? `WCAG AA OK (${contrastChecks.length}/${contrastChecks.length})`
                    : `${contrastWarnings.length} Contrast Warning${contrastWarnings.length === 1 ? '' : 's'}`}
                </span>
              </button>
            </div>

            <div
              className="rounded-md border overflow-hidden flex text-xs"
              style={{
                backgroundColor: previewTheme.colors.background,
                color: previewTheme.colors.foreground,
                borderColor: previewTheme.colors.border,
                borderRadius: previewTheme.radius,
              }}
            >
              <div
                className="w-24 shrink-0 border-r p-2 space-y-1 hidden sm:block"
                style={{
                  backgroundColor: previewTheme.colors.sidebar,
                  color: previewTheme.colors.sidebarForeground,
                  borderColor: previewTheme.colors.sidebarBorder,
                }}
              >
                <div className="text-[10px] font-semibold opacity-90">
                  openCard
                </div>
                <div
                  className="rounded px-1.5 py-0.5 text-[10px] truncate"
                  style={{
                    backgroundColor: previewTheme.colors.accent,
                    color: previewTheme.colors.accentForeground,
                  }}
                >
                  Biology
                </div>
              </div>

              <div className="flex-1 p-2 flex flex-wrap items-center justify-between gap-2 min-w-0">
                <div className="flex flex-wrap items-center gap-1 text-[11px]">
                  <span>Mitochondria</span>
                  <span
                    className="rounded px-1 py-0.5"
                    style={{
                      backgroundColor: previewTheme.highlights.yellow.inlineBg,
                      color: previewTheme.highlights.yellow.inlineFg,
                    }}
                  >
                    make
                  </span>
                  <span
                    className="rounded border border-dashed px-1.5 py-0.5 text-[10px]"
                    style={{
                      backgroundColor: previewTheme.study.clozeBg,
                      color: previewTheme.study.clozeFg,
                      borderColor: previewTheme.study.clozeBorder,
                    }}
                  >
                    …
                  </span>
                  <span
                    className="rounded border px-1.5 py-0.5 text-[10px]"
                    style={{
                      backgroundColor: previewTheme.study.clozeRevealedBg,
                      color: previewTheme.study.clozeRevealedFg,
                      borderColor: previewTheme.study.clozeRevealedBorder,
                    }}
                  >
                    ATP
                  </span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {(
                    [
                      ['Forgot', previewTheme.study.ratingForgot],
                      ['Hard', previewTheme.study.ratingHard],
                      ['Good', previewTheme.study.ratingGood],
                      ['Easy', previewTheme.study.ratingEasy],
                    ] as const
                  ).map(([lbl, col]) => (
                    <span
                      key={lbl}
                      className="rounded border px-1.5 py-0.5 text-[9px] font-semibold"
                      style={{
                        borderColor: col,
                        color: col,
                        backgroundColor: previewTheme.colors.card,
                      }}
                    >
                      {lbl}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {showContrastDetails && (
              <div className="grid sm:grid-cols-2 gap-1.5 pt-1 max-h-40 overflow-y-auto">
                {contrastChecks.map((check) => (
                  <div
                    key={check.id}
                    className="flex items-center justify-between rounded border bg-background/70 px-2 py-1 text-[11px]"
                  >
                    <span className="truncate">{check.label}</span>
                    <span
                      className={cn(
                        'font-mono font-medium tabular-nums shrink-0',
                        check.passesAA ? 'text-success' : 'text-warning',
                      )}
                    >
                      {check.ratio !== null ? `${check.ratio.toFixed(1)}:1` : '—'}{' '}
                      ({check.grade})
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {!editingTheme ? (
            <div className="py-6 text-center space-y-3">
              <p className="text-xs text-muted-foreground">
                <strong>{activeTheme.name}</strong> is a built-in preset. Fork
                it into a custom theme to customize tokens, or pick an existing
                custom theme.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => handleForkAndCustomize(baseActiveTheme)}
                >
                  <Copy className="size-3.5" />
                  <span>
                    Fork &amp; Customize &ldquo;{activeTheme.name}&rdquo;
                  </span>
                </Button>
                {activeCustomThemes.length > 0 && (
                  <select
                    aria-label="Edit existing custom theme"
                    value=""
                    onChange={(e) => {
                      const found = activeCustomThemes.find(
                        (t) => t.id === e.target.value,
                      )
                      if (found) {
                        setEditingThemeId(found.id)
                        setConfirmDeleteId(null)
                      }
                    }}
                    className="h-9 sm:h-8 rounded-md border bg-background px-2.5 py-1.5 text-base sm:text-xs outline-none"
                  >
                    <option value="" disabled>
                      Or pick a custom theme...
                    </option>
                    {activeCustomThemes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Custom Theme Header & Actions */}
              <div className="space-y-3 pb-3 border-b">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="text-xs font-semibold">
                      Editing Custom Theme
                    </span>
                    {activeCustomThemes.length > 1 && (
                      <select
                        aria-label="Switch custom theme to edit"
                        value={editingTheme.id}
                        onChange={(e) => {
                          setEditingThemeId(e.target.value)
                          setConfirmDeleteId(null)
                        }}
                        className="h-9 sm:h-8 rounded-md border bg-background px-2 py-1 text-base sm:text-[11px] outline-none"
                      >
                        {activeCustomThemes.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {editingTheme.id !== activeTheme.id && (
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 sm:h-7 gap-1 text-[11px]"
                        onClick={() => applyTheme(editingTheme)}
                      >
                        <Check className="size-3" />
                        <span>Apply Theme</span>
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 sm:h-7 gap-1 text-[11px]"
                      onClick={() => {
                        const base = getBasePresetForTheme(editingTheme)
                        updateEditingTheme((draft) => {
                          draft.radius = base.radius
                          draft.colors = { ...base.colors }
                          draft.study = { ...base.study }
                          draft.highlights = cloneThemeDefinition(base).highlights
                          draft.charts = { ...base.charts }
                          delete draft.layout
                        })
                      }}
                    >
                      <RotateCcw className="size-3" />
                      <span>Reset</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 sm:h-7 gap-1 text-[11px]"
                      onClick={() => {
                        const slug =
                          editingTheme.name
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/g, '-')
                            .replace(/^-|-$/g, '') || 'custom-theme'
                        triggerFileDownload(
                          `${slug}.opencard-theme.json`,
                          serializeThemeExportJson(editingTheme),
                          'application/json;charset=utf-8',
                        )
                      }}
                    >
                      <Download className="size-3" />
                      <span>Export</span>
                    </Button>

                    {confirmDeleteId === editingTheme.id ? (
                      <>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          className="h-8 sm:h-7 px-2 text-[11px]"
                          onClick={() => handleDeleteCustomTheme(editingTheme)}
                        >
                          Confirm Delete
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 sm:h-7 px-2 text-[11px]"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 sm:h-7 gap-1 text-[11px] text-destructive hover:text-destructive border-destructive/30 hover:bg-destructive/10"
                        onClick={() => setConfirmDeleteId(editingTheme.id)}
                      >
                        <Trash2 className="size-3" />
                        <span>Delete</span>
                      </Button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[1fr_1.35fr_110px] gap-2.5">
                  <label className="space-y-1">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      Theme Name
                    </span>
                    <input
                      value={editingTheme.name}
                      onChange={(e) =>
                        updateEditingTheme((draft) => {
                          draft.name = e.target.value
                        })
                      }
                      className="w-full h-9 sm:h-8 rounded-md border bg-background px-2.5 text-base sm:text-xs outline-none focus:ring-2 focus:ring-ring"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      Description
                    </span>
                    <input
                      value={editingTheme.description ?? ''}
                      placeholder="Optional note..."
                      onChange={(e) =>
                        updateEditingTheme((draft) => {
                          draft.description = e.target.value || undefined
                        })
                      }
                      className="w-full h-9 sm:h-8 rounded-md border bg-background px-2.5 text-base sm:text-xs outline-none focus:ring-2 focus:ring-ring"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      Base Polarity
                    </span>
                    <select
                      value={editingTheme.colorScheme}
                      onChange={(e) => {
                        const nextScheme = e.target.value as ThemeColorScheme
                        updateEditingTheme((draft) => {
                          draft.colorScheme = nextScheme
                        })
                        if (editingTheme.id === activeTheme.id) {
                          onChangeAppearance({
                            ...appearance,
                            theme: nextScheme,
                            ...(nextScheme === 'dark'
                              ? { darkThemeId: editingTheme.id }
                              : { lightThemeId: editingTheme.id }),
                          })
                        }
                      }}
                      className="w-full h-9 sm:h-8 rounded-md border bg-background px-2 text-base sm:text-xs outline-none focus:ring-2 focus:ring-ring"
                    >
                      <option value="light">Light</option>
                      <option value="dark">Dark</option>
                    </select>
                  </label>
                </div>

                {/* 1-click accent & radius bar inside Customize */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-2.5 py-0.5 px-0.5">
                    <span className="text-[11px] text-muted-foreground mr-0.5">
                      Quick Accent:
                    </span>
                    {getAccentOptionsForTheme(editingTheme).map((opt) => {
                      const selected =
                        editingTheme.colors.primary.toLowerCase() ===
                        opt.color.toLowerCase()
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          title={opt.label}
                          onClick={() => {
                            const updated = applyAccentColorToTheme(
                              editingTheme,
                              opt.color,
                            )
                            upsertCustomTheme(updated)
                          }}
                          className={cn(
                            'size-5 rounded-full border border-foreground/15 cursor-pointer transition-shadow',
                            selected &&
                              'ring-2 ring-ring ring-offset-2 ring-offset-background',
                          )}
                          style={{ backgroundColor: opt.color }}
                        />
                      )
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-muted-foreground">
                      Radius:
                    </span>
                    <div className="inline-flex flex-wrap rounded-lg bg-muted/50 p-0.5">
                      {RADIUS_PRESETS.map((rp) => (
                        <button
                          key={rp.value}
                          type="button"
                          onClick={() =>
                            updateEditingTheme((draft) => {
                              draft.radius = rp.value
                            })
                          }
                          className={cn(
                            'rounded-md px-2 py-0.5 text-[10px] font-medium cursor-pointer transition-all',
                            editingTheme.radius === rp.value
                              ? 'bg-background text-foreground shadow-xs'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {rp.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Flat Collapsible Token Sections */}
              {SURFACE_TOKEN_GROUPS.map((group) => {
                const isOpen = openGroups[group.id] ?? false
                const base = getBasePresetForTheme(editingTheme)
                const modifiedCount = group.tokens.filter(
                  (t) =>
                    resolveSurfaceTokenValue(editingTheme, t.key).trim() !==
                    resolveSurfaceTokenValue(base, t.key).trim(),
                ).length
                return (
                  <div key={group.id} className="border-b pb-1">
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.id)}
                      className="w-full flex items-center justify-between py-2 text-xs font-semibold hover:text-primary transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span>{group.title}</span>
                        {modifiedCount > 0 && (
                          <span className="rounded bg-primary/12 text-primary px-1.5 py-0.2 text-[10px] font-medium tabular-nums">
                            {modifiedCount} edited
                          </span>
                        )}
                      </div>
                      {isOpen ? (
                        <ChevronDown className="size-3.5 text-muted-foreground" />
                      ) : (
                        <ChevronRight className="size-3.5 text-muted-foreground" />
                      )}
                    </button>
                    {isOpen && (
                      <div className="grid sm:grid-cols-2 gap-x-4 gap-y-0.5 pt-1 pb-2.5">
                        {group.tokens.map((tok) => (
                          <ColorTokenControl
                            key={tok.key}
                            label={tok.label}
                            value={resolveSurfaceTokenValue(editingTheme, tok.key)}
                            baseValue={resolveSurfaceTokenValue(base, tok.key)}
                            contrastCheck={contrastByFgToken.get(tok.key)}
                            onChange={(val) =>
                              updateEditingTheme((draft) => {
                                draft.colors[tok.key] = val
                              })
                            }
                            onReset={() =>
                              updateEditingTheme((draft) => {
                                draft.colors[tok.key] = resolveSurfaceTokenValue(
                                  base,
                                  tok.key,
                                )
                              })
                            }
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}

              {/* Study & Flashcard Tokens */}
              <div className="border-b pb-1">
                <button
                  type="button"
                  onClick={() => toggleGroup('study')}
                  className="w-full flex items-center justify-between py-2 text-xs font-semibold hover:text-primary transition-colors cursor-pointer"
                >
                  <span>Study &amp; Flashcard Tokens</span>
                  {openGroups.study ? (
                    <ChevronDown className="size-3.5 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="size-3.5 text-muted-foreground" />
                  )}
                </button>
                {openGroups.study && (
                  <div className="grid sm:grid-cols-2 gap-x-4 gap-y-0.5 pt-1 pb-2.5">
                    {STUDY_TOKEN_LABELS.map((tok) => {
                      const base = getBasePresetForTheme(editingTheme)
                      return (
                        <ColorTokenControl
                          key={tok.key}
                          label={tok.label}
                          value={editingTheme.study[tok.key]}
                          baseValue={base.study[tok.key]}
                          contrastCheck={contrastByFgToken.get(tok.key)}
                          onChange={(val) =>
                            updateEditingTheme((draft) => {
                              draft.study[tok.key] = val
                            })
                          }
                          onReset={() =>
                            updateEditingTheme((draft) => {
                              draft.study[tok.key] = base.study[tok.key]
                            })
                          }
                        />
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Highlights */}
              <div className="border-b pb-1">
                <button
                  type="button"
                  onClick={() => toggleGroup('highlights')}
                  className="w-full flex items-center justify-between py-2 text-xs font-semibold hover:text-primary transition-colors cursor-pointer"
                >
                  <span>Text &amp; Block Highlight Palette</span>
                  {openGroups.highlights ? (
                    <ChevronDown className="size-3.5 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="size-3.5 text-muted-foreground" />
                  )}
                </button>
                {openGroups.highlights && (
                  <div className="space-y-3 pt-1.5 pb-3">
                    {HIGHLIGHT_COLORS.map((cfg) => {
                      const base = getBasePresetForTheme(editingTheme)
                      const tok = editingTheme.highlights[cfg.id]
                      const baseTok = base.highlights[cfg.id]
                      const fields: Array<{
                        subKey: keyof ThemeHighlightToken
                        label: string
                      }> = [
                        { subKey: 'swatch', label: 'Swatch' },
                        { subKey: 'inlineBg', label: 'Inline Bg' },
                        { subKey: 'inlineFg', label: 'Inline Text' },
                        { subKey: 'blockBg', label: 'Block Wash' },
                      ]
                      return (
                        <div key={cfg.id} className="space-y-1">
                          <div className="flex items-center gap-2 px-2">
                            <span
                              className="size-2.5 rounded-full"
                              style={{ backgroundColor: tok.swatch }}
                            />
                            <span className="text-[11px] font-semibold">
                              {cfg.label}
                            </span>
                            <span
                              className="rounded px-1.5 py-0.2 text-[10px]"
                              style={{
                                backgroundColor: tok.inlineBg,
                                color: tok.inlineFg,
                              }}
                            >
                              Sample
                            </span>
                          </div>
                          <div className="grid sm:grid-cols-2 gap-x-4 gap-y-0.5">
                            {fields.map((f) => (
                              <ColorTokenControl
                                key={f.subKey}
                                label={`${cfg.label} ${f.label}`}
                                value={tok[f.subKey]}
                                baseValue={baseTok[f.subKey]}
                                contrastCheck={
                                  f.subKey === 'inlineFg'
                                    ? contrastByFgToken.get(
                                        `highlights.${cfg.id}.inlineFg`,
                                      )
                                    : undefined
                                }
                                onChange={(val) =>
                                  updateEditingTheme((draft) => {
                                    draft.highlights[cfg.id][f.subKey] = val
                                  })
                                }
                                onReset={() =>
                                  updateEditingTheme((draft) => {
                                    draft.highlights[cfg.id][f.subKey] =
                                      baseTok[f.subKey]
                                  })
                                }
                              />
                            ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Charts */}
              <div className="border-b pb-1">
                <button
                  type="button"
                  onClick={() => toggleGroup('charts')}
                  className="w-full flex items-center justify-between py-2 text-xs font-semibold hover:text-primary transition-colors cursor-pointer"
                >
                  <span>Analytics Chart Colors</span>
                  {openGroups.charts ? (
                    <ChevronDown className="size-3.5 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="size-3.5 text-muted-foreground" />
                  )}
                </button>
                {openGroups.charts && (
                  <div className="grid sm:grid-cols-2 gap-x-4 gap-y-0.5 pt-1 pb-2.5">
                    {CHART_TOKEN_LABELS.map((tok) => {
                      const base = getBasePresetForTheme(editingTheme)
                      return (
                        <ColorTokenControl
                          key={tok.key}
                          label={tok.label}
                          value={editingTheme.charts[tok.key]}
                          baseValue={base.charts[tok.key]}
                          onChange={(val) =>
                            updateEditingTheme((draft) => {
                              draft.charts[tok.key] = val
                            })
                          }
                          onReset={() =>
                            updateEditingTheme((draft) => {
                              draft.charts[tok.key] = base.charts[tok.key]
                            })
                          }
                        />
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Theme Layout Overrides */}
              <div className="pb-1">
                <button
                  type="button"
                  onClick={() => toggleGroup('radiusLayout')}
                  className="w-full flex items-center justify-between py-2 text-xs font-semibold hover:text-primary transition-colors cursor-pointer"
                >
                  <span>Theme-Specific Typography &amp; Density Overrides</span>
                  {openGroups.radiusLayout ? (
                    <ChevronDown className="size-3.5 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="size-3.5 text-muted-foreground" />
                  )}
                </button>
                {openGroups.radiusLayout && (
                  <div className="space-y-2.5 pt-1.5 pb-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-muted-foreground">
                        Override global font or density only when this theme is
                        active.
                      </span>
                      {editingTheme.layout && (
                        <button
                          type="button"
                          onClick={() =>
                            updateEditingTheme((draft) => {
                              delete draft.layout
                            })
                          }
                          className="text-[11px] text-primary hover:underline cursor-pointer"
                        >
                          Clear overrides
                        </button>
                      )}
                    </div>
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      <label className="space-y-1">
                        <span className="text-[11px] text-muted-foreground">
                          Theme Editor Font
                        </span>
                        <select
                          value={editingTheme.layout?.editorFont ?? ''}
                          onChange={(e) =>
                            updateEditingTheme((draft) => {
                              const val = e.target.value
                              draft.layout = {
                                ...draft.layout,
                                editorFont: val || undefined,
                              }
                            })
                          }
                          className="w-full h-10 sm:h-9 rounded-md border bg-background px-2 py-1.5 text-base sm:text-xs outline-none"
                        >
                          <option value="">Inherit global</option>
                          {getFontOptionsForCategory('editor').map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1">
                        <span className="text-[11px] text-muted-foreground">
                          Theme Density
                        </span>
                        <select
                          value={editingTheme.layout?.density ?? ''}
                          onChange={(e) =>
                            updateEditingTheme((draft) => {
                              const val = e.target.value as EditorDensity | ''
                              draft.layout = {
                                ...draft.layout,
                                density: val || undefined,
                              }
                            })
                          }
                          className="w-full h-10 sm:h-9 rounded-md border bg-background px-2 py-1.5 text-base sm:text-xs outline-none"
                        >
                          <option value="">Inherit global</option>
                          <option value="compact">Compact</option>
                          <option value="comfortable">Comfortable</option>
                          <option value="large">Large</option>
                        </select>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* -------------------------------------------------------------------- */}
      {/* 3. TYPOGRAPHY & LAYOUT                                               */}
      {/* -------------------------------------------------------------------- */}
      {subTab === 'layout' && (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3 pb-3 border-b">
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-semibold">
                Allow online Google Fonts
              </div>
              <p className="text-[11px] text-muted-foreground">
                Off by default for zero external requests. Enable to load
                selected Google Fonts when online.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={appearance.allowOnlineFonts}
              aria-label="Allow online Google Fonts"
              onClick={() =>
                onChangeAppearance({
                  ...appearance,
                  allowOnlineFonts: !appearance.allowOnlineFonts,
                })
              }
              className={cn(
                'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer',
                appearance.allowOnlineFonts
                  ? 'bg-primary border-primary'
                  : 'bg-muted border-border',
              )}
            >
              <span
                className={cn(
                  'inline-block size-3.5 rounded-full bg-background transition-transform',
                  appearance.allowOnlineFonts
                    ? 'translate-x-4'
                    : 'translate-x-0.5',
                )}
              />
            </button>
          </div>

          <div className="grid sm:grid-cols-3 gap-3 pb-4 border-b">
            <FontSelector
              label="UI Font"
              category="ui"
              value={appearance.uiFont}
              allowOnlineFonts={appearance.allowOnlineFonts}
              onChange={(uiFont) =>
                onChangeAppearance({ ...appearance, uiFont })
              }
            />
            <FontSelector
              label="Editor Font"
              category="editor"
              value={appearance.editorFont}
              allowOnlineFonts={appearance.allowOnlineFonts}
              onChange={(editorFont) =>
                onChangeAppearance({
                  ...appearance,
                  editorFont,
                  font: fontIdToLegacyEditorFont(editorFont),
                })
              }
            />
            <FontSelector
              label="Monospace Font"
              category="mono"
              value={appearance.monoFont}
              allowOnlineFonts={appearance.allowOnlineFonts}
              onChange={(monoFont) =>
                onChangeAppearance({ ...appearance, monoFont })
              }
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4 pb-4 border-b">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium">Base Editor Size</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                    {appearance.baseFontSizePx !== null
                      ? `${appearance.baseFontSizePx}px`
                      : 'Auto'}
                  </span>
                  {appearance.baseFontSizePx !== null && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeAppearance({
                          ...appearance,
                          baseFontSizePx: null,
                        })
                      }
                      className="text-[10px] text-primary hover:underline cursor-pointer"
                    >
                      Auto
                    </button>
                  )}
                </div>
              </div>
              <input
                type="range"
                min={12}
                max={22}
                step={1}
                aria-label="Base Editor Size"
                value={appearance.baseFontSizePx ?? 15}
                onChange={(e) =>
                  onChangeAppearance({
                    ...appearance,
                    baseFontSizePx: Number(e.target.value),
                  })
                }
                className="w-full accent-primary cursor-pointer"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium">Editor Line Height</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                    {appearance.lineHeight !== null
                      ? appearance.lineHeight.toFixed(2)
                      : 'Auto'}
                  </span>
                  {appearance.lineHeight !== null && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeAppearance({ ...appearance, lineHeight: null })
                      }
                      className="text-[10px] text-primary hover:underline cursor-pointer"
                    >
                      Auto
                    </button>
                  )}
                </div>
              </div>
              <input
                type="range"
                min={1.25}
                max={2.1}
                step={0.05}
                aria-label="Editor Line Height"
                value={appearance.lineHeight ?? 1.65}
                onChange={(e) =>
                  onChangeAppearance({
                    ...appearance,
                    lineHeight: Number(e.target.value),
                  })
                }
                className="w-full accent-primary cursor-pointer"
              />
            </div>
          </div>

          <div className="space-y-2 pb-4 border-b">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium">Editor Max Width</span>
              <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                {appearance.editorMaxWidthPx === 0
                  ? 'Full Width'
                  : `${appearance.editorMaxWidthPx}px`}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { label: 'Narrow', value: 640 },
                { label: 'Standard', value: 768 },
                { label: 'Wide', value: 960 },
                { label: 'Full', value: 0 },
              ].map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() =>
                    onChangeAppearance({
                      ...appearance,
                      editorMaxWidthPx: opt.value,
                    })
                  }
                  className={cn(
                    'rounded-md border py-2 sm:py-1.5 text-xs font-medium transition-colors cursor-pointer',
                    appearance.editorMaxWidthPx === opt.value
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background text-muted-foreground hover:bg-accent',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-muted-foreground">
              Editor Density
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['compact', 'Compact'],
                  ['comfortable', 'Comfortable'],
                  ['large', 'Large'],
                ] as Array<[EditorDensity, string]>
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() =>
                    onChangeAppearance({ ...appearance, density: val })
                  }
                  className={cn(
                    'rounded-md border px-2 py-2 text-xs font-medium transition-colors cursor-pointer truncate',
                    appearance.density === val
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background text-muted-foreground hover:bg-accent',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-muted-foreground">
              Outliner Indentation
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(['compact', 'standard', 'wide'] as OutlinerIndent[]).map(
                (val) => {
                  const preset = OUTLINER_INDENT_VARS[val]
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() =>
                        onChangeAppearance({ ...appearance, indentWidth: val })
                      }
                      className={cn(
                        'rounded-md border px-3 sm:px-2 py-2 text-xs font-medium transition-colors cursor-pointer flex sm:flex-col items-center justify-between sm:justify-center gap-1 sm:gap-0.5',
                        appearance.indentWidth === val
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background text-muted-foreground hover:bg-accent',
                      )}
                    >
                      <span>{preset.label}</span>
                      <span
                        className={cn(
                          'text-[10px] font-normal',
                          appearance.indentWidth === val
                            ? 'text-primary-foreground/80'
                            : 'text-muted-foreground/80',
                        )}
                      >
                        {preset.description}
                      </span>
                    </button>
                  )
                },
              )}
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-muted-foreground">
              Bullet Dots
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(['off', 'nested', 'always'] as BulletDotsMode[]).map((val) => {
                const option = BULLET_DOTS_OPTIONS[val]
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() =>
                      onChangeAppearance({ ...appearance, bulletDots: val })
                    }
                    className={cn(
                      'rounded-md border px-3 sm:px-2 py-2 text-xs font-medium transition-colors cursor-pointer flex sm:flex-col items-center justify-between sm:justify-center gap-1 sm:gap-0.5',
                      appearance.bulletDots === val
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background text-muted-foreground hover:bg-accent',
                    )}
                  >
                    <span>{option.label}</span>
                    <span
                      className={cn(
                        'text-[10px] font-normal',
                        appearance.bulletDots === val
                          ? 'text-primary-foreground/80'
                          : 'text-muted-foreground/80',
                      )}
                    >
                      {option.description}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-muted-foreground">
              Bottom Insert Toolbar
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(['focused', 'always', 'off'] as InsertToolbarMode[]).map(
                (val) => {
                  const option = INSERT_TOOLBAR_OPTIONS[val]
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() =>
                        onChangeAppearance({
                          ...appearance,
                          insertToolbarMode: val,
                        })
                      }
                      className={cn(
                        'rounded-md border px-3 sm:px-2 py-2 text-xs font-medium transition-colors cursor-pointer flex sm:flex-col items-center justify-between sm:justify-center gap-1 sm:gap-0.5',
                        appearance.insertToolbarMode === val
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background text-muted-foreground hover:bg-accent',
                      )}
                    >
                      <span>{option.label}</span>
                      <span
                        className={cn(
                          'text-[10px] font-normal',
                          appearance.insertToolbarMode === val
                            ? 'text-primary-foreground/80'
                            : 'text-muted-foreground/80',
                        )}
                      >
                        {option.description}
                      </span>
                    </button>
                  )
                },
              )}
            </div>
          </div>
        </div>
      )}

      {/* -------------------------------------------------------------------- */}
      {/* 4. CSS SNIPPETS                                                      */}
      {/* -------------------------------------------------------------------- */}
      {subTab === 'snippets' && (
        <div className="space-y-4">
          <div
            className={cn(
              'rounded-lg border p-3 space-y-2',
              appearance.snippetsSafeMode || urlSafeMode
                ? 'border-warning/50 bg-warning/10'
                : 'bg-card/30',
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldAlert className="size-4 text-warning shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">
                    Safe Mode (Disable All CSS Snippets)
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Temporarily bypasses all custom CSS without deleting your
                    snippets. Append{' '}
                    <code className="font-mono">?safe-mode=1</code> to the URL
                    if custom CSS ever hides controls.
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={appearance.snippetsSafeMode}
                aria-label="Safe Mode Disable All Snippets"
                onClick={() =>
                  onChangeAppearance({
                    ...appearance,
                    snippetsSafeMode: !appearance.snippetsSafeMode,
                  })
                }
                className={cn(
                  'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer',
                  appearance.snippetsSafeMode
                    ? 'bg-warning border-warning'
                    : 'bg-muted border-border',
                )}
              >
                <span
                  className={cn(
                    'inline-block size-3.5 rounded-full bg-background transition-transform',
                    appearance.snippetsSafeMode
                      ? 'translate-x-4'
                      : 'translate-x-0.5',
                  )}
                />
              </button>
            </div>

            {urlSafeMode && onExitUrlSafeMode && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-warning/30 text-[11px]">
                <span>URL Safe Mode (?safe-mode=1) is currently active.</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 sm:h-6 px-2.5 sm:px-2 text-[11px]"
                  onClick={onExitUrlSafeMode}
                >
                  Exit URL Safe Mode
                </Button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              placeholder="New snippet name (e.g. Custom Headings)"
              value={newSnippetName}
              onChange={(e) => setNewSnippetName(e.target.value)}
              className="flex-1 min-w-44 h-9 sm:h-8 rounded-md border bg-background px-2.5 py-1.5 text-base sm:text-xs outline-none focus:ring-2 focus:ring-ring"
            />
            <Button
              type="button"
              size="sm"
              className="h-9 sm:h-8 gap-1.5 text-xs"
              onClick={() => {
                createCssSnippet(
                  newSnippetName.trim() || `Snippet ${activeSnippets.length + 1}`,
                  '/* Add custom CSS rules here */\n',
                )
                setNewSnippetName('')
              }}
            >
              <Plus className="size-3.5" />
              <span>Add Snippet</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 sm:h-8 gap-1.5 text-xs"
              onClick={() => snippetsImportRef.current?.click()}
            >
              <Upload className="size-3.5" />
              <span>Import</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={activeSnippets.length === 0}
              className="h-9 sm:h-8 gap-1.5 text-xs"
              onClick={() => {
                triggerFileDownload(
                  'opencard-snippets.json',
                  serializeSnippetsExportJson(activeSnippets),
                  'application/json;charset=utf-8',
                )
              }}
            >
              <Download className="size-3.5" />
              <span>Export</span>
            </Button>
            <input
              ref={snippetsImportRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file) return
                setSnippetFeedback(null)
                try {
                  const raw = await file.text()
                  const res = parseAndValidateSnippetsImportJson(raw)
                  if (!res.ok) {
                    setSnippetFeedback({ kind: 'error', message: res.error })
                    return
                  }
                  for (const item of res.snippets) {
                    const created = createCssSnippet(item.name, item.css)
                    if (!item.enabled) {
                      upsertCssSnippet({ ...created, enabled: false })
                    }
                  }
                  setSnippetFeedback({
                    kind: 'success',
                    message: `Imported ${res.snippets.length} CSS snippet${res.snippets.length === 1 ? '' : 's'}.`,
                  })
                } catch {
                  setSnippetFeedback({
                    kind: 'error',
                    message: 'Failed to read snippets JSON file.',
                  })
                } finally {
                  e.target.value = ''
                }
              }}
            />
          </div>

          {snippetFeedback && (
            <div
              className={cn(
                'rounded-md border px-3 py-2 text-xs',
                snippetFeedback.kind === 'error'
                  ? 'border-destructive/40 bg-destructive/10 text-destructive'
                  : 'border-success/40 bg-success/10 text-success',
              )}
            >
              {snippetFeedback.message}
            </div>
          )}

          {activeSnippets.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              No custom CSS snippets yet. Add one above to customize headings,
              margins, or card styles.
            </div>
          ) : (
            <div className="space-y-3">
              {activeSnippets.map((snippet) => (
                <div
                  key={snippet.id}
                  className="rounded-lg border bg-card/30 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={snippet.enabled}
                        aria-label={`Toggle ${snippet.name}`}
                        onClick={() =>
                          upsertCssSnippet({
                            ...snippet,
                            enabled: !snippet.enabled,
                          })
                        }
                        className={cn(
                          'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer',
                          snippet.enabled
                            ? 'bg-primary border-primary'
                            : 'bg-muted border-border',
                        )}
                      >
                        <span
                          className={cn(
                            'inline-block size-3.5 rounded-full bg-background transition-transform',
                            snippet.enabled
                              ? 'translate-x-4'
                              : 'translate-x-0.5',
                          )}
                        />
                      </button>
                      <input
                        aria-label={`Snippet name for ${snippet.name}`}
                        value={snippet.name}
                        onChange={(e) =>
                          upsertCssSnippet({
                            ...snippet,
                            name: e.target.value,
                          })
                        }
                        className="flex-1 min-w-0 h-8 sm:h-7 rounded border border-transparent hover:border-border focus:border-border bg-transparent px-1.5 py-0.5 text-base sm:text-xs font-semibold outline-none"
                      />
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8 sm:size-7 text-destructive hover:text-destructive shrink-0"
                      title={`Delete ${snippet.name}`}
                      onClick={() => softDeleteCssSnippet(snippet.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>

                  <textarea
                    aria-label={`CSS code for ${snippet.name}`}
                    value={snippet.css}
                    rows={4}
                    spellCheck={false}
                    onChange={(e) =>
                      upsertCssSnippet({
                        ...snippet,
                        css: e.target.value,
                      })
                    }
                    className="w-full rounded-md border bg-background p-2.5 text-base sm:text-xs font-mono leading-relaxed outline-none focus:ring-2 focus:ring-ring resize-y"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
