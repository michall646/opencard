import { useEffect, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getOnboardingCopy } from '@/lib/onboarding/onboardingI18n'
import type { SupportedLocale } from '@/lib/settingsStore'

export type SpotlightStopId = 'sidebar' | 'editor' | 'study' | 'headerTools'

interface SpotlightStop {
  id: SpotlightStopId
  desktopSelector: string
  mobileSelector: string
}

const SPOTLIGHT_STOPS: ReadonlyArray<SpotlightStop> = [
  {
    id: 'sidebar',
    desktopSelector:
      '[data-onboarding="sidebar"], [data-onboarding="sidebar-toggle"]',
    mobileSelector: '[data-onboarding="mobile-menu"]',
  },
  {
    id: 'editor',
    desktopSelector: '[data-onboarding="editor-surface"]',
    mobileSelector: '[data-onboarding="editor-surface"]',
  },
  {
    id: 'study',
    desktopSelector: '[data-onboarding="study-action"]',
    mobileSelector: '[data-onboarding="study-action"]',
  },
  {
    id: 'headerTools',
    desktopSelector: '[data-onboarding="header-tools"]',
    mobileSelector: '[data-onboarding="header-tools"]',
  },
]

interface TargetRect {
  top: number
  left: number
  width: number
  height: number
}

export interface OnboardingSpotlightProps {
  open: boolean
  language: SupportedLocale
  onEnsureSidebarOpen?: () => void
  onComplete: () => void
  onSkip: () => void
}

function getIsDesktopViewport(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return true
  return window.matchMedia('(min-width: 768px)').matches
}

function findFirstVisibleTarget(selector: string): HTMLElement | null {
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>(selector),
  )
  for (const el of candidates) {
    const rect = el.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) {
      return el
    }
  }
  return null
}

function OnboardingSpotlightContent({
  language,
  onEnsureSidebarOpen,
  onComplete,
  onSkip,
}: Omit<OnboardingSpotlightProps, 'open'>) {
  const [stepIndex, setStepIndex] = useState(0)
  const [isDesktop, setIsDesktop] = useState(getIsDesktopViewport)
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null)
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }))

  const copy = getOnboardingCopy(language)
  const currentStop = SPOTLIGHT_STOPS[stepIndex] ?? SPOTLIGHT_STOPS[0]
  const stopCopy = copy.spotlight.stops[currentStop.id]

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(min-width: 768px)')
    const onChange = () => setIsDesktop(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    if (isDesktop && currentStop.id === 'sidebar') {
      onEnsureSidebarOpen?.()
    }
  }, [isDesktop, currentStop.id, onEnsureSidebarOpen])

  useLayoutEffect(() => {
    const selector = isDesktop
      ? currentStop.desktopSelector
      : currentStop.mobileSelector

    let rafId = 0
    let resizeObserver: ResizeObserver | null = null

    const measure = () => {
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
      })
      const target = findFirstVisibleTarget(selector)
      if (!target) {
        setTargetRect(null)
        return
      }
      const r = target.getBoundingClientRect()
      const pad = 6
      const clampedLeft = Math.max(4, r.left - pad)
      const clampedTop = Math.max(4, r.top - pad)
      const maxWidth = Math.max(24, window.innerWidth - clampedLeft - 4)
      const maxHeight = Math.max(24, window.innerHeight - clampedTop - 4)
      setTargetRect({
        top: clampedTop,
        left: clampedLeft,
        width: Math.min(r.width + pad * 2, maxWidth),
        height: Math.min(r.height + pad * 2, maxHeight),
      })
    }

    const initialTarget = findFirstVisibleTarget(selector)
    if (initialTarget && typeof initialTarget.scrollIntoView === 'function') {
      initialTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }

    measure()
    rafId = window.requestAnimationFrame(measure)

    if (initialTarget && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(measure)
      resizeObserver.observe(initialTarget)
    }

    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)

    return () => {
      window.cancelAnimationFrame(rafId)
      resizeObserver?.disconnect()
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [currentStop.desktopSelector, currentStop.mobileSelector, isDesktop, stepIndex])

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        onSkip()
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault()
        if (stepIndex >= SPOTLIGHT_STOPS.length - 1) {
          onComplete()
        } else {
          setStepIndex((i) => i + 1)
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        setStepIndex((i) => Math.max(0, i - 1))
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [stepIndex, onComplete, onSkip])

  // Compute desktop popover placement clamped inside viewport
  const desktopCardStyle = (() => {
    const cardWidth = 320
    const cardHeight = 200
    const margin = 16
    const gap = 14

    if (!targetRect) {
      return {
        top: Math.max(margin, (viewport.height - cardHeight) / 2),
        left: Math.max(margin, (viewport.width - cardWidth) / 2),
      }
    }

    let top: number
    let left: number

    if (currentStop.id === 'sidebar') {
      left = targetRect.left + targetRect.width + gap
      top = targetRect.top + 16
      if (left + cardWidth > viewport.width - margin) {
        left = Math.max(margin, targetRect.left)
        top = targetRect.top + targetRect.height + gap
      }
    } else if (currentStop.id === 'editor') {
      left = Math.min(
        viewport.width - cardWidth - margin,
        Math.max(margin, targetRect.left + 24),
      )
      top = Math.max(margin, targetRect.top + 20)
    } else {
      left = targetRect.left + targetRect.width - cardWidth
      top = targetRect.top + targetRect.height + gap
      if (top + cardHeight > viewport.height - margin) {
        top = Math.max(margin, targetRect.top - cardHeight - gap)
      }
    }

    return {
      top: Math.max(margin, Math.min(top, viewport.height - cardHeight - margin)),
      left: Math.max(margin, Math.min(left, viewport.width - cardWidth - margin)),
    }
  })()

  const isLast = stepIndex === SPOTLIGHT_STOPS.length - 1

  const cardBody = (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {SPOTLIGHT_STOPS.map((stop, idx) => (
            <span
              key={stop.id}
              className={cnFallback(
                'h-1.5 rounded-full transition-all',
                idx === stepIndex
                  ? 'w-5 bg-primary'
                  : idx < stepIndex
                    ? 'w-2.5 bg-primary/50'
                    : 'w-2.5 bg-muted',
              )}
            />
          ))}
          <span className="ml-1 text-[11px] font-medium text-muted-foreground tabular-nums">
            {copy.spotlight.stepCounter(stepIndex + 1, SPOTLIGHT_STOPS.length)}
          </span>
        </div>

        <button
          type="button"
          onClick={onSkip}
          aria-label={copy.spotlight.skipTour}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
        >
          <span>{copy.spotlight.skipTour}</span>
          <X className="size-3" />
        </button>
      </div>

      <div className="space-y-1">
        <h2
          id="onboarding-spotlight-title"
          className="text-sm font-semibold text-foreground"
        >
          {stopCopy.title}
        </h2>
        <p className="text-xs text-muted-foreground leading-relaxed">
          {isDesktop ? stopCopy.desktopBody : stopCopy.mobileBody}
        </p>
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={stepIndex === 0}
          onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
          className="h-8 px-2.5 text-xs gap-1"
        >
          <ArrowLeft className="size-3.5" />
          <span>{copy.spotlight.back}</span>
        </Button>

        <Button
          type="button"
          size="sm"
          data-testid="onboarding-spotlight-next"
          onClick={() => {
            if (isLast) {
              onComplete()
            } else {
              setStepIndex((i) => i + 1)
            }
          }}
          className="h-8 px-3 text-xs gap-1"
        >
          <span>
            {isLast ? copy.spotlight.finishTour : copy.spotlight.next}
          </span>
          <ArrowRight className="size-3.5" />
        </Button>
      </div>
    </div>
  )

  return createPortal(
    <div
      className="fixed inset-0 z-[60]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-spotlight-title"
    >
      {/* Click-blocking backdrop; cutout ring provides the spotlight window */}
      {targetRect ? (
        <>
          <div
            className="fixed inset-0"
            onClick={onSkip}
            aria-hidden="true"
          />
          <div
            aria-hidden="true"
            style={{
              top: targetRect.top,
              left: targetRect.left,
              width: targetRect.width,
              height: targetRect.height,
            }}
            className="fixed pointer-events-none rounded-xl ring-2 ring-primary shadow-[0_0_0_9999px_rgba(0,0,0,0.58)] transition-all duration-200"
          />
        </>
      ) : (
        <div
          className="fixed inset-0 bg-black/58"
          onClick={onSkip}
          aria-hidden="true"
        />
      )}

      {isDesktop ? (
        <div
          style={{
            top: desktopCardStyle.top,
            left: desktopCardStyle.left,
          }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-[61] w-80 rounded-xl border bg-popover text-popover-foreground p-4 shadow-2xl onboarding-fade-in"
        >
          {cardBody}
        </div>
      ) : (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-x-3 bottom-3 z-[61] rounded-2xl border bg-popover text-popover-foreground p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl onboarding-slide-up"
        >
          {cardBody}
        </div>
      )}
    </div>,
    document.body,
  )
}

function cnFallback(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ')
}

export function OnboardingSpotlight(props: OnboardingSpotlightProps) {
  if (!props.open) return null
  return <OnboardingSpotlightContent {...props} />
}
