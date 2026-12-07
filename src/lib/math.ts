import katex from 'katex'

export interface MathRenderResultOk {
  ok: true
  html: string
}

export interface MathRenderResultErr {
  ok: false
  error: string
}

export type MathRenderResult = MathRenderResultOk | MathRenderResultErr

export function renderKatex(
  latex: string,
  displayMode: boolean,
): MathRenderResult {
  const trimmed = latex.trim()
  if (!trimmed) {
    return { ok: false, error: 'Empty LaTeX expression' }
  }
  try {
    const html = katex.renderToString(trimmed, {
      displayMode,
      throwOnError: true,
      strict: 'ignore',
      trust: false,
    })
    return { ok: true, html }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Invalid LaTeX expression'
    return { ok: false, error: message }
  }
}

function isEscaped(text: string, index: number): boolean {
  let backslashes = 0
  let i = index - 1
  while (i >= 0 && text[i] === '\\') {
    backslashes += 1
    i -= 1
  }
  return backslashes % 2 === 1
}

export interface MathSpanMatch {
  start: number
  end: number
  latex: string
  display: boolean
}

export function findNextMathMatch(
  text: string,
  fromIndex = 0,
): MathSpanMatch | null {
  let pos = fromIndex

  while (pos < text.length) {
    const start = text.indexOf('$', pos)
    if (start === -1) return null

    if (isEscaped(text, start)) {
      pos = start + 1
      continue
    }

    // Display math: $$...$$
    if (text[start + 1] === '$') {
      let search = start + 2
      while (search < text.length) {
        const closeIdx = text.indexOf('$$', search)
        if (closeIdx === -1) break
        if (isEscaped(text, closeIdx)) {
          search = closeIdx + 1
          continue
        }
        const inner = text.slice(start + 2, closeIdx)
        const trimmed = inner.trim()
        if (trimmed.length > 0) {
          return {
            start,
            end: closeIdx + 2,
            latex: trimmed,
            display: true,
          }
        }
        search = closeIdx + 2
        break
      }
      pos = start + 2
      continue
    }

    // Inline math: $...$ (single line, non-whitespace adjacent, non-currency)
    const firstInner = text[start + 1]
    if (!firstInner || /\s/.test(firstInner)) {
      pos = start + 1
      continue
    }

    let j = start + 1
    let found: MathSpanMatch | null = null
    while (j < text.length) {
      const ch = text[j]
      if (ch === '\n' || ch === '\r') break
      if (ch === '\\' && j + 1 < text.length) {
        j += 2
        continue
      }
      if (ch === '$') {
        // Double $$ inside single-$ scan shouldn't close as single $
        if (text[j + 1] === '$') {
          j += 2
          continue
        }
        const prevChar = text[j - 1]
        const nextChar = j + 1 < text.length ? text[j + 1] : ''
        const prevIsSpace = /\s/.test(prevChar)
        const nextIsDigit = nextChar !== '' && /[0-9]/.test(nextChar)
        if (j > start + 1 && !prevIsSpace && !nextIsDigit) {
          const inner = text.slice(start + 1, j)
          if (inner.trim().length > 0) {
            found = {
              start,
              end: j + 1,
              latex: inner,
              display: false,
            }
            break
          }
        }
        // Unescaped $ that is not a valid closing delimiter terminates this candidate
        break
      }
      j += 1
    }

    if (found) return found
    pos = start + 1
  }

  return null
}

export interface ClozeSpanMatch {
  start: number
  end: number
  raw: string
  index: number | null
  inner: string
  innerStart: number
}

export function findNextClozeMatch(
  text: string,
  fromIndex = 0,
): ClozeSpanMatch | null {
  let pos = fromIndex

  while (pos < text.length) {
    const start = text.indexOf('{{', pos)
    if (start === -1) return null

    const afterOpen = text.slice(start + 2)
    const idxMatch = afterOpen.match(/^c(\d+)::/)
    const parsedIndex = idxMatch ? Number.parseInt(idxMatch[1], 10) : null
    const prefixLen = idxMatch ? 2 + idxMatch[0].length : 2
    const innerStart = start + prefixLen

    let k = innerStart
    let braceDepth = 0
    let firstDoubleClose = -1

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
        if (text[k + 1] === '}' && firstDoubleClose === -1) {
          firstDoubleClose = k
        }
        if (braceDepth > 0) {
          braceDepth -= 1
          k += 1
          continue
        }
        if (text[k + 1] === '}') {
          const inner = text.slice(innerStart, k)
          if (inner.length > 0) {
            return {
              start,
              end: k + 2,
              raw: text.slice(start, k + 2),
              index: parsedIndex,
              inner,
              innerStart,
            }
          }
          break
        }
      }
      k += 1
    }

    // Fallback to first }} if braces inside cloze were unbalanced
    if (firstDoubleClose > innerStart) {
      const inner = text.slice(innerStart, firstDoubleClose)
      if (inner.length > 0) {
        return {
          start,
          end: firstDoubleClose + 2,
          raw: text.slice(start, firstDoubleClose + 2),
          index: parsedIndex,
          inner,
          innerStart,
        }
      }
    }

    pos = start + 2
  }

  return null
}

export function maskMathSpans(text: string): string {
  let out = ''
  let pos = 0
  while (pos < text.length) {
    const m = findNextMathMatch(text, pos)
    if (!m) {
      out += text.slice(pos)
      break
    }
    out += text.slice(pos, m.start)
    out += ' '.repeat(m.end - m.start)
    pos = m.end
  }
  return out
}

export function maskClozeSpans(text: string): string {
  let out = ''
  let pos = 0
  while (pos < text.length) {
    const m = findNextClozeMatch(text, pos)
    if (!m) {
      out += text.slice(pos)
      break
    }
    out += text.slice(pos, m.start)
    out += ' '.repeat(m.end - m.start)
    pos = m.end
  }
  return out
}
