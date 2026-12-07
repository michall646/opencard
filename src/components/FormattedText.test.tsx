// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FormattedText } from '@/components/FormattedText'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('FormattedText LaTeX rendering', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
  })

  it('renders inline and display KaTeX math and falls back gracefully on invalid LaTeX', async () => {
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <div>
          <FormattedText text="Energy $E = mc^2$ and broken $\\frac{1}{$" />
          <FormattedText text="Cloze {{c1::$a^2 + b^2$}}" interactive={false} />
        </div>,
      )
    })

    const rendered = container.querySelectorAll('[data-math-rendered] .katex')
    expect(rendered.length).toBe(2)

    const errorNode = container.querySelector('[data-math-error="true"]')
    expect(errorNode).toBeTruthy()
    expect(errorNode?.textContent).toContain('\\frac{1}{')

    await act(async () => {
      root.unmount()
    })
  })
})
