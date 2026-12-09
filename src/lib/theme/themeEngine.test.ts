// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/lib/settingsStore'
import { BUILTIN_THEMES, getBuiltinTheme } from '@/lib/theme/presets'
import {
  applyThemeQuickOptions,
  applyThemeToDocument,
  buildThemeCssVars,
  isUrlSafeModeActive,
  parseAndValidateSnippetsImportJson,
  parseAndValidateThemeImportJson,
  resolveActiveTheme,
  serializeSnippetsExportJson,
  serializeThemeExportJson,
} from '@/lib/theme/themeEngine'
import { readThemeBootCache } from '@/lib/theme/themeStore'
import type { CssSnippetRecord, CustomThemeRecord } from '@/lib/theme/types'

describe('themeEngine & JSON portability', () => {
  beforeEach(() => {
    localStorage.clear()
    document.head.innerHTML = '<meta name="theme-color" content="#18181b" />'
    document.documentElement.className = ''
    document.documentElement.removeAttribute('style')
    document.documentElement.removeAttribute('data-theme-id')
    document.documentElement.removeAttribute('data-theme-scheme')
  })

  afterEach(() => {
    document.head.innerHTML = ''
  })

  it('resolves active theme for light, dark, system modes and deleted fallback', () => {
    const customLight: CustomThemeRecord = {
      ...getBuiltinTheme('warm-paper')!,
      id: 'custom-paper',
      name: 'My Paper',
      builtIn: false,
      createdAt: 1,
      updatedHlc: '000000001-a',
      deletedAt: null,
    }

    const app = {
      ...DEFAULT_SETTINGS.appearance,
      theme: 'system' as const,
      lightThemeId: 'custom-paper',
      darkThemeId: 'nord-dark',
    }

    expect(resolveActiveTheme(app, [customLight], false).theme.id).toBe(
      'custom-paper',
    )
    expect(resolveActiveTheme(app, [customLight], true).theme.id).toBe(
      'nord-dark',
    )

    // Deleted custom theme falls back to default-light
    const deletedCustom: CustomThemeRecord = { ...customLight, deletedAt: 100 }
    expect(
      resolveActiveTheme(
        app,
        [deletedCustom].filter((t) => t.deletedAt === null),
        false,
      ).theme.id,
    ).toBe('default-light')
  })

  it('builds CSS custom properties including typography, highlights, study, charts, and width', () => {
    const mocha = getBuiltinTheme('catppuccin-mocha')!
    const vars = buildThemeCssVars(mocha, {
      ...DEFAULT_SETTINGS.appearance,
      editorFont: 'inter',
      allowOnlineFonts: true,
      baseFontSizePx: 16,
      lineHeight: 1.75,
      editorMaxWidthPx: 960,
    })

    expect(vars['--background']).toBe('#1e1e2e')
    expect(vars['--sidebar']).toBe('#181825')
    expect(vars['--success']).toBe(mocha.colors.success)
    expect(vars['--warning']).toBe(mocha.colors.warning)
    expect(vars['--info']).toBe(mocha.colors.info)
    expect(vars['--rating-forgot']).toBe('#f38ba8')

    // Legacy v1 theme without explicit success/warning/info falls back to study ratings
    const legacyMocha = {
      ...mocha,
      colors: {
        ...mocha.colors,
        success: undefined,
        warning: undefined,
        info: undefined,
      },
    }
    const legacyVars = buildThemeCssVars(legacyMocha, DEFAULT_SETTINGS.appearance)
    expect(legacyVars['--success']).toBe(mocha.study.ratingGood)
    expect(legacyVars['--warning']).toBe(mocha.study.ratingHard)
    expect(legacyVars['--info']).toBe(mocha.study.ratingEasy)
    expect(vars['--hl-yellow-inline-bg']).toBe(mocha.highlights.yellow.inlineBg)
    expect(vars['--chart-1']).toBe(mocha.charts.chart1)
    expect(vars['--font-editor']).toContain('"Inter"')
    expect(vars['--editor-max-width']).toBe('960px')
    expect(vars['--theme-p-font-size']).toBe('16px')
    expect(vars['--theme-p-line-height']).toBe('1.75')
  })

  it('applies theme, snippets, Safe Mode, opt-in Google Fonts, and dual-slot boot cache to DOM', () => {
    const snippets: CssSnippetRecord[] = [
      {
        id: 's1',
        name: 'Purple H1',
        css: '.notion-tiptap h1 { color: purple; }',
        enabled: true,
        order: 0,
        createdAt: 1,
        updatedHlc: '000000001-a',
        deletedAt: null,
      },
      {
        id: 's2',
        name: 'Disabled',
        css: 'body { opacity: 0; }',
        enabled: false,
        order: 1,
        createdAt: 2,
        updatedHlc: '000000002-a',
        deletedAt: null,
      },
    ]

    applyThemeToDocument({
      appearance: {
        ...DEFAULT_SETTINGS.appearance,
        theme: 'system',
        lightThemeId: 'warm-paper',
        darkThemeId: 'oled-black',
        editorFont: 'literata',
        allowOnlineFonts: false,
      },
      customThemes: [],
      cssSnippets: snippets,
      systemPrefersDark: true,
    })

    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(document.documentElement.getAttribute('data-theme-id')).toBe(
      'oled-black',
    )
    expect(
      document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
    ).toBe('#000000')

    // Snippets injected (only enabled one)
    const styleEl = document.getElementById('opencard-custom-snippets')
    expect(styleEl?.textContent).toContain('color: purple')
    expect(styleEl?.textContent).not.toContain('opacity: 0')

    // Online Google Fonts NOT loaded when allowOnlineFonts is false
    expect(document.getElementById('opencard-google-fonts')).toBeNull()

    // Boot cache has both light and dark slots for zero-FOUC system mode
    const boot = readThemeBootCache()
    expect(boot?.light.themeId).toBe('warm-paper')
    expect(boot?.dark.themeId).toBe('oled-black')
    expect(boot?.snippetsCss).toContain('color: purple')

    // Enable Safe Mode -> removes snippet <style>
    applyThemeToDocument({
      appearance: {
        ...DEFAULT_SETTINGS.appearance,
        snippetsSafeMode: true,
        editorFont: 'literata',
        allowOnlineFonts: true,
      },
      customThemes: [],
      cssSnippets: snippets,
      systemPrefersDark: false,
    })

    expect(document.getElementById('opencard-custom-snippets')).toBeNull()
    const fontLink = document.getElementById(
      'opencard-google-fonts',
    ) as HTMLLinkElement | null
    expect(fontLink?.href).toContain('fonts.googleapis.com/css2')
    expect(fontLink?.href).toContain('Literata')

    // URL safe mode flag check
    expect(isUrlSafeModeActive('?safe-mode=1')).toBe(true)
    expect(isUrlSafeModeActive('?no-custom-css=true')).toBe(true)
    expect(isUrlSafeModeActive('?foo=bar')).toBe(false)
  })

  it('round-trips theme and snippet JSON with strict schema validation', () => {
    const nord = BUILTIN_THEMES.find((t) => t.id === 'nord-dark')!
    const json = serializeThemeExportJson(nord)
    const parsed = parseAndValidateThemeImportJson(json)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.theme.name).toBe('Nord Polar')
      expect(parsed.theme.colors.background).toBe('#2e3440')
    }

    // Invalid schemaVersion / color rejected
    expect(parseAndValidateThemeImportJson('{invalid').ok).toBe(false)
    expect(
      parseAndValidateThemeImportJson(
        JSON.stringify({
          app: 'openCard',
          kind: 'theme',
          theme: { ...nord, schemaVersion: 99 },
        }),
      ).ok,
    ).toBe(false)
    expect(
      parseAndValidateThemeImportJson(
        JSON.stringify({
          app: 'openCard',
          kind: 'theme',
          theme: {
            ...nord,
            colors: { ...nord.colors, background: 'javascript:alert(1)' },
          },
        }),
      ).ok,
    ).toBe(false)

    const snippetsJson = serializeSnippetsExportJson([
      {
        id: 's1',
        name: 'Clean Links',
        css: 'a { text-decoration: none; }',
        enabled: true,
        order: 0,
        createdAt: 1,
        updatedHlc: '000000001-a',
        deletedAt: null,
      },
    ])
    const parsedSnippets = parseAndValidateSnippetsImportJson(snippetsJson)
    expect(parsedSnippets.ok).toBe(true)
    if (parsedSnippets.ok) {
      expect(parsedSnippets.snippets).toHaveLength(1)
      expect(parsedSnippets.snippets[0].name).toBe('Clean Links')
    }
  })

  it('applies per-theme quick options (accent, radius, sidebar style) without forking', () => {
    const mocha = getBuiltinTheme('catppuccin-mocha')!
    const customized = applyThemeQuickOptions(mocha, {
      accentColor: '#89b4fa',
      radius: '0px',
      sidebarStyle: 'flat',
    })

    expect(customized.colors.primary).toBe('#89b4fa')
    expect(customized.colors.ring).toBe('#89b4fa')
    expect(customized.radius).toBe('0px')
    expect(customized.colors.sidebar).toBe(customized.colors.background)
    expect(customized.study.clozeBorder).toContain('rgba(137, 180, 250')

    const tinted = applyThemeQuickOptions(mocha, {
      accentColor: '#a6e3a1',
      sidebarStyle: 'tinted',
    })
    expect(tinted.colors.sidebar).not.toBe(mocha.colors.sidebar)

    const resolved = resolveActiveTheme(
      {
        ...DEFAULT_SETTINGS.appearance,
        theme: 'dark',
        darkThemeId: 'catppuccin-mocha',
        themeOptionsById: {
          'catppuccin-mocha': { accentColor: '#fab387', radius: '1rem' },
        },
      },
      [],
      true,
    )
    expect(resolved.theme.colors.primary).toBe('#fab387')
    expect(resolved.theme.radius).toBe('1rem')
  })
})
