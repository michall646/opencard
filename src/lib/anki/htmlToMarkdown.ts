import { findNextMathMatch } from '@/lib/math'

const HTML_NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  times: '×',
  divide: '÷',
  plusmn: '±',
  le: '≤',
  ge: '≥',
  ne: '≠',
  asymp: '≈',
  rarr: '→',
  larr: '←',
  harr: '↔',
}

export function decodeHtmlEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g,
    (full, entity: string) => {
      if (entity.startsWith('#x') || entity.startsWith('#X')) {
        const cp = Number.parseInt(entity.slice(2), 16)
        if (!Number.isNaN(cp) && cp >= 0 && cp <= 0x10ffff) {
          return String.fromCodePoint(cp)
        }
        return full
      }
      if (entity.startsWith('#')) {
        const cp = Number.parseInt(entity.slice(1), 10)
        if (!Number.isNaN(cp) && cp >= 0 && cp <= 0x10ffff) {
          return String.fromCodePoint(cp)
        }
        return full
      }
      const mapped = HTML_NAMED_ENTITIES[entity] ?? HTML_NAMED_ENTITIES[entity.toLowerCase()]
      return mapped ?? full
    },
  )
}

export function normalizeAnkiTag(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, '')
    .replace(/::/g, '-')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function parseAnkiTags(raw: string): string[] {
  if (!raw.trim()) return []
  const parts = raw.trim().split(/[\s,]+/)
  const out: string[] = []
  const seen = new Set<string>()
  for (const part of parts) {
    const normalized = normalizeAnkiTag(part)
    if (!normalized) continue
    const lower = normalized.toLowerCase()
    if (seen.has(lower)) continue
    seen.add(lower)
    out.push(normalized)
  }
  return out
}

/**
 * Strips optional Anki cloze hints `{{c1::answer::hint}}` -> `{{c1::answer}}`
 * while respecting nested `{...}` braces inside LaTeX expressions.
 */
export function convertAnkiClozeHints(text: string): string {
  let out = ''
  let pos = 0

  while (pos < text.length) {
    const start = text.indexOf('{{', pos)
    if (start === -1) {
      out += text.slice(pos)
      break
    }

    const afterOpen = text.slice(start + 2)
    const idxMatch = afterOpen.match(/^c(\d+)::/)
    if (!idxMatch) {
      out += text.slice(pos, start + 2)
      pos = start + 2
      continue
    }

    out += text.slice(pos, start)
    const prefix = `{{c${idxMatch[1]}::`
    const innerStart = start + prefix.length
    let k = innerStart
    let braceDepth = 0
    let hintSepIndex = -1
    let closeIndex = -1

    while (k < text.length) {
      const ch = text[k]
      if (ch === '\\' && k + 1 < text.length) {
        k += 2
        continue
      }
      if (ch === '{') {
        braceDepth += 1
        k += 1
        continue
      }
      if (ch === '}') {
        if (braceDepth > 0) {
          braceDepth -= 1
          k += 1
          continue
        }
        if (text[k + 1] === '}') {
          closeIndex = k
          break
        }
      }
      if (
        braceDepth === 0 &&
        hintSepIndex === -1 &&
        text[k] === ':' &&
        text[k + 1] === ':'
      ) {
        hintSepIndex = k
        k += 2
        continue
      }
      k += 1
    }

    if (closeIndex === -1) {
      out += text.slice(start)
      break
    }

    const answer =
      hintSepIndex !== -1
        ? text.slice(innerStart, hintSepIndex)
        : text.slice(innerStart, closeIndex)
    out += `${prefix}${answer}}}`
    pos = closeIndex + 2
  }

  return out
}

function decodeMediaFilename(rawSrc: string): string {
  const trimmed = decodeHtmlEntities(rawSrc.trim())
  try {
    return decodeURIComponent(trimmed)
  } catch {
    return trimmed
  }
}

function isRemoteOrLocalMediaUrl(src: string): boolean {
  const lower = src.trim().toLowerCase()
  return (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('data:') ||
    lower.startsWith('media:') ||
    lower.startsWith('anki-media://')
  )
}

function parseAttrValue(attrs: string, name: string): string | null {
  const re = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    'i',
  )
  const m = attrs.match(re)
  if (!m) return null
  return (m[1] ?? m[2] ?? m[3] ?? '').trim()
}

export function extractAnkiMediaFilenames(html: string): string[] {
  if (!html) return []
  const filenames: string[] = []
  const seen = new Set<string>()
  const imgRe = /<img\b([^>]*)>/gi
  for (const m of html.matchAll(imgRe)) {
    const src = parseAttrValue(m[1] ?? '', 'src')
    if (!src || isRemoteOrLocalMediaUrl(src)) continue
    const decoded = decodeMediaFilename(src)
    if (decoded && !seen.has(decoded)) {
      seen.add(decoded)
      filenames.push(decoded)
    }
  }
  return filenames
}

export function buildAnkiMediaPlaceholder(filename: string): string {
  return `anki-media://${encodeURIComponent(filename)}`
}

export function resolveAnkiMediaPlaceholders(
  content: string,
  filenameToMediaUri: Map<string, string>,
): string {
  return content.replace(/anki-media:\/\/([^)\s]+)/g, (full, encoded: string) => {
    let filename = encoded
    try {
      filename = decodeURIComponent(encoded)
    } catch {
      filename = encoded
    }
    return filenameToMediaUri.get(filename) ?? full
  })
}

function isSafeExternalHref(href: string): boolean {
  const lower = href.trim().toLowerCase()
  return (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('mailto:')
  )
}

function normalizeMathInner(raw: string): string {
  const withNewlines = raw.replace(/<br\s*\/?>/gi, '\n')
  return decodeHtmlEntities(withNewlines).trim()
}

export interface ConvertAnkiHtmlOptions {
  resolveMediaSrc?: (filename: string) => string | null
  singleLine?: boolean
}

export function convertAnkiHtmlToMarkdown(
  html: string,
  opts: ConvertAnkiHtmlOptions = {},
): string {
  if (!html) return ''

  let text = html
    .replace(/\r\n?/g, '\n')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\[sound:[^\]]+\]/gi, '')

  // Protect & convert Anki MathJax / LaTeX blocks before HTML/Markdown formatting
  const protectedTokens: string[] = []
  const stashToken = (value: string): string => {
    const idx = protectedTokens.length
    protectedTokens.push(value)
    return `\uE000ANKI_TOK_${idx}\uE001`
  }

  text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_, inner: string) => {
    const cleaned = normalizeMathInner(inner)
    return cleaned ? stashToken(`$$${cleaned}$$`) : ''
  })
  text = text.replace(/\[\$\$\]([\s\S]*?)\[\/\$\$\]/gi, (_, inner: string) => {
    const cleaned = normalizeMathInner(inner)
    return cleaned ? stashToken(`$$${cleaned}$$`) : ''
  })
  text = text.replace(/\[latex\]([\s\S]*?)\[\/latex\]/gi, (_, inner: string) => {
    const cleaned = normalizeMathInner(inner)
    return cleaned ? stashToken(`$$${cleaned}$$`) : ''
  })
  text = text.replace(/\\\(([\s\S]*?)\\\)/g, (_, inner: string) => {
    const cleaned = normalizeMathInner(inner)
    return cleaned ? stashToken(`$${cleaned}$`) : ''
  })
  text = text.replace(/\[\$\]([\s\S]*?)\[\/\$\]/gi, (_, inner: string) => {
    const cleaned = normalizeMathInner(inner)
    return cleaned ? stashToken(`$${cleaned}$`) : ''
  })

  // Protect images as Markdown image syntax
  text = text.replace(/<img\b([^>]*)>/gi, (_, attrs: string) => {
    const rawSrc = parseAttrValue(attrs, 'src')
    if (!rawSrc) return ''
    const rawAlt = decodeHtmlEntities(parseAttrValue(attrs, 'alt') ?? '')
      .replace(/[[\]|]/g, '')
      .trim()

    if (isRemoteOrLocalMediaUrl(rawSrc)) {
      const trimmedSrc = decodeHtmlEntities(rawSrc.trim())
      if (trimmedSrc.toLowerCase().startsWith('data:')) {
        return ''
      }
      return stashToken(`![${rawAlt}](${trimmedSrc})`)
    }

    const filename = decodeMediaFilename(rawSrc)
    if (!filename) return ''
    const resolved = opts.resolveMediaSrc?.(filename) ?? buildAnkiMediaPlaceholder(filename)
    return stashToken(`![${rawAlt || filename}](${resolved})`)
  })

  // Convert anchors
  text = text.replace(
    /<a\b([^>]*)>([\s\S]*?)<\/a>/gi,
    (_, attrs: string, innerHtml: string) => {
      const href = decodeHtmlEntities(parseAttrValue(attrs, 'href') ?? '').trim()
      const label = decodeHtmlEntities(innerHtml.replace(/<[^>]+>/g, '')).trim()
      if (!href || !isSafeExternalHref(href)) {
        return label
      }
      const display = label || href
      return `[${display}](${href})`
    },
  )

  // Convert inline emphasis & code
  text = text.replace(/<(?:b|strong)\b[^>]*>([\s\S]*?)<\/(?:b|strong)>/gi, (_, inner: string) => {
    const t = inner.trim()
    return t ? `**${t}**` : ''
  })
  text = text.replace(/<(?:i|em)\b[^>]*>([\s\S]*?)<\/(?:i|em)>/gi, (_, inner: string) => {
    const t = inner.trim()
    return t ? `*${t}*` : ''
  })
  text = text.replace(/<(?:s|del|strike)\b[^>]*>([\s\S]*?)<\/(?:s|del|strike)>/gi, (_, inner: string) => {
    const t = inner.trim()
    return t ? `~~${t}~~` : ''
  })
  text = text.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, inner: string) => {
    const t = inner.trim()
    return t ? `\`${t}\`` : ''
  })
  text = text.replace(/<mark\b[^>]*>([\s\S]*?)<\/mark>/gi, (_, inner: string) => {
    const t = inner.trim()
    return t ? `==${t}==` : ''
  })

  // Convert line/block boundaries to newlines
  text = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(?:p|div|li|tr|h[1-6]|blockquote|pre)>/gi, '\n')
    .replace(/<(?:p|div|ul|ol|table|tbody|thead|tr|h[1-6]|blockquote|pre)\b[^>]*>/gi, '')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<t[dh]\b[^>]*>/gi, '')

  // Strip remaining HTML tags cleanly
  text = text.replace(/<[^>]+>/g, '')

  // Decode entities and normalize spaces per line
  text = decodeHtmlEntities(text)
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  // Restore protected math & image tokens
  text = text.replace(/\uE000ANKI_TOK_(\d+)\uE001/g, (_, rawIdx: string) => {
    const idx = Number.parseInt(rawIdx, 10)
    return protectedTokens[idx] ?? ''
  })

  text = convertAnkiClozeHints(text)

  if (opts.singleLine) {
    text = text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join('; ')
      .replace(/[ \t]{2,}/g, ' ')
      .trim()
  }

  return text
}

/**
 * Neutralizes card delimiters outside math spans and inline code spans so
 * Basic (`::`) or Reversed (`<>`) cards split cleanly on their main separator.
 */
export function sanitizeAnkiCardSide(text: string): string {
  if (!text) return ''

  let out = ''
  let pos = 0

  const sanitizePlainSegment = (segment: string): string =>
    segment
      .replace(/:::/g, '⋮')
      .replace(/::/g, '∶')
      .replace(/<>/g, '‹›')
      .replace(/>>/g, '»')
      .replace(/<</g, '«')
      .replace(/==/g, '⩵')

  while (pos < text.length) {
    const mathMatch = findNextMathMatch(text, pos)
    const codeIdx = text.indexOf('`', pos)

    let nextProtectedStart = -1
    let nextProtectedEnd = -1

    if (codeIdx !== -1 && (!mathMatch || codeIdx < mathMatch.start)) {
      const closeCode = text.indexOf('`', codeIdx + 1)
      if (closeCode !== -1) {
        nextProtectedStart = codeIdx
        nextProtectedEnd = closeCode + 1
      }
    } else if (mathMatch) {
      nextProtectedStart = mathMatch.start
      nextProtectedEnd = mathMatch.end
    }

    if (nextProtectedStart === -1) {
      out += sanitizePlainSegment(text.slice(pos))
      break
    }

    out += sanitizePlainSegment(text.slice(pos, nextProtectedStart))
    out += text.slice(nextProtectedStart, nextProtectedEnd)
    pos = nextProtectedEnd
  }

  return out.trim()
}
