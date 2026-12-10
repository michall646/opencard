// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

import { AppearanceSettingsTab } from '@/components/AppearanceSettingsTab'
import { DEFAULT_SETTINGS, type AppSettings } from '@/lib/settingsStore'
import { DEFAULT_DARK_THEME_ID, getBuiltinTheme } from '@/lib/theme/presets'
import { resolveActiveTheme } from '@/lib/theme/themeEngine'
import {
  CUSTOM_THEMES_KEY,
  forkThemeToCustom,
  loadActiveCssSnippets,
  loadActiveCustomThemes,
  subscribeThemeStoreChange,
} from '@/lib/theme/themeStore'

function findButtonByText(root: HTMLElement, text: string): HTMLButtonElement {
  const btn = Array.from(root.querySelectorAll('button')).find((b) =>
    b.textContent?.includes(text),
  )
  if (!btn) {
    throw new Error(`Button containing "${text}" not found`)
  }
  return btn
}

describe('AppearanceSettingsTab', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    localStorage.clear()
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
  })

  function renderControlled(initial = DEFAULT_SETTINGS.appearance) {
    let latestAppearance: AppSettings['appearance'] = initial
    const onChange = vi.fn((next: AppSettings['appearance']) => {
      latestAppearance = next
      render(next)
    })

    const root = createRoot(container)
    const render = (app: AppSettings['appearance']) => {
      act(() => {
        root.render(
          <AppearanceSettingsTab
            appearance={app}
            onChangeAppearance={onChange}
            customThemes={loadActiveCustomThemes()}
            cssSnippets={loadActiveCssSnippets()}
            systemPrefersDark={false}
          />,
        )
      })
    }

    const unsub = subscribeThemeStoreChange(() => {
      render(latestAppearance)
    })

    render(initial)
    return {
      root,
      unsub,
      getAppearance: () => latestAppearance,
    }
  }

  it('applies per-theme accent quick options without forking, switches paired themes, and edits with contrast warnings', () => {
    const { root, unsub, getAppearance } = renderControlled({
      ...DEFAULT_SETTINGS.appearance,
      theme: 'dark',
      darkThemeId: 'catppuccin-mocha',
    })

    // Pick a Catppuccin Blue accent swatch directly on the preset
    const blueAccentBtn = container.querySelector(
      'button[aria-label="Accent Blue"]',
    ) as HTMLButtonElement
    expect(blueAccentBtn).not.toBeNull()
    act(() => {
      blueAccentBtn.click()
    })
    expect(getAppearance().themeOptionsById['catppuccin-mocha']?.accentColor).toBe(
      '#89b4fa',
    )
    expect(loadActiveCustomThemes()).toHaveLength(0)

    // Switch to System mode and pair Nord Snow
    act(() => {
      findButtonByText(container, 'System').click()
    })
    expect(getAppearance().theme).toBe('system')

    const lightTrigger = container.querySelector(
      'button[aria-label="Paired Light Theme"]',
    ) as HTMLButtonElement
    expect(lightTrigger).not.toBeNull()
    act(() => {
      lightTrigger.click()
    })
    const nordLightOpt = document.querySelector(
      '[role="option"][data-option-value="nord-light"]',
    ) as HTMLButtonElement
    expect(nordLightOpt).not.toBeNull()
    act(() => {
      nordLightOpt.click()
    })
    expect(getAppearance().lightThemeId).toBe('nord-light')

    // Fork active preset -> switches to Customize sub-tab
    act(() => {
      findButtonByText(container, 'Fork & Customize').click()
    })
    const customThemes = loadActiveCustomThemes()
    expect(customThemes).toHaveLength(1)
    expect(container.textContent).toContain('Editing Custom Theme')
    expect(container.textContent).toContain('WCAG AA OK')

    // Set foreground equal to background -> triggers contrast warning + Reset button
    const bgInput = container.querySelector(
      'input[aria-label="Canvas Background color value"]',
    ) as HTMLInputElement
    const fgInput = container.querySelector(
      'input[aria-label="Canvas Text color value"]',
    ) as HTMLInputElement
    expect(bgInput).not.toBeNull()
    expect(fgInput).not.toBeNull()

    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set
    act(() => {
      setter?.call(fgInput, bgInput.value)
      fgInput.dispatchEvent(new Event('input', { bubbles: true }))
      fgInput.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(container.textContent).toContain('Contrast Warning')

    // Reset Canvas Text back to base
    const resetBtn = container.querySelector(
      'button[aria-label="Reset Canvas Text"]',
    ) as HTMLButtonElement
    expect(resetBtn).not.toBeNull()
    act(() => {
      resetBtn.click()
    })
    expect(container.textContent).toContain('WCAG AA OK')

    unsub()
    act(() => {
      root.unmount()
    })
  })

  it('edits an inactive custom theme without activating it, allows explicit apply, and deletes via Themes and Customize', () => {
    const customA = forkThemeToCustom(getBuiltinTheme('nord-dark')!, 'Nord A')
    const customB = forkThemeToCustom(getBuiltinTheme('oled-black')!, 'OLED B')

    const { root, unsub, getAppearance } = renderControlled({
      ...DEFAULT_SETTINGS.appearance,
      theme: 'dark',
      darkThemeId: DEFAULT_DARK_THEME_ID,
    })

    // Click Edit on Nord A -> opens Customize WITHOUT activating Nord A
    const editButtons = Array.from(container.querySelectorAll('button')).filter(
      (b) => b.textContent?.trim() === 'Edit',
    )
    expect(editButtons.length).toBeGreaterThanOrEqual(2)
    act(() => {
      editButtons[0].click()
    })

    expect(container.textContent).toContain('Preview · Nord A')
    expect(container.textContent).toContain('Not active')
    expect(getAppearance().darkThemeId).toBe(DEFAULT_DARK_THEME_ID)

    // Explicit Apply Theme activates Nord A
    act(() => {
      findButtonByText(container, 'Apply Theme').click()
    })
    expect(getAppearance().darkThemeId).toBe(customA.id)

    // Delete Nord A directly from Customize header (2-step confirm) -> falls back to default-dark
    act(() => {
      findButtonByText(container, 'Delete').click()
    })
    act(() => {
      findButtonByText(container, 'Confirm Delete').click()
    })
    expect(loadActiveCustomThemes().map((t) => t.id)).toEqual([customB.id])
    expect(getAppearance().darkThemeId).toBe(DEFAULT_DARK_THEME_ID)

    // Go back to Themes and delete OLED B via row trash button + Confirm Delete
    act(() => {
      findButtonByText(container, 'Themes').click()
    })
    const deleteB = container.querySelector(
      `button[aria-label="Delete ${customB.name}"]`,
    ) as HTMLButtonElement
    expect(deleteB).not.toBeNull()
    act(() => {
      deleteB.click()
    })
    act(() => {
      findButtonByText(container, 'Confirm Delete').click()
    })
    expect(loadActiveCustomThemes()).toHaveLength(0)

    unsub()
    act(() => {
      root.unmount()
    })
  })

  it('creates, toggles, and safe-modes CSS snippets', () => {
    const { root, unsub, getAppearance } = renderControlled()

    act(() => {
      findButtonByText(container, 'CSS Snippets').click()
    })

    act(() => {
      findButtonByText(container, 'Add Snippet').click()
    })

    expect(loadActiveCssSnippets()).toHaveLength(1)
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea).not.toBeNull()

    const safeSwitch = container.querySelector(
      'button[aria-label="Safe Mode Disable All Snippets"]',
    ) as HTMLButtonElement
    act(() => {
      safeSwitch.click()
    })
    expect(getAppearance().snippetsSafeMode).toBe(true)

    unsub()
    act(() => {
      root.unmount()
    })
  })

  it('forks Default Light and Catppuccin Latte cleanly, updates subscribers, and persists name + Quick Accent edits', () => {
    const { root, unsub, getAppearance } = renderControlled({
      ...DEFAULT_SETTINGS.appearance,
      theme: 'light',
      lightThemeId: 'default-light',
    })

    // Fork Default Light from the Customize empty-state prompt button
    act(() => {
      findButtonByText(container, 'Customize').click()
    })
    act(() => {
      findButtonByText(container, 'Fork & Customize “Default Light”').click()
    })

    const createdThemes = loadActiveCustomThemes()
    expect(createdThemes).toHaveLength(1)
    const forkedLight = createdThemes[0]
    expect(getAppearance().lightThemeId).toBe(forkedLight.id)
    expect(
      resolveActiveTheme(getAppearance(), createdThemes, false).theme.id,
    ).toBe(forkedLight.id)

    // Customize editor should now show the forked theme instead of "Fork & Customize"
    const nameInput = Array.from(container.querySelectorAll('input')).find(
      (el) => el.value === forkedLight.name,
    ) as HTMLInputElement | undefined
    expect(nameInput).toBeDefined()

    // Rename the custom theme
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )?.set
      setter?.call(nameInput, 'My Studio Light')
      nameInput?.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(loadActiveCustomThemes()[0].name).toBe('My Studio Light')

    // Click Quick Accent ("Blue") inside Customize
    const quickBlue = container.querySelector(
      'button[title="Blue"]',
    ) as HTMLButtonElement | null
    expect(quickBlue).not.toBeNull()
    act(() => {
      quickBlue?.click()
    })
    expect(loadActiveCustomThemes()[0].colors.primary.toLowerCase()).toBe(
      '#2563eb',
    )

    // Verify Catppuccin Latte aligns with the Rounded (0.75rem) radius preset
    const latte = getBuiltinTheme('catppuccin-latte')!
    expect(latte.radius).toBe('0.75rem')
    act(() => {
      const latteFork = forkThemeToCustom(latte)
      expect(latteFork.radius).toBe('0.75rem')
    })

    // Cross-tab storage event also triggers themeStore subscribers
    let storageTriggered = 0
    const unsubStorage = subscribeThemeStoreChange(() => {
      storageTriggered += 1
    })
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: CUSTOM_THEMES_KEY }),
      )
    })
    expect(storageTriggered).toBeGreaterThanOrEqual(1)
    unsubStorage()

    unsub()
    act(() => {
      root.unmount()
    })
  })
})
