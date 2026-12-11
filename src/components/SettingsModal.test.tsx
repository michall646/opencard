// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

import { EditorSettingsTab } from '@/components/EditorSettingsTab'
import { SettingsModal, type SettingsTab } from '@/components/SettingsModal'
import { DEFAULT_SETTINGS, type AppSettings } from '@/lib/settingsStore'

function setNativeInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value',
  )
  descriptor?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function selectThemedOption(
  container: HTMLElement,
  ariaLabel: string,
  value: string,
) {
  const trigger = container.querySelector(
    `button[role="combobox"][aria-label="${ariaLabel}"]`,
  ) as HTMLButtonElement
  expect(trigger).not.toBeNull()
  act(() => {
    trigger.click()
  })
  const option = document.querySelector(
    `[role="option"][data-option-value="${value}"]`,
  ) as HTMLButtonElement
  expect(option).not.toBeNull()
  act(() => {
    option.click()
  })
}

describe('SettingsModal', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
  })

  function renderModal({
    initialTab = 'general' as SettingsTab,
    openToDetailOnMobile,
    onClose = vi.fn(),
  }: {
    initialTab?: SettingsTab
    openToDetailOnMobile?: boolean
    onClose?: () => void
  } = {}) {
    let latestSettings: AppSettings = DEFAULT_SETTINGS
    const onUpdateSettings = vi.fn((next: AppSettings) => {
      latestSettings = next
      render(next)
    })

    const root = createRoot(container)
    const render = (settings: AppSettings) => {
      act(() => {
        root.render(
          <SettingsModal
            open
            initialTab={initialTab}
            openToDetailOnMobile={openToDetailOnMobile}
            onClose={onClose}
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            allRems={[]}
            allCards={[]}
            examPlans={[]}
            reviewLogs={[]}
            pomoLogs={[]}
            syncing={false}
            syncStatus="local"
            hasPendingChanges={false}
            lastSyncedAt={null}
            syncError={null}
            onClearSyncError={vi.fn()}
            onRunSync={vi.fn(async () => undefined)}
            onResetComplete={vi.fn()}
            customThemes={[]}
            cssSnippets={[]}
            onReplayTour={vi.fn()}
            onReplaySetup={vi.fn()}
          />,
        )
      })
    }

    render(DEFAULT_SETTINGS)
    return {
      root,
      onClose,
      onUpdateSettings,
      getSettings: () => latestSettings,
    }
  }

  it('supports grouped navigation, mobile drill-down & back, and Escape close', () => {
    const onClose = vi.fn()
    const { root } = renderModal({ initialTab: 'general', onClose })

    const dialog = container.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog).not.toBeNull()
    expect(dialog.getAttribute('data-mobile-view')).toBe('home')

    // Click Scheduler nav row -> transitions to detail view
    const schedulerNav = container.querySelector(
      '[data-settings-nav="scheduler"]',
    ) as HTMLButtonElement
    expect(schedulerNav).not.toBeNull()
    act(() => {
      schedulerNav.click()
    })
    expect(dialog.getAttribute('data-mobile-view')).toBe('detail')
    expect(dialog.querySelector('h2')?.textContent).toBe('Scheduler')

    // Back button returns mobile view to home
    const backBtn = container.querySelector(
      'button[aria-label="Back to settings"]',
    ) as HTMLButtonElement
    expect(backBtn).not.toBeNull()
    act(() => {
      backBtn.click()
    })
    expect(dialog.getAttribute('data-mobile-view')).toBe('home')

    // Escape closes dialog
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)

    act(() => {
      root.unmount()
    })
  })

  it('searches settings, jumps to Scheduler, and auto-expands Advanced options', () => {
    const { root } = renderModal({ initialTab: 'general' })

    const searchInput = container.querySelector(
      'input[aria-label="Search settings"]',
    ) as HTMLInputElement
    expect(searchInput).not.toBeNull()

    act(() => {
      setNativeInputValue(searchInput, 'siblings')
    })

    const resultBtn = container.querySelector(
      '[data-search-result="bury-siblings"]',
    ) as HTMLButtonElement
    expect(resultBtn).not.toBeNull()

    act(() => {
      resultBtn.click()
    })

    const dialog = container.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog.querySelector('h2')?.textContent).toBe('Scheduler')
    expect(
      container.querySelector('#scheduler-bury-siblings'),
    ).not.toBeNull()

    act(() => {
      root.unmount()
    })
  })

  it('guards unsaved AI changes before switching tabs and allows discarding', () => {
    const { root } = renderModal({ initialTab: 'ai' })

    const keyInput = container.querySelector(
      '#ai-api-key-input',
    ) as HTMLInputElement
    act(() => {
      setNativeInputValue(keyInput, 'sk-dirty-unsaved')
    })

    // Attempt to switch to General tab
    const generalNav = container.querySelector(
      '[data-settings-nav="general"]',
    ) as HTMLButtonElement
    act(() => {
      generalNav.click()
    })

    // Guard banner appears and tab remains AI Tutor
    expect(container.textContent).toContain('You have unsaved changes')
    expect(
      container.querySelector('[role="dialog"] h2')?.textContent,
    ).toBe('AI Tutor')

    // Confirm Discard Changes -> navigates to General
    const discardBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Discard Changes',
    ) as HTMLButtonElement
    expect(discardBtn).toBeDefined()
    act(() => {
      discardBtn.click()
    })

    expect(
      container.querySelector('[role="dialog"] h2')?.textContent,
    ).toBe('General')

    act(() => {
      root.unmount()
    })
  })

  it('uses themed portaled dropdown with keyboard navigation and Escape layering for language', () => {
    const onClose = vi.fn()
    const { root, getSettings } = renderModal({
      initialTab: 'general',
      onClose,
    })

    const langTrigger = container.querySelector(
      'button[role="combobox"][aria-label="Interface language"]',
    ) as HTMLButtonElement
    expect(langTrigger).not.toBeNull()

    // Open dropdown -> renders listbox in portal outside container
    act(() => {
      langTrigger.click()
    })
    const listbox = document.body.querySelector(
      '[role="listbox"]',
    ) as HTMLElement
    expect(listbox).not.toBeNull()
    expect(container.querySelector('[role="listbox"]')).toBeNull()

    // Escape closes dropdown only, NOT SettingsModal
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      )
    })
    expect(document.body.querySelector('[role="listbox"]')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()

    // Keyboard ArrowDown + Enter selects Polish ('pl')
    act(() => {
      langTrigger.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
      )
    })
    expect(document.body.querySelector('[role="listbox"]')).not.toBeNull()
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
      )
    })
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      )
    })
    expect(getSettings().language).toBe('pl')
    expect(document.body.querySelector('[role="listbox"]')).toBeNull()

    // Direct click selection also works
    selectThemedOption(container, 'Interface language', 'de')
    expect(getSettings().language).toBe('de')

    act(() => {
      root.unmount()
    })
  })

  it('adjusts daily card goal with slider in General and Stats & Privacy while preserving values > 200', () => {
    const { root, getSettings } = renderModal({ initialTab: 'general' })

    // Slider in General updates dailyCardGoal
    const generalSlider = container.querySelector(
      'input[aria-label="Daily card goal slider"]',
    ) as HTMLInputElement
    expect(generalSlider).not.toBeNull()
    act(() => {
      setNativeInputValue(generalSlider, '75')
    })
    expect(getSettings().profile.dailyCardGoal).toBe(75)

    // Switch to Stats & Privacy -> Study Goals is at top with sliders
    const statsNav = container.querySelector(
      '[data-settings-nav="stats"]',
    ) as HTMLButtonElement
    act(() => {
      statsNav.click()
    })

    const statsCardInput = container.querySelector(
      'input[aria-label="Daily card goal"]',
    ) as HTMLInputElement
    expect(statsCardInput).not.toBeNull()

    // Typing > 200 preserves custom value while clamping slider progress
    act(() => {
      setNativeInputValue(statsCardInput, '300')
    })
    expect(getSettings().profile.dailyCardGoal).toBe(300)

    const statsSlider = container.querySelector(
      'input[aria-label="Daily card goal slider"]',
    ) as HTMLInputElement
    expect(statsSlider.value).toBe('200')
    expect(statsSlider.style.getPropertyValue('--range-progress')).toBe('100%')

    // Minutes slider in Stats & Privacy also updates live
    const minutesSlider = container.querySelector(
      'input[aria-label="Daily study minutes goal slider"]',
    ) as HTMLInputElement
    expect(minutesSlider).not.toBeNull()
    act(() => {
      setNativeInputValue(minutesSlider, '45')
    })
    expect(getSettings().stats.dailyMinutesGoal).toBe(45)

    // Weekly study days clickable 7-segment bar
    const seg6 = container.querySelector(
      'button[aria-label="Set weekly goal to 6 days"]',
    ) as HTMLButtonElement
    expect(seg6).not.toBeNull()
    act(() => {
      seg6.click()
    })
    expect(getSettings().stats.weeklyDaysGoal).toBe(6)

    const seg3 = container.querySelector(
      'button[aria-label="Set weekly goal to 3 days"]',
    ) as HTMLButtonElement
    expect(seg3).not.toBeNull()
    act(() => {
      seg3.click()
    })
    expect(getSettings().stats.weeklyDaysGoal).toBe(3)

    act(() => {
      root.unmount()
    })
  })

  it('searches for privacy policy, opens Stats & Privacy, and expands Privacy Policy & License details', () => {
    const { root } = renderModal({ initialTab: 'general' })

    const searchInput = container.querySelector(
      'input[aria-label="Search settings"]',
    ) as HTMLInputElement
    expect(searchInput).not.toBeNull()

    act(() => {
      setNativeInputValue(searchInput, 'privacy policy')
    })

    const resultBtn = container.querySelector(
      '[data-search-result="privacy-policy"]',
    ) as HTMLButtonElement
    expect(resultBtn).not.toBeNull()

    act(() => {
      resultBtn.click()
    })

    const dialog = container.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog.querySelector('h2')?.textContent).toBe('Stats & Privacy')

    const policyContent = container.querySelector(
      '[data-testid="privacy-policy-content"]',
    ) as HTMLElement
    expect(policyContent).not.toBeNull()
    expect(policyContent.textContent).toContain('Local-First')
    expect(policyContent.textContent).toContain('MIT License')

    act(() => {
      root.unmount()
    })
  })

  it('searches for edge-to-edge tip, opens General, and copies Android Chrome flag URL', async () => {
    const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(
      navigator,
      'clipboard',
    )
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    const { root } = renderModal({ initialTab: 'appearance' })
    try {
      const searchInput = container.querySelector(
        'input[aria-label="Search settings"]',
      ) as HTMLInputElement
      expect(searchInput).not.toBeNull()

      act(() => {
        setNativeInputValue(searchInput, 'edge-to-edge')
      })

      const resultBtn = container.querySelector(
        '[data-search-result="pwa-install"]',
      ) as HTMLButtonElement
      expect(resultBtn).not.toBeNull()

      act(() => {
        resultBtn.click()
      })

      const dialog = container.querySelector('[role="dialog"]') as HTMLElement
      expect(dialog.querySelector('h2')?.textContent).toBe('General')

      const pwaTips = container.querySelector(
        '[data-testid="pwa-install-tips"]',
      ) as HTMLElement
      expect(pwaTips).not.toBeNull()
      expect(pwaTips.textContent).toContain(
        'chrome://flags/#web-app-short-edges-cutout-mode',
      )
      expect(pwaTips.textContent).toContain('Web App Short Edges Cutout Mode')
      expect(pwaTips.textContent).toContain('Enabled (Standalone also enabled)')

      const copyBtn = container.querySelector(
        '[data-testid="copy-pwa-edge-flag-btn"]',
      ) as HTMLButtonElement
      expect(copyBtn).not.toBeNull()

      await act(async () => {
        copyBtn.click()
        await Promise.resolve()
      })

      expect(writeText).toHaveBeenCalledWith(
        'chrome://flags/#web-app-short-edges-cutout-mode',
      )
      expect(copyBtn.textContent).toContain('Copied')
    } finally {
      act(() => {
        root.unmount()
      })
      if (originalClipboardDescriptor) {
        Object.defineProperty(navigator, 'clipboard', originalClipboardDescriptor)
      } else {
        delete (navigator as unknown as Record<string, unknown>).clipboard
      }
    }
  })
})

describe('EditorSettingsTab', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
  })

  it('updates editor layout settings using themed dropdown controls', () => {
    let latest = DEFAULT_SETTINGS.appearance
    const onChange = vi.fn((next: AppSettings['appearance']) => {
      latest = next
      render(next)
    })

    const root = createRoot(container)
    const render = (appearance: AppSettings['appearance']) => {
      act(() => {
        root.render(
          <EditorSettingsTab
            appearance={appearance}
            onChangeAppearance={onChange}
          />,
        )
      })
    }

    render(DEFAULT_SETTINGS.appearance)

    selectThemedOption(container, 'Editor Max Width', '960')
    selectThemedOption(container, 'Editor Density', 'compact')
    selectThemedOption(container, 'Outliner Indentation', 'wide')
    selectThemedOption(container, 'Bullet Dots', 'always')
    selectThemedOption(container, 'Bottom Insert Toolbar', 'off')

    expect(latest.editorMaxWidthPx).toBe(960)
    expect(latest.density).toBe('compact')
    expect(latest.indentWidth).toBe('wide')
    expect(latest.bulletDots).toBe('always')
    expect(latest.insertToolbarMode).toBe('off')

    act(() => {
      root.unmount()
    })
  })

  it('adjusts base editor size and line height with precision steppers and resets to Auto', () => {
    let latest = DEFAULT_SETTINGS.appearance
    const onChange = vi.fn((next: AppSettings['appearance']) => {
      latest = next
      render(next)
    })

    const root = createRoot(container)
    const render = (appearance: AppSettings['appearance']) => {
      act(() => {
        root.render(
          <EditorSettingsTab
            appearance={appearance}
            onChangeAppearance={onChange}
          />,
        )
      })
    }

    render(DEFAULT_SETTINGS.appearance)

    expect(container.textContent).toContain('Auto (15px)')
    expect(container.textContent).toContain('Auto (1.65)')

    const incSize = container.querySelector(
      'button[aria-label="Increase base editor size"]',
    ) as HTMLButtonElement
    expect(incSize).not.toBeNull()
    act(() => {
      incSize.click()
    })
    expect(latest.baseFontSizePx).toBe(16)
    expect(container.textContent).toContain('16px')

    const resetSize = container.querySelector(
      'button[aria-label="Reset base editor size to Auto"]',
    ) as HTMLButtonElement
    expect(resetSize).not.toBeNull()
    act(() => {
      resetSize.click()
    })
    expect(latest.baseFontSizePx).toBeNull()
    expect(container.textContent).toContain('Auto (15px)')

    const decLineHeight = container.querySelector(
      'button[aria-label="Decrease editor line height"]',
    ) as HTMLButtonElement
    expect(decLineHeight).not.toBeNull()
    act(() => {
      decLineHeight.click()
    })
    expect(latest.lineHeight).toBe(1.6)

    act(() => {
      root.unmount()
    })
  })
})
