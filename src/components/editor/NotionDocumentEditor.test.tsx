// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/db/remRepository', () => ({
  syncDocumentTreeFromEditor: vi.fn().mockResolvedValue(undefined),
}))

import { Editor } from '@tiptap/core'
import { FloatingBubbleMenu } from '@/components/editor/FloatingBubbleMenu'
import { createNotionExtensions } from '@/components/editor/notionExtensions'
import { NotionDocumentEditor } from '@/components/editor/NotionDocumentEditor'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import { remContentToTipTapDoc, tipTapDocToRemContent } from '@/lib/tiptapCodec'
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

    const expected: Array<string> = [
      'forward',
      'reverse',
      'bidirectional',
      'multiline',
    ]

    buttons.forEach((btn, idx) => {
      const dir = expected[idx]
      expect(btn.getAttribute('data-suspended')).toBe('true')
      expect(btn.getAttribute('data-direction')).toBe(dir)
      expect(btn.className).toContain('border-dashed')
      const svg = btn.querySelector(`svg[data-direction-icon="${dir}"]`)
      expect(svg).toBeTruthy()
      expect(svg?.querySelector('mask')).toBeTruthy()
      expect(svg?.querySelector('[data-disabled-strike]')).toBeTruthy()
      expect(btn.querySelector('svg.lucide-ban')).toBeNull()
    })

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it('renders enable/disable card toggle button in FloatingBubbleMenu', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const fakeEditor = {
      isActive: () => false,
      state: { doc: { content: { size: 10 } } },
    } as unknown as Editor

    const onToggle = vi.fn()

    await act(async () => {
      root.render(
        <FloatingBubbleMenu
          editor={fakeEditor}
          position={{ top: 100, left: 200 }}
          selectionRange={{ from: 1, to: 5 }}
          touchedBlockIds={['b1']}
          hasBasicDelimiterCards={true}
          hasCards={true}
          allCardsSuspended={false}
          onToggleCardsSuspended={onToggle}
          onOpenMoreMenu={vi.fn()}
        />,
      )
    })

    const disableBtn = container.querySelector(
      '[data-bubble-toggle-suspend]',
    ) as HTMLButtonElement
    expect(disableBtn).toBeTruthy()
    expect(disableBtn.getAttribute('aria-label')).toBe('Disable cards')
    expect(disableBtn.querySelector('svg.lucide-ban')).toBeTruthy()

    await act(async () => {
      disableBtn.click()
    })
    expect(onToggle).toHaveBeenCalledWith(['b1'], true)

    await act(async () => {
      root.render(
        <FloatingBubbleMenu
          editor={fakeEditor}
          position={{ top: 100, left: 200 }}
          selectionRange={{ from: 1, to: 5 }}
          touchedBlockIds={['b1']}
          hasBasicDelimiterCards={true}
          hasCards={true}
          allCardsSuspended={true}
          onToggleCardsSuspended={onToggle}
          onOpenMoreMenu={vi.fn()}
        />,
      )
    })

    const enableBtn = container.querySelector(
      '[data-bubble-toggle-suspend]',
    ) as HTMLButtonElement
    expect(enableBtn.getAttribute('aria-label')).toBe('Enable cards')
    expect(enableBtn.querySelector('svg.lucide-circle-check-big, svg.lucide-check-circle-2, svg.lucide-circle-check')).toBeTruthy()

    await act(async () => {
      enableBtn.click()
    })
    expect(onToggle).toHaveBeenCalledWith(['b1'], false)

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it('mounts inline and block LaTeX math nodes in TipTap and renders KaTeX', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const rems: Rem[] = [
      makeRem({ id: 'doc1', parentId: null, type: 'document', content: 'Doc' }),
      makeRem({
        id: 'b1',
        orderKey: 'a0',
        content: 'Inline $E = mc^2$ formula',
      }),
      makeRem({
        id: 'b2',
        orderKey: 'a1',
        content: '$$\\int_0^1 x^2 \\, dx$$',
      }),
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

    expect(container.querySelectorAll('[data-math-inline-node]').length).toBe(1)
    expect(container.querySelectorAll('[data-math-block-node]').length).toBe(1)
    expect(container.querySelectorAll('.katex').length).toBe(2)

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it('deletes cardDelimiter cleanly on Backspace and absorbs trailing dot on ::1', () => {
    const editor = new Editor({
      extensions: createNotionExtensions(),
      content: {
        type: 'doc',
        content: [
          {
            type: 'remBlock',
            attrs: { id: 'b1', collapsed: false, highlightColor: null },
            content: [remContentToTipTapDoc('Term :: Def').content![0]],
          },
        ],
      },
    })

    // Position cursor right after the cardDelimiter node
    let afterDelimPos = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'cardDelimiter') {
        afterDelimPos = pos + node.nodeSize
        return false
      }
    })
    expect(afterDelimPos).toBeGreaterThan(0)
    editor.commands.setTextSelection(afterDelimPos)
    expect(editor.commands.keyboardShortcut('Backspace')).toBe(true)

    const contentAfterBackspace = tipTapDocToRemContent({
      type: 'doc',
      content: [editor.state.doc.firstChild!.firstChild!.toJSON()],
    })
    expect(contentAfterBackspace).toBe('Term Def')

    // Ordered list delimiter ::1 followed by '.' absorbs '.'
    const orderedEditor = new Editor({
      extensions: createNotionExtensions(),
      content: {
        type: 'doc',
        content: [
          {
            type: 'remBlock',
            attrs: { id: 'b2', collapsed: false, highlightColor: null },
            content: [remContentToTipTapDoc('Steps ::1').content![0]],
          },
        ],
      },
    })
    let endPos = -1
    orderedEditor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'cardDelimiter') {
        endPos = pos + node.nodeSize
        return false
      }
    })
    let handledDot = false
    orderedEditor.view.someProp('handleTextInput', (fn) => {
      if (fn(orderedEditor.view, endPos, endPos, '.', () => orderedEditor.state.tr)) {
        handledDot = true
        return true
      }
      return false
    })
    expect(handledDot).toBe(true)

    editor.destroy()
    orderedEditor.destroy()
  })

  it('does not resurrect trailing :: as a delimiter button when allRems updates', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const rems: Rem[] = [
      makeRem({ id: 'doc1', parentId: null, type: 'document', content: 'Doc' }),
      makeRem({ id: 'b1', orderKey: 'a0', content: 'Hello ::' }),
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

    expect(container.querySelectorAll('[data-card-delimiter-btn]')).toHaveLength(0)
    expect(container.textContent).toContain('Hello ::')

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it('triggers inline delimiters without trailing space, upgrades 3-char operators in place, and separates spaced answers', () => {
    const typeChar = (ed: Editor, ch: string) => {
      const { from, to } = ed.state.selection
      let handled = false
      ed.view.someProp('handleTextInput', (fn) => {
        if (fn(ed.view, from, to, ch, () => ed.state.tr)) {
          handled = true
          return true
        }
        return false
      })
      if (!handled) {
        ed.view.dispatch(ed.state.tr.insertText(ch, from, to))
      }
    }

    const typeString = (ed: Editor, text: string) => {
      for (const ch of text) {
        typeChar(ed, ch)
      }
    }

    const makeTestEditor = () =>
      new Editor({
        extensions: createNotionExtensions(),
        content: {
          type: 'doc',
          content: [
            {
              type: 'remBlock',
              attrs: { id: 'b1', collapsed: false, highlightColor: null },
              content: [{ type: 'paragraph' }],
            },
          ],
        },
      })

    const serializePara = (ed: Editor) =>
      tipTapDocToRemContent({
        type: 'doc',
        content: [ed.state.doc.firstChild!.firstChild!.toJSON()],
      })

    // 1. Typing >> without trailing space triggers immediately and accepts Answer
    const edBasic = makeTestEditor()
    edBasic.commands.setTextSelection(2)
    typeString(edBasic, 'Question >>Answer')
    expect(serializePara(edBasic)).toBe('Question >> Answer')
    expect(edBasic.commands.keyboardShortcut('Backspace')).toBe(true)
    edBasic.destroy()

    // 2. Typing >>> upgrades >> to >>> in place
    const edMulti = makeTestEditor()
    edMulti.commands.setTextSelection(2)
    typeString(edMulti, 'Branch >>>')
    expect(serializePara(edMulti)).toBe('Branch >>>')
    edMulti.destroy()

    // 3. Typing ::1. upgrades :: to ::1 and absorbs trailing '.'
    const edOrdered = makeTestEditor()
    edOrdered.commands.setTextSelection(2)
    typeString(edOrdered, 'Steps ::1.')
    expect(serializePara(edOrdered)).toBe('Steps ::1')
    expect(edOrdered.commands.keyboardShortcut('Backspace')).toBe(true)
    expect(serializePara(edOrdered)).toBe('Steps')
    edOrdered.destroy()

    // 4. Typing "H :: 1" absorbs space and keeps "1" as Back answer (not ordered_list)
    const edSpacedNum = makeTestEditor()
    edSpacedNum.commands.setTextSelection(2)
    typeString(edSpacedNum, 'H :: 1')
    expect(serializePara(edSpacedNum)).toBe('H :: 1')
    edSpacedNum.destroy()

    // 5. Typing ::1 inside {{c1::1}} does not trigger a delimiter pill
    const edCloze = makeTestEditor()
    edCloze.commands.setTextSelection(2)
    typeString(edCloze, '{{c1::1945}}')
    expect(serializePara(edCloze)).toBe('{{c1::1945}}')
    edCloze.destroy()
  })
})
