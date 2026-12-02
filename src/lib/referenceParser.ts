import type { Rem } from '@/types/domain'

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
