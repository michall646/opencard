import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { exportWorkspaceToJson } from '@/lib/exportWorkspace'
import { parseJsonBackup } from '@/lib/importWorkspace'
import { getBuiltinTheme } from '@/lib/theme/presets'
import {
  CUSTOM_THEMES_KEY,
  createCssSnippet,
  forkThemeToCustom,
  loadActiveCssSnippets,
  loadActiveCustomThemes,
  loadAllCssSnippetRecords,
  loadAllCustomThemeRecords,
  notifyThemeStoreChange,
  softDeleteCssSnippet,
  softDeleteCustomTheme,
  subscribeThemeStoreChange,
  upsertCustomTheme,
} from '@/lib/theme/themeStore'

describe('themeStore & backup integration', () => {
  let originalStorage: Storage | undefined

  beforeEach(() => {
    originalStorage = (globalThis as { localStorage?: Storage }).localStorage
    const store = new Map<string, string>()
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v)
        },
        removeItem: (k: string) => {
          store.delete(k)
        },
        clear: () => {
          store.clear()
        },
        key: () => null,
        length: 0,
      } as Storage,
    })
  })

  afterEach(() => {
    if (originalStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: originalStorage,
      })
    }
  })

  it('forks, updates, soft-deletes with HLC tombstones, and notifies subscribers', () => {
    let notifications = 0
    const unsub = subscribeThemeStoreChange(() => {
      notifications += 1
    })

    const forked = forkThemeToCustom(getBuiltinTheme('nord-dark')!, 'My Nord')
    expect(forked.basedOn).toBe('nord-dark')
    expect(forked.deletedAt).toBeNull()
    expect(loadActiveCustomThemes()).toHaveLength(1)

    const updated = upsertCustomTheme({
      ...forked,
      colors: { ...forked.colors, primary: '#ff0077' },
    })
    expect(updated.colors.primary).toBe('#ff0077')

    softDeleteCustomTheme(forked.id)
    expect(loadActiveCustomThemes()).toHaveLength(0)
    expect(loadAllCustomThemeRecords()).toHaveLength(1)
    expect(loadAllCustomThemeRecords()[0].deletedAt).not.toBeNull()

    const snippet = createCssSnippet('Hide Badges', '.badge { display: none; }')
    expect(loadActiveCssSnippets()).toHaveLength(1)
    softDeleteCssSnippet(snippet.id)
    expect(loadActiveCssSnippets()).toHaveLength(0)
    expect(loadAllCssSnippetRecords()).toHaveLength(1)
    expect(notifications).toBe(5)
    unsub()
  })

  it('round-trips custom themes and CSS snippets inside workspace JSON backup payload', () => {
    const theme = forkThemeToCustom(getBuiltinTheme('warm-paper')!, 'Study Paper')
    const snippet = createCssSnippet('Bigger H1', 'h1 { font-size: 2rem; }')

    const backupJson = exportWorkspaceToJson({
      rems: [],
      cards: [],
      examPlans: [],
      customThemes: [theme],
      cssSnippets: [snippet],
    })

    const parsed = parseJsonBackup(backupJson)
    expect(parsed.customThemes).toHaveLength(1)
    expect(parsed.customThemes[0].name).toBe('Study Paper')
    expect(parsed.cssSnippets).toHaveLength(1)
    expect(parsed.cssSnippets[0].css).toBe('h1 { font-size: 2rem; }')
  })

  it('anchors subscribers on globalThis so notifications survive module reloads', () => {
    const activeListener = subscribeThemeStoreChange(() => undefined)
    const registry = (globalThis as Record<string, unknown>)[
      '__opencard_theme_store_listeners__'
    ] as Set<() => void> | undefined
    expect(registry).toBeInstanceOf(Set)

    let crossModuleNotified = 0
    const simulatedHmrSubscriber = () => {
      crossModuleNotified += 1
    }
    registry?.add(simulatedHmrSubscriber)
    notifyThemeStoreChange()
    expect(crossModuleNotified).toBe(1)

    registry?.delete(simulatedHmrSubscriber)
    activeListener()
    expect(CUSTOM_THEMES_KEY).toBe('opencard-custom-themes-v1')
  })
})
