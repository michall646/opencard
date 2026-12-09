import {
  extractCardDelimiter,
  splitClozeAnswerAndHint,
} from '@/lib/cardParser'
import { stripBlockPrefix } from '@/lib/markdownParser'
import { findNextClozeMatch } from '@/lib/math'
import { buildBreadcrumbs } from '@/lib/tree'
import type { Rem } from '@/types/domain'

function formatAncestorBulletText(rawContent: string): string {
  const stripped = stripBlockPrefix(rawContent).trim()
  if (!stripped) return ''

  const delim = extractCardDelimiter(stripped)
  const base = delim ? stripBlockPrefix(delim.left).trim() : stripped

  let out = ''
  let pos = 0
  while (pos < base.length) {
    const match = findNextClozeMatch(base, pos)
    if (!match) {
      out += base.slice(pos)
      break
    }
    out += base.slice(pos, match.start)
    out += splitClozeAnswerAndHint(match.inner).answer
    pos = match.end
  }

  return out.trim()
}

export function extractAncestorContext(
  allRems: Rem[],
  remId: string,
  maxLevels = 2,
): string[] {
  const trail = buildBreadcrumbs(allRems, remId).slice(0, -1)
  const bulletAncestors = trail
    .filter((r) => r.type === 'bullet' && r.deletedAt === null)
    .map((r) => formatAncestorBulletText(r.content))
    .filter(Boolean)

  if (bulletAncestors.length === 0 || maxLevels <= 0) return []
  return bulletAncestors.slice(-maxLevels)
}
