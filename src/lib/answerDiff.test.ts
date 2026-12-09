import { describe, expect, it } from 'vitest'
import { diffAnswerText } from '@/lib/answerDiff'

describe('diffAnswerText (#42)', () => {
  it('handles empty, missing, and extra edge cases', () => {
    expect(diffAnswerText('', '')).toEqual([])
    expect(diffAnswerText('ATP', '')).toEqual([{ kind: 'missing', text: 'ATP' }])
    expect(diffAnswerText('', 'GTP')).toEqual([{ kind: 'extra', text: 'GTP' }])
  })

  it('produces character-level diff for single-word answers', () => {
    const segs = diffAnswerText('Mitochondria', 'Mitocondria')
    expect(segs).toEqual([
      { kind: 'match', text: 'Mitoc' },
      { kind: 'missing', text: 'h' },
      { kind: 'match', text: 'ondria' },
    ])
  })

  it('produces word-level LCS diff with punctuation/case-insensitive matching', () => {
    const segs = diffAnswerText('Inhibits proton pump', 'Blocks proton pump')
    expect(segs).toEqual([
      { kind: 'missing', text: 'Inhibits' },
      { kind: 'extra', text: 'Blocks' },
      { kind: 'match', text: 'proton pump' },
    ])

    const normalizedMatch = diffAnswerText('ATP, NADH.', 'atp nadh')
    expect(normalizedMatch).toEqual([{ kind: 'match', text: 'ATP, NADH.' }])
  })
})
