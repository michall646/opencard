// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { createNotionExtensions } from '@/components/editor/notionExtensions'
import {
  ensureEmptyBlockAfter,
  focusOrAppendTrailingBlock,
  focusOrInsertBlockBelow,
  indentSelectedBlocks,
  insertOutlinePasteInEditor,
  moveRemBlockById,
  outdentSelectedBlocks,
  rewriteRemBlocksCardDirection,
  setRemBlocksHighlightColor,
  splitRemBlockOnEnter,
  swapRemBlocksCardSides,
  turnRemBlocksInto,
} from '@/components/editor/outlinerCommands'
import { parseOutlinePaste } from '@/lib/pasteParser'
import {
  buildTipTapDocFromRems,
  flattenTipTapDocToRems,
} from '@/lib/tiptapCodec'
import type { Rem } from '@/types/domain'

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

function createTestEditor(rems: Rem[]) {
  return new Editor({
    extensions: createNotionExtensions(),
    content: buildTipTapDocFromRems(rems, 'doc1'),
  })
}

describe('outlinerCommands with real TipTap Editor', () => {
  it('splits a flashcard or heading block into a flat sibling on Enter (not nested)', () => {
    const editor = createTestEditor([
      makeRem({ id: 'b1', orderKey: 'a0', content: 'Term :: Definition' }),
      makeRem({ id: 'b2', orderKey: 'a1', content: '## Section Two' }),
    ])

    // Focus at end of b1 ("Term :: Definition")
    const b1Node = editor.state.doc.child(0)
    const endOfB1 = 1 + b1Node.firstChild!.nodeSize - 1
    editor.commands.setTextSelection(endOfB1)
    expect(splitRemBlockOnEnter(editor)).toBe(true)

    const flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat).toHaveLength(3)
    expect(flat.every((r) => r.parentId === 'doc1')).toBe(true)
    expect(flat[0].content).toBe('Term :: Definition')
    expect(flat[1].content).toBe('')
    expect(flat[2].content).toBe('## Section Two')

    editor.destroy()
  })

  it('indents under a sibling that ALREADY has children and outdents cleanly', () => {
    const editor = createTestEditor([
      makeRem({ id: 'b1', orderKey: 'a0', content: 'Parent' }),
      makeRem({ id: 'b1a', parentId: 'b1', orderKey: 'a0', content: 'Existing child' }),
      makeRem({ id: 'b2', orderKey: 'a1', content: 'Second root' }),
    ])

    // Focus inside b2
    const b1Size = editor.state.doc.child(0).nodeSize
    editor.commands.setTextSelection(b1Size + 2)
    expect(indentSelectedBlocks(editor)).toBe(true)

    const afterIndent = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(afterIndent.map((r) => ({ id: r.id, parentId: r.parentId }))).toEqual([
      { id: 'b1', parentId: 'doc1' },
      { id: 'b1a', parentId: 'b1' },
      { id: 'b2', parentId: 'b1' },
    ])

    // Now outdent b2 back to doc1
    expect(outdentSelectedBlocks(editor)).toBe(true)
    const afterOutdent = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(afterOutdent.map((r) => ({ id: r.id, parentId: r.parentId }))).toEqual([
      { id: 'b1', parentId: 'doc1' },
      { id: 'b1a', parentId: 'b1' },
      { id: 'b2', parentId: 'doc1' },
    ])

    editor.destroy()
  })

  it('indents multiple selected siblings together under a preceding parent', () => {
    const editor = createTestEditor([
      makeRem({ id: 'b1', orderKey: 'a0', content: 'Header' }),
      makeRem({ id: 'b2', orderKey: 'a1', content: 'Item 1' }),
      makeRem({ id: 'b3', orderKey: 'a2', content: 'Item 2' }),
    ])

    const b1Size = editor.state.doc.child(0).nodeSize
    const docSize = editor.state.doc.content.size
    editor.commands.setTextSelection({ from: b1Size + 2, to: docSize - 2 })
    expect(indentSelectedBlocks(editor)).toBe(true)

    const flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat.map((r) => ({ id: r.id, parentId: r.parentId }))).toEqual([
      { id: 'b1', parentId: 'doc1' },
      { id: 'b2', parentId: 'b1' },
      { id: 'b3', parentId: 'b1' },
    ])

    // Outdent both b2 and b3 back to doc1 immediately
    expect(outdentSelectedBlocks(editor)).toBe(true)
    const afterOutdent = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(afterOutdent.map((r) => ({ id: r.id, parentId: r.parentId }))).toEqual([
      { id: 'b1', parentId: 'doc1' },
      { id: 'b2', parentId: 'doc1' },
      { id: 'b3', parentId: 'doc1' },
    ])

    editor.destroy()
  })

  it('indents and outdents multiple siblings when one has nested children', () => {
    const editor = createTestEditor([
      makeRem({ id: 'b1', orderKey: 'a0', content: 'Header' }),
      makeRem({ id: 'b2', orderKey: 'a1', content: 'Parent Note' }),
      makeRem({ id: 'b2a', parentId: 'b2', orderKey: 'a0', content: 'Child Note' }),
      makeRem({ id: 'b3', orderKey: 'a2', content: 'Sibling Note' }),
    ])

    // Select from Parent Note (b2) to Sibling Note (b3)
    const b1Size = editor.state.doc.child(0).nodeSize
    const b2Size = editor.state.doc.child(1).nodeSize
    editor.commands.setTextSelection({
      from: b1Size + 2,
      to: b1Size + b2Size + 3,
    })

    expect(indentSelectedBlocks(editor)).toBe(true)
    let flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat.map((r) => ({ id: r.id, parentId: r.parentId }))).toEqual([
      { id: 'b1', parentId: 'doc1' },
      { id: 'b2', parentId: 'b1' },
      { id: 'b2a', parentId: 'b2' },
      { id: 'b3', parentId: 'b1' },
    ])

    expect(outdentSelectedBlocks(editor)).toBe(true)
    flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat.map((r) => ({ id: r.id, parentId: r.parentId }))).toEqual([
      { id: 'b1', parentId: 'doc1' },
      { id: 'b2', parentId: 'doc1' },
      { id: 'b2a', parentId: 'b2' },
      { id: 'b3', parentId: 'doc1' },
    ])

    editor.destroy()
  })

  it('rewrites card directions, swaps sides, applies block & inline highlights, and converts to heading 2', () => {
    const editor = createTestEditor([
      makeRem({ id: 'b1', orderKey: 'a0', content: 'Axon :: Impulse' }),
      makeRem({ id: 'b2', orderKey: 'a1', content: 'Biology Notes' }),
    ])

    rewriteRemBlocksCardDirection(editor, ['b1'], 'bidirectional')
    let flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat[0].content).toBe('Axon <> Impulse')

    swapRemBlocksCardSides(editor, ['b1'])
    flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat[0].content).toBe('Impulse <> Axon')

    setRemBlocksHighlightColor(editor, ['b1'], 'blue')
    flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat[0].highlightColor).toBe('blue')

    // Inline highlight on "Biology" inside b2
    const b1Size = editor.state.doc.child(0).nodeSize
    editor.commands.setTextSelection({ from: b1Size + 2, to: b1Size + 9 })
    editor.commands.setHighlight({ color: 'green' })
    flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat[1].content).toBe('==green:Biology== Notes')

    turnRemBlocksInto(editor, ['b2'], 'h2')
    flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat[1].content).toBe('## ==green:Biology== Notes')

    editor.destroy()
  })

  it('handles real DOM Enter & Tab keyboard events via TipTap keymap without creating wrapper blocks', () => {
    const editor = createTestEditor([
      makeRem({ id: 'b1', orderKey: 'a0', content: 'First line' }),
      makeRem({ id: 'b2', orderKey: 'a1', content: 'Mitochondria :: Powerhouse' }),
    ])

    // Place cursor at end of b2 ("Mitochondria :: Powerhouse")
    const b1Size = editor.state.doc.child(0).nodeSize
    const b2Body = editor.state.doc.child(1).firstChild!
    editor.commands.setTextSelection(b1Size + 1 + b2Body.nodeSize - 1)

    // Dispatch real Enter keydown through ProseMirror view
    const enterEvent = new window.KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    })
    editor.view.dom.dispatchEvent(enterEvent)

    let flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat).toHaveLength(3)
    expect(flat.every((r) => r.parentId === 'doc1')).toBe(true)

    // Dispatch real Tab keydown to indent the new 3rd block under b2
    const tabEvent = new window.KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    })
    editor.view.dom.dispatchEvent(tabEvent)

    flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat).toHaveLength(3)
    expect(flat[2].parentId).toBe('b2')

    editor.destroy()
  })

  it('checks what default splitBlock does vs splitRemBlockOnEnter', () => {
    const editor = createTestEditor([
      makeRem({ id: 'b1', orderKey: 'a0', content: 'Hello world' }),
    ])
    const b1Body = editor.state.doc.child(0).firstChild!
    editor.commands.setTextSelection(1 + b1Body.nodeSize - 1)
    editor.commands.splitBlock()
    expect(editor.state.doc.childCount).toBeGreaterThanOrEqual(1)
    editor.destroy()
  })

  it('pastes indented multi-line outlines cleanly into nested remBlocks', () => {
    const editor = createTestEditor([makeRem({ id: 'empty', orderKey: 'a0', content: '' })])
    editor.commands.setTextSelection(2)

    const parsed = parseOutlinePaste(
      '- Parent :: Definition\n  - Child 1\n  - Child 2\n- Sibling',
    )
    expect(insertOutlinePasteInEditor(editor, parsed)).toBe(true)

    const flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat).toHaveLength(4)
    expect(flat[0].parentId).toBe('doc1')
    expect(flat[0].content).toBe('Parent :: Definition')
    expect(flat[1].parentId).toBe(flat[0].id)
    expect(flat[1].content).toBe('Child 1')
    expect(flat[2].parentId).toBe(flat[0].id)
    expect(flat[2].content).toBe('Child 2')
    expect(flat[3].parentId).toBe('doc1')
    expect(flat[3].content).toBe('Sibling')

    // Pasting onto a non-empty block inserts below without replacing
    editor.commands.setTextSelection(2)
    expect(
      insertOutlinePasteInEditor(
        editor,
        parseOutlinePaste('Inserted A\n  Inserted B'),
      ),
    ).toBe(true)
    const afterSecond = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(afterSecond.some((r) => r.content === 'Parent :: Definition')).toBe(
      true,
    )
    expect(afterSecond.some((r) => r.content === 'Inserted A')).toBe(true)
    expect(afterSecond.some((r) => r.content === 'Inserted B')).toBe(true)

    editor.destroy()
  })

  it('moves blocks before, after, and inside other blocks with cycle guard', () => {
    const editor = createTestEditor([
      makeRem({ id: 'b1', orderKey: 'a0', content: 'First', collapsed: true }),
      makeRem({ id: 'b1a', parentId: 'b1', orderKey: 'a0', content: 'Only child' }),
      makeRem({ id: 'b2', orderKey: 'a1', content: 'Second' }),
      makeRem({ id: 'b3', orderKey: 'a2', content: 'Third', collapsed: true }),
    ])

    // Cycle guard: cannot drop parent inside its own descendant
    expect(moveRemBlockById(editor, 'b1', 'b1a', 'inside')).toBe(false)

    // Move sole child b1a after b2 -> old empty remGroup under b1 is removed cleanly
    expect(moveRemBlockById(editor, 'b1a', 'b2', 'after')).toBe(true)
    let flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat.map((r) => ({ id: r.id, parentId: r.parentId }))).toEqual([
      { id: 'b1', parentId: 'doc1' },
      { id: 'b2', parentId: 'doc1' },
      { id: 'b1a', parentId: 'doc1' },
      { id: 'b3', parentId: 'doc1' },
    ])

    // Move b1 inside collapsed b3 -> uncollapses b3 and nests b1 under b3
    expect(moveRemBlockById(editor, 'b1', 'b3', 'inside')).toBe(true)
    flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    const b3 = flat.find((r) => r.id === 'b3')
    const b1 = flat.find((r) => r.id === 'b1')
    expect(b3?.collapsed).toBe(false)
    expect(b1?.parentId).toBe('b3')

    // Move b2 before b3
    expect(moveRemBlockById(editor, 'b2', 'b3', 'before')).toBe(true)
    flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat.filter((r) => r.parentId === 'doc1').map((r) => r.id)).toEqual([
      'b1a',
      'b2',
      'b3',
    ])

    editor.destroy()
  })

  it('continues writing cleanly below a table via ensureEmptyBlockAfter, focusOrInsertBlockBelow, and focusOrAppendTrailingBlock', () => {
    const tableData = {
      title: '',
      rowHeaderLabel: '',
      rowHeaderWidth: 140,
      showHeaderRow: true,
      highlightRowHeaders: true,
      density: 'comfortable' as const,
      columns: [
        {
          id: 'c1',
          title: 'Col 1',
          type: 'text' as const,
          align: 'left' as const,
          width: 180,
          color: null,
          hidden: false,
          srEnabled: true,
          srDirection: 'forward' as const,
          srPattern: 'key_to_cell' as const,
        },
      ],
      rows: [
        {
          id: 'r1',
          label: 'Row 1',
          cells: { c1: { value: 'Val' } },
        },
      ],
    }

    const editor = createTestEditor([
      makeRem({ id: 'tbl1', orderKey: 'a0', table: tableData }),
    ])

    // 1. ensureEmptyBlockAfter appends an empty block once without duplicating on repeat calls
    ensureEmptyBlockAfter(editor, 'tbl1')
    ensureEmptyBlockAfter(editor, 'tbl1')
    let flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat).toHaveLength(2)
    expect(flat[1].content).toBe('')

    // 2. focusOrInsertBlockBelow moves selection into the existing block below tbl1
    const secondId = flat[1].id
    focusOrInsertBlockBelow(editor, 'tbl1')
    expect(editor.state.selection.$from.node(1).attrs.id).toBe(secondId)

    // 3. Typing inside that block then calling focusOrAppendTrailingBlock appends a new trailing block
    editor.commands.insertContent('Notes after table')
    focusOrAppendTrailingBlock(editor)
    flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat).toHaveLength(3)
    expect(flat[1].content).toBe('Notes after table')
    expect(editor.state.selection.$from.node(1).attrs.id).toBe(flat[2].id)

    // 4. Calling focusOrAppendTrailingBlock when the last block is already an empty paragraph reuses it
    focusOrAppendTrailingBlock(editor)
    flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat).toHaveLength(3)
    expect(editor.state.selection.$from.node(1).attrs.id).toBe(flat[2].id)

    editor.destroy()
  })

  it('always consumes Tab and Shift+Tab even when a block cannot indent or outdent further', () => {
    const editor = createTestEditor([
      makeRem({ id: 'b1', orderKey: 'a0', content: 'First bullet' }),
      makeRem({ id: 'b2', orderKey: 'a1', content: 'Second bullet' }),
    ])

    // Cursor inside first root bullet (cannot indent or outdent)
    editor.commands.setTextSelection(4)

    const tabOnFirst = new window.KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    })
    editor.view.dom.dispatchEvent(tabOnFirst)
    expect(tabOnFirst.defaultPrevented).toBe(true)

    const shiftTabOnRoot = new window.KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    })
    editor.view.dom.dispatchEvent(shiftTabOnRoot)
    expect(shiftTabOnRoot.defaultPrevented).toBe(true)

    // Structure and caret offset remained intact
    const flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat.map((r) => ({ id: r.id, parentId: r.parentId }))).toEqual([
      { id: 'b1', parentId: 'doc1' },
      { id: 'b2', parentId: 'doc1' },
    ])
    expect(editor.state.selection.from).toBe(4)

    editor.destroy()
  })

  it('indents and outdents headings, todos, blockquotes, empty bullets, and under collapsed parents while preserving caret/selection', () => {
    const editor = createTestEditor([
      makeRem({ id: 'b1', orderKey: 'a0', content: 'Parent', collapsed: true }),
      makeRem({ id: 'b1a', parentId: 'b1', orderKey: 'a0', content: 'Hidden child' }),
      makeRem({ id: 'b2', orderKey: 'a1', content: '## Heading Item' }),
      makeRem({ id: 'b3', orderKey: 'a2', content: '- [ ] Todo Item' }),
      makeRem({ id: 'b4', orderKey: 'a3', content: '> Quote Item' }),
      makeRem({ id: 'b5', orderKey: 'a4', content: '' }),
    ])

    const dispatchTab = (shiftKey = false) => {
      const ev = new window.KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey,
        bubbles: true,
        cancelable: true,
      })
      editor.view.dom.dispatchEvent(ev)
      expect(ev.defaultPrevented).toBe(true)
    }

    // 1. Indent heading b2 under collapsed b1 with a mid-word text selection ("ead")
    const b1Size = editor.state.doc.child(0).nodeSize
    // Inside b2 heading: remBlock(pos) -> heading(pos+1) -> text starts at pos+2
    const headingTextStart = b1Size + 2
    editor.commands.setTextSelection({
      from: headingTextStart + 1,
      to: headingTextStart + 4,
    })
    dispatchTab(false)

    let flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat.find((r) => r.id === 'b1')?.collapsed).toBe(false)
    expect(flat.find((r) => r.id === 'b2')?.parentId).toBe('b1')
    // Single-block text range "ead" is preserved after indent
    expect(
      editor.state.doc.textBetween(
        editor.state.selection.from,
        editor.state.selection.to,
      ),
    ).toBe('ead')

    // Outdent heading b2 back to doc1 and verify selection still covers "ead"
    dispatchTab(true)
    flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
    expect(flat.find((r) => r.id === 'b2')?.parentId).toBe('doc1')
    expect(
      editor.state.doc.textBetween(
        editor.state.selection.from,
        editor.state.selection.to,
      ),
    ).toBe('ead')

    // 2. Indent & outdent todo (b3), blockquote (b4), and empty bullet (b5)
    for (const [targetId, expectedParent] of [
      ['b3', 'b2'],
      ['b4', 'b3'],
      ['b5', 'b4'],
    ] as const) {
      const findPos = () => {
        let found = -1
        editor.state.doc.descendants((node, pos) => {
          if (node.type.name === 'remBlock' && node.attrs.id === targetId) {
            found = pos
            return false
          }
        })
        return found
      }

      const blockPos = findPos()
      expect(blockPos).toBeGreaterThanOrEqual(0)
      const body = editor.state.doc.nodeAt(blockPos)!.firstChild!
      const caretPos =
        body.type.name === 'blockquote' ? blockPos + 5 : blockPos + 2
      editor.commands.setTextSelection(caretPos)
      const offsetBefore = editor.state.selection.from - blockPos

      dispatchTab(false)
      flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
      expect(flat.find((r) => r.id === targetId)?.parentId).toBe(expectedParent)
      expect(editor.state.selection.from - findPos()).toBe(offsetBefore)

      dispatchTab(true)
      flat = flattenTipTapDocToRems(editor.getJSON(), 'doc1')
      expect(flat.find((r) => r.id === targetId)?.parentId).toBe('doc1')
      expect(editor.state.selection.from - findPos()).toBe(offsetBefore)
    }

    editor.destroy()
  })
})
