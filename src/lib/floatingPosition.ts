export interface RectLike {
  top: number
  bottom: number
  left: number
  right: number
  width: number
  height: number
}

export interface ViewportRect {
  left: number
  top: number
  width: number
  height: number
}

export type VerticalPlacement = 'bottom' | 'top'
export type HorizontalAlign = 'start' | 'end' | 'center'

export interface ComputeFloatingPositionInput {
  anchor: RectLike
  floating: { width: number; height: number }
  viewport: ViewportRect
  preferredPlacement?: VerticalPlacement
  align?: HorizontalAlign
  offset?: number
  margin?: number
  maxHeightCap?: number
}

export interface FloatingPositionResult {
  top: number
  left: number
  maxHeight: number
  maxWidth: number
  placement: VerticalPlacement
}

export function rectFromDOMRect(
  rect: Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right' | 'width' | 'height'>,
): RectLike {
  return {
    top: rect.top,
    bottom: rect.bottom,
    left: rect.left,
    right: rect.right,
    width: rect.width,
    height: rect.height,
  }
}

export function rectFromPoint(x: number, y: number): RectLike {
  return {
    top: y,
    bottom: y,
    left: x,
    right: x,
    width: 0,
    height: 0,
  }
}

export function getVisualViewportRect(): ViewportRect {
  if (typeof window === 'undefined') {
    return { left: 0, top: 0, width: 1280, height: 800 }
  }
  const vv = window.visualViewport
  if (vv) {
    return {
      left: vv.offsetLeft,
      top: vv.offsetTop,
      width: vv.width,
      height: vv.height,
    }
  }
  return {
    left: 0,
    top: 0,
    width: window.innerWidth,
    height: window.innerHeight,
  }
}

/**
 * Computes viewport-clamped fixed coordinates and size constraints for a floating
 * popover or menu, automatically flipping vertically when needed and clamping
 * both axes inside the visible viewport with consistent edge padding.
 */
export function computeFloatingPosition(
  input: ComputeFloatingPositionInput,
): FloatingPositionResult {
  const {
    anchor,
    floating,
    viewport,
    preferredPlacement = 'bottom',
    align = 'start',
    offset = 6,
    margin = 8,
    maxHeightCap,
  } = input

  const vpLeft = viewport.left + margin
  const vpRight = viewport.left + viewport.width - margin
  const vpTop = viewport.top + margin
  const vpBottom = viewport.top + viewport.height - margin

  const maxWidth = Math.max(0, viewport.width - margin * 2)
  const fullAvailableHeight = Math.max(0, viewport.height - margin * 2)
  const effectiveWidth = Math.min(Math.max(0, floating.width), maxWidth)

  const spaceBelow = Math.max(0, vpBottom - (anchor.bottom + offset))
  const spaceAbove = Math.max(0, anchor.top - offset - vpTop)
  const desiredHeight =
    maxHeightCap !== undefined
      ? Math.min(Math.max(0, floating.height), maxHeightCap)
      : Math.max(0, floating.height)

  let placement: VerticalPlacement
  if (preferredPlacement === 'bottom') {
    if (desiredHeight <= spaceBelow) {
      placement = 'bottom'
    } else if (desiredHeight <= spaceAbove) {
      placement = 'top'
    } else {
      placement = spaceAbove > spaceBelow ? 'top' : 'bottom'
    }
  } else {
    if (desiredHeight <= spaceAbove) {
      placement = 'top'
    } else if (desiredHeight <= spaceBelow) {
      placement = 'bottom'
    } else {
      placement = spaceBelow > spaceAbove ? 'bottom' : 'top'
    }
  }

  const sideAvailable = placement === 'bottom' ? spaceBelow : spaceAbove
  let maxHeight: number
  let top: number

  if (desiredHeight <= sideAvailable) {
    maxHeight = sideAvailable
    top =
      placement === 'bottom'
        ? anchor.bottom + offset
        : anchor.top - offset - desiredHeight
  } else if (sideAvailable >= 100) {
    maxHeight = sideAvailable
    top = placement === 'bottom' ? anchor.bottom + offset : vpTop
  } else {
    maxHeight = fullAvailableHeight
    const clampedH = Math.min(desiredHeight, maxHeight)
    const rawTop =
      placement === 'bottom'
        ? anchor.bottom + offset
        : anchor.top - offset - clampedH
    top = Math.max(vpTop, Math.min(rawTop, vpBottom - clampedH))
  }

  if (maxHeightCap !== undefined) {
    maxHeight = Math.min(maxHeight, maxHeightCap)
  }
  maxHeight = Math.max(0, Math.min(maxHeight, fullAvailableHeight))

  const renderedHeight = Math.min(desiredHeight, maxHeight)
  const maxTop = Math.max(vpTop, vpBottom - renderedHeight)
  top = Math.max(vpTop, Math.min(top, maxTop))
  maxHeight = Math.max(0, Math.min(maxHeight, vpBottom - top))

  const rawLeft =
    align === 'end'
      ? anchor.right - effectiveWidth
      : align === 'center'
        ? anchor.left + anchor.width / 2 - effectiveWidth / 2
        : anchor.left
  const maxLeft = Math.max(vpLeft, vpRight - effectiveWidth)
  const left = Math.max(vpLeft, Math.min(rawLeft, maxLeft))

  return {
    top,
    left,
    maxHeight,
    maxWidth,
    placement,
  }
}
