import { describe, expect, it } from 'vitest'
import {
  extractTags,
  extractWikiLinkTitles,
  findBacklinks,
  resolveRemByTitle,
} from '@/lib/referenceParser'
import type { Rem } from '@/types/domain'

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
})
