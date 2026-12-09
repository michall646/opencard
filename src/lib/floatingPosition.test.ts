import { describe, expect, it } from 'vitest'
import {
  computeFloatingPosition,
  rectFromPoint,
  type RectLike,
  type ViewportRect,
} from '@/lib/floatingPosition'

function makeAnchor(
  top: number,
  left: number,
  width = 40,
  height = 24,
): RectLike {
  return {
    top,
    left,
    width,
    height,
    bottom: top + height,
    right: left + width,
  }
}

describe('computeFloatingPosition', () => {
  const desktop: ViewportRect = { left: 0, top: 0, width: 1280, height: 800 }
  const mobile: ViewportRect = { left: 0, top: 0, width: 390, height: 844 }

  it('places below anchor by default when ample space exists', () => {
    const res = computeFloatingPosition({
      anchor: makeAnchor(100, 200, 80, 32),
      floating: { width: 240, height: 220 },
      viewport: desktop,
      preferredPlacement: 'bottom',
      align: 'start',
      offset: 6,
      margin: 8,
    })

    expect(res.placement).toBe('bottom')
    expect(res.top).toBe(138)
    expect(res.left).toBe(200)
    expect(res.maxWidth).toBe(1264)
    expect(res.maxHeight).toBeGreaterThanOrEqual(220)
  })

  it('flips above anchor when bottom edge would overflow', () => {
    const res = computeFloatingPosition({
      anchor: makeAnchor(720, 100, 80, 28),
      floating: { width: 240, height: 260 },
      viewport: desktop,
      preferredPlacement: 'bottom',
      align: 'start',
      offset: 6,
      margin: 8,
    })

    expect(res.placement).toBe('top')
    expect(res.top).toBe(720 - 6 - 260)
    expect(res.top).toBeGreaterThanOrEqual(8)
  })

  it('flips below anchor when preferredPlacement is top and top space is tight', () => {
    const res = computeFloatingPosition({
      anchor: makeAnchor(24, 180, 60, 20),
      floating: { width: 220, height: 40 },
      viewport: desktop,
      preferredPlacement: 'top',
      align: 'center',
      offset: 10,
      margin: 8,
    })

    expect(res.placement).toBe('bottom')
    expect(res.top).toBe(24 + 20 + 10)
  })

  it('clamps horizontally near right and left viewport edges across alignments', () => {
    const nearRight = computeFloatingPosition({
      anchor: makeAnchor(100, 360, 20, 24),
      floating: { width: 260, height: 180 },
      viewport: mobile,
      align: 'start',
      margin: 8,
    })
    expect(nearRight.left).toBe(390 - 8 - 260)
    expect(nearRight.left + 260).toBeLessThanOrEqual(390 - 8)

    const centeredNearRight = computeFloatingPosition({
      anchor: makeAnchor(100, 350, 30, 20),
      floating: { width: 280, height: 40 },
      viewport: mobile,
      align: 'center',
      margin: 8,
    })
    expect(centeredNearRight.left).toBe(390 - 8 - 280)

    const nearLeftEndAligned = computeFloatingPosition({
      anchor: makeAnchor(100, 12, 24, 24),
      floating: { width: 260, height: 180 },
      viewport: mobile,
      align: 'end',
      margin: 8,
    })
    expect(nearLeftEndAligned.left).toBe(8)
  })

  it('caps maxHeight and maxWidth on constrained mobile/virtual-keyboard viewports without overflowing', () => {
    const keyboardViewport: ViewportRect = {
      left: 0,
      top: 0,
      width: 390,
      height: 280,
    }
    const res = computeFloatingPosition({
      anchor: makeAnchor(140, 20, 40, 24),
      floating: { width: 420, height: 380 },
      viewport: keyboardViewport,
      preferredPlacement: 'bottom',
      align: 'start',
      offset: 6,
      margin: 8,
    })

    expect(res.maxWidth).toBe(390 - 16)
    expect(res.left).toBe(8)
    expect(res.top).toBeGreaterThanOrEqual(8)
    expect(res.maxHeight).toBeLessThanOrEqual(280 - 16)
    expect(res.top + res.maxHeight).toBeLessThanOrEqual(280 - 8)
  })

  it('respects maxHeightCap and non-zero visualViewport offsets', () => {
    const shiftedViewport: ViewportRect = {
      left: 20,
      top: 40,
      width: 390,
      height: 500,
    }
    const res = computeFloatingPosition({
      anchor: rectFromPoint(35, 90),
      floating: { width: 288, height: 400 },
      viewport: shiftedViewport,
      preferredPlacement: 'bottom',
      align: 'start',
      offset: 6,
      margin: 8,
      maxHeightCap: 288,
    })

    expect(res.left).toBe(35)
    expect(res.top).toBe(96)
    expect(res.maxHeight).toBe(288)
    expect(res.top + res.maxHeight).toBeLessThanOrEqual(40 + 500 - 8)
  })
})
