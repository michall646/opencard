// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/db/remRepository', () => ({
  syncDocumentTreeFromEditor: vi.fn().mockResolvedValue(undefined),
}))

import { NotionDocumentEditor } from '@/components/editor/NotionDocumentEditor'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import type { Card, Rem } from '@/types/domain'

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

describe('NotionDocumentEditor React integration', () => {
  it('mounts with ReactNodeViews and handles Enter without creating wrapper blocks', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const rems: Rem[] = [
      makeRem({ id: 'doc1', parentId: null, type: 'document', content: 'Doc' }),
      makeRem({ id: 'b1', orderKey: 'a0', content: 'Press Ctrl+K to jump' }),
      makeRem({ id: 'b2', orderKey: 'a1', content: '## Section Two' }),
    ]

    await act(async () => {
      root.render(
        <NotionDocumentEditor
          rootRemId="doc1"
          allRems={rems}
          cardsByRem={new Map()}
          onZoomRem={vi.fn()}
          onOpenReference={vi.fn()}
          onOpenCardConfig={vi.fn()}
          onOpenPortalPicker={vi.fn()}
        />,
      )
    })

    const blocksBefore = container.querySelectorAll('[data-rem-block]')
    expect(blocksBefore.length).toBe(2)

    const pm = container.querySelector('.ProseMirror') as HTMLElement
    expect(pm).toBeTruthy()

    // Focus end of b2 (Section Two)
    const h2 = container.querySelector('h2')!
    const range = document.createRange()
    range.selectNodeContents(h2)
    range.collapse(false)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)

    await act(async () => {
      pm.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      )
    })

    const blocksAfter = container.querySelectorAll('[data-rem-block]')
    expect(blocksAfter.length).toBe(3)
    expect(container.querySelectorAll('[data-rem-group]').length).toBe(0)

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it('shows muted directional arrow with dashed border and line-through when card is disabled', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const rems: Rem[] = [
      makeRem({ id: 'doc1', parentId: null, type: 'document', content: 'Doc' }),
      makeRem({ id: 'b-fwd', orderKey: 'a0', content: 'Front :: Back' }),
      makeRem({ id: 'b-rev', orderKey: 'a1', content: 'Back << Front' }),
      makeRem({ id: 'b-bidi', orderKey: 'a2', content: 'Left <> Right' }),
      makeRem({ id: 'b-multi', orderKey: 'a3', content: 'Multi :::' }),
    ]

    const makeSuspendedCard = (
      id: string,
      remId: string,
      direction: Card['direction'],
      cardType: Card['cardType'] = 'basic',
    ): Card => ({
      id,
      remId,
      cardType,
      direction,
      clozeIndex: null,
      prompt: 'P',
      answer: 'A',
      ...createInitialCardSchedule(1000),
      suspended: true,
      updatedHlc: '0',
      deletedAt: null,
    })

    const cardsByRem = new Map<string, Card[]>([
      ['b-fwd', [makeSuspendedCard('c1', 'b-fwd', 'forward')]],
      ['b-rev', [makeSuspendedCard('c2', 'b-rev', 'reverse')]],
      ['b-bidi', [makeSuspendedCard('c3', 'b-bidi', 'bidirectional')]],
      ['b-multi', [makeSuspendedCard('c4', 'b-multi', 'forward', 'multiline')]],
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
        />,
      )
    })

    const buttons = Array.from(
      container.querySelectorAll('[data-card-delimiter-btn]'),
    ) as HTMLButtonElement[]
    expect(buttons).toHaveLength(4)

    const expected: Array<[string, string]> = [
      ['forward', 'lucide-arrow-right'],
      ['reverse', 'lucide-arrow-left'],
      ['bidirectional', 'lucide-arrow-left-right'],
      ['multiline', 'lucide-arrow-down'],
    ]

    buttons.forEach((btn, idx) => {
      const [dir, iconClass] = expected[idx]
      expect(btn.getAttribute('data-suspended')).toBe('true')
      expect(btn.getAttribute('data-direction')).toBe(dir)
      expect(btn.className).toContain('border-dashed')
      expect(btn.className).toContain('line-through')
      expect(btn.querySelector('[data-disabled-strike]')).toBeTruthy()
      const svg = btn.querySelector('svg')
      expect(svg).toBeTruthy()
      expect(svg?.getAttribute('class')).toContain(iconClass)
      expect(btn.querySelector('svg.lucide-ban')).toBeNull()
    })

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })
})
