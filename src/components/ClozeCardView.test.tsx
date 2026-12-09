// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { ClozeCardView } from '@/components/ClozeCardView'

describe('ClozeCardView (#42)', () => {
  let container: HTMLDivElement | null = null

  afterEach(() => {
    container?.remove()
    container = null
  })

  it('renders a dashed blank pill when unrevealed and fills inline emerald answer on reveal', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const source = 'Mitochondria synthesize {{c1::ATP}} during respiration.'

    act(() => {
      root.render(
        <ClozeCardView
          sourceText={source}
          prompt="Mitochondria synthesize [...] during respiration."
          answer="ATP"
          clozeIndex={1}
          revealed={false}
        />,
      )
    })

    const hiddenSlot = container.querySelector('[data-cloze-slot="hidden"]')
    expect(hiddenSlot).not.toBeNull()
    expect(hiddenSlot?.textContent).toContain('…')
    expect(container.textContent).not.toContain('ATP')

    act(() => {
      root.render(
        <ClozeCardView
          sourceText={source}
          prompt="Mitochondria synthesize [...] during respiration."
          answer="ATP"
          clozeIndex={1}
          revealed={true}
        />,
      )
    })

    expect(container.querySelector('[data-cloze-slot="hidden"]')).toBeNull()
    const revealedSlot = container.querySelector('[data-cloze-slot="revealed"]')
    expect(revealedSlot).not.toBeNull()
    expect(revealedSlot?.textContent).toContain('ATP')

    act(() => {
      root.unmount()
    })
  })

  it('displays optional ::hint inside unrevealed cloze pill without leaking answer', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const source =
      'Primary energy carrier: {{c1::Adenosine triphosphate::energy currency}}'

    act(() => {
      root.render(
        <ClozeCardView
          sourceText={source}
          prompt="Primary energy carrier: [energy currency]"
          answer="Adenosine triphosphate"
          clozeIndex={1}
          revealed={false}
        />,
      )
    })

    const hiddenSlot = container.querySelector('[data-cloze-slot="hidden"]')
    expect(hiddenSlot?.textContent).toContain('energy currency')
    expect(container.textContent).not.toContain('Adenosine triphosphate')

    act(() => {
      root.render(
        <ClozeCardView
          sourceText={source}
          prompt="Primary energy carrier: [energy currency]"
          answer="Adenosine triphosphate"
          clozeIndex={1}
          revealed={true}
        />,
      )
    })
    expect(
      container.querySelector('[data-cloze-slot="revealed"]')?.textContent,
    ).toContain('Adenosine triphosphate')

    act(() => {
      root.unmount()
    })
  })

  it('renders c1 index badge when multiple slots share the same cloze group', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const source =
      'In eukaryotic cells, {{c1::mitochondria::organelle}} generate {{c1::ATP::molecule}}.'

    act(() => {
      root.render(
        <ClozeCardView
          sourceText={source}
          prompt="..."
          answer="mitochondria / ATP"
          clozeIndex={1}
          revealed={false}
        />,
      )
    })

    const slots = container.querySelectorAll('[data-cloze-slot="hidden"]')
    expect(slots).toHaveLength(2)
    expect(slots[0].textContent).toContain('organelle')
    expect(slots[0].textContent).toContain('c1')
    expect(slots[1].textContent).toContain('molecule')
    expect(slots[1].textContent).toContain('c1')

    act(() => {
      root.unmount()
    })
  })
})
