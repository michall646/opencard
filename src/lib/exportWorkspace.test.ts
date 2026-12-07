import { describe, expect, it } from 'vitest'
import {
  exportRemTreeToMarkdown,
  exportWorkspaceToJson,
} from '@/lib/exportWorkspace'
import type { Rem } from '@/types/domain'

function makeRem(overrides: Partial<Rem>): Rem {
  return {
    id: 'r1',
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

describe('exportWorkspace', () => {
  it('exports nested document tree to indented Markdown', () => {
    const doc = makeRem({ id: 'd1', type: 'document', content: 'Biology' })
    const b1 = makeRem({ id: 'b1', parentId: 'd1', orderKey: 'a0', content: 'Cell' })
    const b2 = makeRem({
      id: 'b2',
      parentId: 'b1',
      orderKey: 'a0',
      content: 'Nucleus :: Stores DNA',
    })

    const md = exportRemTreeToMarkdown([doc, b1, b2], doc)
    expect(md).toBe('# Biology\n\n- Cell\n  - Nucleus :: Stores DNA')
  })

  it('exports active entities and logs to JSON backup', () => {
    const active = makeRem({ id: 'd1', type: 'document', content: 'Active' })
    const deleted = makeRem({ id: 'd2', type: 'document', content: 'Gone', deletedAt: 10 })

    const parsed = JSON.parse(
      exportWorkspaceToJson({
        rems: [active, deleted],
        cards: [],
        examPlans: [],
        reviewLogs: [
          {
            id: 'log-1',
            cardId: 'c1',
            rating: 3,
            elapsedMs: 1200,
            reviewedAt: 500,
            stateBefore: 'new',
            stateAfter: 'learning',
          },
        ],
        pomoLogs: [
          {
            id: 'pomo-1',
            targetRemId: 'd1',
            durationSec: 1500,
            cardsReviewed: 5,
            completedAt: 1000,
          },
        ],
      }),
    )
    expect(parsed.app).toBe('openCard')
    expect(parsed.rems).toHaveLength(1)
    expect(parsed.rems[0].id).toBe('d1')
    expect(parsed.reviewLogs).toHaveLength(1)
    expect(parsed.pomoLogs).toHaveLength(1)
  })

  it('preserves inline and display LaTeX math in Markdown export', () => {
    const doc = makeRem({ id: 'd1', type: 'document', content: 'Physics' })
    const b1 = makeRem({
      id: 'b1',
      parentId: 'd1',
      orderKey: 'a0',
      content: 'Energy :: $E=mc^2$',
    })
    const b2 = makeRem({
      id: 'b2',
      parentId: 'd1',
      orderKey: 'a1',
      content: '$$\nF = ma\n$$',
    })

    const md = exportRemTreeToMarkdown([doc, b1, b2], doc)
    expect(md).toBe('# Physics\n\n- Energy :: $E=mc^2$\n- $$\nF = ma\n$$')
  })

  it('includes mediaAssets in JSON backup when provided', () => {
    const parsed = JSON.parse(
      exportWorkspaceToJson({
        rems: [makeRem({ id: 'd1', type: 'document', content: 'Images' })],
        cards: [],
        examPlans: [],
        mediaAssets: [
          {
            id: 'img1',
            mimeType: 'image/png',
            dataBase64: 'AQID',
            size: 3,
            width: 100,
            height: 80,
            createdAt: 42,
          },
        ],
      }),
    )
    expect(parsed.mediaAssets).toHaveLength(1)
    expect(parsed.mediaAssets[0].id).toBe('img1')
  })
})
