import { describe, expect, it } from 'vitest'
import { formatHashRoute, parseHashRoute } from '@/lib/hashRoute'

describe('hashRoute', () => {
  it('formats and parses note routes including special characters and legacy rem routes', () => {
    const hash = formatHashRoute({ kind: 'rem', remId: 'doc/with space' })
    expect(hash).toBe('#/note/doc%2Fwith%20space')
    expect(parseHashRoute(hash)).toEqual({
      kind: 'rem',
      remId: 'doc/with space',
    })
    expect(parseHashRoute('#/rem/doc%2Fwith%20space')).toEqual({
      kind: 'rem',
      remId: 'doc/with space',
    })
  })

  it('formats and parses flashcards tabs', () => {
    expect(formatHashRoute({ kind: 'flashcards', tab: 'overview' })).toBe(
      '#/flashcards',
    )
    expect(parseHashRoute('#/flashcards')).toEqual({
      kind: 'flashcards',
      tab: 'overview',
    })
    expect(formatHashRoute({ kind: 'flashcards', tab: 'exams' })).toBe(
      '#/flashcards/exams',
    )
    expect(parseHashRoute('#/flashcards/exams')).toEqual({
      kind: 'flashcards',
      tab: 'exams',
    })
    expect(parseHashRoute('#/flashcards/unknown')).toEqual({
      kind: 'flashcards',
      tab: 'overview',
    })
  })

  it('formats and parses exam routes and rejects empty/unknown hashes', () => {
    expect(formatHashRoute({ kind: 'exam', tab: 'scheduler' })).toBe('#/exam')
    expect(parseHashRoute('#/exam')).toEqual({ kind: 'exam', tab: 'scheduler' })
    expect(formatHashRoute({ kind: 'exam', tab: 'quiz' })).toBe('#/exam/quiz')
    expect(parseHashRoute('#/exam/quiz')).toEqual({ kind: 'exam', tab: 'quiz' })
    expect(parseHashRoute('')).toBeNull()
    expect(parseHashRoute('#/something-else')).toBeNull()
    expect(parseHashRoute('#/note/%E0%A4%A')).toBeNull()
    expect(parseHashRoute('#/rem/%E0%A4%A')).toBeNull()
  })
})
