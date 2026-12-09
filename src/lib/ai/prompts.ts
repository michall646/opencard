import { resolveAiResponseLanguage } from '@/lib/ai/config'
import type { BuiltAiContext, BuiltDocumentContext } from '@/lib/ai/contextBuilder'
import type { AiProviderConfig, AiTutorStyle } from '@/lib/ai/types'
import { extractCardDelimiter, parseClozeCards } from '@/lib/cardParser'
import type { SupportedLocale } from '@/lib/settingsStore'
import type { Card, ExamPlan } from '@/types/domain'

export type TutorActionKind =
  | 'hint'
  | 'explain'
  | 'mnemonic'
  | 'analogy'
  | 'improve_card'
  | 'custom'

export type AiCardGenStyle = 'mixed' | 'basic' | 'cloze' | 'multiline'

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

const CARD_GEN_STYLE_DIRECTIVES: Record<AiCardGenStyle, string> = {
  mixed:
    'Choose the most effective openCard card format for each fact: forward (`::`), bidirectional (`<>`), cloze (`{{c1::...}}`), or multiline/list (`:::`, `::*`, `::1` with `children`).',
  basic:
    'Prefer concise single-line question-and-answer flashcards using `Prompt :: Answer` or bidirectional `Term <> Definition` (leave `children` as `[]`).',
  cloze:
    'Prefer fill-in-the-blank cloze deletion flashcards using `{{c1::key term}}` inside a self-contained sentence (leave `children` as `[]`).',
  multiline:
    'Prefer structured multiline or list flashcards where `content` ends with `:::`, `::*` (unordered set), or `::1` (ordered steps) and `children` contains 2 to 5 short child bullet strings.',
}

export function buildCardGenerationSystemPrompt(params: {
  config: AiProviderConfig
  appLanguage: SupportedLocale
  context: BuiltDocumentContext
  style: AiCardGenStyle
  count: number
  focusHint?: string
}): string {
  const langLine = getLanguageDirective(params.config, params.appLanguage)
  const styleLine = CARD_GEN_STYLE_DIRECTIVES[params.style]
  const clampedCount = Math.max(1, Math.min(20, Math.round(params.count)))
  const focusLine = params.focusHint?.trim()
    ? `Focus instructions: ${params.focusHint.trim()}`
    : null

  const lines = [
    'You are openCard AI Flashcard Generator. Convert the provided study notes into high-yield, atomic spaced-repetition flashcards in native openCard syntax.',
    langLine,
    styleLine,
    `Target approximately ${clampedCount} distinct flashcards.`,
    'Supported openCard syntax rules:',
    '- Forward card: `Question :: Answer`',
    '- Bidirectional card: `Term <> Definition`',
    '- Cloze deletion: `Sentence with {{c1::key term}} in context` (use `{{c1::...}}`, optionally `{{c2::...}}`)',
    '- Multiline / List / Ordered List: parent `content` ending with `:::`, `::*`, or `::1`, paired with a non-empty `children` array of short bullet items.',
    'Quality rules:',
    '- Keep each card atomic, unambiguous, and self-contained.',
    '- Avoid duplicating any cards already listed under Existing Flashcards.',
    '- Keep "rationale" ultra-short (at most 8 words, or "") and output compact JSON so all cards fit cleanly.',
    'Return ONLY valid compact JSON matching this exact object schema (no prose outside JSON):',
    '{"cards":[{"content":"Prompt :: Answer","children":[],"rationale":"Brief reason"}]}',
    ...(focusLine ? ['', focusLine] : []),
    '',
    '=== STUDY NOTES ===',
    params.context.text,
  ]

  return lines.join('\n')
}

export function buildCardDoctorSystemPrompt(params: {
  config: AiProviderConfig
  appLanguage: SupportedLocale
  context: BuiltAiContext
  card: Card
}): string {
  const langLine = getLanguageDirective(params.config, params.appLanguage)

  return [
    'You are openCard AI Card Doctor diagnosing a "leech" flashcard that the student has repeatedly lapsed on.',
    langLine,
    `Card metrics: ${params.card.lapses} lapses, ${params.card.reps} reps, stability ${params.card.stability.toFixed(1)}d, difficulty ${params.card.difficulty.toFixed(2)}.`,
    'Diagnose WHY this card keeps failing (for example: too broad, overloaded with multiple facts, ambiguous prompt, missing distinguishing context, or interference with sibling concepts).',
    'Then propose either a sharper single atomic rewrite (`"strategy": "rewrite"`, 1 card) OR split it into 2 to 3 clearer atomic cards (`"strategy": "split"`, 2–3 cards) in native openCard syntax:',
    '- Forward: `Question :: Answer`',
    '- Bidirectional: `Term <> Definition`',
    '- Cloze: `Sentence with {{c1::key term}} in context`',
    '- Multiline/List: parent ending with `:::`, `::*`, or `::1` plus non-empty `children` array.',
    'Return ONLY valid JSON matching this exact object schema (no prose outside JSON):',
    '{"diagnosis":"1-2 sentence explanation of why this card is hard","issues":["Too broad"],"strategy":"split","cards":[{"content":"Prompt :: Answer","children":[],"rationale":"Why this is easier to recall"}]}',
    '',
    '=== LEECH CARD CONTEXT ===',
    params.context.text,
  ].join('\n')
}

export function buildSelectionTutorSystemPrompt(params: {
  config: AiProviderConfig
  appLanguage: SupportedLocale
  context: BuiltAiContext
}): string {
  const langLine = getLanguageDirective(params.config, params.appLanguage)
  const styleLine = STYLE_DIRECTIVES[params.config.tutorStyle]

  return [
    'You are openCard AI Tutor helping a student understand selected outline notes.',
    styleLine,
    langLine,
    'Stay grounded in the provided notes, highlight key relationships, and clarify confusing distinctions.',
    'If the student asks for flashcards or memory hooks, format single-line cards cleanly in openCard syntax (`Prompt :: Answer`, `Prompt <> Answer`, or `{{c1::cloze}}`).',
    '',
    '=== SELECTED NOTES CONTEXT ===',
    params.context.text,
  ].join('\n')
}

export function getSelectionTutorQuickActions(): TutorQuickActionChip[] {
  return [
    {
      id: 'sel-explain',
      label: 'Explain simply',
      kind: 'explain',
      prompt: 'Explain these selected notes in simple, intuitive terms.',
    },
    {
      id: 'sel-takeaways',
      label: 'Key takeaways',
      kind: 'explain',
      prompt:
        'Summarize the core takeaways and cause-effect relationships in these notes.',
    },
    {
      id: 'sel-analogy',
      label: 'Give analogy',
      kind: 'analogy',
      prompt: 'Give a concrete everyday analogy that connects these concepts.',
    },
    {
      id: 'sel-check',
      label: 'Check understanding',
      kind: 'custom',
      prompt:
        'Ask me 2 short active-recall questions to test whether I truly understand these notes.',
    },
  ]
}

export function buildSemanticGradeSystemPrompt(params: {
  config: AiProviderConfig
  appLanguage: SupportedLocale
}): string {
  const langLine = getLanguageDirective(params.config, params.appLanguage)

  return [
    'You are openCard AI Exam Grader evaluating a student short-answer response by conceptual meaning rather than exact wording.',
    langLine,
    'Grading rubric:',
    '- "correct": captures the core meaning accurately; valid paraphrases, synonyms, and equivalent explanations count as "correct".',
    '- "partial": shows real partial understanding or hits part of a multi-part answer, but omits an essential mechanism, condition, or qualifier.',
    '- "incorrect": factually wrong, opposite, confused with a different concept, or too vague to show understanding.',
    'Keep "explanation" concise (1-2 crisp sentences) and address the learner directly in second person ("You ..."). Put the specific missing or imprecise detail directly in "missedNuance" when verdict is "partial" or "incorrect" without repeating "Missing ..." (or "" when "correct").',
    'Return ONLY valid compact JSON matching this exact object schema (no prose outside JSON):',
    '{"verdict":"correct"|"partial"|"incorrect","explanation":"Brief feedback","missedNuance":""}',
  ].join('\n')
}

export function buildSmartDistractorsSystemPrompt(params: {
  config: AiProviderConfig
  appLanguage: SupportedLocale
  includeScenarios: boolean
}): string {
  const langLine = getLanguageDirective(params.config, params.appLanguage)

  const lines = [
    'You are openCard AI Exam Question Designer generating plausible multiple-choice distractors from flashcard items.',
    langLine,
    'For each input item (identified by cardId), provide 3 distinct, domain-plausible distractors that test genuine conceptual understanding rather than joke or obviously wrong options.',
    'Rules:',
    '- Every distractor MUST be factually different from expectedAnswer and MUST NOT be a synonym or trivial rewording of expectedAnswer.',
    '- Match the style, specificity, grammatical form, and approximate length of expectedAnswer.',
    '- Avoid duplicate distractors within the same item.',
    params.includeScenarios
      ? '- ALSO write a concise 1-2 sentence applied "scenarioPrompt" that tests applying the concept in a realistic situation whose correct answer is still the exact expectedAnswer (leave "" if the original prompt already depends on a visual table or is nonsensical to reframe).'
      : '- Omit or leave "scenarioPrompt" empty.',
    'Return ONLY valid compact JSON matching this exact schema (no prose outside JSON):',
    params.includeScenarios
      ? '{"items":[{"cardId":"id","distractors":["d1","d2","d3"],"scenarioPrompt":"Applied scenario ending in a clear question"}]}'
      : '{"items":[{"cardId":"id","distractors":["d1","d2","d3"]}]}',
  ]

  return lines.join('\n')
}

export function buildTeachBackSystemPrompt(params: {
  config: AiProviderConfig
  appLanguage: SupportedLocale
  title: string
  scopeLabel: string
  examCountdown: {
    title: string
    daysLeft: number
    intensity: ExamPlan['intensity']
  } | null
  contextText: string
}): string {
  const langLine = getLanguageDirective(params.config, params.appLanguage)
  const countdownLine = params.examCountdown
    ? `Upcoming exam countdown: "${params.examCountdown.title}" in ${params.examCountdown.daysLeft} day${params.examCountdown.daysLeft === 1 ? '' : 's'} (${params.examCountdown.intensity} prep). Keep pacing practical and focused on high-yield gaps.`
    : null

  return [
    'You are openCard Feynman Teach-Back Coach.',
    langLine,
    `Session scope: ${params.title} (${params.scopeLabel}).`,
    ...(countdownLine ? [countdownLine] : []),
    'How to coach:',
    '- Ask the student to explain concepts in plain, own-words language rather than reciting flashcards verbatim.',
    '- Briefly affirm what they explained accurately.',
    '- Pinpoint specific conceptual gaps, missing causal links, or fuzzy distinctions grounded in the Weak FSRS Cards and Study Notes below.',
    '- Ask 1 or 2 sharp, targeted Socratic probing questions per turn instead of dumping a long lecture.',
    '- Whenever you uncover a clear misconception or missing bridge concept worth memorizing, point it out concisely so the student can convert gaps into flashcards.',
    '',
    '=== TEACH-BACK STUDY CONTEXT ===',
    params.contextText,
  ].join('\n')
}

export function buildTeachBackGapCardsSystemPrompt(params: {
  config: AiProviderConfig
  appLanguage: SupportedLocale
}): string {
  const langLine = getLanguageDirective(params.config, params.appLanguage)

  return [
    'You are openCard AI Flashcard Generator extracting atomic flashcards from a Feynman Teach-Back coaching dialogue.',
    langLine,
    'Create flashcards ONLY for the specific conceptual gaps, misconceptions, or missing distinctions uncovered in the conversation.',
    'Avoid duplicating existing strong flashcards already listed in the context unless you are replacing a fuzzy distinction with a sharper atomic prompt.',
    'Supported openCard syntax rules:',
    '- Forward card: `Question :: Answer`',
    '- Bidirectional card: `Term <> Definition`',
    '- Cloze deletion: `Sentence with {{c1::key term}} in context`',
    '- Multiline / List / Ordered List: parent `content` ending with `:::`, `::*`, or `::1`, paired with non-empty `children` array.',
    'Keep "rationale" ultra-short (at most 8 words) explaining which gap it patches.',
    'Return ONLY valid compact JSON matching this exact object schema (no prose outside JSON):',
    '{"cards":[{"content":"Prompt :: Answer","children":[],"rationale":"Patches missed mechanism"}]}',
  ].join('\n')
}
