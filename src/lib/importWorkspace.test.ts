import { describe, expect, it, vi } from 'vitest'
import type { Rem } from '@/types/domain'

const { remsPut } = vi.hoisted(() => ({
  remsPut: vi.fn(async (_rems: Rem[]) => undefined),
}))

vi.mock('@/db/database', () => ({
  db: {
    transaction: async (_mode: string, _tables: unknown, fn: () => Promise<void>) =>
      fn(),
    rems: {
      clear: async () => undefined,
      bulkPut: remsPut,
      toArray: async () => [] as Rem[],
    },
    remRefs: { clear: async () => undefined },
    cards: { clear: async () => undefined, bulkPut: async () => undefined, toArray: async () => [] },
    reviewLogs: { clear: async () => undefined, bulkPut: async () => undefined, toArray: async () => [] },
    examPlans: { clear: async () => undefined, bulkPut: async () => undefined, toArray: async () => [] },
    pomoLogs: { clear: async () => undefined, bulkPut: async () => undefined, toArray: async () => [] },
    syncOutbox: { clear: async () => undefined },
    mediaAssets: { clear: async () => undefined },
  },
}))

vi.mock('@/db/remRepository', () => ({
  createRem: vi.fn(),
  syncRefsForRem: vi.fn(async () => undefined),
}))

import {
  importJsonBackup,
  parseJsonBackup,
  parseMarkdownToDocument,
} from '@/lib/importWorkspace'

describe('parseJsonBackup', () => {
  it('parses valid openCard JSON backups with optional logs', () => {
    const payload = parseJsonBackup(
      JSON.stringify({
        app: 'openCard',
        version: 1,
        rems: [{ id: 'r1' }],
        cards: [{ id: 'c1' }],
        examPlans: [{ id: 'p1' }],
        reviewLogs: [{ id: 'l1' }],
        pomoLogs: [{ id: 'm1' }],
      }),
    )
    expect(payload.rems).toHaveLength(1)
    expect(payload.cards).toHaveLength(1)
    expect(payload.examPlans).toHaveLength(1)
    expect(payload.reviewLogs).toHaveLength(1)
    expect(payload.pomoLogs).toHaveLength(1)
    expect(payload.mediaAssets).toEqual([])
  })

  it('parses mediaAssets from openCard JSON backups when present', () => {
    const payload = parseJsonBackup(
      JSON.stringify({
        app: 'openCard',
        version: 1,
        rems: [],
        cards: [],
        mediaAssets: [
          {
            id: 'm1',
            mimeType: 'image/webp',
            dataBase64: 'AQID',
            size: 3,
            width: 200,
            height: 150,
            createdAt: 10,
          },
        ],
      }),
    )
    expect(payload.mediaAssets).toHaveLength(1)
    expect(payload.mediaAssets[0].id).toBe('m1')
  })

  it('parses sync snapshot format missing reviewLogs/pomoLogs gracefully', () => {
    const payload = parseJsonBackup(
      JSON.stringify({
        app: 'openCard',
        rems: [],
        cards: [],
      }),
    )
    expect(payload.examPlans).toEqual([])
    expect(payload.reviewLogs).toEqual([])
    expect(payload.pomoLogs).toEqual([])
  })

  it('rejects malformed or non-openCard JSON', () => {
    expect(() => parseJsonBackup('{bad json')).toThrow('Invalid JSON file.')
    expect(() =>
      parseJsonBackup(JSON.stringify({ app: 'other', rems: [], cards: [] })),
    ).toThrow('Not a valid openCard JSON backup')
  })

  it('preserves deckDisabled when importing JSON backups', async () => {
    remsPut.mockClear()
    await importJsonBackup(
      JSON.stringify({
        app: 'openCard',
        version: 1,
        rems: [
          {
            id: 'doc-off',
            parentId: null,
            orderKey: 'a0',
            type: 'document',
            content: 'Disabled Deck',
            portalTargetId: null,
            isPinned: false,
            collapsed: false,
            tags: [],
            deckDisabled: true,
            createdAt: 1,
            updatedHlc: '0',
            deletedAt: null,
          },
        ],
        cards: [],
      }),
      'replace',
    )

    expect(remsPut).toHaveBeenCalledTimes(1)
    const savedRems = remsPut.mock.calls[0][0] as Rem[]
    expect(savedRems[0].deckDisabled).toBe(true)
  })

  it('throws a user-friendly QuotaExceededError when JSON backup import hits storage quota', async () => {
    remsPut.mockClear()
    remsPut.mockRejectedValueOnce(
      new DOMException('Quota exceeded', 'QuotaExceededError'),
    )

    const payload = JSON.stringify({
      app: 'openCard',
      version: 1,
      rems: [
        {
          id: 'doc-quota',
          parentId: null,
          orderKey: 'a0',
          type: 'document',
          content: 'Quota Test',
          portalTargetId: null,
          isPinned: false,
          collapsed: false,
          tags: [],
          createdAt: 1,
          updatedHlc: '0',
          deletedAt: null,
        },
      ],
      cards: [],
    })

    await expect(importJsonBackup(payload, 'replace')).rejects.toMatchObject({
      name: 'QuotaExceededError',
      message: expect.stringContaining(
        'Import stopped because browser storage is full',
      ),
    })
  })
})

describe('parseMarkdownToDocument', () => {
  it('extracts H1 title, preserves headings/todos/cards/code blocks, and computes nested depths', () => {
    const md = [
      '# Cellular Biology',
      '',
      '## Organelles',
      '- Mitochondria :: Powerhouse of the cell',
      '  - Produces ATP via oxidative phosphorylation',
      '    - Inner membrane folds :: Cristae',
      '- [ ] Review Krebs cycle',
      '* [x] Read chapter 4',
      '> Important exam note',
      '```ts',
      'const atp = 32',
      '```',
    ].join('\n')

    const parsed = parseMarkdownToDocument('cellular-bio.md', md)
    expect(parsed.title).toBe('Cellular Biology')
    expect(parsed.lines).toEqual([
      { depth: 0, content: '## Organelles' },
      { depth: 0, content: 'Mitochondria :: Powerhouse of the cell' },
      { depth: 1, content: 'Produces ATP via oxidative phosphorylation' },
      { depth: 2, content: 'Inner membrane folds :: Cristae' },
      { depth: 0, content: '- [ ] Review Krebs cycle' },
      { depth: 0, content: '- [x] Read chapter 4' },
      { depth: 0, content: '> Important exam note' },
      { depth: 0, content: '```ts\nconst atp = 32\n```' },
    ])
  })

  it('falls back to filename when no H1 heading is present', () => {
    const parsed = parseMarkdownToDocument('neuro_notes.md', '- Axon :: Output fiber')
    expect(parsed.title).toBe('neuro_notes')
    expect(parsed.lines).toEqual([{ depth: 0, content: 'Axon :: Output fiber' }])
  })

  it('preserves inline and multi-line display LaTeX math blocks in Markdown import', () => {
    const md = [
      '# Calculus',
      '- Derivative :: $f\'(x)$',
      '- $$',
      '\\int_0^1 x^2 dx = \\frac{1}{3}',
      '$$',
      '  - $$a^2 + b^2 = c^2$$',
    ].join('\n')

    const parsed = parseMarkdownToDocument('calc.md', md)
    expect(parsed.title).toBe('Calculus')
    expect(parsed.lines).toEqual([
      { depth: 0, content: "Derivative :: $f'(x)$" },
      { depth: 0, content: '$$\n\\int_0^1 x^2 dx = \\frac{1}{3}\n$$' },
      { depth: 1, content: '$$a^2 + b^2 = c^2$$' },
    ])
  })
})
