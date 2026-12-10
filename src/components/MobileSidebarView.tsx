import { memo, useEffect, useRef, type ReactNode } from 'react'

export type MobileSidebarViewState = 'closed' | 'open' | 'closing'

interface MobileSidebarViewProps {
  state: MobileSidebarViewState
  onClosed: () => void
  children: ReactNode
}

export const MobileSidebarView = memo(function MobileSidebarView({
  state,
  onClosed,
  children,
}: MobileSidebarViewProps) {
  const closedNotifiedRef = useRef(false)

  useEffect(() => {
    if (state === 'open') {
      closedNotifiedRef.current = false
      return
    }
    if (state !== 'closing') return
    closedNotifiedRef.current = false
    const timer = window.setTimeout(() => {
      if (!closedNotifiedRef.current) {
        closedNotifiedRef.current = true
        onClosed()
      }
    }, 200)
    return () => window.clearTimeout(timer)
  }, [state, onClosed])

  if (state === 'closed') return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Navigation sidebar"
      data-testid="mobile-sidebar-view"
      data-state={state}
      onAnimationEnd={(e) => {
        if (
          state === 'closing' &&
          e.target === e.currentTarget &&
          !closedNotifiedRef.current
        ) {
          closedNotifiedRef.current = true
          onClosed()
        }
      }}
      className="fixed inset-0 z-40 md:hidden flex bg-sidebar pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sidebar-mobile-view"
    >
      {children}
    </div>
  )
})
