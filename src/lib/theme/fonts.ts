import type { EditorFont } from '@/lib/settingsStore'

export type FontCategory = 'ui' | 'editor' | 'mono'

export interface FontOption {
  id: string
  label: string
  category: FontCategory | 'both'
  stack: string
  online?: boolean
  googleFamily?: string
  description: string
}

export const SYSTEM_SANS_STACK =
  'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
export const SYSTEM_SERIF_STACK =
  'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif'
export const SYSTEM_MONO_STACK =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace'

export const FONT_OPTIONS: ReadonlyArray<FontOption> = [
  // Offline-safe local / system stacks
  {
    id: 'system-sans',
    label: 'System Sans',
    category: 'both',
    stack: SYSTEM_SANS_STACK,
    description: 'Native OS sans-serif',
  },
  {
    id: 'humanist-sans',
    label: 'Humanist Sans',
    category: 'both',
    stack:
      '"Segoe UI", Optima, Candara, Calibri, ui-sans-serif, system-ui, sans-serif',
    description: 'Warm, legible UI sans',
  },
  {
    id: 'geometric-sans',
    label: 'Geometric Sans',
    category: 'both',
    stack:
      '"Avenir Next", Avenir, "Century Gothic", ui-sans-serif, system-ui, sans-serif',
    description: 'Clean geometric shapes',
  },
  {
    id: 'classic-serif',
    label: 'Classic Serif',
    category: 'editor',
    stack:
      '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Georgia, Cambria, serif',
    description: 'Book-style reading serif',
  },
  {
    id: 'reading-serif',
    label: 'Editorial Serif',
    category: 'editor',
    stack:
      'Charter, "Bitstream Charter", "Sitka Text", Cambria, Georgia, serif',
    description: 'Crisp long-form notes',
  },
  {
    id: 'system-mono',
    label: 'System Mono',
    category: 'mono',
    stack: SYSTEM_MONO_STACK,
    description: 'Native OS monospace',
  },

  // Opt-in Google Fonts (with local fallbacks)
  {
    id: 'inter',
    label: 'Inter',
    category: 'both',
    online: true,
    googleFamily: 'Inter:wght@400;500;600;700',
    stack: `"Inter", ${SYSTEM_SANS_STACK}`,
    description: 'Crisp geometric UI (Google)',
  },
  {
    id: 'plus-jakarta-sans',
    label: 'Plus Jakarta Sans',
    category: 'both',
    online: true,
    googleFamily: 'Plus+Jakarta+Sans:wght@400;500;600;700',
    stack: `"Plus Jakarta Sans", ${SYSTEM_SANS_STACK}`,
    description: 'Friendly modern sans (Google)',
  },
  {
    id: 'ibm-plex-sans',
    label: 'IBM Plex Sans',
    category: 'both',
    online: true,
    googleFamily: 'IBM+Plex+Sans:wght@400;500;600;700',
    stack: `"IBM Plex Sans", ${SYSTEM_SANS_STACK}`,
    description: 'Technical clarity (Google)',
  },
  {
    id: 'literata',
    label: 'Literata',
    category: 'editor',
    online: true,
    googleFamily: 'Literata:ital,opsz,wght@0,7..72,400..700;1,7..72,400..700',
    stack: `"Literata", ${SYSTEM_SERIF_STACK}`,
    description: 'E-book reading serif (Google)',
  },
  {
    id: 'lora',
    label: 'Lora',
    category: 'editor',
    online: true,
    googleFamily: 'Lora:ital,wght@0,400..700;1,400..700',
    stack: `"Lora", ${SYSTEM_SERIF_STACK}`,
    description: 'Balanced contemporary serif (Google)',
  },
  {
    id: 'jetbrains-mono',
    label: 'JetBrains Mono',
    category: 'mono',
    online: true,
    googleFamily: 'JetBrains+Mono:wght@400;500;600',
    stack: `"JetBrains Mono", ${SYSTEM_MONO_STACK}`,
    description: 'Developer monospace (Google)',
  },
  {
    id: 'fira-code',
    label: 'Fira Code',
    category: 'mono',
    online: true,
    googleFamily: 'Fira+Code:wght@400;500;600',
    stack: `"Fira Code", ${SYSTEM_MONO_STACK}`,
    description: 'Monospace with ligatures (Google)',
  },
]

const FONT_MAP = new Map<string, FontOption>(FONT_OPTIONS.map((f) => [f.id, f]))

export function getFontOption(id: string | undefined): FontOption | null {
  if (!id) return null
  return FONT_MAP.get(id) ?? null
}

export function getFontOptionsForCategory(
  category: FontCategory,
): FontOption[] {
  return FONT_OPTIONS.filter((f) => {
    if (category === 'mono') return f.category === 'mono'
    if (category === 'ui') return f.category === 'ui' || f.category === 'both'
    return f.category === 'editor' || f.category === 'both' || f.category === 'mono'
  })
}

export function legacyEditorFontToFontId(font: EditorFont | undefined): string {
  if (font === 'serif') return 'classic-serif'
  if (font === 'mono') return 'system-mono'
  return 'system-sans'
}

export function fontIdToLegacyEditorFont(fontId: string): EditorFont {
  const opt = FONT_MAP.get(fontId)
  if (opt?.category === 'mono' || fontId.includes('mono')) return 'mono'
  if (opt?.category === 'editor' && opt.id.includes('serif')) return 'serif'
  if (fontId === 'literata' || fontId === 'lora') return 'serif'
  return 'sans'
}

export function sanitizeCustomFontFamily(raw: string): string {
  return raw.replace(/[;{}<>\\/\r\n]/g, '').trim().slice(0, 120)
}

function defaultStackForCategory(category: FontCategory): string {
  if (category === 'mono') return SYSTEM_MONO_STACK
  return SYSTEM_SANS_STACK
}

export function resolveFontStack(
  fontIdOrCustom: string | undefined,
  category: FontCategory,
  allowOnlineFonts: boolean,
): string {
  if (!fontIdOrCustom || !fontIdOrCustom.trim()) {
    return defaultStackForCategory(category)
  }

  const trimmed = fontIdOrCustom.trim()
  const option = FONT_MAP.get(trimmed)
  if (option) {
    if (option.online && !allowOnlineFonts) {
      if (category === 'mono') return SYSTEM_MONO_STACK
      if (option.category === 'editor') return SYSTEM_SERIF_STACK
      return SYSTEM_SANS_STACK
    }
    return option.stack
  }

  const safeCustom = sanitizeCustomFontFamily(trimmed)
  if (!safeCustom) return defaultStackForCategory(category)
  const fallback = defaultStackForCategory(category)
  return safeCustom.includes(',') ? safeCustom : `"${safeCustom}", ${fallback}`
}

export function buildGoogleFontsStylesheetUrl(
  fontIds: Array<string | undefined>,
  allowOnlineFonts: boolean,
): string | null {
  if (!allowOnlineFonts) return null
  const families: string[] = []
  const seen = new Set<string>()
  for (const id of fontIds) {
    if (!id) continue
    const opt = FONT_MAP.get(id)
    if (opt?.online && opt.googleFamily && !seen.has(opt.googleFamily)) {
      seen.add(opt.googleFamily)
      families.push(`family=${opt.googleFamily}`)
    }
  }
  if (families.length === 0) return null
  return `https://fonts.googleapis.com/css2?${families.join('&')}&display=swap`
}
