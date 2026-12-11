import { describe, expect, it } from 'vitest'
import {
  buildRemReferences,
  extractTags,
  extractWikiLinkTitles,
  findBacklinks,
  resolveRemByTitle,
} from '@/lib/referenceParser'
import type { Rem, RemTableData } from '@/types/domain'

function makeRem(id: string, content: string, type: Rem['type'] = 'bullet'): Rem {
  return {
    id,
    parentId: null,
    orderKey: 'a0',
    type,
    content,
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '0',
    deletedAt: null,
  }
}

describe('referenceParser', () => {
  it('extracts unique wiki link titles and tags', () => {
    const text = 'Compare [[Mitochondria]] with [[Chloroplast]] and [[Mitochondria]] #biology #high-yield'
    expect(extractWikiLinkTitles(text)).toEqual(['Mitochondria', 'Chloroplast'])
    expect(extractTags(text)).toEqual(['biology', 'high-yield'])
  })

  it('resolves references preferring documents and finds backlinks', () => {
    const doc = makeRem('doc1', 'Mitochondria', 'document')
    const bulletSame = makeRem('b0', 'Mitochondria', 'bullet')
    const refBullet = makeRem('b1', 'Powerhouse is [[Mitochondria]]', 'bullet')

    const all = [bulletSame, doc, refBullet]
    expect(resolveRemByTitle(all, 'mitochondria')?.id).toBe('doc1')
    expect(findBacklinks(all, doc).map((r) => r.id)).toEqual(['b1'])
  })

  it('builds deduplicated remRefs from content and tables while skipping portals, self-links, and deleted/purged rems', () => {
    const doc = makeRem('doc1', 'Cell Biology', 'document')
    const bulletSameTitle = makeRem('b-same', 'Cell Biology', 'bullet')
    const targetBullet = makeRem('b-target', 'ATP', 'bullet')
    const sourceBullet = makeRem(
      'b-src',
      'See [[Cell Biology]], [[ATP]], [[Cell Biology]], and [[b-src]]',
      'bullet',
    )
    const selfRefBullet = makeRem('b-self', 'Link to [[SelfNote]]', 'bullet')
    const selfNamed = makeRem('b-self2', 'SelfNote', 'document')
    const portal = makeRem('p1', '[[Cell Biology]]', 'portal')
    const deletedSource = {
      ...makeRem('b-del', '[[Cell Biology]]', 'bullet'),
      deletedAt: 100,
    }
    const deletedTarget = {
      ...makeRem('doc-del', 'DeletedDoc', 'document'),
      deletedAt: 100,
    }
    const purgedTarget = {
      ...makeRem('doc-purged', 'PurgedDoc', 'document'),
      deletedAt: 100,
      purgedAt: 200,
    }
    const linkToDeleted = makeRem(
      'b-link-del',
      'Links [[DeletedDoc]] and [[PurgedDoc]]',
      'bullet',
    )

    const tableData: RemTableData = {
      title: 'Bio Table',
      rowHeaderLabel: 'Term',
      rowHeaderWidth: 160,
      columns: [
        {
          id: 'c1',
          title: 'Notes',
          type: 'text',
          align: 'left',
          width: 200,
          srEnabled: false,
          srDirection: 'forward',
          srPattern: 'key_to_cell',
        },
      ],
      rows: [
        {
          id: 'r1',
          label: '[[ATP]]',
          cells: {
            c1: { value: 'Inside [[Cell Biology]]' },
          },
        },
      ],
      showHeaderRow: true,
      highlightRowHeaders: true,
      density: 'comfortable',
    }
    const tableBullet: Rem = {
      ...makeRem('b-table', 'Bio Table', 'bullet'),
      table: tableData,
    }

    const refs = buildRemReferences(
      [
        bulletSameTitle,
        doc,
        targetBullet,
        sourceBullet,
        selfRefBullet,
        selfNamed,
        portal,
        deletedSource,
        deletedTarget,
        purgedTarget,
        linkToDeleted,
        tableBullet,
      ],
      12345,
    )

    const pairs = refs.map((r) => `${r.sourceRemId}->${r.targetRemId}`).sort()
    expect(pairs).toEqual([
      'b-self->b-self2',
      'b-src->b-target',
      'b-src->doc1',
      'b-table->b-target',
      'b-table->doc1',
    ])
    expect(refs.every((r) => r.createdAt === 12345)).toBe(true)
  })
})
