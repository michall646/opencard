import { getCardKnowledge, type CardKnowledge } from '@/lib/cardKnowledge'
import { getUpcomingExamsForRem } from '@/lib/docContext'
import { exportRemTreeToMarkdown } from '@/lib/exportWorkspace'
import { stripBlockPrefix } from '@/lib/markdownParser'
import {
  extractTags,
  extractWikiLinkTitles,
  resolveRemByTitle,
} from '@/lib/referenceParser'
import { isChildCardType } from '@/lib/structuredCard'
import {
  buildBreadcrumbs,
  collectSubtreeIds,
  getActiveChildren,
} from '@/lib/tree'
import type {
  Card,
  ExamPlan,
  Rem,
  RemReference,
} from '@/types/domain'

export const DEFAULT_MAX_CONTEXT_CHARS = 8000

export interface BuiltAiContextMeta {
  breadcrumbs: string[]
  siblingCount: number
  childCount: number
  linkedTargetCount: number
  knowledgeLabel: CardKnowledge['label']
  retrievabilityPct: number | null
  stabilityLabel: string | null
  lapses: number
  reps: number
  upcomingExams: Array<{
    title: string
    daysLeft: number
    intensity: ExamPlan['intensity']
  }>
}

export interface BuiltAiContext {
  text: string
  previewText: string
  estimatedTokens: number
  truncated: boolean
  excludedPrivateCount: number
  targetIsPrivate: boolean
  meta: BuiltAiContextMeta
}

export interface CardContextInput {
  card: Card
  allRems: Rem[]
  remRefs?: RemReference[]
  examPlans?: ExamPlan[]
  now?: number
  maxChars?: number
  maxTokens?: number
  hideAnswerInPreview?: boolean
  leechThreshold?: number
}

export interface DocumentContextInput {
  rootRem: Rem
  allRems: Rem[]
  remRefs?: RemReference[]
  examPlans?: ExamPlan[]
  existingCards?: Card[]
  now?: number
  maxChars?: number
  maxTokens?: number
}

export interface SelectionContextInput {
  rootRem: Rem
  selectedRemIds?: string[]
  allRems: Rem[]
  remRefs?: RemReference[]
  examPlans?: ExamPlan[]
  existingCards?: Card[]
  now?: number
  maxChars?: number
  maxTokens?: number
}

export interface BuiltDocumentContext {
  text: string
  estimatedTokens: number
  truncated: boolean
  excludedPrivateCount: number
  targetIsPrivate: boolean
  breadcrumbs: string[]
  linkedTargetCount: number
  upcomingExams: Array<{
    title: string
    daysLeft: number
    intensity: ExamPlan['intensity']
  }>
}

const PRIVATE_TARGET_MESSAGE =
  'Target bullet is marked #private and excluded from AI context.'

const TRUNCATION_NOTICE = '\n... [truncated to fit context budget]'

export function estimateTokens(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return Math.ceil(trimmed.length / 4)
}

export function sanitizeTextForPrompt(text: string): string {
  return text
    .replace(
      /!\[([^\]]*)\]\(data:image\/[^)\s]+\)/gi,
      (_match, alt: string) =>
        alt.trim() ? `[embedded image: ${alt.trim()}]` : '[embedded image]',
    )
    .replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, '[embedded image]')
}

export function isPrivateRem(rem: Rem): boolean {
  if (rem.tags.some((t) => t.trim().toLowerCase() === 'private')) {
    return true
  }
  return extractTags(rem.content).some(
    (t) => t.trim().toLowerCase() === 'private',
  )
}

export function filterPublicRems(allRems: Rem[]): {
  publicRems: Rem[]
  excludedPrivateCount: number
  privateIds: Set<string>
} {
  const activeRems = allRems.filter((r) => r.deletedAt === null)
  const byId = new Map(activeRems.map((r) => [r.id, r]))
  const memo = new Map<string, boolean>()

  function hasPrivateAncestorOrSelf(remId: string): boolean {
    const cached = memo.get(remId)
    if (cached !== undefined) return cached

    const visited = new Set<string>()
    const path: string[] = []
    let currId: string | null = remId
    let isPriv = false

    while (currId && !visited.has(currId)) {
      const memoized = memo.get(currId)
      if (memoized !== undefined) {
        isPriv = memoized
        break
      }
      visited.add(currId)
      path.push(currId)
      const rem = byId.get(currId)
      if (!rem) break
      if (isPrivateRem(rem)) {
        isPriv = true
        break
      }
      currId = rem.parentId
    }

    for (const id of path) {
      memo.set(id, isPriv)
    }
    return isPriv
  }

  const privateIds = new Set<string>()
  const publicRems: Rem[] = []

  for (const rem of activeRems) {
    if (hasPrivateAncestorOrSelf(rem.id)) {
      privateIds.add(rem.id)
    } else {
      publicRems.push(rem)
    }
  }

  return {
    publicRems,
    excludedPrivateCount: privateIds.size,
    privateIds,
  }
}

function resolveBudget(maxChars?: number, maxTokens?: number): number {
  const raw =
    maxChars !== undefined
      ? maxChars
      : maxTokens !== undefined
        ? maxTokens * 4
        : DEFAULT_MAX_CONTEXT_CHARS
  return Math.max(400, Math.floor(raw))
}

function trimToBudget(text: string, maxLength: number): {
  value: string
  truncated: boolean
} {
  if (text.length <= maxLength) {
    return { value: text, truncated: false }
  }
  if (maxLength <= TRUNCATION_NOTICE.length + 16) {
    return {
      value: text.slice(0, Math.max(0, maxLength)),
      truncated: true,
    }
  }
  const cutoff = maxLength - TRUNCATION_NOTICE.length
  const slice = text.slice(0, cutoff)
  const lastNewline = slice.lastIndexOf('\n')
  const cleanCut = lastNewline > cutoff * 0.5 ? slice.slice(0, lastNewline) : slice
  return {
    value: `${cleanCut.trimEnd()}${TRUNCATION_NOTICE}`,
    truncated: true,
  }
}

function appendSection(
  sections: string[],
  currentLength: number,
  sectionText: string,
  budget: number,
  allowPartial = true,
): { nextLength: number; added: boolean; truncated: boolean } {
  if (!sectionText.trim()) {
    return { nextLength: currentLength, added: false, truncated: false }
  }
  const separator = sections.length > 0 ? '\n\n' : ''
  const remaining = budget - currentLength - separator.length
  if (remaining <= 0) {
    return { nextLength: currentLength, added: false, truncated: true }
  }
  if (sectionText.length <= remaining) {
    sections.push(sectionText)
    return {
      nextLength: currentLength + separator.length + sectionText.length,
      added: true,
      truncated: false,
    }
  }
  if (!allowPartial || remaining < 120) {
    return { nextLength: currentLength, added: false, truncated: true }
  }
  const trimmed = trimToBudget(sectionText, remaining)
  sections.push(trimmed.value)
  return {
    nextLength: currentLength + separator.length + trimmed.value.length,
    added: true,
    truncated: true,
  }
}

function formatRemSummary(rem: Rem): string {
  const cleaned = sanitizeTextForPrompt(stripBlockPrefix(rem.content)).trim()
  return cleaned || sanitizeTextForPrompt(rem.content).trim() || 'Untitled'
}

export function buildCardContext(input: CardContextInput): BuiltAiContext {
  const now = input.now ?? Date.now()
  const budget = resolveBudget(input.maxChars, input.maxTokens)
  const { publicRems, excludedPrivateCount, privateIds } = filterPublicRems(
    input.allRems,
  )

  const knowledge = getCardKnowledge(input.card, now)
  const upcomingExams = getUpcomingExamsForRem(
    input.card.remId,
    publicRems,
    input.examPlans ?? [],
    now,
  ).map((match) => ({
    title: match.plan.title,
    daysLeft: match.daysLeft,
    intensity: match.plan.intensity,
  }))

  if (privateIds.has(input.card.remId)) {
    return {
      text: PRIVATE_TARGET_MESSAGE,
      previewText: PRIVATE_TARGET_MESSAGE,
      estimatedTokens: 0,
      truncated: false,
      excludedPrivateCount,
      targetIsPrivate: true,
      meta: {
        breadcrumbs: [],
        siblingCount: 0,
        childCount: 0,
        linkedTargetCount: 0,
        knowledgeLabel: knowledge.label,
        retrievabilityPct: knowledge.retrievabilityPct,
        stabilityLabel: knowledge.stabilityLabel,
        lapses: input.card.lapses,
        reps: input.card.reps,
        upcomingExams,
      },
    }
  }

  const publicById = new Map(publicRems.map((r) => [r.id, r]))
  const cardRem = publicById.get(input.card.remId) ?? null
  const breadcrumbsRems = buildBreadcrumbs(publicRems, input.card.remId)
  const breadcrumbTitles = breadcrumbsRems
    .slice(0, -1)
    .map((b) => formatRemSummary(b))

  const promptClean = sanitizeTextForPrompt(input.card.prompt).trim()
  const answerClean = sanitizeTextForPrompt(input.card.answer).trim()

  const flashcardBaseLines = [
    '## Flashcard',
    `Type: ${input.card.cardType} (${input.card.direction})`,
    `Prompt: ${promptClean}`,
  ]

  const llmFlashcardLines = [...flashcardBaseLines]
  const previewFlashcardLines = [...flashcardBaseLines]

  if (input.hideAnswerInPreview) {
    llmFlashcardLines.push(
      `Target Answer (for tutor reference ONLY — DO NOT reveal verbatim): ${answerClean}`,
    )
    previewFlashcardLines.push('Answer: [Hidden until card is revealed]')
  } else {
    llmFlashcardLines.push(`Answer: ${answerClean}`)
    previewFlashcardLines.push(`Answer: ${answerClean}`)
    if (cardRem) {
      const rawClean = sanitizeTextForPrompt(cardRem.content).trim()
      if (rawClean && rawClean !== `${promptClean} :: ${answerClean}`) {
        llmFlashcardLines.push(`Source Bullet: ${rawClean}`)
        previewFlashcardLines.push(`Source Bullet: ${rawClean}`)
      }
    }
  }

  const llmFlashcardSection = llmFlashcardLines.join('\n')
  const previewFlashcardSection = previewFlashcardLines.join('\n')

  // Section 2: Outline Path & Parent
  const parentRem = cardRem?.parentId
    ? publicById.get(cardRem.parentId) ?? null
    : null
  const pathLines: string[] = []
  if (breadcrumbTitles.length > 0 || parentRem) {
    pathLines.push('## Outline Location')
    if (breadcrumbTitles.length > 0) {
      pathLines.push(`Path: ${breadcrumbTitles.join(' > ')}`)
    }
    if (parentRem && parentRem.type === 'bullet') {
      pathLines.push(`Parent Bullet: ${formatRemSummary(parentRem)}`)
    }
  }
  const pathSection = pathLines.join('\n')

  // Section 3: FSRS Mastery
  const stabilitySummary = knowledge.stabilityLabel
    ? `${knowledge.stabilityLabel} (${input.card.stability.toFixed(1)}d)`
    : `${input.card.stability.toFixed(1)}d`
  const retrievabilityText =
    knowledge.retrievabilityPct !== null
      ? `${knowledge.retrievabilityPct}%`
      : 'N/A'
  const fsrsLines = [
    '## FSRS Mastery',
    `State: ${input.card.fsrsState} (${knowledge.label})`,
    `Stats: ${input.card.reps} reps, ${input.card.lapses} lapses, stability ${stabilitySummary}, difficulty ${input.card.difficulty.toFixed(2)}, retrievability ${retrievabilityText}`,
  ]
  if (
    input.leechThreshold &&
    input.leechThreshold > 0 &&
    input.card.lapses >= input.leechThreshold
  ) {
    fsrsLines.push(
      `Leech Status: Struggling card (${input.card.lapses} lapses >= threshold ${input.leechThreshold})`,
    )
  }
  const fsrsSection = fsrsLines.join('\n')

  // Section 4: Upcoming Exam Urgency
  const examSection =
    upcomingExams.length > 0
      ? [
          '## Upcoming Exams',
          ...upcomingExams.map(
            (e) => `- ${e.title}: ${e.daysLeft}d left (${e.intensity} intensity)`,
          ),
        ].join('\n')
      : ''

  // Section 5: Child & Sibling Bullets
  const children = cardRem
    ? getActiveChildren(publicRems, cardRem.id)
        .filter((r) => r.type === 'bullet')
        .slice(0, 12)
    : []

  const allSiblings = cardRem
    ? getActiveChildren(publicRems, cardRem.parentId).filter(
        (r) => r.type === 'bullet',
      )
    : []
  const selfIdx = cardRem
    ? allSiblings.findIndex((r) => r.id === cardRem.id)
    : -1
  const nearbySiblings: Rem[] = []
  if (selfIdx !== -1) {
    const start = Math.max(0, selfIdx - 4)
    const end = Math.min(allSiblings.length, selfIdx + 5)
    for (let i = start; i < end; i++) {
      if (i !== selfIdx) {
        nearbySiblings.push(allSiblings[i])
      }
    }
  } else {
    nearbySiblings.push(
      ...allSiblings.filter((r) => r.id !== input.card.remId).slice(0, 8),
    )
  }

  const familyLines: string[] = []
  if (children.length > 0 || nearbySiblings.length > 0) {
    familyLines.push('## Nearby Notes')
    if (children.length > 0 && !input.hideAnswerInPreview) {
      familyLines.push('Child Bullets:')
      for (const child of children) {
        familyLines.push(`- ${formatRemSummary(child)}`)
      }
    } else if (
      children.length > 0 &&
      input.hideAnswerInPreview &&
      !isChildCardType(input.card.cardType)
    ) {
      familyLines.push('Child Bullets:')
      for (const child of children) {
        familyLines.push(`- ${formatRemSummary(child)}`)
      }
    }
    if (nearbySiblings.length > 0) {
      familyLines.push('Sibling Bullets:')
      for (const sib of nearbySiblings) {
        familyLines.push(`- ${formatRemSummary(sib)}`)
      }
    }
  }
  const familySection = familyLines.length > 1 ? familyLines.join('\n') : ''

  // Section 6: Linked [[WikiLink]] Targets
  const linkedTargets: Rem[] = []
  const seenLinkedIds = new Set<string>([input.card.remId])

  for (const ref of input.remRefs ?? []) {
    if (ref.sourceRemId !== input.card.remId) continue
    if (seenLinkedIds.has(ref.targetRemId)) continue
    const target = publicById.get(ref.targetRemId)
    if (target) {
      seenLinkedIds.add(target.id)
      linkedTargets.push(target)
    }
  }

  if (cardRem && !input.hideAnswerInPreview) {
    for (const title of extractWikiLinkTitles(cardRem.content)) {
      const resolved = resolveRemByTitle(publicRems, title)
      if (resolved && !seenLinkedIds.has(resolved.id)) {
        seenLinkedIds.add(resolved.id)
        linkedTargets.push(resolved)
      }
    }
  } else {
    for (const title of extractWikiLinkTitles(input.card.prompt)) {
      const resolved = resolveRemByTitle(publicRems, title)
      if (resolved && !seenLinkedIds.has(resolved.id)) {
        seenLinkedIds.add(resolved.id)
        linkedTargets.push(resolved)
      }
    }
  }

  const cappedLinked = linkedTargets.slice(0, 6)
  const linkedLines: string[] = []
  if (cappedLinked.length > 0) {
    linkedLines.push('## Linked [[WikiLink]] Notes')
    for (const target of cappedLinked) {
      linkedLines.push(`- [[${formatRemSummary(target)}]]`)
      const targetChildren = getActiveChildren(publicRems, target.id)
        .filter((r) => r.type === 'bullet')
        .slice(0, 3)
      for (const tc of targetChildren) {
        linkedLines.push(`  - ${formatRemSummary(tc)}`)
      }
    }
  }
  const linkedSection = linkedLines.join('\n')

  // Section 7: Enclosing Subtree Markdown
  const enclosingRoot =
    breadcrumbsRems.find((r) => r.type === 'document') ??
    breadcrumbsRems[0] ??
    cardRem

  let llmSubtreeSection = ''
  let previewSubtreeSection = ''
  if (enclosingRoot) {
    const rawMd = sanitizeTextForPrompt(
      exportRemTreeToMarkdown(publicRems, enclosingRoot),
    ).trim()
    if (rawMd) {
      llmSubtreeSection = `## Document Outline\n${rawMd}`
    }

    if (input.hideAnswerInPreview && cardRem) {
      const maskedRems = publicRems
        .filter((r) =>
          isChildCardType(input.card.cardType)
            ? r.parentId !== cardRem.id
            : true,
        )
        .map((r) =>
          r.id === cardRem.id
            ? {
                ...r,
                table: null,
                content: `${promptClean} :: [Hidden until card is revealed]`,
              }
            : r,
        )
      const maskedRoot =
        maskedRems.find((r) => r.id === enclosingRoot.id) ?? enclosingRoot
      const maskedMd = sanitizeTextForPrompt(
        exportRemTreeToMarkdown(maskedRems, maskedRoot),
      ).trim()
      if (maskedMd) {
        previewSubtreeSection = `## Document Outline\n${maskedMd}`
      }
    } else {
      previewSubtreeSection = llmSubtreeSection
    }
  }

  // Assemble budget-aware LLM text & previewText
  const llmSections: string[] = []
  let llmLen = 0
  let truncated = false

  const first = appendSection(llmSections, llmLen, llmFlashcardSection, budget, true)
  llmLen = first.nextLength
  truncated = truncated || first.truncated

  const prioritySections = [
    pathSection,
    fsrsSection,
    examSection,
    familySection,
    linkedSection,
  ]

  for (const sec of prioritySections) {
    const res = appendSection(llmSections, llmLen, sec, budget, true)
    llmLen = res.nextLength
    truncated = truncated || res.truncated
  }

  const subtreeRes = appendSection(
    llmSections,
    llmLen,
    llmSubtreeSection,
    budget,
    true,
  )
  llmLen = subtreeRes.nextLength
  truncated = truncated || subtreeRes.truncated

  const finalLlm = trimToBudget(llmSections.join('\n\n'), budget)
  truncated = truncated || finalLlm.truncated

  // Build synchronized previewText with answer masked when hideAnswerInPreview
  const previewSections: string[] = []
  let previewLen = 0
  const pFirst = appendSection(
    previewSections,
    previewLen,
    previewFlashcardSection,
    budget,
    true,
  )
  previewLen = pFirst.nextLength

  for (const sec of prioritySections) {
    const res = appendSection(previewSections, previewLen, sec, budget, true)
    previewLen = res.nextLength
  }

  appendSection(
    previewSections,
    previewLen,
    previewSubtreeSection,
    budget,
    true,
  )
  const finalPreview = trimToBudget(previewSections.join('\n\n'), budget)

  return {
    text: finalLlm.value,
    previewText: finalPreview.value,
    estimatedTokens: estimateTokens(finalLlm.value),
    truncated,
    excludedPrivateCount,
    targetIsPrivate: false,
    meta: {
      breadcrumbs: breadcrumbTitles,
      siblingCount: nearbySiblings.length,
      childCount: children.length,
      linkedTargetCount: cappedLinked.length,
      knowledgeLabel: knowledge.label,
      retrievabilityPct: knowledge.retrievabilityPct,
      stabilityLabel: knowledge.stabilityLabel,
      lapses: input.card.lapses,
      reps: input.card.reps,
      upcomingExams,
    },
  }
}

export function buildDocumentContext(
  input: DocumentContextInput,
): BuiltDocumentContext {
  const now = input.now ?? Date.now()
  const budget = resolveBudget(input.maxChars, input.maxTokens)
  const { publicRems, excludedPrivateCount, privateIds } = filterPublicRems(
    input.allRems,
  )

  const upcomingExams = getUpcomingExamsForRem(
    input.rootRem.id,
    publicRems,
    input.examPlans ?? [],
    now,
  ).map((match) => ({
    title: match.plan.title,
    daysLeft: match.daysLeft,
    intensity: match.plan.intensity,
  }))

  if (privateIds.has(input.rootRem.id)) {
    return {
      text: PRIVATE_TARGET_MESSAGE,
      estimatedTokens: 0,
      truncated: false,
      excludedPrivateCount,
      targetIsPrivate: true,
      breadcrumbs: [],
      linkedTargetCount: 0,
      upcomingExams,
    }
  }

  const publicById = new Map(publicRems.map((r) => [r.id, r]))
  const breadcrumbs = buildBreadcrumbs(publicRems, input.rootRem.id)
    .slice(0, -1)
    .map((b) => formatRemSummary(b))

  const subtreeIds = new Set(collectSubtreeIds(publicRems, input.rootRem.id))
  const linkedTargets: Rem[] = []
  const seenTargets = new Set<string>(subtreeIds)

  for (const ref of input.remRefs ?? []) {
    if (!subtreeIds.has(ref.sourceRemId)) continue
    if (seenTargets.has(ref.targetRemId)) continue
    const target = publicById.get(ref.targetRemId)
    if (target) {
      seenTargets.add(target.id)
      linkedTargets.push(target)
    }
  }

  for (const id of subtreeIds) {
    const rem = publicById.get(id)
    if (!rem) continue
    for (const title of extractWikiLinkTitles(rem.content)) {
      const resolved = resolveRemByTitle(publicRems, title)
      if (resolved && !seenTargets.has(resolved.id)) {
        seenTargets.add(resolved.id)
        linkedTargets.push(resolved)
      }
    }
  }

  const cappedLinked = linkedTargets.slice(0, 6)
  const sections: string[] = []
  let len = 0
  let truncated = false

  if (breadcrumbs.length > 0) {
    const r = appendSection(
      sections,
      len,
      `## Path\n${breadcrumbs.join(' > ')}`,
      budget,
      true,
    )
    len = r.nextLength
    truncated = truncated || r.truncated
  }

  if (upcomingExams.length > 0) {
    const r = appendSection(
      sections,
      len,
      [
        '## Upcoming Exams',
        ...upcomingExams.map(
          (e) => `- ${e.title}: ${e.daysLeft}d left (${e.intensity} intensity)`,
        ),
      ].join('\n'),
      budget,
      true,
    )
    len = r.nextLength
    truncated = truncated || r.truncated
  }

  if (cappedLinked.length > 0) {
    const lines = ['## Linked [[WikiLink]] Notes']
    for (const target of cappedLinked) {
      lines.push(`- [[${formatRemSummary(target)}]]`)
    }
    const r = appendSection(sections, len, lines.join('\n'), budget, true)
    len = r.nextLength
    truncated = truncated || r.truncated
  }

  const existingPrompts = collectExistingPromptsSection(
    input.existingCards,
    subtreeIds,
  )
  if (existingPrompts) {
    const r = appendSection(sections, len, existingPrompts, budget, true)
    len = r.nextLength
    truncated = truncated || r.truncated
  }

  const outlineMd = sanitizeTextForPrompt(
    exportRemTreeToMarkdown(publicRems, input.rootRem),
  ).trim()
  if (outlineMd) {
    const r = appendSection(
      sections,
      len,
      `## Document Outline\n${outlineMd}`,
      budget,
      true,
    )
    len = r.nextLength
    truncated = truncated || r.truncated
  }

  const final = trimToBudget(sections.join('\n\n'), budget)
  truncated = truncated || final.truncated

  return {
    text: final.value,
    estimatedTokens: estimateTokens(final.value),
    truncated,
    excludedPrivateCount,
    targetIsPrivate: false,
    breadcrumbs,
    linkedTargetCount: cappedLinked.length,
    upcomingExams,
  }
}

function collectExistingPromptsSection(
  existingCards: Card[] | undefined,
  scopeRemIds: Set<string>,
): string {
  if (!existingCards || existingCards.length === 0) return ''
  const seen = new Set<string>()
  const lines: string[] = []
  for (const card of existingCards) {
    if (card.deletedAt !== null || !scopeRemIds.has(card.remId)) continue
    const cleanPrompt = sanitizeTextForPrompt(card.prompt)
      .replace(/\s+/g, ' ')
      .trim()
    if (!cleanPrompt) continue
    const key = cleanPrompt.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    lines.push(`- ${cleanPrompt}`)
    if (lines.length >= 25) break
  }
  if (lines.length === 0) return ''
  return ['## Existing Flashcards (avoid duplicates)', ...lines].join('\n')
}

function formatSelectedSubtreeBullets(
  publicRems: Rem[],
  root: Rem,
): string {
  const lines: string[] = []
  const seen = new Set<string>()

  function walk(rem: Rem, depth: number) {
    if (seen.has(rem.id)) return
    seen.add(rem.id)
    const indent = '  '.repeat(depth)
    const clean = sanitizeTextForPrompt(rem.content).trim()
    if (clean) {
      lines.push(`${indent}- ${clean}`)
    }
    const children = getActiveChildren(publicRems, rem.id).filter(
      (r) => r.type === 'bullet',
    )
    for (const child of children) {
      walk(child, clean ? depth + 1 : depth)
    }
  }

  if (root.type === 'document') {
    const title = formatRemSummary(root)
    lines.push(`# ${title}`)
    const children = getActiveChildren(publicRems, root.id).filter(
      (r) => r.type === 'bullet',
    )
    for (const child of children) {
      walk(child, 0)
    }
  } else {
    walk(root, 0)
  }

  return lines.join('\n')
}

export function buildSelectionContext(
  input: SelectionContextInput,
): BuiltDocumentContext {
  const uniqueSelectedIds = Array.from(
    new Set((input.selectedRemIds ?? []).filter(Boolean)),
  )
  if (uniqueSelectedIds.length === 0) {
    return buildDocumentContext({
      rootRem: input.rootRem,
      allRems: input.allRems,
      remRefs: input.remRefs,
      examPlans: input.examPlans,
      existingCards: input.existingCards,
      now: input.now,
      maxChars: input.maxChars,
      maxTokens: input.maxTokens,
    })
  }

  const now = input.now ?? Date.now()
  const budget = resolveBudget(input.maxChars, input.maxTokens)
  const { publicRems, excludedPrivateCount, privateIds } = filterPublicRems(
    input.allRems,
  )

  const upcomingExams = getUpcomingExamsForRem(
    input.rootRem.id,
    publicRems,
    input.examPlans ?? [],
    now,
  ).map((match) => ({
    title: match.plan.title,
    daysLeft: match.daysLeft,
    intensity: match.plan.intensity,
  }))

  const allSelectedArePrivate = uniqueSelectedIds.every((id) =>
    privateIds.has(id),
  )
  if (allSelectedArePrivate || privateIds.has(input.rootRem.id)) {
    return {
      text: PRIVATE_TARGET_MESSAGE,
      estimatedTokens: 0,
      truncated: false,
      excludedPrivateCount,
      targetIsPrivate: true,
      breadcrumbs: [],
      linkedTargetCount: 0,
      upcomingExams,
    }
  }

  const publicById = new Map(publicRems.map((r) => [r.id, r]))
  const selectedPublicRems = uniqueSelectedIds
    .map((id) => publicById.get(id) ?? null)
    .filter((r): r is Rem => r !== null)

  if (selectedPublicRems.length === 0) {
    return buildDocumentContext({
      rootRem: input.rootRem,
      allRems: input.allRems,
      remRefs: input.remRefs,
      examPlans: input.examPlans,
      existingCards: input.existingCards,
      now: input.now,
      maxChars: input.maxChars,
      maxTokens: input.maxTokens,
    })
  }

  const selectedIdSet = new Set(selectedPublicRems.map((r) => r.id))
  const topSelectedRems = selectedPublicRems.filter((rem) => {
    let curParent = rem.parentId
    const visited = new Set<string>([rem.id])
    while (curParent && !visited.has(curParent)) {
      if (selectedIdSet.has(curParent)) return false
      visited.add(curParent)
      curParent = publicById.get(curParent)?.parentId ?? null
    }
    return true
  })

  const scopeSubtreeIds = new Set<string>()
  for (const root of topSelectedRems) {
    for (const id of collectSubtreeIds(publicRems, root.id)) {
      scopeSubtreeIds.add(id)
    }
  }

  const breadcrumbs = buildBreadcrumbs(publicRems, input.rootRem.id).map((b) =>
    formatRemSummary(b),
  )

  const linkedTargets: Rem[] = []
  const seenTargets = new Set<string>(scopeSubtreeIds)

  for (const ref of input.remRefs ?? []) {
    if (!scopeSubtreeIds.has(ref.sourceRemId)) continue
    if (seenTargets.has(ref.targetRemId)) continue
    const target = publicById.get(ref.targetRemId)
    if (target) {
      seenTargets.add(target.id)
      linkedTargets.push(target)
    }
  }

  for (const id of scopeSubtreeIds) {
    const rem = publicById.get(id)
    if (!rem) continue
    for (const title of extractWikiLinkTitles(rem.content)) {
      const resolved = resolveRemByTitle(publicRems, title)
      if (resolved && !seenTargets.has(resolved.id)) {
        seenTargets.add(resolved.id)
        linkedTargets.push(resolved)
      }
    }
  }

  const cappedLinked = linkedTargets.slice(0, 6)
  const sections: string[] = []
  let len = 0
  let truncated = false

  if (breadcrumbs.length > 0) {
    const r = appendSection(
      sections,
      len,
      `## Path\n${breadcrumbs.join(' > ')}`,
      budget,
      true,
    )
    len = r.nextLength
    truncated = truncated || r.truncated
  }

  if (upcomingExams.length > 0) {
    const r = appendSection(
      sections,
      len,
      [
        '## Upcoming Exams',
        ...upcomingExams.map(
          (e) => `- ${e.title}: ${e.daysLeft}d left (${e.intensity} intensity)`,
        ),
      ].join('\n'),
      budget,
      true,
    )
    len = r.nextLength
    truncated = truncated || r.truncated
  }

  if (cappedLinked.length > 0) {
    const lines = ['## Linked [[WikiLink]] Notes']
    for (const target of cappedLinked) {
      lines.push(`- [[${formatRemSummary(target)}]]`)
    }
    const r = appendSection(sections, len, lines.join('\n'), budget, true)
    len = r.nextLength
    truncated = truncated || r.truncated
  }

  const existingPrompts = collectExistingPromptsSection(
    input.existingCards,
    scopeSubtreeIds,
  )
  if (existingPrompts) {
    const r = appendSection(sections, len, existingPrompts, budget, true)
    len = r.nextLength
    truncated = truncated || r.truncated
  }

  const selectedMd = topSelectedRems
    .map((r) => formatSelectedSubtreeBullets(publicRems, r))
    .filter(Boolean)
    .join('\n')
  if (selectedMd) {
    const r = appendSection(
      sections,
      len,
      `## Selected Notes\n${selectedMd}`,
      budget,
      true,
    )
    len = r.nextLength
    truncated = truncated || r.truncated
  }

  const final = trimToBudget(sections.join('\n\n'), budget)
  truncated = truncated || final.truncated

  return {
    text: final.value,
    estimatedTokens: estimateTokens(final.value),
    truncated,
    excludedPrivateCount,
    targetIsPrivate: false,
    breadcrumbs,
    linkedTargetCount: cappedLinked.length,
    upcomingExams,
  }
}

export function toTutorContextFromDocument(
  docCtx: BuiltDocumentContext,
): BuiltAiContext {
  return {
    text: docCtx.text,
    previewText: docCtx.text,
    estimatedTokens: docCtx.estimatedTokens,
    truncated: docCtx.truncated,
    excludedPrivateCount: docCtx.excludedPrivateCount,
    targetIsPrivate: docCtx.targetIsPrivate,
    meta: {
      breadcrumbs: docCtx.breadcrumbs,
      siblingCount: 0,
      childCount: 0,
      linkedTargetCount: docCtx.linkedTargetCount,
      knowledgeLabel: 'Unseen',
      retrievabilityPct: null,
      stabilityLabel: null,
      lapses: 0,
      reps: 0,
      upcomingExams: docCtx.upcomingExams,
    },
  }
}
