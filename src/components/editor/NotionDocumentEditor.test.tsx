// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/db/remRepository', () => ({
  syncDocumentTreeFromEditor: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/db/mediaRepository', () => ({
  saveImageFile: vi.fn(),
}))

import { saveImageFile } from '@/db/mediaRepository'
import { syncDocumentTreeFromEditor } from '@/db/remRepository'
import { resetUnsavedChangesRegistryForTests } from '@/lib/unsavedChangesRegistry'

import { Editor } from '@tiptap/core'
import { FloatingBubbleMenu } from '@/components/editor/FloatingBubbleMenu'
import { createNotionExtensions } from '@/components/editor/notionExtensions'
import { NotionDocumentEditor } from '@/components/editor/NotionDocumentEditor'
import { createInitialCardSchedule } from '@/lib/fsrsEngine'
import { createDefaultTable } from '@/lib/tableData'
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

  it('suppresses bullet dots on non-bullet block types even when bulletDots is always', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const rems: Rem[] = [
      makeRem({ id: 'doc1', parentId: null, type: 'document', content: 'Doc' }),
      makeRem({ id: 'b-target', orderKey: 'a0', content: 'Portal Target' }),
      makeRem({ id: 'b-para', orderKey: 'a1', content: 'Plain paragraph' }),
      makeRem({ id: 'b-h1', orderKey: 'a2', content: '# Heading 1' }),
      makeRem({ id: 'b-h2', orderKey: 'a3', content: '## Heading 2' }),
      makeRem({ id: 'b-h3', orderKey: 'a4', content: '### Heading 3' }),
      makeRem({ id: 'b-todo', orderKey: 'a5', content: '- [ ] Todo item' }),
      makeRem({ id: 'b-hr', orderKey: 'a6', content: '---' }),
      makeRem({ id: 'b-code', orderKey: 'a7', content: '```ts\nconst x = 1\n```' }),
      makeRem({ id: 'b-quote', orderKey: 'a8', content: '> Quote text' }),
      makeRem({ id: 'b-img', orderKey: 'a9', content: '![Alt](https://example.com/img.png)' }),
      makeRem({ id: 'b-math', orderKey: 'aA', content: '$$x^2$$' }),
      makeRem({ id: 'b-portal', orderKey: 'aB', type: 'portal', portalTargetId: 'b-target', content: '' }),
      makeRem({
        id: 'b-table',
        orderKey: 'aC',
        type: 'bullet',
        table: createDefaultTable(),
      }),
      makeRem({ id: 'b-h1-child', parentId: 'b-h1', orderKey: 'a0', content: 'Nested under H1' }),
    ]

    await act(async () => {
      root.render(
        <NotionDocumentEditor
          rootRemId="doc1"
          allRems={rems}
          cardsByRem={new Map()}
          bulletDots="always"
          onZoomRem={vi.fn()}
          onOpenReference={vi.fn()}
          onOpenCardConfig={vi.fn()}
          onOpenPortalPicker={vi.fn()}
        />,
      )
    })

    const dotFor = (remId: string) =>
      container.querySelector(`[data-rem-id="${remId}"] > .rem-row-wrap > .rem-gutter [data-bullet-dot]`)
    const blockTypeOf = (remId: string) =>
      container.querySelector(`[data-rem-id="${remId}"]`)?.getAttribute('data-block-type')

    expect(blockTypeOf('b-para')).toBe('paragraph')
    expect(blockTypeOf('b-h1')).toBe('h1')
    expect(blockTypeOf('b-h2')).toBe('h2')
    expect(blockTypeOf('b-h3')).toBe('h3')
    expect(blockTypeOf('b-todo')).toBe('bulletTodo')
    expect(blockTypeOf('b-hr')).toBe('horizontalRule')
    expect(blockTypeOf('b-code')).toBe('codeBlock')
    expect(blockTypeOf('b-quote')).toBe('blockquote')
    expect(blockTypeOf('b-img')).toBe('imageBlock')
    expect(blockTypeOf('b-math')).toBe('mathBlock')
    expect(blockTypeOf('b-portal')).toBe('portalBlock')
    expect(blockTypeOf('b-table')).toBe('tableBlock')

    // Paragraph bullets show dots when bulletDots="always"
    expect(dotFor('b-para')).toBeTruthy()
    expect(dotFor('b-h1-child')).toBeTruthy()

    // Non-bullet block types never render bullet dots
    for (const nonBulletId of [
      'b-h1',
      'b-h2',
      'b-h3',
      'b-todo',
      'b-hr',
      'b-code',
      'b-quote',
      'b-img',
      'b-math',
      'b-portal',
      'b-table',
    ]) {
      expect(dotFor(nonBulletId)).toBeNull()
    }

    // Heading with children still keeps its collapse chevron
    expect(
      container.querySelector('[data-rem-id="b-h1"] > .rem-row-wrap > .rem-gutter button[aria-label="Collapse"]'),
    ).toBeTruthy()

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it('respects bulletDots modes (off, nested, always), keeps ordered numbers & chevrons, and isolates gutter hover/menu state', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const rems: Rem[] = [
      makeRem({ id: 'doc1', parentId: null, type: 'document', content: 'Doc' }),
      makeRem({ id: 'b-parent', orderKey: 'a0', content: 'Root parent' }),
      makeRem({ id: 'b-child', parentId: 'b-parent', orderKey: 'a0', content: 'Nested child' }),
      makeRem({ id: 'b-root-leaf', orderKey: 'a1', content: 'Root leaf' }),
      makeRem({ id: 'b-ordered', orderKey: 'a2', content: 'Ordered ::1' }),
      makeRem({ id: 'b-ordered-item', parentId: 'b-ordered', orderKey: 'a0', content: 'Step one' }),
    ]

    const renderMode = async (mode: 'off' | 'nested' | 'always') => {
      await act(async () => {
        root.render(
          <NotionDocumentEditor
            rootRemId="doc1"
            allRems={rems}
            cardsByRem={new Map()}
            bulletDots={mode}
            onZoomRem={vi.fn()}
            onOpenReference={vi.fn()}
            onOpenCardConfig={vi.fn()}
            onOpenPortalPicker={vi.fn()}
          />,
        )
      })
    }

    const dotFor = (remId: string) =>
      container.querySelector(`[data-rem-id="${remId}"] > .rem-row-wrap > .rem-gutter [data-bullet-dot]`)

    // 'nested': root leaf hidden, nested child visible
    await renderMode('nested')
    expect(container.querySelector('.notion-tiptap')?.getAttribute('data-bullet-dots')).toBe('nested')
    expect(dotFor('b-root-leaf')).toBeNull()
    expect(dotFor('b-child')).toBeTruthy()

    // 'off': both root and nested dots hidden, but chevrons & ordered numbers stay visible
    await renderMode('off')
    expect(dotFor('b-root-leaf')).toBeNull()
    expect(dotFor('b-child')).toBeNull()
    expect(
      container.querySelector('[data-rem-id="b-parent"] > .rem-row-wrap > .rem-gutter button[aria-label="Collapse"]'),
    ).toBeTruthy()
    expect(
      container.querySelector('[data-rem-id="b-ordered-item"] [data-ordered-bullet="1"]'),
    ).toBeTruthy()

    // 'always': both root leaf and nested child show dots
    await renderMode('always')
    expect(dotFor('b-root-leaf')).toBeTruthy()
    expect(dotFor('b-child')).toBeTruthy()

    // Issue #40 invariants: no ancestor-leaking group/block classes, action pill exists, menu-open scopes to clicked row
    expect(container.querySelector('.group\\/block')).toBeNull()
    expect(container.innerHTML).not.toContain('group-hover/block')
    expect(container.querySelectorAll('.rem-gutter-actions-pill').length).toBe(5)

    const childHandle = container.querySelector(
      '[data-rem-id="b-child"] > .rem-row-wrap > .rem-gutter [data-drag-handle]',
    ) as HTMLButtonElement
    expect(childHandle).toBeTruthy()

    await act(async () => {
      childHandle.click()
    })

    expect(
      container.querySelector('[data-rem-id="b-child"]')?.getAttribute('data-menu-open'),
    ).toBe('true')
    expect(
      container.querySelector('[data-rem-id="b-parent"]')?.getAttribute('data-menu-open'),
    ).toBe('false')

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it('inserts flashcard types from BottomInsertToolbar without losing focus or duplicating delimiters', async () => {
    window.localStorage.removeItem('opencard-bottom-toolbar-collapsed')
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const rems: Rem[] = [
      makeRem({ id: 'doc1', parentId: null, type: 'document', content: 'Doc' }),
      makeRem({ id: 'b1', orderKey: 'a0', content: 'Mitochondria' }),
      makeRem({ id: 'b2', orderKey: 'a1', content: 'Phases' }),
      makeRem({ id: 'b3', orderKey: 'a2', content: 'Cell organelles' }),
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

    const toolbar = container.querySelector('[data-bottom-insert-toolbar]')!
    expect(toolbar).toBeTruthy()
    expect(toolbar.getAttribute('data-collapsed')).toBe('false')

    const pm = container.querySelector('.ProseMirror') as HTMLElement
    pm.focus()

    const placeCaretEnd = (el: Element) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      range.collapse(false)
      const sel = window.getSelection()!
      sel.removeAllRanges()
      sel.addRange(range)
      document.dispatchEvent(new Event('selectionchange'))
    }

    const paragraphs = Array.from(container.querySelectorAll('.ProseMirror p'))
    expect(paragraphs.length).toBe(3)
    placeCaretEnd(paragraphs[0])

    // 1. Verify mousedown prevents blur and clicking Forward (::) inserts delimiter
    const fwdBtn = toolbar.querySelector(
      '[data-toolbar-action="card-forward"]',
    ) as HTMLButtonElement
    const mdEvent = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    fwdBtn.dispatchEvent(mdEvent)
    expect(mdEvent.defaultPrevented).toBe(true)

    await act(async () => {
      fwdBtn.click()
    })

    let delims = Array.from(
      container.querySelectorAll('[data-rem-id="b1"] [data-card-delimiter-btn]'),
    )
    expect(delims).toHaveLength(1)
    expect(delims[0].getAttribute('data-direction')).toBe('forward')

    // 2. Clicking Bidirectional (<>) replaces existing delimiter instead of duplicating
    const bidiBtn = toolbar.querySelector(
      '[data-toolbar-action="card-bidi"]',
    ) as HTMLButtonElement
    await act(async () => {
      bidiBtn.click()
    })
    delims = Array.from(
      container.querySelectorAll('[data-rem-id="b1"] [data-card-delimiter-btn]'),
    )
    expect(delims).toHaveLength(1)
    expect(delims[0].getAttribute('data-direction')).toBe('bidirectional')

    // 3. Opening Cards popover -> Reverse (<<) switches delimiter to reverse
    const cardsMenuBtn = toolbar.querySelector(
      '[data-toolbar-menu="cards"]',
    ) as HTMLButtonElement
    await act(async () => {
      cardsMenuBtn.click()
    })
    const cardsPopover = document.body.querySelector(
      '[data-toolbar-popover="cards"]',
    )
    expect(cardsPopover).toBeTruthy()

    const revItem = cardsPopover!.querySelector(
      '[data-toolbar-item="card-reverse"]',
    ) as HTMLButtonElement
    await act(async () => {
      revItem.click()
    })
    expect(
      document.body.querySelector('[data-toolbar-popover="cards"]'),
    ).toBeNull()
    delims = Array.from(
      container.querySelectorAll('[data-rem-id="b1"] [data-card-delimiter-btn]'),
    )
    expect(delims).toHaveLength(1)
    expect(delims[0].getAttribute('data-direction')).toBe('reverse')

    // 4. Select second bullet and insert Multiline (:::) -> creates nested child bullet
    const p2 = container.querySelector('[data-rem-id="b2"] p')!
    placeCaretEnd(p2)
    await act(async () => {
      cardsMenuBtn.click()
    })
    const multiItem = document.body.querySelector(
      '[data-toolbar-item="card-multi"]',
    ) as HTMLButtonElement
    await act(async () => {
      multiItem.click()
    })
    expect(
      container
        .querySelector('[data-rem-id="b2"] [data-card-delimiter-btn]')
        ?.getAttribute('data-direction'),
    ).toBe('multiline')
    expect(
      container.querySelector('[data-rem-id="b2"] [data-rem-group]'),
    ).toBeTruthy()

    // 5. Select third bullet and insert Ordered List (::1), then Unordered List (::*)
    const p3 = container.querySelector('[data-rem-id="b3"] p')!
    placeCaretEnd(p3)
    await act(async () => {
      cardsMenuBtn.click()
    })
    await act(async () => {
      ;(
        document.body.querySelector(
          '[data-toolbar-item="card-ordered-list"]',
        ) as HTMLButtonElement
      ).click()
    })
    expect(
      container
        .querySelector('[data-rem-id="b3"] [data-card-delimiter-btn]')
        ?.getAttribute('data-direction'),
    ).toBe('ordered_list')

    placeCaretEnd(container.querySelector('[data-rem-id="b3"] p')!)
    await act(async () => {
      cardsMenuBtn.click()
    })
    await act(async () => {
      ;(
        document.body.querySelector(
          '[data-toolbar-item="card-list"]',
        ) as HTMLButtonElement
      ).click()
    })
    expect(
      container
        .querySelector('[data-rem-id="b3"] [data-card-delimiter-btn]')
        ?.getAttribute('data-direction'),
    ).toBe('list')

    // 6. Cloze wraps selected text
    const p1 = container.querySelector('[data-rem-id="b1"] p')!
    const textNode = Array.from(p1.childNodes).find(
      (n) => n.nodeType === Node.TEXT_NODE && (n.textContent?.length ?? 0) >= 4,
    )!
    const clozeRange = document.createRange()
    clozeRange.setStart(textNode, 0)
    clozeRange.setEnd(textNode, 4)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(clozeRange)
    document.dispatchEvent(new Event('selectionchange'))

    const clozeBtn = toolbar.querySelector(
      '[data-toolbar-action="cloze"]',
    ) as HTMLButtonElement
    await act(async () => {
      clozeBtn.click()
    })
    expect(
      container.querySelector('[data-rem-id="b1"] span[data-cloze-index]'),
    ).toBeTruthy()

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it('inserts rich blocks, handles collapse/expand, Escape, and mobile outliner controls', async () => {
    window.localStorage.removeItem('opencard-bottom-toolbar-collapsed')
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const onOpenPortalPicker = vi.fn()

    const rems: Rem[] = [
      makeRem({ id: 'doc1', parentId: null, type: 'document', content: 'Doc' }),
      makeRem({ id: 'b1', orderKey: 'a0', content: 'First line' }),
      makeRem({ id: 'b2', orderKey: 'a1', content: '' }),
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
          onOpenPortalPicker={onOpenPortalPicker}
        />,
      )
    })

    const pm = container.querySelector('.ProseMirror') as HTMLElement
    pm.focus()

    const toolbar = container.querySelector('[data-bottom-insert-toolbar]')!
    const selectParagraph = (remId: string) => {
      pm.focus()
      const p = container.querySelector(`[data-rem-id="${remId}"] p`)!
      const range = document.createRange()
      range.selectNodeContents(p)
      range.collapse(false)
      const sel = window.getSelection()!
      sel.removeAllRanges()
      sel.addRange(range)
      document.dispatchEvent(new Event('selectionchange'))
    }

    // 1. Image triggers file input click
    selectParagraph('b1')
    const fileInput = container.querySelector(
      'input[type="file"][accept="image/*"]',
    ) as HTMLInputElement
    const clickSpy = vi.spyOn(fileInput, 'click').mockImplementation(() => {})
    await act(async () => {
      ;(
        toolbar.querySelector(
          '[data-toolbar-action="image"]',
        ) as HTMLButtonElement
      ).click()
    })
    expect(clickSpy).toHaveBeenCalledTimes(1)
    clickSpy.mockRestore()

    // 2. Inline math inserts mathInline node
    selectParagraph('b1')
    await act(async () => {
      ;(
        toolbar.querySelector(
          '[data-toolbar-action="math-inline"]',
        ) as HTMLButtonElement
      ).click()
    })
    expect(container.querySelectorAll('[data-math-inline-node]')).toHaveLength(1)

    // 3. Wiki-link inserts [[
    selectParagraph('b1')
    await act(async () => {
      ;(
        toolbar.querySelector(
          '[data-toolbar-action="link"]',
        ) as HTMLButtonElement
      ).click()
    })
    expect(
      container.querySelector('[data-rem-id="b1"]')?.textContent,
    ).toContain('[[')

    // 4. Table inserts FSRS tableBlock into empty b2
    selectParagraph('b2')
    await act(async () => {
      ;(
        toolbar.querySelector(
          '[data-toolbar-action="table"]',
        ) as HTMLButtonElement
      ).click()
    })
    expect(
      container.querySelector('[data-rem-id="b2"]')?.getAttribute('data-block-type'),
    ).toBe('tableBlock')

    // 5. Blocks popover opens & closes on Escape, then inserts Heading, To-do, Code, Math Block, Divider, and Embed
    const blocksBtn = toolbar.querySelector(
      '[data-toolbar-menu="blocks"]',
    ) as HTMLButtonElement
    await act(async () => {
      blocksBtn.click()
    })
    expect(
      document.body.querySelector('[data-toolbar-popover="blocks"]'),
    ).toBeTruthy()
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(
      document.body.querySelector('[data-toolbar-popover="blocks"]'),
    ).toBeNull()

    // Turn b1 into Heading 1, To-do, Blockquote, Code Block, Divider, and Math Block on trailing block
    selectParagraph('b1')
    for (const [itemId, expectedType] of [
      ['h1', 'h1'],
      ['todo', 'bulletTodo'],
      ['quote', 'blockquote'],
      ['code', 'codeBlock'],
      ['divider', 'horizontalRule'],
    ] as const) {
      await act(async () => {
        blocksBtn.click()
      })
      await act(async () => {
        ;(
          document.body.querySelector(
            `[data-toolbar-item="${itemId}"]`,
          ) as HTMLButtonElement
        ).click()
      })
      expect(
        container.querySelector('[data-rem-id="b1"]')?.getAttribute('data-block-type'),
      ).toBe(expectedType)
    }

    // Divider also creates a writable trailing paragraph below, turn that into a Math Block
    const trailingForMath = Array.from(
      container.querySelectorAll('[data-rem-block]'),
    ).find((el) => el.querySelector('p') && el.getAttribute('data-rem-id') !== 'b1')!
    const mathTargetId = trailingForMath.getAttribute('data-rem-id')!
    selectParagraph(mathTargetId)
    await act(async () => {
      blocksBtn.click()
    })
    await act(async () => {
      ;(
        document.body.querySelector(
          '[data-toolbar-item="math"]',
        ) as HTMLButtonElement
      ).click()
    })
    expect(
      container
        .querySelector(`[data-rem-id="${mathTargetId}"]`)
        ?.getAttribute('data-block-type'),
    ).toBe('mathBlock')
    expect(container.querySelectorAll('[data-math-block-node]')).toHaveLength(1)

    // Embed Note triggers onOpenPortalPicker
    await act(async () => {
      blocksBtn.click()
    })
    await act(async () => {
      ;(
        document.body.querySelector(
          '[data-toolbar-item="embed"]',
        ) as HTMLButtonElement
      ).click()
    })
    expect(onOpenPortalPicker).toHaveBeenCalledTimes(1)

    // 6. Collapse and expand toolbar state persists
    const collapseBtn = toolbar.querySelector(
      '[data-toolbar-toggle="collapse"]',
    ) as HTMLButtonElement
    await act(async () => {
      collapseBtn.click()
    })
    expect(toolbar.getAttribute('data-collapsed')).toBe('true')
    expect(window.localStorage.getItem('opencard-bottom-toolbar-collapsed')).toBe('1')

    const expandBtn = toolbar.querySelector(
      '[data-toolbar-toggle="expand"]',
    ) as HTMLButtonElement
    await act(async () => {
      expandBtn.click()
    })
    expect(toolbar.getAttribute('data-collapsed')).toBe('false')
    expect(window.localStorage.getItem('opencard-bottom-toolbar-collapsed')).toBe('0')

    // 7. Mobile outliner indent / outdent buttons
    const trailingPara = Array.from(
      container.querySelectorAll('[data-rem-block] p'),
    ).pop()!
    const range = document.createRange()
    range.selectNodeContents(trailingPara)
    range.collapse(false)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))

    await act(async () => {
      ;(
        toolbar.querySelector('[data-toolbar-action="indent"]') as HTMLButtonElement
      ).click()
    })
    expect(container.querySelectorAll('[data-rem-group]').length).toBeGreaterThanOrEqual(1)

    await act(async () => {
      ;(
        toolbar.querySelector('[data-toolbar-action="outdent"]') as HTMLButtonElement
      ).click()
    })
    expect(container.querySelectorAll('[data-rem-group]')).toHaveLength(0)

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it('respects insertToolbarMode: focused (default), always, and off', async () => {
    window.localStorage.removeItem('opencard-bottom-toolbar-collapsed')
    const container = document.createElement('div')
    document.body.appendChild(container)
    const outsideBtn = document.createElement('button')
    document.body.appendChild(outsideBtn)
    const root = createRoot(container)

    const rems: Rem[] = [
      makeRem({ id: 'doc1', parentId: null, type: 'document', content: 'Doc' }),
      makeRem({ id: 'b1', orderKey: 'a0', content: 'Focus test bullet' }),
    ]

    const renderWithMode = async (mode?: 'focused' | 'always' | 'off') => {
      await act(async () => {
        root.render(
          <NotionDocumentEditor
            rootRemId="doc1"
            allRems={rems}
            cardsByRem={new Map()}
            insertToolbarMode={mode}
            onZoomRem={vi.fn()}
            onOpenReference={vi.fn()}
            onOpenCardConfig={vi.fn()}
            onOpenPortalPicker={vi.fn()}
          />,
        )
      })
    }

    // 1. Default ('focused'): hidden while editor is unfocused
    await renderWithMode()
    let toolbar = container.querySelector('[data-bottom-insert-toolbar]')!
    expect(toolbar).toBeTruthy()
    expect(toolbar.getAttribute('data-mode')).toBe('focused')
    expect(toolbar.getAttribute('data-visible')).toBe('false')

    // Focusing editor shows toolbar immediately
    const pm = container.querySelector('.ProseMirror') as HTMLElement
    await act(async () => {
      pm.focus()
    })
    expect(toolbar.getAttribute('data-visible')).toBe('true')

    // Blurring hides toolbar after short 80ms debounce
    await act(async () => {
      outsideBtn.focus()
      pm.dispatchEvent(new FocusEvent('blur', { bubbles: false }))
      await new Promise((r) => setTimeout(r, 120))
    })
    expect(toolbar.getAttribute('data-visible')).toBe('false')

    // 2. 'always': visible even while unfocused
    await renderWithMode('always')
    toolbar = container.querySelector('[data-bottom-insert-toolbar]')!
    expect(toolbar.getAttribute('data-mode')).toBe('always')
    expect(toolbar.getAttribute('data-visible')).toBe('true')

    // 3. 'off': not rendered in the DOM
    await renderWithMode('off')
    expect(container.querySelector('[data-bottom-insert-toolbar]')).toBeNull()

    await act(async () => {
      root.unmount()
    })
    container.remove()
    outsideBtn.remove()
  })

  it('preserves indented [data-rem-group] DOM and open LaTeX editor when external scripts inject attributes onto divs', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const rems: Rem[] = [
      makeRem({ id: 'doc1', parentId: null, type: 'document', content: 'Doc' }),
      makeRem({ id: 'b1', parentId: 'doc1', orderKey: 'a0', content: 'Parent' }),
      makeRem({ id: 'b2', parentId: 'b1', orderKey: 'a0', content: 'Child' }),
      makeRem({
        id: 'b3',
        parentId: 'b2',
        orderKey: 'a0',
        content: 'Formula $x^2$',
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

    const groupsBefore = container.querySelectorAll('[data-rem-group]')
    expect(groupsBefore).toHaveLength(2)
    const outerGroup = groupsBefore[0]
    const innerGroup = groupsBefore[1]

    const mathBtn = container.querySelector(
      '[data-math-inline-node] button',
    ) as HTMLButtonElement | null
    expect(mathBtn).toBeTruthy()
    await act(async () => {
      mathBtn!.click()
    })

    const mathInput = document.querySelector(
      '[data-math-editor] input',
    ) as HTMLInputElement | null
    expect(mathInput).toBeTruthy()

    await act(async () => {
      container.querySelectorAll('.ProseMirror div').forEach((el) => {
        el.setAttribute('bis_skin_checked', '1')
      })
      await new Promise((r) => setTimeout(r, 30))
    })

    expect(outerGroup.isConnected).toBe(true)
    expect(innerGroup.isConnected).toBe(true)
    const groupsAfter = container.querySelectorAll('[data-rem-group]')
    expect(groupsAfter[0]).toBe(outerGroup)
    expect(groupsAfter[1]).toBe(innerGroup)
    expect(outerGroup.getAttribute('bis_skin_checked')).toBe('1')
    expect(innerGroup.getAttribute('bis_skin_checked')).toBe('1')
    expect(mathInput!.isConnected).toBe(true)
    expect(document.querySelector('[data-math-editor] input')).toBe(mathInput)

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })
})

describe('NotionDocumentEditor unload flush and quota handling', () => {
  afterEach(() => {
    resetUnsavedChangesRegistryForTests()
    vi.useRealTimers()
    Object.defineProperty(document, 'visibilityState', {
      value: 'visible',
      configurable: true,
    })
    vi.mocked(syncDocumentTreeFromEditor).mockReset()
    vi.mocked(syncDocumentTreeFromEditor).mockResolvedValue(undefined)
    vi.mocked(saveImageFile).mockReset()
  })

  it('flushes pending debounced edits on pagehide and visibilitychange and maintains beforeunload guard until saved', async () => {
    vi.useFakeTimers()
    const syncMock = vi.mocked(syncDocumentTreeFromEditor)
    let resolveFirstSave!: () => void
    syncMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveFirstSave = resolve
        }),
    )

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const rems: Rem[] = [
      makeRem({ id: 'doc1', parentId: null, type: 'document', content: 'Doc' }),
      makeRem({ id: 'b1', orderKey: 'a0', content: 'Initial paragraph' }),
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

    const initialCleanEv = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(initialCleanEv)
    expect(initialCleanEv.defaultPrevented).toBe(false)

    const pm = container.querySelector('.ProseMirror') as HTMLElement
    const firstP = container.querySelector('.ProseMirror p')!
    const range = document.createRange()
    range.selectNodeContents(firstP)
    range.collapse(false)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)

    // Edit triggers debounced write (160ms) -> pending, not saved yet
    await act(async () => {
      pm.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
        }),
      )
    })

    expect(syncMock).not.toHaveBeenCalled()
    const pendingEv = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(pendingEv)
    expect(pendingEv.defaultPrevented).toBe(true)

    // pagehide flushes immediately without waiting 160ms
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'))
    })
    expect(syncMock).toHaveBeenCalledTimes(1)

    // In-flight write keeps beforeunload active
    const inFlightEv = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(inFlightEv)
    expect(inFlightEv.defaultPrevented).toBe(true)

    await act(async () => {
      resolveFirstSave()
      await Promise.resolve()
    })

    const settledEv = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(settledEv)
    expect(settledEv.defaultPrevented).toBe(false)

    // Second edit flushed immediately via visibilitychange -> hidden
    const blocks = container.querySelectorAll('.ProseMirror p')
    const secondP = blocks[blocks.length - 1]!
    const range2 = document.createRange()
    range2.selectNodeContents(secondP)
    range2.collapse(false)
    sel.removeAllRanges()
    sel.addRange(range2)

    await act(async () => {
      pm.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
        }),
      )
    })
    expect(syncMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      Object.defineProperty(document, 'visibilityState', {
        value: 'hidden',
        configurable: true,
      })
      document.dispatchEvent(new Event('visibilitychange'))
      await Promise.resolve()
    })
    expect(syncMock).toHaveBeenCalledTimes(2)

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it('displays dismissible storage alert when image insert hits QuotaExceededError', async () => {
    vi.mocked(saveImageFile).mockRejectedValueOnce(
      new DOMException('Quota exceeded', 'QuotaExceededError'),
    )

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const rems: Rem[] = [
      makeRem({ id: 'doc1', parentId: null, type: 'document', content: 'Doc' }),
      makeRem({ id: 'b1', orderKey: 'a0', content: 'Notes' }),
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

    const fileInput = container.querySelector(
      'input[type="file"][accept="image/*"]',
    ) as HTMLInputElement | null
    expect(fileInput).not.toBeNull()

    const imageFile = new File(['image-bytes'], 'diagram.png', {
      type: 'image/png',
    })
    Object.defineProperty(fileInput!, 'files', {
      value: [imageFile],
      configurable: true,
    })

    await act(async () => {
      fileInput!.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })

    const alertEl = container.querySelector(
      '[data-testid="editor-storage-error"]',
    )
    expect(alertEl).not.toBeNull()
    expect(alertEl?.getAttribute('role')).toBe('alert')
    expect(alertEl?.textContent).toContain(
      'Could not save image because browser storage is full',
    )

    const dismissBtn = alertEl?.querySelector(
      'button[aria-label="Dismiss error"]',
    ) as HTMLButtonElement | null
    await act(async () => {
      dismissBtn?.click()
    })
    expect(
      container.querySelector('[data-testid="editor-storage-error"]'),
    ).toBeNull()

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })
})


