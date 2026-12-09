export interface AnswerDiffSegment {
  kind: 'match' | 'extra' | 'missing'
  text: string
}

function normalizeToken(token: string): string {
  return token
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
}

function computeLcsOps<T>(
  expected: T[],
  actual: T[],
  isEqual: (a: T, b: T) => boolean,
): Array<{ kind: 'match' | 'extra' | 'missing'; item: T }> {
  const m = expected.length
  const n = actual.length
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    Array<number>(n + 1).fill(0),
  )

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (isEqual(expected[i], actual[j])) {
        dp[i][j] = 1 + dp[i + 1][j + 1]
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1])
      }
    }
  }

  const ops: Array<{ kind: 'match' | 'extra' | 'missing'; item: T }> = []
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (isEqual(expected[i], actual[j])) {
      ops.push({ kind: 'match', item: expected[i] })
      i += 1
      j += 1
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ kind: 'missing', item: expected[i] })
      i += 1
    } else {
      ops.push({ kind: 'extra', item: actual[j] })
      j += 1
    }
  }
  while (i < m) {
    ops.push({ kind: 'missing', item: expected[i++] })
  }
  while (j < n) {
    ops.push({ kind: 'extra', item: actual[j++] })
  }
  return ops
}

export function diffAnswerText(
  expectedRaw: string,
  actualRaw: string,
): AnswerDiffSegment[] {
  const expected = expectedRaw.trim()
  const actual = actualRaw.trim()
  if (!expected && !actual) return []
  if (!actual) return [{ kind: 'missing', text: expected }]
  if (!expected) return [{ kind: 'extra', text: actual }]

  const expWords = expected.split(/\s+/).filter(Boolean)
  const actWords = actual.split(/\s+/).filter(Boolean)

  // Character-level diff for single-word terms
  if (expWords.length === 1 && actWords.length === 1 && expected.length <= 48 && actual.length <= 48) {
    const expChars = Array.from(expected)
    const actChars = Array.from(actual)
    const ops = computeLcsOps(
      expChars,
      actChars,
      (a, b) => a.toLowerCase() === b.toLowerCase(),
    )
    const merged: AnswerDiffSegment[] = []
    for (const op of ops) {
      const prev = merged[merged.length - 1]
      if (prev && prev.kind === op.kind) {
        prev.text += op.item
      } else {
        merged.push({ kind: op.kind, text: op.item })
      }
    }
    return merged
  }

  // Word-level diff
  const ops = computeLcsOps(expWords, actWords, (a, b) => {
    const na = normalizeToken(a)
    const nb = normalizeToken(b)
    if (na && nb) return na === nb
    return a.toLowerCase() === b.toLowerCase()
  })

  const merged: AnswerDiffSegment[] = []
  for (const op of ops) {
    const prev = merged[merged.length - 1]
    if (prev && prev.kind === op.kind) {
      prev.text += ` ${op.item}`
    } else {
      merged.push({ kind: op.kind, text: op.item })
    }
  }
  return merged
}
