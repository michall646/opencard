import { resolveAiResponseLanguage } from '@/lib/ai/config'
import type { BuiltAiContext } from '@/lib/ai/contextBuilder'
import type { AiProviderConfig, AiTutorStyle } from '@/lib/ai/types'
import { extractCardDelimiter, parseClozeCards } from '@/lib/cardParser'
import type { SupportedLocale } from '@/lib/settingsStore'

export type TutorActionKind =
  | 'hint'
  | 'explain'
  | 'mnemonic'
  | 'analogy'
  | 'improve_card'
  | 'custom'

export interface TutorQuickActionChip {
  id: string
  label: string
  prompt: string
  kind: TutorActionKind
}

export interface TutorMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  displayLabel?: string
  actionKind?: TutorActionKind
  createdAt: number
  error?: string
  isStreaming?: boolean
}

const LANGUAGE_DIRECTIVES: Record<SupportedLocale, string> = {
  en: 'Respond in English.',
  pl: 'Respond in Polish (Polski).',
  de: 'Respond in German (Deutsch).',
  es: 'Respond in Spanish (Español).',
  fr: 'Respond in French (Français).',
}

const STYLE_DIRECTIVES: Record<AiTutorStyle, string> = {
  socratic:
    'Use a Socratic tutoring approach: prompt active recall with targeted guiding questions before giving away conclusions.',
  concise:
    'Keep responses concise, crisp, and scannable using short bullet points.',
  detailed:
    'Provide thorough explanations with clear intuition, concrete examples, and comparisons.',
}

export function getLanguageDirective(
  config: AiProviderConfig,
  appLanguage: SupportedLocale,
): string {
  const resolved = resolveAiResponseLanguage(config, appLanguage)
  return LANGUAGE_DIRECTIVES[resolved] ?? LANGUAGE_DIRECTIVES.en
}

export function buildPreRevealTutorSystemPrompt(params: {
  config: AiProviderConfig
  appLanguage: SupportedLocale
  context: BuiltAiContext
}): string {
  const langLine = getLanguageDirective(params.config, params.appLanguage)
  const styleLine = STYLE_DIRECTIVES[params.config.tutorStyle]

  return [
    'You are openCard AI Tutor helping a student actively recall a flashcard BEFORE they reveal the answer.',
    'STRICT RULE: NEVER reveal, quote, translate, paraphrase directly, or spell out the Target Answer verbatim.',
    'Follow this 3-step progressive hint ladder when asked for hints:',
    '1. Hint 1 (Nudge): Give a high-level conceptual cue or Socratic guiding question anchored in their outline notes.',
    '2. Hint 2 (Analogy): Offer a relatable analogy, mechanism, or neighboring relationship that points toward the answer without naming it.',
    '3. Hint 3 (Structural / First-letter clue): Give word count, starting letter(s), or a masked blank pattern (e.g., "M _ _ _ _ _ _ _ _ _ _") while still withholding the full answer.',
    styleLine,
    langLine,
    'If the student guesses an answer, confirm whether they are warm/on track or address misconceptions without dumping the exact answer text if they ask to keep trying.',
    '',
    '=== STUDY CONTEXT ===',
    params.context.text,
  ].join('\n')
}

export function buildPostRevealTutorSystemPrompt(params: {
  config: AiProviderConfig
  appLanguage: SupportedLocale
  context: BuiltAiContext
}): string {
  const langLine = getLanguageDirective(params.config, params.appLanguage)
  const styleLine = STYLE_DIRECTIVES[params.config.tutorStyle]

  return [
    'You are openCard AI Tutor helping a student deepen understanding AFTER they revealed a flashcard.',
    styleLine,
    langLine,
    'Adapt your explanation to their FSRS memory metrics (if lapses are high or stability is low, emphasize disambiguation, memory hooks, and common confusions; if an exam is soon, highlight exam-critical distinctions).',
    'Stay grounded in the provided outline context and clarify any implicit connections.',
    'When suggesting an improved or atomic rewritten flashcard, put a single-line card in native openCard syntax (`Prompt :: Answer`, `Prompt <> Answer`, `Prompt >> Answer`, or `{{c1::cloze}}`) inside a fenced ```opencard-card code block so the student can apply it in one click.',
    '',
    '=== STUDY CONTEXT ===',
    params.context.text,
  ].join('\n')
}

export function buildHintAction(level: 1 | 2 | 3): TutorQuickActionChip {
  if (level === 1) {
    return {
      id: 'hint-1',
      label: 'Hint (1/3)',
      kind: 'hint',
      prompt:
        'Give me Hint 1 of 3 (a gentle conceptual nudge or guiding question). Do NOT reveal the answer.',
    }
  }
  if (level === 2) {
    return {
      id: 'hint-2',
      label: 'Next Hint (2/3)',
      kind: 'hint',
      prompt:
        'Give me Hint 2 of 3 (an analogy or helpful memory connection). Do NOT reveal the answer.',
    }
  }
  return {
    id: 'hint-3',
    label: 'Final Clue (3/3)',
    kind: 'hint',
    prompt:
      'Give me Hint 3 of 3 (a structural or first-letter clue such as word count or initial letters). Still do NOT spell out the full answer.',
  }
}

export function getPreRevealQuickActions(
  currentHintLevel: number,
): TutorQuickActionChip[] {
  const nextLevel =
    currentHintLevel <= 0
      ? 1
      : currentHintLevel === 1
        ? 2
        : currentHintLevel === 2
          ? 3
          : null

  const primaryHint: TutorQuickActionChip =
    nextLevel !== null
      ? buildHintAction(nextLevel)
      : {
          id: 'hint-extra',
          label: 'Another clue',
          kind: 'hint',
          prompt:
            'Give me another short non-spoiler clue to help me recall the answer without giving it away.',
        }

  return [
    primaryHint,
    {
      id: 'pre-analogy',
      label: 'Give analogy',
      kind: 'analogy',
      prompt:
        'Give me a brief analogy or mental image that hints at the answer without spoiling it.',
    },
  ]
}

export function getPostRevealQuickActions(): TutorQuickActionChip[] {
  return [
    {
      id: 'explain-simply',
      label: 'Explain simply',
      kind: 'explain',
      prompt: 'Explain the concept behind this card in simple, intuitive terms.',
    },
    {
      id: 'mnemonic',
      label: 'Mnemonic',
      kind: 'mnemonic',
      prompt:
        'Create a memorable, concise mnemonic or memory hook for this card that fits cleanly in a single outline bullet.',
    },
    {
      id: 'analogy',
      label: 'Give analogy',
      kind: 'analogy',
      prompt: 'Give a concrete everyday analogy that illustrates this concept.',
    },
    {
      id: 'improve-card',
      label: 'Improve card',
      kind: 'improve_card',
      prompt:
        'Review this flashcard for clarity and atomicity. If it can be sharper, propose one improved version in a ```opencard-card code block.',
    },
  ]
}

function isValidSingleLineCardCandidate(candidate: string): boolean {
  const trimmed = candidate.trim()
  if (!trimmed) return false
  if (parseClozeCards(trimmed).length > 0) return true
  const delim = extractCardDelimiter(trimmed)
  return delim !== null && !delim.isMultiline
}

export function extractSuggestedCardText(assistantText: string): string | null {
  const fencedRegex = /```(?:opencard-card|opencard|card)\s*\n([\s\S]*?)```/gi
  for (const match of assistantText.matchAll(fencedRegex)) {
    const lines = match[1]
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^[-*]\s+/, '').trim())
      .filter(Boolean)

    for (const line of lines) {
      if (isValidSingleLineCardCandidate(line)) {
        return line
      }
    }
    if (lines[0]) {
      return lines[0]
    }
  }

  // Fallback: look for explicit single-line card candidates outside code fences
  const stripped = assistantText.replace(/```[\s\S]*?```/g, '')
  const lines = stripped.split(/\r?\n/)
  for (const rawLine of lines) {
    const cleaned = rawLine
      .trim()
      .replace(/^[-*]\s+/, '')
      .replace(/^(?:suggested\s*card|rewritten\s*card|card)\s*:\s*/i, '')
      .replace(/^`(.+)`$/, '$1')
      .trim()

    if (cleaned.length > 5 && isValidSingleLineCardCandidate(cleaned)) {
      return cleaned
    }
  }

  return null
}

export function extractBulletNoteSuggestion(
  assistantText: string,
  actionKind?: TutorActionKind,
): string {
  const fencedNote = assistantText.match(
    /```(?:opencard-note|mnemonic)\s*\n([\s\S]*?)```/i,
  )
  let raw = fencedNote
    ? fencedNote[1]
    : assistantText.replace(
        /```(?:opencard-card|opencard|card)\s*\n[\s\S]*?```/gi,
        '',
      )

  raw = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^#{1,6}\s+/, '').replace(/^[-*]\s+/, ''))
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (!raw) {
    raw = assistantText.replace(/\s+/g, ' ').trim()
  }

  if (
    actionKind === 'mnemonic' &&
    raw &&
    !/^mnemonic\s*:/i.test(raw)
  ) {
    raw = `Mnemonic: ${raw}`
  }

  if (raw.length > 360) {
    const cut = raw.slice(0, 357)
    const lastSpace = cut.lastIndexOf(' ')
    raw = `${(lastSpace > 240 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
  }

  return raw
}
