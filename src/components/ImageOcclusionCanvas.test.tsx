// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ImageOcclusionCanvas } from '@/components/ImageOcclusionCanvas'
import type { CardOcclusionMeta } from '@/types/domain'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('ImageOcclusionCanvas', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
  })

  const baseOcclusion: CardOcclusionMeta = {
    imageSrc: 'https://example.com/heart.png',
    mode: 'hide_all_guess_one',
    targetGroupIndex: 1,
    masks: [
      { id: 'm1', groupIndex: 1, x: 0.1, y: 0.2, width: 0.3, height: 0.15, label: 'Aorta' },
      { id: 'm2', groupIndex: 2, x: 0.5, y: 0.5, width: 0.2, height: 0.1, label: 'Vena Cava' },
    ],
  }

  it('renders normalized % masks and toggles target reveal + peekAll in hide_all_guess_one mode', async () => {
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <ImageOcclusionCanvas occlusion={baseOcclusion} revealed={false} />,
      )
    })

    const m1 = container.querySelector('[data-occlusion-mask="m1"]') as HTMLElement
    const m2 = container.querySelector('[data-occlusion-mask="m2"]') as HTMLElement
    expect(m1.style.left).toBe('10%')
    expect(m1.style.top).toBe('20%')
    expect(m1.style.width).toBe('30%')
    expect(m1.style.height).toBe('15%')
    expect(m1.getAttribute('data-mask-state')).toBe('target')
    expect(m2.getAttribute('data-mask-state')).toBe('hidden')

    // Reveal target only (other mask remains hidden)
    await act(async () => {
      root.render(
        <ImageOcclusionCanvas occlusion={baseOcclusion} revealed={true} peekAll={false} />,
      )
    })
    expect(
      container.querySelector('[data-occlusion-mask="m1"]')?.getAttribute('data-mask-state'),
    ).toBe('revealed')
    expect(
      container.querySelector('[data-occlusion-mask="m2"]')?.getAttribute('data-mask-state'),
    ).toBe('hidden')
    expect(container.textContent).toContain('Aorta')

    // Peek all masks
    await act(async () => {
      root.render(
        <ImageOcclusionCanvas occlusion={baseOcclusion} revealed={true} peekAll={true} />,
      )
    })
    expect(
      container.querySelector('[data-occlusion-mask="m2"]')?.getAttribute('data-mask-state'),
    ).toBe('peeked')

    await act(async () => {
      root.unmount()
    })
  })

  it('renders only target group masks in hide_one_guess_one mode', async () => {
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <ImageOcclusionCanvas
          occlusion={{ ...baseOcclusion, mode: 'hide_one_guess_one' }}
          revealed={false}
        />,
      )
    })

    expect(container.querySelector('[data-occlusion-mask="m1"]')).toBeTruthy()
    expect(container.querySelector('[data-occlusion-mask="m2"]')).toBeNull()

    await act(async () => {
      root.unmount()
    })
  })

  it('syncs revealed mask and label colors to accentColor and defaults to emerald', async () => {
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <ImageOcclusionCanvas
          occlusion={baseOcclusion}
          revealed={true}
          accentColor="indigo"
        />,
      )
    })

    const revealedIndigo = container.querySelector('[data-occlusion-mask="m1"]') as HTMLElement
    expect(revealedIndigo.getAttribute('data-accent-color')).toBe('indigo')
    expect(revealedIndigo.className).toContain('border-indigo-500')
    expect(revealedIndigo.querySelector('span')?.className).toContain('bg-indigo-600/90')

    await act(async () => {
      root.render(
        <ImageOcclusionCanvas
          occlusion={baseOcclusion}
          revealed={true}
          accentColor={null}
        />,
      )
    })

    const revealedDefault = container.querySelector('[data-occlusion-mask="m1"]') as HTMLElement
    expect(revealedDefault.getAttribute('data-accent-color')).toBeNull()
    expect(revealedDefault.className).toContain('border-emerald-500')

    await act(async () => {
      root.unmount()
    })
  })
})
