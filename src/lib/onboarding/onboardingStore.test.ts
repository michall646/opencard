// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import { extractCardDelimiter, parseClozeCards } from '@/lib/cardParser'
import { LOCALE_OPTIONS } from '@/lib/i18n'
import { getOnboardingCopy } from '@/lib/onboarding/onboardingI18n'
import {
  ONBOARDING_STORAGE_KEY,
  buildOnboardingBaseline,
  createDefaultOnboardingState,
  evaluateOnboardingChecklist,
  loadOnboardingState,
  resolveInitialOnboardingState,
  saveOnboardingState,
} from '@/lib/onboarding/onboardingStore'
import type { Card, ExamPlan, PomodoroLog, Rem, ReviewLog } from '@/types/domain'

function makeRem(overrides: Partial<Rem> & { id: string }): Rem {
  return {
    parentId: null,
    orderKey: 'a0',
    type: 'document',
    content: 'Note',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '0',
    deletedAt: null,
    ...overrides,
  }
}

function makeCard(overrides: Partial<Card> & { id: string; remId: string }): Card {
  return {
    cardType: 'basic',
    direction: 'forward',
    clozeIndex: null,
    prompt: 'Front',
    answer: 'Back',
    dueAt: 0,
    fsrsState: 'new',
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    lastReviewedAt: null,
    suspended: false,
    updatedHlc: '0',
    deletedAt: null,
    ...overrides,
  }
}

function makeReviewLog(id: string): ReviewLog {
  return {
    id,
    cardId: 'c1',
    rating: 3,
    reviewedAt: Date.now(),
    elapsedMs: 1200,
    stateBefore: 'new',
    stateAfter: 'review',
  }
}

describe('onboardingStore', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('launches setup for genuinely fresh workspaces and skips returning ones', () => {
    const fresh = resolveInitialOnboardingState({
      activeRemCount: 0,
      reviewLogCount: 0,
    })
    expect(fresh.phase).toBe('setup')
    expect(fresh.setupCompleted).toBe(false)

    localStorage.clear()

    const returning = resolveInitialOnboardingState({
      activeRemCount: 4,
      reviewLogCount: 0,
    })
    expect(returning.phase).toBe('completed')
    expect(returning.setupCompleted).toBe(true)
    expect(returning.checklistDismissed).toBe(true)
    expect(loadOnboardingState()?.phase).toBe('completed')
  })

  it('persists state safely and recovers from corrupted JSON', () => {
    const state = createDefaultOnboardingState('checklist')
    state.startPath = 'starter'
    saveOnboardingState(state)

    expect(loadOnboardingState()?.phase).toBe('checklist')
    expect(loadOnboardingState()?.startPath).toBe('starter')

    localStorage.setItem(ONBOARDING_STORAGE_KEY, '{broken-json')
    expect(loadOnboardingState()).toBeNull()

    localStorage.setItem(
      ONBOARDING_STORAGE_KEY,
      JSON.stringify({ version: 99, phase: 'setup' }),
    )
    expect(loadOnboardingState()).toBeNull()
  })

  it('auto-detects all 4 checklist milestones against starter baseline', () => {
    const starterDoc = makeRem({ id: 'doc1', content: 'Welcome to openCard' })
    const starterBullet = makeRem({
      id: 'b1',
      parentId: 'doc1',
      type: 'bullet',
      content: 'Spaced repetition :: FSRS v5',
    })
    const starterCard = makeCard({ id: 'c1', remId: 'b1' })

    const baseline = buildOnboardingBaseline({
      allRems: [starterDoc, starterBullet],
      allCards: [starterCard],
      reviewLogs: [],
      starterRemIds: ['doc1', 'b1'],
      starterCardIds: ['c1'],
    })

    const state = createDefaultOnboardingState('checklist')
    state.baseline = baseline

    const initialEval = evaluateOnboardingChecklist({
      state,
      allRems: [starterDoc, starterBullet],
      allCards: [starterCard],
      reviewLogs: [],
      pomoLogs: [],
      examPlans: [],
      syncProviderId: null,
    })
    expect(initialEval.completedCount).toBe(0)
    expect(initialEval.allDone).toBe(false)

    // Editing a starter card OR adding a new card completes create_card
    const editedStarter = { ...starterBullet, content: 'Edited :: Card' }
    const afterCardEval = evaluateOnboardingChecklist({
      state,
      allRems: [starterDoc, editedStarter],
      allCards: [starterCard],
      reviewLogs: [],
      pomoLogs: [],
      examPlans: [],
      syncProviderId: null,
    })
    expect(
      afterCardEval.items.find((i) => i.id === 'create_card')?.done,
    ).toBe(true)

    // Complete all 4 milestones
    const newDoc = makeRem({ id: 'doc2', content: 'Biology' })
    const newCard = makeCard({ id: 'c2', remId: 'b2' })
    const examPlan: ExamPlan = {
      id: 'ep1',
      title: 'Midterm',
      examDate: Date.now() + 86_400_000,
      scopeRemIds: ['doc2'],
      intensity: 'standard',
      isActive: true,
      createdAt: 0,
    }
    const pomoLog: PomodoroLog = {
      id: 'p1',
      targetRemId: 'doc2',
      durationSec: 1500,
      cardsReviewed: 5,
      completedAt: 1,
    }

    const doneEval = evaluateOnboardingChecklist({
      state,
      allRems: [starterDoc, starterBullet, newDoc],
      allCards: [starterCard, newCard],
      reviewLogs: [makeReviewLog('r1')],
      pomoLogs: [pomoLog],
      examPlans: [examPlan],
      syncProviderId: null,
    })
    expect(doneEval.completedCount).toBe(4)
    expect(doneEval.allDone).toBe(true)
  })

  it('provides complete localized copy and valid flashcard syntax for all 5 locales', () => {
    for (const loc of LOCALE_OPTIONS) {
      const copy = getOnboardingCopy(loc.code)
      expect(copy.wizard.step1Title.length).toBeGreaterThan(0)
      expect(copy.spotlight.stops.sidebar.title.length).toBeGreaterThan(0)
      expect(copy.checklist.title.length).toBeGreaterThan(0)
      expect(copy.starterDoc.title.length).toBeGreaterThan(0)

      // Starter document card bullets must parse as valid openCard cards
      expect(extractCardDelimiter(copy.starterDoc.bullets.forwardCard)?.operator).toBe('::')
      expect(parseClozeCards(copy.starterDoc.bullets.clozeCard).length).toBe(1)
      expect(extractCardDelimiter(copy.starterDoc.bullets.bidiCard)?.operator).toBe('<>')
      expect(extractCardDelimiter(copy.starterDoc.bullets.tryYourOwn)).toBeNull()
    }
  })
})
