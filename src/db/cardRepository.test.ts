import { describe, expect, it } from 'vitest'
import { buildStudyQueue, getCardsForTag } from '@/db/cardRepository'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import type { Card, Rem } from '@/types/domain'

function makeRem(overrides: Partial<Rem> & { id: string }): Rem {
  return {
    parentId: null,
    orderKey: 'a0',
    type: 'bullet',
    content: '',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '0',
    deletedAt: null,
    ...overrides,
  }
}

function makeCard(id: string, remId: string, now = 1_000_000): Card {
  return {
    id,
    remId,
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: `Prompt ${id}`,
    answer: `Answer ${id}`,
    ...createInitialCardSchedule(now),
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
  }
}

describe('tag-scoped cards & study queue', () => {
  const now = 2_000_000
  const allRems: Rem[] = [
    makeRem({ id: 'doc1', type: 'document', content: 'Bio', tags: ['biology'] }),
    makeRem({ id: 'b1', parentId: 'doc1', content: 'Cell :: Unit of life' }),
    makeRem({
      id: 'b2',
      parentId: null,
      content: 'Enzyme :: Catalyst #Biology',
      tags: ['Biology'],
    }),
    makeRem({
      id: 'b3',
      parentId: null,
      content: 'Force :: m*a #physics',
      tags: ['physics'],
    }),
  ]
  const allCards: Card[] = [
    makeCard('c1', 'b1', now),
    makeCard('c2', 'b2', now),
    makeCard('c3', 'b3', now),
  ]

  it('collects cards from tagged rems and their descendants case-insensitively', () => {
    const bioCards = getCardsForTag(allRems, allCards, '#BIOLOGY')
    expect(bioCards.map((c) => c.id).sort()).toEqual(['c1', 'c2'])
    expect(getCardsForTag(allRems, allCards, 'physics').map((c) => c.id)).toEqual([
      'c3',
    ])
    expect(getCardsForTag(allRems, allCards, 'missing')).toEqual([])
  })

  it('filters buildStudyQueue by scopeTag', () => {
    const queue = buildStudyQueue({
      allRems,
      allCards,
      scopeTag: 'biology',
      now: now + 10_000,
    })
    expect(queue.map((c) => c.id).sort()).toEqual(['c1', 'c2'])
  })
})
