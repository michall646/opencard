// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CardDoctorModal } from '@/components/CardDoctorModal'
import { clearAiConfig, DEFAULT_AI_CONFIG, saveAiConfig } from '@/lib/ai/config'
import { DEFAULT_SETTINGS } from '@/lib/settingsStore'
import type { Card, Rem } from '@/types/domain'

const applyCardDoctorProposalMock = vi.fn().mockResolvedValue({
  createdRems: [{ id: 'new-1' }, { id: 'new-2' }],
  updatedRemId: null,
})

vi.mock('@/db/remRepository', () => ({
  applyCardDoctorProposal: (...args: unknown[]) =>
    applyCardDoctorProposalMock(...args),
}))

function sseResponse(text: string): Response {
  const encoder = new TextEncoder()
  const payload = `data: ${JSON.stringify({
    choices: [{ delta: { content: text } }],
  })}\n\ndata: [DONE]\n\n`
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload))
      controller.close()
    },
  })
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

describe('CardDoctorModal', () => {
  let container: HTMLDivElement
  const fetchMock = vi.fn()

  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    saveAiConfig({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      apiKey: 'sk-test-123',
    })
    fetchMock.mockReset()
    applyCardDoctorProposalMock.mockClear()
    vi.stubGlobal('fetch', fetchMock)
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
    clearAiConfig()
    vi.unstubAllGlobals()
  })

  it('diagnoses a leech card and applies split proposals with explicit confirmation', async () => {
    const doc: Rem = {
      id: 'd1',
      parentId: null,
      orderKey: 'a0',
      type: 'document',
      content: 'Pharmacology',
      portalTargetId: null,
      isPinned: false,
      collapsed: false,
      tags: [],
      createdAt: 0,
      updatedHlc: '000000010-t',
      deletedAt: null,
    }
    const rem: Rem = {
      ...doc,
      id: 'b1',
      parentId: 'd1',
      type: 'bullet',
      content: 'Loop diuretics mechanism and side effects :: Na-K-2Cl, hypokalemia, ototoxicity',
    }
    const card: Card = {
      id: 'c1',
      remId: 'b1',
      cardType: 'basic',
      direction: 'forward',
      clozeIndex: null,
      prompt: 'Loop diuretics mechanism and side effects',
      answer: 'Na-K-2Cl, hypokalemia, ototoxicity',
      fsrsState: 'relearning',
      stability: 0.4,
      difficulty: 9.2,
      elapsedDays: 0,
      scheduledDays: 1,
      reps: 11,
      lapses: 6,
      dueAt: 1000,
      lastReviewedAt: 500,
      suspended: false,
      updatedHlc: '000000010-t',
      deletedAt: null,
    }

    fetchMock.mockResolvedValueOnce(
      sseResponse(
        JSON.stringify({
          diagnosis: 'Combines mechanism and multiple distinct adverse effects in one card.',
          issues: ['Too broad', 'Multiple facts'],
          strategy: 'split',
          cards: [
            {
              content: 'Transporter inhibited by loop diuretics :: NKCC2 (Na-K-2Cl)',
              children: [],
            },
            {
              content: 'Key electrolyte & sensory toxicities of loop diuretics ::*',
              children: ['Hypokalemia', 'Ototoxicity'],
            },
          ],
        }),
      ),
    )

    const onApplied = vi.fn()
    const onClose = vi.fn()
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <CardDoctorModal
          open
          onClose={onClose}
          card={card}
          rem={rem}
          allRems={[doc, rem]}
          settings={DEFAULT_SETTINGS}
          onApplied={onApplied}
        />,
      )
    })

    const diagnoseBtn = document.querySelector(
      '[data-testid="card-doctor-diagnose-btn"]',
    ) as HTMLButtonElement
    await act(async () => {
      diagnoseBtn.click()
    })

    expect(document.body.textContent).toContain('Combines mechanism and multiple distinct')
    expect(document.body.textContent).toContain('Split into atomic cards')

    const applyBtn = document.querySelector(
      '[data-testid="card-doctor-apply-btn"]',
    ) as HTMLButtonElement
    await act(async () => {
      applyBtn.click()
    })

    expect(applyCardDoctorProposalMock).toHaveBeenCalledWith({
      targetRemId: 'b1',
      targetCardId: 'c1',
      mode: 'insert_and_suspend',
      cards: [
        {
          content: 'Transporter inhibited by loop diuretics :: NKCC2 (Na-K-2Cl)',
          children: [],
        },
        {
          content: 'Key electrolyte & sensory toxicities of loop diuretics ::*',
          children: ['Hypokalemia', 'Ototoxicity'],
        },
      ],
    })
    expect(onApplied).toHaveBeenCalledWith({
      mode: 'insert_and_suspend',
      insertedCount: 2,
      replaced: false,
    })
    expect(onClose).toHaveBeenCalled()

    await act(async () => {
      root.unmount()
    })
  })
})
