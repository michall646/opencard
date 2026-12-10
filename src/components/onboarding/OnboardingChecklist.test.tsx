// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
import { OnboardingChecklist } from '@/components/onboarding/OnboardingChecklist'
import type { ChecklistEvaluation } from '@/lib/onboarding/onboardingStore'

describe('OnboardingChecklist', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
  })

  it('renders live milestone counts and shows completion state at 4/4', async () => {
    const partialEval: ChecklistEvaluation = {
      items: [
        { id: 'create_card', done: true },
        { id: 'first_review', done: false },
        { id: 'create_note', done: false },
        { id: 'explore_power_tool', done: false },
      ],
      completedCount: 1,
      totalCount: 4,
      allDone: false,
    }

    const onStartStudy = vi.fn()
    const onDismiss = vi.fn()
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <OnboardingChecklist
          variant="desktop"
          language="en"
          evaluation={partialEval}
          collapsed={false}
          onToggleCollapsed={vi.fn()}
          onCollapse={vi.fn()}
          onDismiss={onDismiss}
          onReplayTour={vi.fn()}
          onFocusEditor={vi.fn()}
          onStartStudy={onStartStudy}
          onCreateNote={vi.fn()}
          onOpenSearch={vi.fn()}
          onOpenExam={vi.fn()}
        />,
      )
    })

    expect(container.textContent).toContain('1/4')
    expect(
      container
        .querySelector('[data-testid="onboarding-task-create_card"]')
        ?.getAttribute('data-done'),
    ).toBe('true')

    const studyBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Study',
    )
    expect(studyBtn).toBeTruthy()
    await act(async () => {
      studyBtn!.click()
    })
    expect(onStartStudy).toHaveBeenCalledTimes(1)

    const doneEval: ChecklistEvaluation = {
      items: [
        { id: 'create_card', done: true },
        { id: 'first_review', done: true },
        { id: 'create_note', done: true },
        { id: 'explore_power_tool', done: true },
      ],
      completedCount: 4,
      totalCount: 4,
      allDone: true,
    }

    await act(async () => {
      root.render(
        <OnboardingChecklist
          variant="desktop"
          language="en"
          evaluation={doneEval}
          collapsed={false}
          onToggleCollapsed={vi.fn()}
          onCollapse={vi.fn()}
          onDismiss={onDismiss}
          onReplayTour={vi.fn()}
          onFocusEditor={vi.fn()}
          onStartStudy={onStartStudy}
          onCreateNote={vi.fn()}
          onOpenSearch={vi.fn()}
          onOpenExam={vi.fn()}
        />,
      )
    })

    expect(container.textContent).toContain("You're all set!")
    const doneBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Done',
    )
    await act(async () => {
      doneBtn!.click()
    })
    expect(onDismiss).toHaveBeenCalledTimes(1)

    await act(async () => {
      root.unmount()
    })
  })

  it('auto-collapses mobile checklist when focus moves into an editable element', async () => {
    const partialEval: ChecklistEvaluation = {
      items: [
        { id: 'create_card', done: false },
        { id: 'first_review', done: false },
        { id: 'create_note', done: false },
        { id: 'explore_power_tool', done: false },
      ],
      completedCount: 0,
      totalCount: 4,
      allDone: false,
    }

    const onCollapse = vi.fn()
    const root = createRoot(container)

    const editorDiv = document.createElement('div')
    editorDiv.className = 'ProseMirror'
    editorDiv.setAttribute('contenteditable', 'true')
    document.body.appendChild(editorDiv)

    await act(async () => {
      root.render(
        <OnboardingChecklist
          variant="mobile"
          language="en"
          evaluation={partialEval}
          collapsed={false}
          onToggleCollapsed={vi.fn()}
          onCollapse={onCollapse}
          onDismiss={vi.fn()}
          onReplayTour={vi.fn()}
          onFocusEditor={vi.fn()}
          onStartStudy={vi.fn()}
          onCreateNote={vi.fn()}
          onOpenSearch={vi.fn()}
          onOpenExam={vi.fn()}
        />,
      )
    })

    await act(async () => {
      editorDiv.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    })

    expect(onCollapse).toHaveBeenCalledTimes(1)

    editorDiv.remove()
    await act(async () => {
      root.unmount()
    })
  })
})
