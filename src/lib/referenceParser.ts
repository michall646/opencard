import { newId } from '@/lib/tree'
import type { Rem, RemReference } from '@/types/domain'

const WIKILINK_REGEX = /\[\[([^\]]+)\]\]/g
const TAG_REGEX = /(?:^|\s)#([a-zA-Z0-9_-]+)/g

export function extractWikiLinkTitles(content: string): string[] {
  const titles: string[] = []
  for (const match of content.matchAll(WIKILINK_REGEX)) {
    const title = match[1].trim()
    if (title) titles.push(title)
  }
  return [...new Set(titles)]
}

export function extractTags(content: string): string[] {
  const tags: string[] = []
  for (const match of content.matchAll(TAG_REGEX)) {
    const tag = match[1].trim()
    if (tag) tags.push(tag)
  }
  return [...new Set(tags)]
}

export function resolveRemByTitle(
  allRems: Rem[],
  rawTitle: string,
): Rem | null {
  const target = rawTitle.trim().toLowerCase()
  if (!target) return null

  const active = allRems.filter((r) => r.deletedAt === null && r.type !== 'portal')
  // Prefer documents first, then bullets
  const docMatch = active.find(
    (r) => r.type === 'document' && r.content.trim().toLowerCase() === target,
  )
  if (docMatch) return docMatch

  const bulletMatch = active.find(
    (r) => r.type === 'bullet' && r.content.trim().toLowerCase() === target,
  )
  return bulletMatch ?? null
}

export function findBacklinks(allRems: Rem[], targetRem: Rem): Rem[] {
  const targetTitle = targetRem.content.trim().toLowerCase()
  if (!targetTitle) return []

  return allRems.filter((r) => {
    if (r.deletedAt !== null || r.id === targetRem.id || r.type === 'portal') {
      return false
    }
    const links = extractWikiLinkTitles(r.content)
    return links.some((title) => title.toLowerCase() === targetTitle)
  })
}

export function buildRemReferences(
  allRems: Rem[],
  now = Date.now(),
): RemReference[] {
  const docByTitle = new Map<string, Rem>()
  const bulletByTitle = new Map<string, Rem>()

  for (const rem of allRems) {
    if (rem.deletedAt !== null || rem.type === 'portal') continue
    const key = rem.content.trim().toLowerCase()
    if (!key) continue
    if (rem.type === 'document') {
      if (!docByTitle.has(key)) docByTitle.set(key, rem)
    } else if (rem.type === 'bullet') {
      if (!bulletByTitle.has(key)) bulletByTitle.set(key, rem)
    }
  }

  const refs: RemReference[] = []

  for (const rem of allRems) {
    if (rem.deletedAt !== null || rem.type === 'portal') continue
    if (!rem.content.includes('[[') && !rem.table) continue

    const titleList = [...extractWikiLinkTitles(rem.content)]
    if (rem.table) {
      for (const row of rem.table.rows) {
        if (row.label && row.label.includes('[[')) {
          for (const t of extractWikiLinkTitles(row.label)) {
            titleList.push(t)
          }
        }
        for (const col of rem.table.columns) {
          const val = row.cells[col.id]?.value ?? ''
          if (!val || !val.includes('[[')) continue
          for (const t of extractWikiLinkTitles(val)) {
            titleList.push(t)
          }
        }
      }
    }

    if (titleList.length === 0) continue

    const seenTargetIds = new Set<string>()
    for (const rawTitle of titleList) {
      const key = rawTitle.trim().toLowerCase()
      if (!key) continue
      const target = docByTitle.get(key) ?? bulletByTitle.get(key)
      if (!target || target.id === rem.id || seenTargetIds.has(target.id)) {
        continue
      }
      seenTargetIds.add(target.id)
      refs.push({
        id: newId(),
        sourceRemId: rem.id,
        targetRemId: target.id,
        createdAt: now,
      })
    }
  }

  return refs
}
