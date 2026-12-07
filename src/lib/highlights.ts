import type { HighlightColor } from '@/types/domain'

export interface HighlightColorConfig {
  id: HighlightColor
  label: string
  swatchClass: string
  inlineClass: string
  bulletClass: string
}

export const HIGHLIGHT_COLORS: ReadonlyArray<HighlightColorConfig> = [
  {
    id: 'yellow',
    label: 'Yellow',
    swatchClass: 'bg-amber-400',
    inlineClass:
      'bg-amber-300/45 text-amber-950 dark:bg-amber-400/25 dark:text-amber-200 rounded px-1 py-0.5 box-decoration-clone',
    bulletClass: 'bg-amber-400/12 dark:bg-amber-400/10',
  },
  {
    id: 'red',
    label: 'Red',
    swatchClass: 'bg-rose-400',
    inlineClass:
      'bg-rose-300/45 text-rose-950 dark:bg-rose-500/25 dark:text-rose-200 rounded px-1 py-0.5 box-decoration-clone',
    bulletClass: 'bg-rose-500/10 dark:bg-rose-500/10',
  },
  {
    id: 'green',
    label: 'Green',
    swatchClass: 'bg-emerald-400',
    inlineClass:
      'bg-emerald-300/45 text-emerald-950 dark:bg-emerald-500/25 dark:text-emerald-200 rounded px-1 py-0.5 box-decoration-clone',
    bulletClass: 'bg-emerald-500/10 dark:bg-emerald-500/10',
  },
  {
    id: 'blue',
    label: 'Blue',
    swatchClass: 'bg-sky-400',
    inlineClass:
      'bg-sky-300/45 text-sky-950 dark:bg-sky-500/25 dark:text-sky-200 rounded px-1 py-0.5 box-decoration-clone',
    bulletClass: 'bg-sky-500/10 dark:bg-sky-500/10',
  },
  {
    id: 'purple',
    label: 'Purple',
    swatchClass: 'bg-violet-400',
    inlineClass:
      'bg-violet-300/45 text-violet-950 dark:bg-violet-500/25 dark:text-violet-200 rounded px-1 py-0.5 box-decoration-clone',
    bulletClass: 'bg-violet-500/10 dark:bg-violet-500/10',
  },
  {
    id: 'orange',
    label: 'Orange',
    swatchClass: 'bg-orange-400',
    inlineClass:
      'bg-orange-300/45 text-orange-950 dark:bg-orange-500/25 dark:text-orange-200 rounded px-1 py-0.5 box-decoration-clone',
    bulletClass: 'bg-orange-500/10 dark:bg-orange-500/10',
  },
]

const COLOR_MAP = new Map<HighlightColor, HighlightColorConfig>(
  HIGHLIGHT_COLORS.map((c) => [c.id, c]),
)

export function isHighlightColor(value: string): value is HighlightColor {
  return COLOR_MAP.has(value as HighlightColor)
}

export function getHighlightConfig(
  color: HighlightColor | null | undefined,
): HighlightColorConfig | null {
  if (!color) return null
  return COLOR_MAP.get(color) ?? null
}

export function formatInlineHighlight(
  text: string,
  color: HighlightColor = 'yellow',
): string {
  const trimmed = text.trim()
  if (!trimmed) return text
  return color === 'yellow' ? `==${trimmed}==` : `==${color}:${trimmed}==`
}
