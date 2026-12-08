// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  setCardsSuspendedByIdsMock,
  setRemCardsSuspendedMock,
  setOcclusionGroupsSuspendedMock,
  updateRemOcclusionMock,
} = vi.hoisted(() => ({
  setCardsSuspendedByIdsMock: vi.fn().mockResolvedValue(undefined),
  setRemCardsSuspendedMock: vi.fn().mockResolvedValue(undefined),
  setOcclusionGroupsSuspendedMock: vi.fn().mockResolvedValue(undefined),
  updateRemOcclusionMock: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/db/cardRepository', () => ({
  setCardsSuspendedByIds: setCardsSuspendedByIdsMock,
  setRemCardsSuspended: setRemCardsSuspendedMock,
  setRemsCardsSuspendedBatch: vi.fn().mockResolvedValue(undefined),
  setOcclusionGroupsSuspended: setOcclusionGroupsSuspendedMock,
}))

vi.mock('@/db/remRepository', () => ({
  syncDocumentTreeFromEditor: vi.fn().mockResolvedValue(undefined),
  softDeleteRem: vi.fn().mockResolvedValue(undefined),
  updateRemContent: vi.fn().mockResolvedValue(undefined),
  updateRemOcclusion: updateRemOcclusionMock,
}))

vi.mock('@/lib/useResolvedImageSrc', () => ({
  useResolvedImageSrc: (src: string) => ({ resolvedUrl: src, loading: false }),
}))

import { CardConfigPopover } from '@/components/CardConfigPopover'
import { ImageOcclusionModal } from '@/components/editor/ImageOcclusionModal'
import { NotionDocumentEditor } from '@/components/editor/NotionDocumentEditor'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import { formatOcclusionBadgeLabel } from '@/lib/imageOcclusion'
import type { Card, ImageOcclusionData, Rem } from '@/types/domain'

function makeRem(overrides: Partial<Rem> & { id: string }): Rem {
  return {
    parentId: 'doc1',
    orderKey: 'a0',
    type: 'bullet',
    content: '',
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

function makeOcclusionCard(
  id: string,
  remId: string,
  groupIndex: number,
  imageSrc: string,
  suspended = false,
): Card {
  return {
    id,
    remId,
    cardType: 'image_occlusion',
    direction: 'forward',
    clozeIndex: groupIndex,
    prompt: `Diagram (c${groupIndex})`,
    answer: `Region c${groupIndex}`,
    occlusion: {
      imageSrc,
      mode: 'hide_all_guess_one',
      masks: [
        {
          id: `m-${groupIndex}`,
          groupIndex,
          x: 0.1,
          y: 0.1,
          width: 0.2,
          height: 0.2,
        },
      ],
      targetGroupIndex: groupIndex,
    },
    ...createInitialCardSchedule(1000),
    suspended,
    updatedHlc: '0',
    deletedAt: null,
  }
}

describe('Image occlusion group count and disable controls', () => {
  beforeEach(() => {
    setCardsSuspendedByIdsMock.mockClear()
    setRemCardsSuspendedMock.mockClear()
    setOcclusionGroupsSuspendedMock.mockClear()
    updateRemOcclusionMock.mockClear()
  })

  it('formats occlusion group counts accurately for active, partial, and disabled states', () => {
    const c1 = makeOcclusionCard('c1', 'r1', 1, 'https://example.com/a.png', false)
    const c2 = makeOcclusionCard('c2', 'r1', 2, 'https://example.com/a.png', false)
    const c2Off = { ...c2, suspended: true }
    const c1Off = { ...c1, suspended: true }

    expect(formatOcclusionBadgeLabel([c1], false).text).toBe('1 occlusion group')
    expect(formatOcclusionBadgeLabel([c1, c2], false).text).toBe('2 occlusion groups')
    expect(formatOcclusionBadgeLabel([c1, c2Off], false).text).toBe(
      '1/2 occlusion groups active',
    )
    expect(formatOcclusionBadgeLabel([c1Off, c2Off], false).text).toBe(
      '2 occlusion groups (disabled)',
    )
    expect(formatOcclusionBadgeLabel([c1, c2Off], true).text).toBe('1/2 active')
    expect(formatOcclusionBadgeLabel([c1Off, c2Off], true).text).toBe('2 groups (off)')
  })

  it('renders group count and disable toggle on both block and inline images in NotionDocumentEditor', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const blockSrc = 'https://example.com/block.png'
    const inlineSrc = 'https://example.com/inline.png'

    const rems: Rem[] = [
      makeRem({ id: 'doc1', parentId: null, type: 'document', content: 'Doc' }),
      makeRem({ id: 'b-block', orderKey: 'a0', content: `![Heart](${blockSrc})` }),
      makeRem({
        id: 'b-inline',
        orderKey: 'a1',
        content: `See diagram ![Cell](${inlineSrc}) here`,
      }),
    ]

    const cardsByRem = new Map<string, Card[]>([
      [
        'b-block',
        [
          makeOcclusionCard('cb1', 'b-block', 1, blockSrc, false),
          makeOcclusionCard('cb2', 'b-block', 2, blockSrc, true),
        ],
      ],
      [
        'b-inline',
        [
          makeOcclusionCard('ci1', 'b-inline', 1, inlineSrc, true),
          makeOcclusionCard('ci2', 'b-inline', 2, inlineSrc, true),
        ],
      ],
    ])

    await act(async () => {
      root.render(
        <NotionDocumentEditor
          rootRemId="doc1"
          allRems={rems}
          cardsByRem={cardsByRem}
          onZoomRem={vi.fn()}
          onOpenReference={vi.fn()}
          onOpenCardConfig={vi.fn()}
          onOpenPortalPicker={vi.fn()}
          onOpenOcclusionEditor={vi.fn()}
        />,
      )
    })

    const badges = Array.from(
      container.querySelectorAll('[data-occlusion-count-badge]'),
    ) as HTMLButtonElement[]
    expect(badges).toHaveLength(2)

    // Block image shows 1/2 occlusion groups active
    expect(badges[0].textContent).toContain('1/2 occlusion groups active')
    expect(badges[0].getAttribute('data-occlusion-total')).toBe('2')
    expect(badges[0].getAttribute('data-occlusion-active')).toBe('1')
    expect(badges[0].getAttribute('data-occlusion-disabled')).toBe('false')

    // Inline image shows 2 groups (off) with dashed disabled styling
    expect(badges[1].textContent).toContain('2 groups (off)')
    expect(badges[1].getAttribute('data-occlusion-disabled')).toBe('true')
    expect(badges[1].className).toContain('border-dashed')

    // Clicking disable on block image suspends all occlusion cards for block image
    const toggleBtns = Array.from(
      container.querySelectorAll('[data-occlusion-toggle-disable]'),
    ) as HTMLButtonElement[]
    expect(toggleBtns).toHaveLength(2)

    await act(async () => {
      toggleBtns[0].click()
    })
    expect(setCardsSuspendedByIdsMock).toHaveBeenCalledWith(['cb1', 'cb2'], true)

    // Clicking enable on all-disabled inline image re-enables its occlusion cards
    await act(async () => {
      toggleBtns[1].click()
    })
    expect(setCardsSuspendedByIdsMock).toHaveBeenCalledWith(['ci1', 'ci2'], false)

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it('shows active/total groups in ImageOcclusionModal and persists per-group and bulk disable on save', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const onClose = vi.fn()

    const imageSrc = 'https://example.com/diagram.png'
    const initialOcclusion: ImageOcclusionData = {
      imageSrc,
      imageAlt: 'Diagram',
      mode: 'hide_all_guess_one',
      masks: [
        { id: 'm1', groupIndex: 1, x: 0.1, y: 0.1, width: 0.2, height: 0.2, label: 'A' },
        { id: 'm2', groupIndex: 2, x: 0.5, y: 0.5, width: 0.2, height: 0.2, label: 'B' },
      ],
    }

    const existingCards = [
      makeOcclusionCard('c1', 'rem1', 1, imageSrc, false),
      makeOcclusionCard('c2', 'rem1', 2, imageSrc, true),
    ]

    await act(async () => {
      root.render(
        <ImageOcclusionModal
          remId="rem1"
          imageSrc={imageSrc}
          imageAlt="Diagram"
          initialOcclusion={initialOcclusion}
          cards={existingCards}
          onClose={onClose}
        />,
      )
    })

    const summary = container.querySelector('[data-occlusion-modal-summary]')!
    expect(summary.textContent).toContain('2 masks')
    expect(summary.textContent).toContain('1/2 groups active')

    // Toggle c1 disabled -> now 0/2 groups active and bulk button switches to Enable All
    const toggleC1 = container.querySelector(
      '[data-occlusion-toggle-group="1"]',
    ) as HTMLButtonElement
    expect(toggleC1).toBeTruthy()
    await act(async () => {
      toggleC1.click()
    })
    expect(summary.textContent).toContain('0/2 groups active')

    const toggleAllBtn = container.querySelector(
      '[data-occlusion-toggle-all]',
    ) as HTMLButtonElement
    expect(toggleAllBtn.textContent).toContain('Enable All')

    // Save persists masks and both disabled groups [2, 1]
    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save Cards'),
    ) as HTMLButtonElement
    await act(async () => {
      saveBtn.click()
    })

    expect(updateRemOcclusionMock).toHaveBeenCalledWith(
      'rem1',
      expect.objectContaining({
        imageSrc,
        masks: expect.arrayContaining([
          expect.objectContaining({ id: 'm1', groupIndex: 1 }),
          expect.objectContaining({ id: 'm2', groupIndex: 2 }),
        ]),
      }),
    )
    expect(setOcclusionGroupsSuspendedMock).toHaveBeenCalledTimes(1)
    const [savedRemId, savedDisabled] =
      setOcclusionGroupsSuspendedMock.mock.calls[0]
    expect(savedRemId).toBe('rem1')
    expect([...(savedDisabled as number[])].sort()).toEqual([1, 2])
    expect(onClose).toHaveBeenCalled()

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it('labels occlusion groups clearly in CardConfigPopover and supports per-group disable toggles', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const rem = makeRem({ id: 'rem1', content: '![Anatomy](media:img1)' })
    const cards = [
      makeOcclusionCard('c1', 'rem1', 1, 'media:img1', false),
      makeOcclusionCard('c2', 'rem1', 2, 'media:img1', true),
    ]

    await act(async () => {
      root.render(
        <CardConfigPopover
          rem={rem}
          cards={cards}
          onClose={vi.fn()}
          onStudyThisRem={vi.fn()}
        />,
      )
    })

    expect(container.textContent).toContain('Occlusion Group 1 (c1)')
    expect(container.textContent).toContain('Occlusion Group 2 (c2)')
    expect(container.textContent).toContain('1/2 active')

    const toggleC1 = container.querySelector(
      '[data-card-toggle-suspend="c1"]',
    ) as HTMLButtonElement
    expect(toggleC1).toBeTruthy()
    await act(async () => {
      toggleC1.click()
    })
    expect(setCardsSuspendedByIdsMock).toHaveBeenCalledWith(['c1'], true)

    const toggleC2 = container.querySelector(
      '[data-card-toggle-suspend="c2"]',
    ) as HTMLButtonElement
    expect(toggleC2).toBeTruthy()
    await act(async () => {
      toggleC2.click()
    })
    expect(setCardsSuspendedByIdsMock).toHaveBeenCalledWith(['c2'], false)

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })
})
