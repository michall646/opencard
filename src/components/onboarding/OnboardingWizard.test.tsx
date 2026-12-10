// @vitest-environment happy-dom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
import {
  OnboardingWizard,
  type OnboardingWizardResult,
} from '@/components/onboarding/OnboardingWizard'
import { DEFAULT_SETTINGS, type AppSettings } from '@/lib/settingsStore'

function WizardHarness({
  isReplay = false,
  onComplete,
  onSkip,
}: {
  isReplay?: boolean
  onComplete: (result: OnboardingWizardResult) => void
  onSkip: () => void
}) {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  return (
    <OnboardingWizard
      open
      isReplay={isReplay}
      settings={settings}
      onUpdateSettings={setSettings}
      systemPrefersDark
      syncing={false}
      syncStatus="local"
      hasPendingChanges={false}
      lastSyncedAt={null}
      syncError={null}
      onClearSyncError={vi.fn()}
      onRunSync={vi.fn(async () => undefined)}
      syncedNoteCount={0}
      onComplete={onComplete}
      onSkip={onSkip}
    />
  )
}

describe('OnboardingWizard', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
  })

  it('switches language live on Page 1, toggles hero card, and completes 5-page Starter flow', async () => {
    const onComplete = vi.fn()
    const onSkip = vi.fn()
    const root = createRoot(container)

    await act(async () => {
      root.render(<WizardHarness onComplete={onComplete} onSkip={onSkip} />)
    })

    expect(container.textContent).toContain('Welcome to openCard')

    // Interactive hero card toggles reveal state & advances deck on rating
    const heroCard = container.querySelector(
      '[data-testid="onboarding-hero-card"]',
    ) as HTMLButtonElement
    expect(heroCard).toBeTruthy()
    expect(heroCard.getAttribute('aria-pressed')).toBe('false')
    await act(async () => {
      heroCard.click()
    })
    expect(heroCard.getAttribute('aria-pressed')).toBe('true')
    expect(heroCard.textContent).toContain('FSRS v5')

    const forgotRateBtn = container.querySelector(
      '[data-testid="onboarding-hero-rate-forgot"]',
    ) as HTMLButtonElement
    expect(forgotRateBtn).toBeTruthy()
    await act(async () => {
      forgotRateBtn.click()
      await new Promise((resolve) => setTimeout(resolve, 260))
    })
    // Rating Forgot re-queues the same card (stays on 1 / 2 and hides answer)
    expect(container.textContent).toContain('1 / 2')
    expect(heroCard.getAttribute('aria-pressed')).toBe('false')

    await act(async () => {
      heroCard.click()
    })
    const goodRateBtn = container.querySelector(
      '[data-testid="onboarding-hero-rate-good"]',
    ) as HTMLButtonElement
    expect(goodRateBtn).toBeTruthy()
    await act(async () => {
      goodRateBtn.click()
      await new Promise((resolve) => setTimeout(resolve, 260))
    })
    expect(container.textContent).toContain('2 / 2')

    // Live switch language to Polish
    const polishBtn = container.querySelector(
      '[data-testid="onboarding-lang-pl"]',
    ) as HTMLButtonElement
    expect(polishBtn).toBeTruthy()
    await act(async () => {
      polishBtn.click()
    })
    expect(container.textContent).toContain('Witaj w openCard')

    // Page 1 -> Page 2 (Theme)
    await act(async () => {
      ;(
        container.querySelector(
          '[data-testid="onboarding-next-btn"]',
        ) as HTMLButtonElement
      ).click()
    })
    expect(container.textContent).toContain('Wybierz swój wygląd')

    // Select Light mode and check back navigation works
    await act(async () => {
      ;(
        container.querySelector(
          '[data-testid="onboarding-theme-mode-light"]',
        ) as HTMLButtonElement
      ).click()
    })
    expect(
      container.querySelector('[data-testid="onboarding-theme-preset-warm-paper"]'),
    ).toBeTruthy()

    await act(async () => {
      ;(
        container.querySelector(
          '[data-testid="onboarding-back-btn"]',
        ) as HTMLButtonElement
      ).click()
    })
    expect(container.textContent).toContain('Witaj w openCard')

    // Page 1 -> Page 2 -> Page 3 (Profile & Goal)
    await act(async () => {
      ;(
        container.querySelector(
          '[data-testid="onboarding-next-btn"]',
        ) as HTMLButtonElement
      ).click()
    })
    await act(async () => {
      ;(
        container.querySelector(
          '[data-testid="onboarding-next-btn"]',
        ) as HTMLButtonElement
      ).click()
    })
    expect(container.textContent).toContain('Dostosuj profil')

    await act(async () => {
      ;(
        container.querySelector(
          '[data-testid="onboarding-goal-50"]',
        ) as HTMLButtonElement
      ).click()
    })
    expect(container.textContent).toContain('50 fiszek / dzień')

    // Page 3 -> Page 4 (FSRS Pace)
    await act(async () => {
      ;(
        container.querySelector(
          '[data-testid="onboarding-next-btn"]',
        ) as HTMLButtonElement
      ).click()
    })
    expect(container.textContent).toContain('Twój rytm pamięci')

    await act(async () => {
      ;(
        container.querySelector(
          '[data-testid="onboarding-fsrs-high_recall"]',
        ) as HTMLButtonElement
      ).click()
    })

    // Page 4 -> Page 5 (Starting Point)
    await act(async () => {
      ;(
        container.querySelector(
          '[data-testid="onboarding-next-btn"]',
        ) as HTMLButtonElement
      ).click()
    })
    expect(container.textContent).toContain('Jak chcesz zacząć?')

    await act(async () => {
      ;(
        container.querySelector(
          '[data-testid="onboarding-finish-btn"]',
        ) as HTMLButtonElement
      ).click()
    })

    expect(onComplete).toHaveBeenCalledWith({ path: 'starter' })

    await act(async () => {
      root.unmount()
    })
  })

  it('calls onSkip when clicking Skip and supports 5-page replay mode', async () => {
    const onComplete = vi.fn()
    const onSkip = vi.fn()
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <WizardHarness isReplay onComplete={onComplete} onSkip={onSkip} />,
      )
    })

    await act(async () => {
      ;(
        container.querySelector(
          '[data-testid="onboarding-skip-btn"]',
        ) as HTMLButtonElement
      ).click()
    })
    expect(onSkip).toHaveBeenCalledTimes(1)

    for (let i = 0; i < 4; i += 1) {
      await act(async () => {
        ;(
          container.querySelector(
            '[data-testid="onboarding-next-btn"]',
          ) as HTMLButtonElement
        ).click()
      })
    }

    expect(container.textContent).toContain('Keep your existing workspace')

    const importCard = container.querySelector(
      '[data-testid="onboarding-replay-import-btn"]',
    ) as HTMLButtonElement
    expect(importCard).toBeTruthy()
    await act(async () => {
      importCard.click()
    })
    expect(importCard.getAttribute('aria-expanded')).toBe('true')

    const starterToggle = container.querySelector(
      '[data-testid="onboarding-replay-toggle-starter"]',
    ) as HTMLButtonElement
    expect(starterToggle).toBeTruthy()
    await act(async () => {
      starterToggle.click()
    })
    expect(starterToggle.getAttribute('aria-checked')).toBe('true')

    await act(async () => {
      ;(
        container.querySelector(
          '[data-testid="onboarding-finish-btn"]',
        ) as HTMLButtonElement
      ).click()
    })

    expect(onComplete).toHaveBeenCalledWith({
      path: 'replay',
      addStarterDoc: true,
      startSpotlight: true,
    })

    await act(async () => {
      root.unmount()
    })
  })
})
