import { describe, expect, it } from 'vitest'
import { DEFAULT_AI_CONFIG } from '@/lib/ai/config'
import { buildCardContext } from '@/lib/ai/contextBuilder'
import {
  buildHintAction,
  buildPostRevealTutorSystemPrompt,
  buildPreRevealTutorSystemPrompt,
  extractBulletNoteSuggestion,
  extractSuggestedCardText,
  getPostRevealQuickActions,
  getPreRevealQuickActions,
} from '@/lib/ai/prompts'
import type { Card, Rem } from '@/types/domain'

function makeContext() {
  const doc: Rem = {
    id: 'd1',
    parentId: null,
    orderKey: 'a0',
    type: 'document',
    content: 'Biology',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '000000010-t',
    deletedAt: null,
  }
  const rem: Rem = {
    ...doc,
    id: 'b1',
    parentId: 'd1',
    type: 'bullet',
    content: 'Powerhouse of the cell :: Mitochondria',
  }
  const card: Card = {
    id: 'c1',
    remId: 'b1',
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: 'Powerhouse of the cell',
    answer: 'Mitochondria',
    fsrsState: 'learning',
    stability: 1.5,
    difficulty: 6,
    elapsedDays: 0,
    scheduledDays: 1,
    reps: 2,
    lapses: 1,
    dueAt: 1000,
    lastReviewedAt: 500,
    suspended: false,
    updatedHlc: '000000010-t',
    deletedAt: null,
  }
  return buildCardContext({
    card,
    allRems: [doc, rem],
    hideAnswerInPreview: true,
  })
}

describe('AI tutor prompts & write-back extractors', () => {
  it('builds anti-spoiler pre-reveal system prompt with response language and tutor style', () => {
    const context = makeContext()
    const prompt = buildPreRevealTutorSystemPrompt({
      config: {
        ...DEFAULT_AI_CONFIG,
        tutorStyle: 'socratic',
        responseLanguage: 'auto',
      },
      appLanguage: 'pl',
      context,
    })

    expect(prompt).toContain('NEVER reveal')
    expect(prompt).toContain('progressive hint ladder')
    expect(prompt).toContain('Socratic')
    expect(prompt).toContain('Respond in Polish')
    expect(prompt).toContain('Powerhouse of the cell')
  })

  it('builds post-reveal system prompt with opencard-card rewrite instructions', () => {
    const context = makeContext()
    const prompt = buildPostRevealTutorSystemPrompt({
      config: {
        ...DEFAULT_AI_CONFIG,
        tutorStyle: 'concise',
        responseLanguage: 'de',
      },
      appLanguage: 'en',
      context,
    })

    expect(prompt).toContain('FSRS memory metrics')
    expect(prompt).toContain('```opencard-card')
    expect(prompt).toContain('concise')
    expect(prompt).toContain('Respond in German')
  })

  it('progresses through pre-reveal hint levels 1 -> 2 -> 3 -> extra', () => {
    expect(buildHintAction(1).label).toBe('Hint (1/3)')
    expect(buildHintAction(2).label).toBe('Next Hint (2/3)')
    expect(buildHintAction(3).label).toBe('Final Clue (3/3)')

    expect(getPreRevealQuickActions(0)[0].id).toBe('hint-1')
    expect(getPreRevealQuickActions(1)[0].id).toBe('hint-2')
    expect(getPreRevealQuickActions(2)[0].id).toBe('hint-3')
    expect(getPreRevealQuickActions(3)[0].id).toBe('hint-extra')

    const postChips = getPostRevealQuickActions()
    expect(postChips.map((c) => c.label)).toEqual([
      'Explain simply',
      'Mnemonic',
      'Give analogy',
      'Improve card',
    ])
  })

  it('extracts valid suggested card edits from fenced opencard-card blocks or inline card lines', () => {
    const fenced = [
      'Try making it more specific:',
      '```opencard-card',
      'Primary site of aerobic ATP synthesis :: Mitochondria',
      '```',
    ].join('\n')
    expect(extractSuggestedCardText(fenced)).toBe(
      'Primary site of aerobic ATP synthesis :: Mitochondria',
    )

    const inlineCloze =
      'Suggested card: The {{c1::mitochondria}} produce most cellular ATP.'
    expect(extractSuggestedCardText(inlineCloze)).toBe(
      'The {{c1::mitochondria}} produce most cellular ATP.',
    )

    expect(extractSuggestedCardText('Just a plain prose explanation.')).toBeNull()
  })

  it('cleans and formats bullet note suggestions cleanly', () => {
    const response = [
      '### Memory Hook',
      '- **Mighty** mitochondria = **mighty** ATP power plant.',
      '```opencard-card',
      'Cell powerhouse :: Mitochondria',
      '```',
    ].join('\n')

    expect(extractBulletNoteSuggestion(response, 'mnemonic')).toBe(
      'Mnemonic: Memory Hook **Mighty** mitochondria = **mighty** ATP power plant.',
    )

    const fencedNote =
      '```mnemonic\nThink: "Mighty Mitochondria makes money (ATP)"\n```'
    expect(extractBulletNoteSuggestion(fencedNote, 'mnemonic')).toBe(
      'Mnemonic: Think: "Mighty Mitochondria makes money (ATP)"',
    )
  })
})
