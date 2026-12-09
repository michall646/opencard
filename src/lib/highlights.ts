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
    swatchClass: 'hl-swatch-yellow',
    inlineClass: 'hl-inline-yellow',
    bulletClass: 'hl-bullet-yellow',
  },
  {
    id: 'red',
    label: 'Red',
    swatchClass: 'hl-swatch-red',
    inlineClass: 'hl-inline-red',
    bulletClass: 'hl-bullet-red',
  },
  {
    id: 'green',
    label: 'Green',
    swatchClass: 'hl-swatch-green',
    inlineClass: 'hl-inline-green',
    bulletClass: 'hl-bullet-green',
  },
  {
    id: 'blue',
    label: 'Blue',
    swatchClass: 'hl-swatch-blue',
    inlineClass: 'hl-inline-blue',
    bulletClass: 'hl-bullet-blue',
  },
  {
    id: 'purple',
    label: 'Purple',
    swatchClass: 'hl-swatch-purple',
    inlineClass: 'hl-inline-purple',
    bulletClass: 'hl-bullet-purple',
  },
  {
    id: 'orange',
    label: 'Orange',
    swatchClass: 'hl-swatch-orange',
    inlineClass: 'hl-inline-orange',
    bulletClass: 'hl-bullet-orange',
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
