// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TutorMarkdown } from '@/components/TutorMarkdown'

describe('TutorMarkdown', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
    vi.restoreAllMocks()
  })

  it('renders GFM tables, nested lists, task checkboxes, callouts, KaTeX math, and copyable code blocks', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    const md = [
      '## Comparison',
      '',
      '| Enzyme | Role |',
      '| :--- | ---: |',
      '| Hexokinase | Traps glucose |',
      '',
      '- [x] Completed step',
      '  - Nested detail',
      '- [ ] Pending step',
      '',
      '> [!TIP] Quick rule',
      '> Inline math \\(E = mc^2\\)',
      '',
      '$$',
      'a^2 + b^2 = c^2',
      '$$',
      '',
      '```python',
      'print("hello")',
      '```',
    ].join('\n')

    const root = createRoot(container)
    await act(async () => {
      root.render(<TutorMarkdown content={md} />)
    })

    expect(container.querySelector('table')).not.toBeNull()
    expect(container.textContent).toContain('Hexokinase')
    expect(container.textContent).toContain('Traps glucose')
    expect(container.textContent).toContain('Completed step')
    expect(container.textContent).toContain('Nested detail')
    expect(container.textContent).toContain('Quick rule')
    expect(container.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(2)

    const copyBtn = container.querySelector(
      'button[aria-label="Copy code"]',
    ) as HTMLButtonElement
    expect(copyBtn).not.toBeNull()

    await act(async () => {
      copyBtn.click()
    })
    expect(writeText).toHaveBeenCalledWith('print("hello")')
    expect(container.textContent).toContain('Copied')

    await act(async () => {
      root.unmount()
    })
  })
})
