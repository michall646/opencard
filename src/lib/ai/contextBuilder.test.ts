import { describe, expect, it } from 'vitest'
import {
  buildCardContext,
  buildDocumentContext,
  buildSelectionContext,
  estimateTokens,
  filterPublicRems,
  isPrivateRem,
  sanitizeTextForPrompt,
  toTutorContextFromDocument,
} from '@/lib/ai/contextBuilder'
import type { Card, ExamPlan, Rem, RemReference } from '@/types/domain'

function makeRem(overrides: Partial<Rem> & { id: string; content: string }): Rem {
  return {
    parentId: null,
    orderKey: 'a0',
    type: 'bullet',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 1000,
    updatedHlc: '000000010-test',
    deletedAt: null,
    ...overrides,
  }
}

function makeCard(overrides: Partial<Card> & { id: string; remId: string }): Card {
  return {
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: 'What organelle generates ATP?',
    answer: 'Mitochondria',
    fsrsState: 'review',
    stability: 4.5,
    difficulty: 5.2,
    elapsedDays: 2,
    scheduledDays: 5,
    reps: 6,
    lapses: 2,
    dueAt: 10_000,
    lastReviewedAt: 1_000_000 - 2 * 86_400_000,
    suspended: false,
    updatedHlc: '000000010-test',
    deletedAt: null,
    ...overrides,
  }
}

describe('contextBuilder', () => {
  it('assembles breadcrumbs, parent/sibling/child bullets, [[WikiLinks]], FSRS mastery, and exam urgency', () => {
    const now = 1_000_000
    const folder = makeRem({
      id: 'f1',
      type: 'folder',
      content: 'Medicine',
      orderKey: 'a0',
    })
    const doc = makeRem({
      id: 'd1',
      parentId: 'f1',
      type: 'document',
      content: 'Cell Biology',
      orderKey: 'a0',
    })
    const parentBullet = makeRem({
      id: 'b-parent',
      parentId: 'd1',
      content: 'Eukaryotic Organelles',
      orderKey: 'a0',
    })
    const sibBefore = makeRem({
      id: 'b-sib1',
      parentId: 'b-parent',
      content: 'Nucleus stores chromosomal DNA',
      orderKey: 'a0',
    })
    const cardBullet = makeRem({
      id: 'b-card',
      parentId: 'b-parent',
      content: 'What organelle generates ATP? :: Mitochondria via [[Oxidative Phosphorylation]]',
      orderKey: 'a1',
    })
    const sibAfter = makeRem({
      id: 'b-sib2',
      parentId: 'b-parent',
      content: 'Ribosomes synthesize proteins',
      orderKey: 'a2',
    })
    const childNote = makeRem({
      id: 'b-child',
      parentId: 'b-card',
      content: 'Has double membrane and own circular DNA',
      orderKey: 'a0',
    })

    const linkedDoc = makeRem({
      id: 'd-linked',
      type: 'document',
      content: 'Oxidative Phosphorylation',
      orderKey: 'a1',
    })
    const linkedChild = makeRem({
      id: 'b-linked-child',
      parentId: 'd-linked',
      content: 'Proton gradient drives ATP synthase',
      orderKey: 'a0',
    })

    const remRefs: RemReference[] = [
      {
        id: 'ref-1',
        sourceRemId: 'b-card',
        targetRemId: 'd-linked',
        createdAt: 500,
      },
    ]

    const examPlans: ExamPlan[] = [
      {
        id: 'exam-1',
        title: 'Biochemistry Midterm',
        examDate: now + 5 * 86_400_000,
        scopeRemIds: ['f1'],
        intensity: 'intensive',
        isActive: true,
        createdAt: 100,
      },
    ]

    const card = makeCard({
      id: 'c1',
      remId: 'b-card',
      lapses: 8,
      stability: 2.2,
    })

    const ctx = buildCardContext({
      card,
      allRems: [
        folder,
        doc,
        parentBullet,
        sibBefore,
        cardBullet,
        sibAfter,
        childNote,
        linkedDoc,
        linkedChild,
      ],
      remRefs,
      examPlans,
      now,
      leechThreshold: 8,
    })

    expect(ctx.targetIsPrivate).toBe(false)
    expect(ctx.excludedPrivateCount).toBe(0)
    expect(ctx.meta.breadcrumbs).toEqual([
      'Medicine',
      'Cell Biology',
      'Eukaryotic Organelles',
    ])
    expect(ctx.meta.siblingCount).toBe(2)
    expect(ctx.meta.childCount).toBe(1)
    expect(ctx.meta.linkedTargetCount).toBe(1)
    expect(ctx.meta.upcomingExams).toEqual([
      { title: 'Biochemistry Midterm', daysLeft: 5, intensity: 'intensive' },
    ])

    expect(ctx.text).toContain('Prompt: What organelle generates ATP?')
    expect(ctx.text).toContain('Answer: Mitochondria')
    expect(ctx.text).toContain('Path: Medicine > Cell Biology > Eukaryotic Organelles')
    expect(ctx.text).toContain('Parent Bullet: Eukaryotic Organelles')
    expect(ctx.text).toContain('Nucleus stores chromosomal DNA')
    expect(ctx.text).toContain('Ribosomes synthesize proteins')
    expect(ctx.text).toContain('Has double membrane and own circular DNA')
    expect(ctx.text).toContain('[[Oxidative Phosphorylation]]')
    expect(ctx.text).toContain('Proton gradient drives ATP synthase')
    expect(ctx.text).toContain('6 reps, 8 lapses')
    expect(ctx.text).toContain('Leech Status: Struggling card')
    expect(ctx.text).toContain('Biochemistry Midterm: 5d left (intensive intensity)')
    expect(ctx.estimatedTokens).toBe(estimateTokens(ctx.text))
  })

  it('strictly excludes #private bullets and entire #private subtrees from context and linked targets', () => {
    const doc = makeRem({
      id: 'd1',
      type: 'document',
      content: 'Anatomy',
    })
    const cardBullet = makeRem({
      id: 'b-card',
      parentId: 'd1',
      content: 'Heart chambers count :: 4 [[Secret Notes]]',
      orderKey: 'a0',
    })
    const privateSibling = makeRem({
      id: 'b-priv',
      parentId: 'd1',
      content: 'Personal therapy appointment #private',
      tags: ['private'],
      orderKey: 'a1',
    })
    const privateChild = makeRem({
      id: 'b-priv-child',
      parentId: 'b-priv',
      content: 'Sensitive bank PIN 9999',
      orderKey: 'a0',
    })
    const privateChildNote = makeRem({
      id: 'b-card-priv-child',
      parentId: 'b-card',
      content: 'Do not send this #Private mnemonic',
      tags: [],
      orderKey: 'a0',
    })
    const privateLinkedDoc = makeRem({
      id: 'd-secret',
      type: 'document',
      content: 'Secret Notes',
      tags: ['private'],
      orderKey: 'a1',
    })
    const privateLinkedChild = makeRem({
      id: 'b-secret-body',
      parentId: 'd-secret',
      content: 'Confidential linked note details',
      orderKey: 'a0',
    })

    const allRems = [
      doc,
      cardBullet,
      privateSibling,
      privateChild,
      privateChildNote,
      privateLinkedDoc,
      privateLinkedChild,
    ]
    const filtered = filterPublicRems(allRems)
    expect(filtered.excludedPrivateCount).toBe(5)
    expect(isPrivateRem(privateChildNote)).toBe(true)

    const ctx = buildCardContext({
      card: makeCard({
        id: 'c1',
        remId: 'b-card',
        prompt: 'Heart chambers count',
        answer: '4',
      }),
      allRems,
      remRefs: [
        {
          id: 'ref-secret',
          sourceRemId: 'b-card',
          targetRemId: 'd-secret',
          createdAt: 1,
        },
      ],
    })

    expect(ctx.targetIsPrivate).toBe(false)
    expect(ctx.excludedPrivateCount).toBe(5)
    expect(ctx.meta.linkedTargetCount).toBe(0)
    expect(ctx.text).not.toContain('Personal therapy appointment')
    expect(ctx.text).not.toContain('Sensitive bank PIN')
    expect(ctx.text).not.toContain('Do not send this')
    expect(ctx.text).not.toContain('## Linked [[WikiLink]] Notes')
    expect(ctx.text).not.toContain('Confidential linked note details')
  })

  it('redacts everything when the target card bullet itself or its ancestor is #private', () => {
    const privateDoc = makeRem({
      id: 'd-priv',
      type: 'document',
      content: 'Diary #private',
      tags: ['private'],
    })
    const childCardBullet = makeRem({
      id: 'b-in-priv',
      parentId: 'd-priv',
      content: 'Secret key :: 12345',
    })

    const ctx = buildCardContext({
      card: makeCard({
        id: 'c-priv',
        remId: 'b-in-priv',
        prompt: 'Secret key',
        answer: '12345',
      }),
      allRems: [privateDoc, childCardBullet],
    })

    expect(ctx.targetIsPrivate).toBe(true)
    expect(ctx.estimatedTokens).toBe(0)
    expect(ctx.text).not.toContain('Secret key')
    expect(ctx.text).not.toContain('12345')
    expect(ctx.previewText).toContain('#private')
  })

  it('masks the card answer in previewText while keeping it in LLM text when hideAnswerInPreview is true', () => {
    const doc = makeRem({ id: 'd1', type: 'document', content: 'Neuro' })
    const bullet = makeRem({
      id: 'b1',
      parentId: 'd1',
      content: 'Primary excitatory neurotransmitter :: Glutamate',
    })
    const card = makeCard({
      id: 'c1',
      remId: 'b1',
      prompt: 'Primary excitatory neurotransmitter',
      answer: 'Glutamate',
    })

    const ctx = buildCardContext({
      card,
      allRems: [doc, bullet],
      hideAnswerInPreview: true,
    })

    expect(ctx.text).toContain('Glutamate')
    expect(ctx.text).toContain('DO NOT reveal verbatim')
    expect(ctx.previewText).toContain('Answer: [Hidden until card is revealed]')
    expect(ctx.previewText).not.toContain('Glutamate')
  })

  it('enforces maxChars token budget cap and strips embedded base64 images', () => {
    const doc = makeRem({ id: 'd1', type: 'document', content: 'Long Doc' })
    const bullets: Rem[] = []
    for (let i = 0; i < 40; i++) {
      bullets.push(
        makeRem({
          id: `b-${i}`,
          parentId: 'd1',
          orderKey: `a${String(i).padStart(2, '0')}`,
          content: `Fact #${i}: ${'Lorem ipsum dolor sit amet '.repeat(8)}`,
        }),
      )
    }
    const target = makeRem({
      id: 'b-target',
      parentId: 'd1',
      orderKey: 'z0',
      content: 'Diagram ![heart](data:image/png;base64,AAAAABBBBBCCCCC) :: Atrium',
    })

    expect(sanitizeTextForPrompt(target.content)).toBe(
      'Diagram [embedded image: heart] :: Atrium',
    )

    const ctx = buildCardContext({
      card: makeCard({
        id: 'c1',
        remId: 'b-target',
        prompt: 'Diagram ![heart](data:image/png;base64,AAAAABBBBBCCCCC)',
        answer: 'Atrium',
      }),
      allRems: [doc, ...bullets, target],
      maxChars: 900,
    })

    expect(ctx.truncated).toBe(true)
    expect(ctx.text.length).toBeLessThanOrEqual(900)
    expect(ctx.text).not.toContain('AAAAABBBBBCCCCC')
    expect(ctx.text).toContain('[embedded image: heart]')
  })

  it('builds capped document context excluding #private subtrees', () => {
    const doc = makeRem({ id: 'd1', type: 'document', content: 'Pharmacology' })
    const b1 = makeRem({
      id: 'b1',
      parentId: 'd1',
      orderKey: 'a0',
      content: 'Beta-blockers end in -olol',
    })
    const bPriv = makeRem({
      id: 'b2',
      parentId: 'd1',
      orderKey: 'a1',
      content: 'Private journal note #private',
      tags: ['private'],
    })

    const docCtx = buildDocumentContext({
      rootRem: doc,
      allRems: [doc, b1, bPriv],
      maxTokens: 150,
    })

    expect(docCtx.targetIsPrivate).toBe(false)
    expect(docCtx.excludedPrivateCount).toBe(1)
    expect(docCtx.text).toContain('Beta-blockers end in -olol')
    expect(docCtx.text).not.toContain('Private journal note')
    expect(docCtx.text.length).toBeLessThanOrEqual(600)
  })

  it('builds selection context deduplicating nested selections, excluding #private, and listing existing cards', () => {
    const doc = makeRem({ id: 'd1', type: 'document', content: 'Cardiology' })
    const parent = makeRem({
      id: 'b-parent',
      parentId: 'd1',
      orderKey: 'a0',
      content: 'Heart valves',
    })
    const child = makeRem({
      id: 'b-child',
      parentId: 'b-parent',
      orderKey: 'a0',
      content: 'Mitral valve separates left atrium and left ventricle',
    })
    const privChild = makeRem({
      id: 'b-priv',
      parentId: 'b-parent',
      orderKey: 'a1',
      content: 'Personal doctor appointment #private',
      tags: ['private'],
    })
    const unselected = makeRem({
      id: 'b-other',
      parentId: 'd1',
      orderKey: 'a1',
      content: 'Unrelated pulmonary notes',
    })
    const existingCard = makeCard({
      id: 'c-existing',
      remId: 'b-child',
      prompt: 'Mitral valve location',
      answer: 'Left atrium to left ventricle',
    })

    // Selecting both parent and child should not duplicate child under Selected Notes
    const selCtx = buildSelectionContext({
      rootRem: doc,
      selectedRemIds: ['b-parent', 'b-child'],
      allRems: [doc, parent, child, privChild, unselected],
      existingCards: [existingCard],
    })

    expect(selCtx.targetIsPrivate).toBe(false)
    expect(selCtx.excludedPrivateCount).toBe(1)
    expect(selCtx.text).toContain('## Selected Notes')
    expect(selCtx.text).toContain('Heart valves')
    expect(selCtx.text).toContain('## Existing Flashcards (avoid duplicates)')
    expect(selCtx.text).toContain('Mitral valve location')
    expect(selCtx.text).not.toContain('Personal doctor appointment')
    expect(selCtx.text).not.toContain('Unrelated pulmonary notes')
    expect(
      selCtx.text.match(/Mitral valve separates left atrium and left ventricle/g)?.length,
    ).toBe(1)

    const tutorCtx = toTutorContextFromDocument(selCtx)
    expect(tutorCtx.previewText).toBe(selCtx.text)
    expect(tutorCtx.meta.breadcrumbs).toEqual(['Cardiology'])
    expect(tutorCtx.meta.knowledgeLabel).toBe('Unseen')
  })

  it('marks selection context targetIsPrivate when all selected bullets are #private', () => {
    const doc = makeRem({ id: 'd1', type: 'document', content: 'Notes' })
    const priv = makeRem({
      id: 'b-priv',
      parentId: 'd1',
      content: 'Secret #private',
      tags: ['private'],
    })

    const selCtx = buildSelectionContext({
      rootRem: doc,
      selectedRemIds: ['b-priv'],
      allRems: [doc, priv],
    })

    expect(selCtx.targetIsPrivate).toBe(true)
    expect(selCtx.estimatedTokens).toBe(0)
    expect(selCtx.text).not.toContain('Secret')
  })
})
