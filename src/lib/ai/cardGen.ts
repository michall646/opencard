import type { BuiltAiContext, BuiltDocumentContext } from '@/lib/ai/contextBuilder'
import { AiProviderError } from '@/lib/ai/errors'
import {
  buildCardDoctorSystemPrompt,
  buildCardGenerationSystemPrompt,
  type AiCardGenStyle,
} from '@/lib/ai/prompts'
import { completeAiChat } from '@/lib/ai/registry'
import type { AiProviderConfig } from '@/lib/ai/types'
import {
  extractCardDelimiter,
  parseRemToCards,
  type ParsedCardSpec,
} from '@/lib/cardParser'
import type { SupportedLocale } from '@/lib/settingsStore'
import { computeKeyBetween, newId } from '@/lib/tree'
import type { Card, Rem } from '@/types/domain'

export interface AiProposedCard {
  id: string
  content: string
  children: string[]
  rationale?: string
  parsedSpecs: ParsedCardSpec[]
  isValid: boolean
  validationError: string | null
}

export interface AiCardGenParseResult {
  proposals: AiProposedCard[]
  usedFallbackParser: boolean
  wasTruncated: boolean
  discardedInvalidCount: number
  rawText: string
}

export interface AiCardDoctorDiagnosis {
  diagnosis: string
  issues: string[]
  strategy: 'rewrite' | 'split'
  proposals: AiProposedCard[]
  usedFallbackParser: boolean
  wasTruncated: boolean
  discardedInvalidCount: number
  rawText: string
}

export type AiCardDoctorApplyMode =
  | 'replace'
  | 'insert_and_suspend'
  | 'insert_keep'

export function isLeechCard(card: Card, leechThreshold: number): boolean {
  return leechThreshold > 0 && card.lapses >= leechThreshold
}

export function validateProposedCard(
  content: string,
  children: string[] = [],
): {
  parsedSpecs: ParsedCardSpec[]
  isValid: boolean
  validationError: string | null
} {
  const trimmed = content.trim()
  if (!trimmed) {
    return {
      parsedSpecs: [],
      isValid: false,
      validationError: 'Card text cannot be empty.',
    }
  }

  const cleanedChildren = children.map((c) => c.trim()).filter(Boolean)
  const rootId = '__proposed_root__'
  const rootRem: Rem = {
    id: rootId,
    parentId: null,
    orderKey: 'a0',
    type: 'bullet',
    content: trimmed,
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '000000000-proposed',
    deletedAt: null,
  }

  const childRems: Rem[] = []
  let prevKey: string | null = null
  for (let i = 0; i < cleanedChildren.length; i++) {
    const orderKey = computeKeyBetween(prevKey, null)
    prevKey = orderKey
    childRems.push({
      id: `__proposed_child_${i}`,
      parentId: rootId,
      orderKey,
      type: 'bullet',
      content: cleanedChildren[i],
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt: 0,
      updatedHlc: '000000000-proposed',
      deletedAt: null,
    })
  }

  const parsedSpecs = parseRemToCards(rootRem, childRems)
  if (parsedSpecs.length > 0) {
    return {
      parsedSpecs,
      isValid: true,
      validationError: null,
    }
  }

  const delim = extractCardDelimiter(trimmed)
  if (delim?.isMultiline && cleanedChildren.length === 0) {
    return {
      parsedSpecs: [],
      isValid: false,
      validationError:
        'Multiline/list cards (:::, ::*, ::1) require at least one child bullet.',
    }
  }

  return {
    parsedSpecs: [],
    isValid: false,
    validationError:
      'Add a valid flashcard delimiter (::, <>, >>, <<, :::) or {{c1::cloze}} syntax.',
  }
}

function stripLeadingListMarker(line: string): string {
  return line
    .trim()
    .replace(/^(?:[-*•]\s+|\d+[.)]\s+)/, '')
    .trim()
}

function stripTrailingCommas(jsonText: string): string {
  return jsonText.replace(/,\s*([}\]])/g, '$1')
}

function tryParseJson(text: string): unknown | null {
  try {
    return JSON.parse(text)
  } catch {
    try {
      return JSON.parse(stripTrailingCommas(text))
    } catch {
      return null
    }
  }
}

function extractBalancedJsonSlice(
  text: string,
  openChar: '{' | '[',
  closeChar: '}' | ']',
): string | null {
  const start = text.indexOf(openChar)
  if (start === -1) return null
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (escaped) {
      escaped = false
      continue
    }
    if (ch === '\\') {
      escaped = true
      continue
    }
    if (ch === '"') {
      inString = !inString
      continue
    }
    if (inString) continue
    if (ch === openChar) depth += 1
    else if (ch === closeChar) {
      depth -= 1
      if (depth === 0) {
        return text.slice(start, i + 1)
      }
    }
  }
  return null
}

export function extractJsonPayload(rawText: string): unknown | null {
  const trimmed = rawText.trim()
  if (!trimmed) return null

  const direct = tryParseJson(trimmed)
  if (direct !== null) return direct

  const fenceRegex = /```(?:json|json5|javascript|js)?\s*\n?([\s\S]*?)```/gi
  for (const match of trimmed.matchAll(fenceRegex)) {
    const inner = match[1].trim()
    const parsed = tryParseJson(inner)
    if (parsed !== null) return parsed
  }

  const objSlice = extractBalancedJsonSlice(trimmed, '{', '}')
  if (objSlice) {
    const parsed = tryParseJson(objSlice)
    if (parsed !== null) return parsed
  }

  const arrSlice = extractBalancedJsonSlice(trimmed, '[', ']')
  if (arrSlice) {
    const parsed = tryParseJson(arrSlice)
    if (parsed !== null) return parsed
  }

  return null
}

interface RawCandidate {
  content: string
  children: string[]
  rationale?: string
}

function normalizeCandidateObject(item: unknown): RawCandidate | null {
  if (typeof item === 'string') {
    const cleaned = stripLeadingListMarker(item)
    return cleaned ? { content: cleaned, children: [] } : null
  }
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    return null
  }
  const obj = item as Record<string, unknown>

  const rationale =
    typeof obj.rationale === 'string' && obj.rationale.trim()
      ? obj.rationale.trim()
      : typeof obj.reason === 'string' && obj.reason.trim()
        ? obj.reason.trim()
        : undefined

  const rawChildren = Array.isArray(obj.children)
    ? obj.children
        .filter((c): c is string => typeof c === 'string')
        .map((c) => stripLeadingListMarker(c))
        .filter(Boolean)
    : []

  const rawContentField =
    typeof obj.content === 'string'
      ? obj.content
      : typeof obj.card === 'string'
        ? obj.card
        : typeof obj.text === 'string'
          ? obj.text
          : typeof obj.bullet === 'string'
            ? obj.bullet
            : typeof obj.line === 'string'
              ? obj.line
              : null

  if (rawContentField !== null) {
    const lines = rawContentField
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    if (lines.length === 0) return null

    const firstLine = stripLeadingListMarker(lines[0])
    if (lines.length > 1 && rawChildren.length === 0) {
      const firstDelim = extractCardDelimiter(firstLine)
      if (firstDelim?.isMultiline) {
        return {
          content: firstLine,
          children: lines.slice(1).map(stripLeadingListMarker).filter(Boolean),
          rationale,
        }
      }
    }
    return {
      content: firstLine,
      children: rawChildren,
      rationale,
    }
  }

  const front =
    typeof obj.front === 'string'
      ? obj.front.trim()
      : typeof obj.prompt === 'string'
        ? obj.prompt.trim()
        : typeof obj.question === 'string'
          ? obj.question.trim()
          : ''
  const back =
    typeof obj.back === 'string'
      ? obj.back.trim()
      : typeof obj.answer === 'string'
        ? obj.answer.trim()
        : ''

  if (front && back) {
    const dir =
      typeof obj.direction === 'string' ? obj.direction.toLowerCase() : 'forward'
    const op =
      dir === 'bidirectional' || dir === 'both'
        ? '<>'
        : dir === 'reverse'
          ? '<<'
          : '::'
    return {
      content: `${front} ${op} ${back}`,
      children: rawChildren,
      rationale,
    }
  }

  return null
}

function stripOuterCodeFence(rawText: string): string {
  const trimmed = rawText.trim()
  const match = trimmed.match(/^```(?:json|json5|javascript|js)?\s*\r?\n?([\s\S]*)$/i)
  if (!match) return trimmed
  return match[1].replace(/\r?\n?```\s*$/, '').trim()
}

function looksLikeJsonOutput(rawText: string): boolean {
  const stripped = stripOuterCodeFence(rawText)
  if (!stripped) return false
  if (stripped.startsWith('{') || stripped.startsWith('[')) return true
  return /"(?:cards|proposals|items|diagnosis|strategy)"\s*:/.test(stripped)
}

function extractCompleteObjectsFromJsonArray(
  text: string,
  arrayStartIdx: number,
): unknown[] {
  const items: unknown[] = []
  let inString = false
  let escaped = false
  let objDepth = 0
  let objStart = -1

  for (let i = arrayStartIdx + 1; i < text.length; i++) {
    const ch = text[i]
    if (escaped) {
      escaped = false
      continue
    }
    if (inString) {
      if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') {
      inString = true
      continue
    }
    if (ch === '{') {
      if (objDepth === 0) {
        objStart = i
      }
      objDepth += 1
      continue
    }
    if (ch === '}') {
      if (objDepth > 0) {
        objDepth -= 1
        if (objDepth === 0 && objStart !== -1) {
          const slice = text.slice(objStart, i + 1)
          const parsed = tryParseJson(slice)
          if (parsed !== null) {
            items.push(parsed)
          }
          objStart = -1
        }
      }
      continue
    }
    if (ch === ']' && objDepth === 0) {
      break
    }
  }

  return items
}

function extractPartialCardsFromTruncatedJson(rawText: string): RawCandidate[] {
  const text = stripOuterCodeFence(rawText)
  if (!text) return []

  let arrayStartIdx = -1
  const keyMatch = text.match(/"(?:cards|proposals|items)"\s*:\s*\[/)
  if (keyMatch && keyMatch.index !== undefined) {
    arrayStartIdx = keyMatch.index + keyMatch[0].length - 1
  } else if (text.startsWith('[')) {
    arrayStartIdx = 0
  }

  if (arrayStartIdx === -1) return []

  const rawObjects = extractCompleteObjectsFromJsonArray(text, arrayStartIdx)
  const normalized: RawCandidate[] = []
  for (const item of rawObjects) {
    const cand = normalizeCandidateObject(item)
    if (cand) normalized.push(cand)
  }
  return normalized
}

function extractPartialStringField(text: string, key: string): string | null {
  const regex = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`)
  const match = text.match(regex)
  if (!match) return null
  try {
    const decoded = JSON.parse(`"${match[1]}"`)
    return typeof decoded === 'string' && decoded.trim() ? decoded.trim() : null
  } catch {
    return null
  }
}

function extractPartialStringArrayField(text: string, key: string): string[] {
  const keyRegex = new RegExp(`"${key}"\\s*:\\s*\\[`)
  const keyMatch = text.match(keyRegex)
  if (!keyMatch || keyMatch.index === undefined) return []

  const results: string[] = []
  const seen = new Set<string>()
  let i = keyMatch.index + keyMatch[0].length

  while (i < text.length) {
    const ch = text[i]
    if (ch === ']') break
    if (ch === '"') {
      let j = i + 1
      let escaped = false
      let closed = false
      while (j < text.length) {
        const c = text[j]
        if (escaped) {
          escaped = false
        } else if (c === '\\') {
          escaped = true
        } else if (c === '"') {
          closed = true
          break
        }
        j += 1
      }
      if (!closed) break
      const literal = text.slice(i, j + 1)
      try {
        const decoded = JSON.parse(literal)
        if (typeof decoded === 'string') {
          const trimmed = decoded.trim()
          if (trimmed && !seen.has(trimmed)) {
            seen.add(trimmed)
            results.push(trimmed)
          }
        }
      } catch {
        // Ignore malformed string literal
      }
      i = j + 1
      continue
    }
    i += 1
  }

  return results
}

function parseFallbackLines(rawText: string): RawCandidate[] {
  const candidates: RawCandidate[] = []
  const cleanedText = rawText
    .replace(/```(?:opencard-card|opencard|card|markdown|md|text)?\s*\n?/gi, '')
    .replace(/```/g, '')

  const lines = cleanedText.split(/\r?\n/)
  let i = 0
  while (i < lines.length) {
    const rawLine = lines[i]
    const trimmedRaw = rawLine.trim()
    if (
      !trimmedRaw ||
      /^[[{}\]],?$/.test(trimmedRaw) ||
      /^"(?:cards|proposals|items|content|children|rationale|diagnosis|summary|issues|strategy|front|back|prompt|answer)"\s*:/.test(
        trimmedRaw,
      )
    ) {
      i += 1
      continue
    }

    const stripped = trimmedRaw
      .replace(/^(?:[-*•]\s+|\d+[.)]\s+)/, '')
      .replace(/^(?:card|suggested\s*card)\s*:\s*/i, '')
      .replace(/^`(.+)`$/, '$1')
      .trim()

    if (!stripped) {
      i += 1
      continue
    }

    const delim = extractCardDelimiter(stripped)
    if (delim?.isMultiline) {
      const baseIndent = Math.max(0, rawLine.search(/\S/))
      const children: string[] = []
      let childIndent: number | null = null
      let j = i + 1
      while (j < lines.length) {
        const nextRaw = lines[j]
        const nextTrim = nextRaw.trim()
        if (!nextTrim) break
        const nextIndent = Math.max(0, nextRaw.search(/\S/))
        const isBulletLine = /^(?:[-*•]\s+|\d+[.)]\s+)/.test(nextTrim)
        if (childIndent !== null && nextIndent <= baseIndent) {
          break
        }
        if (nextIndent > baseIndent || isBulletLine) {
          const childDelim = extractCardDelimiter(stripLeadingListMarker(nextTrim))
          if (childDelim && nextIndent <= baseIndent) break
          if (childIndent === null && nextIndent > baseIndent) {
            childIndent = nextIndent
          }
          const cleanedChild = stripLeadingListMarker(nextTrim)
          if (cleanedChild) children.push(cleanedChild)
          j += 1
          continue
        }
        break
      }
      if (children.length > 0) {
        candidates.push({ content: stripped, children })
        i = j
        continue
      }
    }

    const check = validateProposedCard(stripped, [])
    if (check.isValid) {
      candidates.push({ content: stripped, children: [] })
    }
    i += 1
  }

  return candidates
}

function buildValidatedProposals(rawCandidates: RawCandidate[]): {
  proposals: AiProposedCard[]
  discardedInvalidCount: number
} {
  const proposals: AiProposedCard[] = []
  const seen = new Set<string>()
  let discardedInvalidCount = 0

  for (const cand of rawCandidates) {
    const content = cand.content.trim()
    const children = cand.children.map((c) => c.trim()).filter(Boolean)
    const validation = validateProposedCard(content, children)
    if (!validation.isValid) {
      discardedInvalidCount += 1
      continue
    }
    const dedupKey = `${content.toLowerCase()}\n${children
      .map((c) => c.toLowerCase())
      .join('\n')}`
    if (seen.has(dedupKey)) continue
    seen.add(dedupKey)

    proposals.push({
      id: newId(),
      content,
      children,
      rationale: cand.rationale,
      parsedSpecs: validation.parsedSpecs,
      isValid: true,
      validationError: null,
    })
  }

  return { proposals, discardedInvalidCount }
}

function extractRawCardsFromJson(payload: unknown): RawCandidate[] {
  let list: unknown[] = []
  if (Array.isArray(payload)) {
    list = payload
  } else if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>
    if (Array.isArray(obj.cards)) list = obj.cards
    else if (Array.isArray(obj.proposals)) list = obj.proposals
    else if (Array.isArray(obj.items)) list = obj.items
  }
  const normalized: RawCandidate[] = []
  for (const item of list) {
    const cand = normalizeCandidateObject(item)
    if (cand) normalized.push(cand)
  }
  return normalized
}

export function parseCardGenResponse(rawText: string): AiCardGenParseResult {
  const jsonPayload = extractJsonPayload(rawText)
  if (jsonPayload !== null) {
    const structured = extractRawCardsFromJson(jsonPayload)
    if (structured.length > 0) {
      const { proposals, discardedInvalidCount } =
        buildValidatedProposals(structured)
      if (proposals.length > 0 || discardedInvalidCount > 0) {
        return {
          proposals,
          usedFallbackParser: false,
          wasTruncated: false,
          discardedInvalidCount,
          rawText,
        }
      }
    }
  }

  if (looksLikeJsonOutput(rawText)) {
    const partial = extractPartialCardsFromTruncatedJson(rawText)
    const { proposals, discardedInvalidCount } = buildValidatedProposals(partial)
    return {
      proposals,
      usedFallbackParser: true,
      wasTruncated: true,
      discardedInvalidCount,
      rawText,
    }
  }

  const fallback = parseFallbackLines(rawText)
  const { proposals, discardedInvalidCount } = buildValidatedProposals(fallback)
  return {
    proposals,
    usedFallbackParser: true,
    wasTruncated: false,
    discardedInvalidCount,
    rawText,
  }
}

export function parseCardDoctorResponse(
  rawText: string,
): AiCardDoctorDiagnosis {
  const jsonPayload = extractJsonPayload(rawText)
  if (jsonPayload && typeof jsonPayload === 'object' && !Array.isArray(jsonPayload)) {
    const obj = jsonPayload as Record<string, unknown>
    const structured = extractRawCardsFromJson(obj)
    const { proposals, discardedInvalidCount } =
      buildValidatedProposals(structured)

    const diagnosis =
      typeof obj.diagnosis === 'string' && obj.diagnosis.trim()
        ? obj.diagnosis.trim()
        : typeof obj.summary === 'string' && obj.summary.trim()
          ? obj.summary.trim()
          : 'This card may be testing multiple concepts at once or lacking a distinctive cue.'

    const issues = Array.isArray(obj.issues)
      ? Array.from(
          new Set(
            obj.issues
              .filter((x): x is string => typeof x === 'string')
              .map((x) => x.trim())
              .filter(Boolean),
          ),
        )
      : []

    const rawStrategy =
      typeof obj.strategy === 'string' ? obj.strategy.trim().toLowerCase() : ''
    const strategy: 'rewrite' | 'split' =
      rawStrategy === 'split' || proposals.length > 1 ? 'split' : 'rewrite'

    if (proposals.length > 0 || diagnosis) {
      return {
        diagnosis,
        issues,
        strategy,
        proposals,
        usedFallbackParser: false,
        wasTruncated: false,
        discardedInvalidCount,
        rawText,
      }
    }
  }

  if (looksLikeJsonOutput(rawText)) {
    const stripped = stripOuterCodeFence(rawText)
    const partial = extractPartialCardsFromTruncatedJson(rawText)
    const { proposals, discardedInvalidCount } = buildValidatedProposals(partial)
    const diagnosis =
      extractPartialStringField(stripped, 'diagnosis') ??
      extractPartialStringField(stripped, 'summary') ??
      'The AI diagnosis response was cut off before completing.'
    const issues = extractPartialStringArrayField(stripped, 'issues')
    const rawStrategy =
      extractPartialStringField(stripped, 'strategy')?.toLowerCase() ?? ''
    const strategy: 'rewrite' | 'split' =
      rawStrategy === 'split' || proposals.length > 1 ? 'split' : 'rewrite'

    return {
      diagnosis,
      issues,
      strategy,
      proposals,
      usedFallbackParser: true,
      wasTruncated: true,
      discardedInvalidCount,
      rawText,
    }
  }

  const fallback = parseFallbackLines(rawText)
  const { proposals, discardedInvalidCount } = buildValidatedProposals(fallback)
  const proseLines = rawText
    .replace(/```[\s\S]*?```/g, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !validateProposedCard(l, []).isValid)
  let fallbackDiagnosis = proseLines.join(' ').replace(/\s+/g, ' ').trim()
  if (fallbackDiagnosis.length > 320) {
    fallbackDiagnosis = `${fallbackDiagnosis.slice(0, 317).trimEnd()}…`
  }

  return {
    diagnosis:
      fallbackDiagnosis ||
      'Consider breaking this leech card into smaller atomic prompts with clearer context.',
    issues: [],
    strategy: proposals.length > 1 ? 'split' : 'rewrite',
    proposals,
    usedFallbackParser: true,
    wasTruncated: false,
    discardedInvalidCount,
    rawText,
  }
}

export async function completeJsonWithFallback(
  params: {
    systemPrompt: string
    userPrompt: string
    config: AiProviderConfig
    temperature?: number
    anthropicMaxTokens?: number
  },
  signal?: AbortSignal,
): Promise<string> {
  const messages = [
    { role: 'system' as const, content: params.systemPrompt },
    { role: 'user' as const, content: params.userPrompt },
  ]
  const maxTokens =
    params.config.providerId === 'anthropic'
      ? (params.anthropicMaxTokens ?? 8192)
      : undefined

  try {
    return await completeAiChat(
      {
        messages,
        config: params.config,
        temperature: params.temperature ?? 0.3,
        ...(maxTokens !== undefined ? { maxTokens } : {}),
        jsonMode: true,
      },
      signal,
    )
  } catch (err) {
    if (err instanceof AiProviderError && err.code === 'bad_request') {
      return completeAiChat(
        {
          messages,
          config: params.config,
          ...(maxTokens !== undefined ? { maxTokens } : {}),
          jsonMode: false,
        },
        signal,
      )
    }
    throw err
  }
}

export async function requestAiCardGeneration(
  params: {
    config: AiProviderConfig
    appLanguage: SupportedLocale
    context: BuiltDocumentContext
    style: AiCardGenStyle
    count: number
    focusHint?: string
  },
  signal?: AbortSignal,
): Promise<AiCardGenParseResult> {
  const systemPrompt = buildCardGenerationSystemPrompt(params)
  const userPrompt = params.focusHint?.trim()
    ? `Generate ${params.count} flashcards in ${params.style} style focusing on: ${params.focusHint.trim()}`
    : `Generate ${params.count} flashcards in ${params.style} style from the provided study notes.`

  const rawText = await completeJsonWithFallback(
    {
      systemPrompt,
      userPrompt,
      config: params.config,
    },
    signal,
  )
  return parseCardGenResponse(rawText)
}

export async function requestAiCardDoctor(
  params: {
    config: AiProviderConfig
    appLanguage: SupportedLocale
    context: BuiltAiContext
    card: Card
  },
  signal?: AbortSignal,
): Promise<AiCardDoctorDiagnosis> {
  const systemPrompt = buildCardDoctorSystemPrompt(params)
  const userPrompt =
    'Diagnose why this card is lapsing and propose atomic rewrites or splits as JSON.'

  const rawText = await completeJsonWithFallback(
    {
      systemPrompt,
      userPrompt,
      config: params.config,
    },
    signal,
  )
  return parseCardDoctorResponse(rawText)
}
