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
import {
  flattenTipTapDocToRems,
  remContentToTipTapDoc,
  tipTapDocToRemContent,
} from '@/lib/tiptapCodec'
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

    const disableBtn = document.body.querySelector(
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

    const enableBtn = document.body.querySelector(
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

  it('auto-indents into child bullets on multiline/list delimiters, collapses cleanly on Backspace, and keeps inline cards single-line', () => {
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

    const pressKey = (ed: Editor, key: 'Enter' | 'Backspace') => {
      const ev = new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
      })
      let handled = false
      ed.view.someProp('handleKeyDown', (fn) => {
        if (fn(ed.view, ev)) {
          handled = true
          return true
        }
        return false
      })
      return handled
    }

    const typeString = (ed: Editor, text: string) => {
      for (const ch of text) {
        typeChar(ed, ch)
      }
    }

    const makeTestEditor = (initialContent?: string) =>
      new Editor({
        extensions: createNotionExtensions(),
        content: {
          type: 'doc',
          content: [
            {
              type: 'remBlock',
              attrs: { id: 'b1', collapsed: false, highlightColor: null },
              content: [
                initialContent
                  ? remContentToTipTapDoc(initialContent).content![0]
                  : { type: 'paragraph' },
              ],
            },
          ],
        },
      })

    // 1. Mitosis >>> auto-indents into child bullet; typing + Enter + empty Enter outdents
    const edMulti = makeTestEditor()
    edMulti.commands.setTextSelection(2)
    typeString(edMulti, 'Mitosis >>>')
    let flat = flattenTipTapDocToRems(edMulti.getJSON(), 'doc1')
    expect(flat.map((r) => ({ parentId: r.parentId, content: r.content }))).toEqual([
      { parentId: 'doc1', content: 'Mitosis >>>' },
      { parentId: 'b1', content: '' },
    ])

    typeString(edMulti, 'Prophase')
    expect(pressKey(edMulti, 'Enter')).toBe(true)
    typeString(edMulti, 'Metaphase')
    expect(pressKey(edMulti, 'Enter')).toBe(true)
    // Enter on empty nested bullet outdents to top level
    expect(pressKey(edMulti, 'Enter')).toBe(true)
    typeString(edMulti, 'Next topic')

    flat = flattenTipTapDocToRems(edMulti.getJSON(), 'doc1')
    expect(flat.map((r) => ({ parentId: r.parentId, content: r.content }))).toEqual([
      { parentId: 'doc1', content: 'Mitosis >>>' },
      { parentId: 'b1', content: 'Prophase' },
      { parentId: 'b1', content: 'Metaphase' },
      { parentId: 'doc1', content: 'Next topic' },
    ])
    edMulti.destroy()

    // 2. Ordered list ::1. absorbs trailing '.' and auto-indents child bullet
    const edOrdered = makeTestEditor()
    edOrdered.commands.setTextSelection(2)
    typeString(edOrdered, 'Steps ::1.First')
    expect(pressKey(edOrdered, 'Enter')).toBe(true)
    typeString(edOrdered, 'Second')
    flat = flattenTipTapDocToRems(edOrdered.getJSON(), 'doc1')
    expect(flat.map((r) => ({ parentId: r.parentId, content: r.content }))).toEqual([
      { parentId: 'doc1', content: 'Steps ::1' },
      { parentId: 'b1', content: 'First' },
      { parentId: 'b1', content: 'Second' },
    ])
    edOrdered.destroy()

    // 3. Backspace right after Mitosis >>> collapses empty child group, 2nd Backspace deletes delimiter pill
    const edBackspace = makeTestEditor()
    edBackspace.commands.setTextSelection(2)
    typeString(edBackspace, 'Mitosis >>>')
    expect(pressKey(edBackspace, 'Backspace')).toBe(true)
    flat = flattenTipTapDocToRems(edBackspace.getJSON(), 'doc1')
    expect(flat.map((r) => ({ parentId: r.parentId, content: r.content }))).toEqual([
      { parentId: 'doc1', content: 'Mitosis >>>' },
    ])
    expect(pressKey(edBackspace, 'Backspace')).toBe(true)
    flat = flattenTipTapDocToRems(edBackspace.getJSON(), 'doc1')
    expect(flat.map((r) => ({ parentId: r.parentId, content: r.content }))).toEqual([
      { parentId: 'doc1', content: 'Mitosis' },
    ])
    edBackspace.destroy()

    // 4. Enter at end of existing 'Concept :::' (with 0 children) creates indented child bullet
    const edExistingMulti = makeTestEditor('Concept :::')
    let endOfPara = -1
    edExistingMulti.state.doc.descendants((node, pos) => {
      if (node.type.name === 'cardDelimiter') {
        endOfPara = pos + node.nodeSize
        return false
      }
    })
    edExistingMulti.commands.setTextSelection(endOfPara)
    expect(pressKey(edExistingMulti, 'Enter')).toBe(true)
    typeString(edExistingMulti, 'Child point')
    flat = flattenTipTapDocToRems(edExistingMulti.getJSON(), 'doc1')
    expect(flat.map((r) => ({ parentId: r.parentId, content: r.content }))).toEqual([
      { parentId: 'doc1', content: 'Concept :::' },
      { parentId: 'b1', content: 'Child point' },
    ])
    edExistingMulti.destroy()

    // 5. Normal inline >> and spaced :: keep single-line flat structure
    const edInline = makeTestEditor()
    edInline.commands.setTextSelection(2)
    typeString(edInline, 'Question >>Answer')
    flat = flattenTipTapDocToRems(edInline.getJSON(), 'doc1')
    expect(flat).toHaveLength(1)
    expect(flat[0].content).toBe('Question >> Answer')
    edInline.destroy()

    const edSpacedNum = makeTestEditor()
    edSpacedNum.commands.setTextSelection(2)
    typeString(edSpacedNum, 'H :: 1')
    flat = flattenTipTapDocToRems(edSpacedNum.getJSON(), 'doc1')
    expect(flat).toHaveLength(1)
    expect(flat[0].content).toBe('H :: 1')
    edSpacedNum.destroy()
  })

  it('handles Tab and Shift+Tab reliably inside NotionDocumentEditor without letting focus escape', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const rems: Rem[] = [
      makeRem({ id: 'doc1', parentId: null, type: 'document', content: 'Doc' }),
      makeRem({ id: 'b1', orderKey: 'a0', content: 'Parent bullet' }),
      makeRem({ id: 'b2', orderKey: 'a1', content: 'Child candidate' }),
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

    const pm = container.querySelector('.ProseMirror') as HTMLElement
    expect(pm).toBeTruthy()
    pm.focus()

    // 1. Focus first bullet (b1) and press Tab -> event is prevented (no focus escape) and no nesting occurs
    const paragraphs = Array.from(container.querySelectorAll('.ProseMirror p'))
    expect(paragraphs).toHaveLength(2)

    const selectEl = (el: Element) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      range.collapse(false)
      const sel = window.getSelection()!
      sel.removeAllRanges()
      sel.addRange(range)
    }

    selectEl(paragraphs[0])
    const tabFirst = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    })
    await act(async () => {
      pm.dispatchEvent(tabFirst)
    })
    expect(tabFirst.defaultPrevented).toBe(true)
    expect(container.querySelectorAll('[data-rem-group]')).toHaveLength(0)

    // 2. Focus second bullet (b2) and press Tab -> indents inside b1
    selectEl(paragraphs[1])
    const tabSecond = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    })
    await act(async () => {
      pm.dispatchEvent(tabSecond)
    })
    expect(tabSecond.defaultPrevented).toBe(true)
    expect(container.querySelectorAll('[data-rem-group]')).toHaveLength(1)

    // 3. Press Shift+Tab -> outdents back to root level
    const shiftTabSecond = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    })
    await act(async () => {
      pm.dispatchEvent(shiftTabSecond)
    })
    expect(shiftTabSecond.defaultPrevented).toBe(true)
    expect(container.querySelectorAll('[data-rem-group]')).toHaveLength(0)

    // 4. Press Shift+Tab again at root level -> still prevented (no focus escape)
    const shiftTabRoot = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    })
    await act(async () => {
      pm.dispatchEvent(shiftTabRoot)
    })
    expect(shiftTabRoot.defaultPrevented).toBe(true)

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })
})
