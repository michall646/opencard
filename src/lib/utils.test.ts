import { describe, expect, it } from 'vitest'
import { generateKeyBetween } from 'fractional-indexing'
import { cn } from '@/lib/utils'

describe('opencard foundation', () => {
  it('merges tailwind class names cleanly', () => {
    expect(cn('px-2 py-1', 'px-4')).toBe('py-1 px-4')
  })

  it('generates monotonic fractional index keys', () => {
    const first = generateKeyBetween(null, null)
    const second = generateKeyBetween(first, null)
    const middle = generateKeyBetween(first, second)

    expect(first < middle).toBe(true)
    expect(middle < second).toBe(true)
  })
})
