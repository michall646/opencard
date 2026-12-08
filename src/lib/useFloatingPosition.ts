import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react'
import {
  computeFloatingPosition,
  getVisualViewportRect,
  rectFromDOMRect,
  type FloatingPositionResult,
  type HorizontalAlign,
  type RectLike,
  type VerticalPlacement,
} from '@/lib/floatingPosition'

export interface UseFloatingPositionOptions {
  open: boolean
  anchorRef?: RefObject<HTMLElement | null>
  anchorRect?: RectLike | null
  preferredPlacement?: VerticalPlacement
  align?: HorizontalAlign
  offset?: number
  margin?: number
  maxHeightCap?: number
  fallbackWidth?: number
  fallbackHeight?: number
  scrollable?: boolean
}

export interface UseFloatingPositionReturn {
  floatingRef: RefObject<HTMLDivElement | null>
  style: CSSProperties
  placement: VerticalPlacement
}

function getInitialPosition(
  options: UseFloatingPositionOptions,
): FloatingPositionResult {
  const anchor =
    options.anchorRect ??
    (options.anchorRef?.current
      ? rectFromDOMRect(options.anchorRef.current.getBoundingClientRect())
      : { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 })

  return computeFloatingPosition({
    anchor,
    floating: {
      width: options.fallbackWidth ?? 240,
      height: options.fallbackHeight ?? 200,
    },
    viewport: getVisualViewportRect(),
    preferredPlacement: options.preferredPlacement,
    align: options.align,
    offset: options.offset,
    margin: options.margin,
    maxHeightCap: options.maxHeightCap,
  })
}

export function useFloatingPosition(
  options: UseFloatingPositionOptions,
): UseFloatingPositionReturn {
  const floatingRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<FloatingPositionResult>(() =>
    getInitialPosition(options),
  )

  const {
    open,
    anchorRef,
    anchorRect,
    preferredPlacement,
    align,
    offset,
    margin,
    maxHeightCap,
    fallbackWidth = 240,
    fallbackHeight = 200,
    scrollable = true,
  } = options

  const update = useCallback(() => {
    if (!open) return
    const el = floatingRef.current
    const resolvedAnchor =
      anchorRect ??
      (anchorRef?.current
        ? rectFromDOMRect(anchorRef.current.getBoundingClientRect())
        : null)
    if (!resolvedAnchor) return

    let width = fallbackWidth
    let height = fallbackHeight
    if (el) {
      const rect = el.getBoundingClientRect()
      const borderY = Math.max(0, el.offsetHeight - el.clientHeight)
      if (rect.width > 0) {
        width = rect.width
      }
      if (rect.height > 0 || el.scrollHeight > 0) {
        height = Math.max(rect.height, el.scrollHeight + borderY)
      }
    }

    const next = computeFloatingPosition({
      anchor: resolvedAnchor,
      floating: { width, height },
      viewport: getVisualViewportRect(),
      preferredPlacement,
      align,
      offset,
      margin,
      maxHeightCap,
    })

    setPos((prev) => {
      if (
        Math.round(prev.top) === Math.round(next.top) &&
        Math.round(prev.left) === Math.round(next.left) &&
        Math.round(prev.maxHeight) === Math.round(next.maxHeight) &&
        Math.round(prev.maxWidth) === Math.round(next.maxWidth) &&
        prev.placement === next.placement
      ) {
        return prev
      }
      return next
    })
  }, [
    open,
    anchorRef,
    anchorRect,
    preferredPlacement,
    align,
    offset,
    margin,
    maxHeightCap,
    fallbackWidth,
    fallbackHeight,
  ])

  useLayoutEffect(() => {
    if (!open) return
    update()

    const onViewportChange = () => update()
    window.addEventListener('resize', onViewportChange)
    window.addEventListener('scroll', onViewportChange, true)

    const vv = window.visualViewport
    vv?.addEventListener('resize', onViewportChange)
    vv?.addEventListener('scroll', onViewportChange)

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined' && floatingRef.current) {
      ro = new ResizeObserver(() => update())
      ro.observe(floatingRef.current)
    }

    return () => {
      window.removeEventListener('resize', onViewportChange)
      window.removeEventListener('scroll', onViewportChange, true)
      vv?.removeEventListener('resize', onViewportChange)
      vv?.removeEventListener('scroll', onViewportChange)
      ro?.disconnect()
    }
  }, [open, update])

  const style: CSSProperties = {
    position: 'fixed',
    top: pos.top,
    left: pos.left,
    maxHeight: pos.maxHeight,
    maxWidth: pos.maxWidth,
    ...(scrollable ? { overflowY: 'auto' } : {}),
  }

  return {
    floatingRef,
    style,
    placement: pos.placement,
  }
}
