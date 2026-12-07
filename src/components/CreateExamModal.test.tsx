// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CreateExamModal } from '@/components/CreateExamModal'
import type { Rem } from '@/types/domain'

vi.mock('@/db/examPlanRepository', () => ({
  createExamPlan: vi.fn().mockResolvedValue({
    id: 'exam-1',
    title: 'Neuro Midterm',
    examDate: 2_000_000_000_000,
    scopeRemIds: [],
    intensity: 'intensive',
    isActive: true,
    createdAt: 1_000_000,
  }),
}))

function makeDoc(id: string, title: string): Rem {
  return {
    id,
    parentId: null,
    orderKey: 'a0',
    type: 'document',
    content: title,
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '000000001-test',
    deletedAt: null,
  }
}

describe('CreateExamModal', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
  })

  it('steps through Basics -> Scope -> Intensity & Forecast, supports Back and Escape', async () => {
    const onClose = vi.fn()
    const onCreated = vi.fn()
    const now = new Date(2026, 11, 6, 12, 0, 0).getTime()

    const root = createRoot(container)
    await act(async () => {
      root.render(
        <CreateExamModal
          open
          initialDateKey="2026-12-14"
          allRems={[makeDoc('d1', 'Neuroanatomy'), makeDoc('d2', 'Cardiology')]}
          allCards={[]}
          now={now}
          onClose={onClose}
          onCreated={onCreated}
        />,
      )
    })

    const dialog = container.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    // Step 1: Basics
    expect(dialog!.textContent).toContain('Exam Name')
    expect(dialog!.textContent).toContain('Exam Date')

    const nextBtn1 = Array.from(dialog!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Next'),
    )
    expect(nextBtn1).toBeDefined()
    await act(async () => {
      nextBtn1!.click()
    })

    // Step 2: Scope
    expect(dialog!.textContent).toContain('Neuroanatomy')
    expect(dialog!.textContent).toContain('Cardiology')

    const nextBtn2 = Array.from(dialog!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Next'),
    )
    await act(async () => {
      nextBtn2!.click()
    })

    // Step 3: Intensity & Forecast
    expect(dialog!.textContent).toContain('Study Intensity')
    expect(dialog!.textContent).toContain('Create Exam')

    // Back goes to Step 2
    const backBtn = Array.from(dialog!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Back'),
    )
    await act(async () => {
      backBtn!.click()
    })
    expect(dialog!.textContent).toContain('Neuroanatomy')

    // Escape closes
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)

    await act(async () => {
      root.unmount()
    })
  })
})
