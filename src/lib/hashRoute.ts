import type { FlashcardsTab } from '@/components/FlashcardsHome'

export type HashRoute =
  | { kind: 'rem'; remId: string }
  | { kind: 'flashcards'; tab: FlashcardsTab }
  | { kind: 'exam'; tab: 'scheduler' | 'quiz' }

const VALID_FLASHCARDS_TABS = new Set<FlashcardsTab>([
  'overview',
  'statistics',
  'decks',
  'exams',
  'cards',
])

export function parseHashRoute(hash: string): HashRoute | null {
  const cleaned = hash.replace(/^#/, '').replace(/^\/+/, '').trim()
  if (!cleaned) return null
  const parts = cleaned.split('/')
  const head = parts[0]

  if ((head === 'note' || head === 'rem') && parts[1]) {
    try {
      const remId = decodeURIComponent(parts.slice(1).join('/'))
      return remId ? { kind: 'rem', remId } : null
    } catch {
      return null
    }
  }

  if (head === 'flashcards') {
    const rawTab = parts[1] as FlashcardsTab | undefined
    const tab =
      rawTab && VALID_FLASHCARDS_TABS.has(rawTab) ? rawTab : 'overview'
    return { kind: 'flashcards', tab }
  }

  if (head === 'exam') {
    const tab = parts[1] === 'quiz' ? 'quiz' : 'scheduler'
    return { kind: 'exam', tab }
  }

  return null
}

export function formatHashRoute(route: HashRoute): string {
  if (route.kind === 'rem') {
    return `#/note/${encodeURIComponent(route.remId)}`
  }
  if (route.kind === 'flashcards') {
    return route.tab === 'overview'
      ? '#/flashcards'
      : `#/flashcards/${route.tab}`
  }
  return route.tab === 'quiz' ? '#/exam/quiz' : '#/exam'
}
