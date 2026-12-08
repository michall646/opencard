import type { Editor, JSONContent } from '@tiptap/core'
import { Fragment, Node as PMNode, type Schema } from '@tiptap/pm/model'
import { Selection, TextSelection, type Transaction } from '@tiptap/pm/state'
import {
  extractCardDelimiter,
  isChildCardOperator,
  swapCardSides,
  type CardOperator,
} from '@/lib/cardParser'
import type { ParsedOutlineLine } from '@/lib/pasteParser'
import { remContentToBlockNode, serializeBlockNode } from '@/lib/tiptapCodec'
import { newId } from '@/lib/tree'
import type { CardDirection, HighlightColor } from '@/types/domain'

export interface RemBlockMatch {
  id: string
  pos: number
  node: PMNode
  depth: number
  parentPos: number
}

export function findRemBlockById(
  doc: PMNode,
  targetId: string,
): { pos: number; node: PMNode; depth: number } | null {
  let found: { pos: number; node: PMNode; depth: number } | null = null
  function walk(parent: PMNode, parentPos: number, depth: number) {
    let offset = parentPos === -1 ? 0 : parentPos + 1
    for (let i = 0; i < parent.childCount; i++) {
      const child = parent.child(i)
      if (child.type.name === 'remBlock') {
        if (child.attrs.id === targetId) {
          found = { pos: offset, node: child, depth }
          return
        }
        const group = child.lastChild
        if (group && group.type.name === 'remGroup') {
          const groupPos = offset + 1 + child.firstChild!.nodeSize
          walk(group, groupPos, depth + 1)
          if (found) return
        }
      }
      offset += child.nodeSize
    }
  }
  walk(doc, -1, 1)
  return found
}

export function getTopLevelSelectedRemBlocks(
  doc: PMNode,
  from: number,
  to: number,
): RemBlockMatch[] {
  const results: RemBlockMatch[] = []
  const selectedAncestors = new Set<number>()

  function walk(parent: PMNode, parentPos: number, depth: number) {
    let offset = parentPos === -1 ? 0 : parentPos + 1
    for (let i = 0; i < parent.childCount; i++) {
      const child = parent.child(i)
      if (child.type.name === 'remBlock') {
        const body = child.firstChild!
        const bodyStart = offset + 1
        const bodyEnd = bodyStart + body.nodeSize

        const overlaps =
          from === to
            ? from >= offset && from <= bodyEnd
            : from < bodyEnd && to > offset

        const hasSelectedParent = selectedAncestors.has(parentPos)

        if (overlaps && !hasSelectedParent && typeof child.attrs.id === 'string') {
          results.push({
            id: child.attrs.id,
            pos: offset,
            node: child,
            depth,
            parentPos,
          })
          selectedAncestors.add(offset)
        } else if (hasSelectedParent) {
          selectedAncestors.add(offset)
        }

        const group = child.lastChild
        if (group && group.type.name === 'remGroup' && !child.attrs.collapsed) {
          const groupPos = offset + 1 + body.nodeSize
          if (selectedAncestors.has(offset)) {
            selectedAncestors.add(groupPos)
          }
          walk(group, groupPos, depth + 1)
        }
      }
      offset += child.nodeSize
    }
  }

  walk(doc, -1, 1)
  return results
}

export function getAllTouchedRemBlocks(
  doc: PMNode,
  from: number,
  to: number,
): RemBlockMatch[] {
  const results: RemBlockMatch[] = []

  function walk(parent: PMNode, parentPos: number, depth: number) {
    let offset = parentPos === -1 ? 0 : parentPos + 1
    for (let i = 0; i < parent.childCount; i++) {
      const child = parent.child(i)
      if (child.type.name === 'remBlock') {
        const body = child.firstChild!
        const bodyEnd = offset + 1 + body.nodeSize
        const overlaps =
          from === to
            ? from >= offset && from <= bodyEnd
            : from < bodyEnd && to > offset

        if (overlaps && typeof child.attrs.id === 'string') {
          results.push({
            id: child.attrs.id,
            pos: offset,
            node: child,
            depth,
            parentPos,
          })
        }

        const group = child.lastChild
        if (group && group.type.name === 'remGroup' && !child.attrs.collapsed) {
          const groupPos = offset + 1 + body.nodeSize
          walk(group, groupPos, depth + 1)
        }
      }
      offset += child.nodeSize
    }
  }

  walk(doc, -1, 1)
  return results
}

function getVisibleRemBlocksOrder(doc: PMNode): RemBlockMatch[] {
  const list: RemBlockMatch[] = []
  function walk(parent: PMNode, parentPos: number, depth: number) {
    let offset = parentPos === -1 ? 0 : parentPos + 1
    for (let i = 0; i < parent.childCount; i++) {
      const child = parent.child(i)
      if (child.type.name === 'remBlock') {
        if (typeof child.attrs.id === 'string') {
          list.push({
            id: child.attrs.id,
            pos: offset,
            node: child,
            depth,
            parentPos,
          })
        }
        const group = child.lastChild
        if (group && group.type.name === 'remGroup' && !child.attrs.collapsed) {
          const groupPos = offset + 1 + child.firstChild!.nodeSize
          walk(group, groupPos, depth + 1)
        }
      }
      offset += child.nodeSize
    }
  }
  walk(doc, -1, 1)
  return list
}

export function findDeepestRemBlockAtPos(
  doc: PMNode,
  pos: number,
): { remDepth: number; remPos: number; remNode: PMNode } | null {
  const $pos = doc.resolve(pos)
  for (let d = $pos.depth; d >= 1; d--) {
    const node = $pos.node(d)
    if (node.type.name === 'remBlock') {
      return { remDepth: d, remPos: $pos.before(d), remNode: node }
    }
  }
  return null
}

function findEditableTextPosInsideBody(
  bodyNode: PMNode,
  bodyPos: number,
  atEnd: boolean,
): number {
  if (bodyNode.type.name === 'blockquote') {
    const inner = bodyNode.firstChild
    if (!inner) return bodyPos + 1
    return atEnd ? bodyPos + 2 + inner.content.size : bodyPos + 2
  }
  if (bodyNode.isTextblock) {
    return atEnd ? bodyPos + 1 + bodyNode.content.size : bodyPos + 1
  }
  return bodyPos
}

function restoreSelectionAfterMove(
  tr: Editor['state']['tr'],
  wasRange: boolean,
  topBlocks: RemBlockMatch[],
  anchorOffsetInBlock: number,
  headOffsetInBlock: number,
): { startPos: number; endPos: number } | null {
  const firstAfter = findRemBlockById(tr.doc, topBlocks[0].id)
  if (!firstAfter) return null

  if (wasRange && topBlocks.length > 1) {
    const lastAfter = findRemBlockById(
      tr.doc,
      topBlocks[topBlocks.length - 1].id,
    )
    if (lastAfter) {
      const rawStart = findEditableTextPosInsideBody(
        firstAfter.node.firstChild!,
        firstAfter.pos + 1,
        false,
      )
      const rawEnd = findEditableTextPosInsideBody(
        lastAfter.node.firstChild!,
        lastAfter.pos + 1,
        true,
      )
      const startPos = Math.min(rawStart, rawEnd)
      const endPos = Math.max(rawStart, rawEnd)
      tr.setSelection(
        TextSelection.between(
          tr.doc.resolve(startPos),
          tr.doc.resolve(endPos),
        ),
      )
      return { startPos, endPos }
    }
  }

  const body = firstAfter.node.firstChild!
  const maxBodyPos = firstAfter.pos + body.nodeSize

  if (
    wasRange &&
    topBlocks.length === 1 &&
    !body.isAtom &&
    headOffsetInBlock > anchorOffsetInBlock
  ) {
    const startPos = Math.max(
      firstAfter.pos + 1,
      Math.min(firstAfter.pos + anchorOffsetInBlock, maxBodyPos),
    )
    const endPos = Math.max(
      startPos,
      Math.min(firstAfter.pos + headOffsetInBlock, maxBodyPos),
    )
    if (startPos < endPos) {
      tr.setSelection(
        TextSelection.between(
          tr.doc.resolve(startPos),
          tr.doc.resolve(endPos),
        ),
      )
      return { startPos, endPos }
    }
  }

  const targetPos = Math.min(firstAfter.pos + anchorOffsetInBlock, maxBodyPos)
  const resolved = tr.doc.resolve(Math.max(firstAfter.pos + 1, targetPos))
  const nextSel = Selection.near(resolved)
  tr.setSelection(nextSel)
  return { startPos: nextSel.from, endPos: nextSel.to }
}

function dispatchMoveWithSelectionSync(
  editor: Editor,
  tr: Editor['state']['tr'],
  selectionBounds: { startPos: number; endPos: number } | null,
) {
  const hadFocus = editor.view.hasFocus()
  editor.view.dispatch(tr.scrollIntoView())
  if (hadFocus && !editor.view.hasFocus()) {
    editor.view.focus()
  }
  if (!selectionBounds) return

  const dispatchedDoc = editor.state.doc
  let cancelled = false
  const dom = editor.view.dom
  const cancel = () => {
    cancelled = true
  }
  dom.addEventListener('pointerdown', cancel, { once: true, capture: true })
  dom.addEventListener('keydown', cancel, { once: true, capture: true })

  const tryRestore = () => {
    if (cancelled || editor.isDestroyed) return
    const curState = editor.state
    if (curState.doc !== dispatchedDoc) return
    const { from: curFrom, to: curTo } = curState.selection
    if (
      curFrom !== selectionBounds.startPos ||
      curTo !== selectionBounds.endPos
    ) {
      const maxSize = curState.doc.content.size
      const s = Math.min(selectionBounds.startPos, maxSize)
      const e = Math.min(selectionBounds.endPos, maxSize)
      if (s < e) {
        editor.view.dispatch(
          curState.tr.setSelection(
            TextSelection.between(
              curState.doc.resolve(s),
              curState.doc.resolve(e),
            ),
          ),
        )
      } else {
        editor.view.dispatch(
          curState.tr.setSelection(Selection.near(curState.doc.resolve(s))),
        )
      }
    }
    if (hadFocus && !editor.view.hasFocus()) {
      editor.view.focus()
    }
  }

  window.setTimeout(tryRestore, 0)
  window.requestAnimationFrame(() => {
    tryRestore()
    dom.removeEventListener('pointerdown', cancel, { capture: true })
    dom.removeEventListener('keydown', cancel, { capture: true })
  })
}

export function indentSelectedBlocks(editor: Editor): boolean {
  const { state } = editor
  const { from, to } = state.selection
  const topBlocks = getTopLevelSelectedRemBlocks(state.doc, from, to)
  if (topBlocks.length === 0) return false

  const selectedIds = new Set(topBlocks.map((b) => b.id))
  const anchorOffsetInBlock = Math.max(0, from - topBlocks[0].pos)
  const headOffsetInBlock = Math.max(0, to - topBlocks[0].pos)
  const wasRange = from !== to
  let tr = state.tr
  let movedAny = false

  for (const block of topBlocks) {
    const cur = findRemBlockById(tr.doc, block.id)
    if (!cur) continue

    const $cur = tr.doc.resolve(cur.pos)
    const parentDepth = $cur.depth
    const parent = $cur.node(parentDepth)
    const indexInParent = $cur.index(parentDepth)
    if (indexInParent <= 0) continue

    const prevSibling = parent.child(indexInParent - 1)
    if (prevSibling.type.name !== 'remBlock') continue
    if (selectedIds.has(String(prevSibling.attrs.id ?? ''))) continue

    const prevSiblingPos = cur.pos - prevSibling.nodeSize
    const remNodeToMove = cur.node

    // Delete from current spot first (cur.pos > prevSiblingPos, so prevSiblingPos stays valid!)
    tr.delete(cur.pos, cur.pos + remNodeToMove.nodeSize)

    const updatedPrev = tr.doc.nodeAt(prevSiblingPos)
    if (!updatedPrev) continue

    if (updatedPrev.attrs.collapsed) {
      tr.setNodeMarkup(prevSiblingPos, undefined, {
        ...updatedPrev.attrs,
        collapsed: false,
      })
    }

    const lastChild = updatedPrev.lastChild
    if (lastChild && lastChild.type.name === 'remGroup') {
      // Inside existing remGroup: end of remGroup is nodeSize - 2 (before </remGroup></remBlock>)
      const insertPos = prevSiblingPos + updatedPrev.nodeSize - 2
      tr.insert(insertPos, remNodeToMove)
    } else {
      const remGroupType = state.schema.nodes.remGroup
      const newGroup = remGroupType.create(null, [remNodeToMove])
      const insertPos = prevSiblingPos + updatedPrev.nodeSize - 1
      tr.insert(insertPos, newGroup)
    }
    movedAny = true
  }

  if (!movedAny) return false

  const selectionBounds = restoreSelectionAfterMove(
    tr,
    wasRange,
    topBlocks,
    anchorOffsetInBlock,
    headOffsetInBlock,
  )
  dispatchMoveWithSelectionSync(editor, tr, selectionBounds)
  return true
}

export function outdentSelectedBlocks(editor: Editor): boolean {
  const { state } = editor
  const { from, to } = state.selection
  const topBlocks = getTopLevelSelectedRemBlocks(state.doc, from, to)
  if (topBlocks.length === 0) return false

  const anchorOffsetInBlock = Math.max(0, from - topBlocks[0].pos)
  const headOffsetInBlock = Math.max(0, to - topBlocks[0].pos)
  const wasRange = from !== to
  let tr = state.tr
  let movedAny = false

  for (let i = topBlocks.length - 1; i >= 0; i--) {
    const block = topBlocks[i]
    const cur = findRemBlockById(tr.doc, block.id)
    if (!cur || cur.depth <= 1) continue

    const $cur = tr.doc.resolve(cur.pos)
    // parent at depth-1 is remGroup, parent at depth-2 is parent remBlock
    const groupDepth = $cur.depth
    if ($cur.node(groupDepth).type.name !== 'remGroup') continue
    const groupNode = $cur.node(groupDepth)
    const groupPos = $cur.before(groupDepth)
    const parentRemDepth = groupDepth - 1
    if ($cur.node(parentRemDepth).type.name !== 'remBlock') continue
    const parentRemPos = $cur.before(parentRemDepth)
    const parentRemNode = $cur.node(parentRemDepth)

    const remNodeToMove = cur.node
    const insertAfterParentPos = parentRemPos + parentRemNode.nodeSize

    // Insert after parentRem first (insertAfterParentPos > cur.pos so cur.pos stays valid!)
    tr.insert(insertAfterParentPos, remNodeToMove)

    if (groupNode.childCount === 1) {
      // Removing the only child removes the entire remGroup
      tr.delete(groupPos, groupPos + groupNode.nodeSize)
    } else {
      tr.delete(cur.pos, cur.pos + remNodeToMove.nodeSize)
    }
    movedAny = true
  }

  if (!movedAny) return false

  const selectionBounds = restoreSelectionAfterMove(
    tr,
    wasRange,
    topBlocks,
    anchorOffsetInBlock,
    headOffsetInBlock,
  )
  dispatchMoveWithSelectionSync(editor, tr, selectionBounds)
  return true
}

export function moveSelectedBlocks(
  editor: Editor,
  direction: -1 | 1,
): boolean {
  const { state } = editor
  const { from, to } = state.selection
  const topBlocks = getTopLevelSelectedRemBlocks(state.doc, from, to)
  if (topBlocks.length === 0) return false

  const selectedIds = new Set(topBlocks.map((b) => b.id))
  const anchorOffsetInBlock = Math.max(0, from - topBlocks[0].pos)
  const headOffsetInBlock = Math.max(0, to - topBlocks[0].pos)
  const wasRange = from !== to
  const ordered = direction === -1 ? topBlocks : [...topBlocks].reverse()
  let tr = state.tr
  let movedAny = false

  for (const block of ordered) {
    const cur = findRemBlockById(tr.doc, block.id)
    if (!cur) continue

    const $cur = tr.doc.resolve(cur.pos)
    const parent = $cur.node($cur.depth)
    const idx = $cur.index($cur.depth)
    const targetIdx = idx + direction
    if (targetIdx < 0 || targetIdx >= parent.childCount) continue

    const neighbor = parent.child(targetIdx)
    if (neighbor.type.name !== 'remBlock') continue
    if (selectedIds.has(String(neighbor.attrs.id ?? ''))) continue

    const nodeToMove = cur.node
    if (direction === -1) {
      const neighborPos = cur.pos - neighbor.nodeSize
      tr.delete(cur.pos, cur.pos + nodeToMove.nodeSize)
      tr.insert(neighborPos, nodeToMove)
    } else {
      const insertPos = cur.pos + nodeToMove.nodeSize + neighbor.nodeSize
      tr.insert(insertPos, nodeToMove)
      tr.delete(cur.pos, cur.pos + nodeToMove.nodeSize)
    }
    movedAny = true
  }

  if (!movedAny) return false

  const selectionBounds = restoreSelectionAfterMove(
    tr,
    wasRange,
    topBlocks,
    anchorOffsetInBlock,
    headOffsetInBlock,
  )
  dispatchMoveWithSelectionSync(editor, tr, selectionBounds)
  return true
}

export function splitRemBlockOnEnter(editor: Editor): boolean {
  const { state, view } = editor
  const { $from, $to, from, to } = state.selection
  const info = findDeepestRemBlockAtPos(state.doc, from)
  if (!info) return false

  const { remDepth, remPos, remNode } = info
  const bodyNode = remNode.firstChild
  if (!bodyNode) return false
  const bodyPos = remPos + 1

  // Inside codeBlock, keep normal newline Enter
  if (bodyNode.type.name === 'codeBlock') {
    return false
  }

  const { remBlock, paragraph, bulletTodo } = state.schema.nodes

  if (
    bodyNode.type.name === 'portalBlock' ||
    bodyNode.type.name === 'horizontalRule' ||
    bodyNode.type.name === 'mathBlock' ||
    bodyNode.type.name === 'imageBlock' ||
    bodyNode.type.name === 'tableBlock'
  ) {
    const newRem = remBlock.create(
      { id: newId(), collapsed: false, highlightColor: null },
      [paragraph.create()],
    )
    const insertPos = remPos + remNode.nodeSize
    const tr = state.tr.insert(insertPos, newRem)
    tr.setSelection(TextSelection.create(tr.doc, insertPos + 2))
    view.dispatch(tr.scrollIntoView())
    return true
  }

  const isTextEmpty = bodyNode.textContent.length === 0 && !hasInlineAtoms(bodyNode)

  // Empty heading, blockquote, or todo converts to paragraph first (Notion behavior)
  if (
    isTextEmpty &&
    (bodyNode.type.name === 'heading' ||
      bodyNode.type.name === 'blockquote' ||
      bodyNode.type.name === 'bulletTodo')
  ) {
    const tr = state.tr.replaceWith(
      bodyPos,
      bodyPos + bodyNode.nodeSize,
      paragraph.create(),
    )
    tr.setSelection(TextSelection.create(tr.doc, bodyPos + 1))
    view.dispatch(tr.scrollIntoView())
    return true
  }

  // Empty nested paragraph outdents on Enter
  if (isTextEmpty && bodyNode.type.name === 'paragraph' && remDepth > 1) {
    return outdentSelectedBlocks(editor)
  }

  // Split inline content cleanly around [from, to]
  const textblockDepth =
    bodyNode.type.name === 'blockquote' ? remDepth + 2 : remDepth + 1
  if ($from.depth < textblockDepth) return false

  const tbEnd = $to.end(textblockDepth)
  const afterStart = Math.min(to, tbEnd)
  const afterContent = state.doc.slice(afterStart, tbEnd).content

  const nextBodyType =
    bodyNode.type.name === 'bulletTodo' ? bulletTodo : paragraph
  const nextBodyAttrs =
    bodyNode.type.name === 'bulletTodo' ? { checked: false } : undefined
  const nextBody = nextBodyType.create(nextBodyAttrs, afterContent)
  const newRem = remBlock.create(
    { id: newId(), collapsed: false, highlightColor: null },
    [nextBody],
  )

  let tr = state.tr
  // Remove selected range + trailing content from current textblock
  if (from < tbEnd) {
    tr.delete(from, tbEnd)
  }

  const updatedRem = tr.doc.nodeAt(remPos)
  if (!updatedRem) return false

  const hasGroup =
    updatedRem.childCount > 1 &&
    updatedRem.lastChild?.type.name === 'remGroup'
  const hasExpandedChildren = hasGroup && !updatedRem.attrs.collapsed
  const hasChildCardDelim = blockHasChildCardDelimiter(updatedRem.firstChild)

  let insertedPos: number
  if ((hasExpandedChildren || hasChildCardDelim) && afterContent.size === 0) {
    if (hasGroup) {
      if (updatedRem.attrs.collapsed) {
        tr.setNodeMarkup(remPos, undefined, {
          ...updatedRem.attrs,
          collapsed: false,
        })
      }
      const latestRem = tr.doc.nodeAt(remPos)!
      insertedPos = remPos + 1 + latestRem.firstChild!.nodeSize + 1
      tr.insert(insertedPos, newRem)
      tr.setSelection(TextSelection.create(tr.doc, insertedPos + 2))
    } else {
      const remGroup = state.schema.nodes.remGroup
      const newGroup = remGroup.create(null, [newRem])
      insertedPos = remPos + 1 + updatedRem.firstChild!.nodeSize
      tr.insert(insertedPos, newGroup)
      tr.setSelection(TextSelection.create(tr.doc, insertedPos + 3))
    }
    view.dispatch(tr.scrollIntoView())
    return true
  }

  // Insert as next sibling immediately after current remBlock
  insertedPos = remPos + updatedRem.nodeSize
  tr.insert(insertedPos, newRem)
  tr.setSelection(TextSelection.create(tr.doc, insertedPos + 2))
  view.dispatch(tr.scrollIntoView())
  return true
}

export function blockHasChildCardDelimiter(
  bodyNode: PMNode | null | undefined,
): boolean {
  if (!bodyNode) return false
  let found = false
  bodyNode.descendants((child) => {
    if (child.type.name === 'cardDelimiter') {
      const op = child.attrs.operator as CardOperator | undefined
      if (op && isChildCardOperator(op)) {
        found = true
      }
      return false
    }
  })
  return found
}

export function ensureChildBulletInTransaction(
  tr: Transaction,
  remPos: number,
  schema: Schema,
): number | null {
  const remNode = tr.doc.nodeAt(remPos)
  if (!remNode || remNode.type.name !== 'remBlock') return null

  if (remNode.attrs.collapsed) {
    tr.setNodeMarkup(remPos, undefined, {
      ...remNode.attrs,
      collapsed: false,
    })
  }

  const latestRem = tr.doc.nodeAt(remPos)
  if (!latestRem || !latestRem.firstChild) return null
  const body = latestRem.firstChild
  const newChild = schema.nodes.remBlock.create(
    { id: newId(), collapsed: false, highlightColor: null },
    [schema.nodes.paragraph.create()],
  )

  let childCursorPos: number
  if (
    latestRem.childCount > 1 &&
    latestRem.lastChild?.type.name === 'remGroup'
  ) {
    const insertPos = remPos + 1 + body.nodeSize + 1
    tr.insert(insertPos, newChild)
    childCursorPos = insertPos + 2
  } else {
    const newGroup = schema.nodes.remGroup.create(null, [newChild])
    const insertPos = remPos + 1 + body.nodeSize
    tr.insert(insertPos, newGroup)
    childCursorPos = insertPos + 3
  }

  tr.setSelection(TextSelection.create(tr.doc, childCursorPos))
  return childCursorPos
}

export function insertChildBulletForRem(editor: Editor, remId: string): boolean {
  const { state, view } = editor
  const found = findRemBlockById(state.doc, remId)
  if (!found) return false

  const tr = state.tr
  const cursorPos = ensureChildBulletInTransaction(tr, found.pos, state.schema)
  if (cursorPos === null) return false

  view.dispatch(tr.scrollIntoView())
  return true
}

function hasInlineAtoms(node: PMNode): boolean {
  let found = false
  node.descendants((child) => {
    if (child.isAtom && !child.isText) {
      found = true
      return false
    }
  })
  return found
}

export function backspaceInRemBlock(editor: Editor): boolean {
  const { state, view } = editor
  const { selection } = state
  if (!selection.empty) return false

  const { $from } = selection
  const info = findDeepestRemBlockAtPos(state.doc, $from.pos)
  if (!info) return false

  const { remDepth, remPos, remNode } = info
  const bodyNode = remNode.firstChild
  if (!bodyNode) return false
  const bodyPos = remPos + 1

  if (bodyNode.type.name === 'portalBlock') {
    return false
  }

  if (
    bodyNode.type.name === 'horizontalRule' ||
    bodyNode.type.name === 'mathBlock' ||
    bodyNode.type.name === 'imageBlock' ||
    bodyNode.type.name === 'tableBlock'
  ) {
    const tr = state.tr.replaceWith(
      bodyPos,
      bodyPos + bodyNode.nodeSize,
      state.schema.nodes.paragraph.create(),
    )
    tr.setSelection(TextSelection.create(tr.doc, bodyPos + 1))
    view.dispatch(tr.scrollIntoView())
    return true
  }

  // Only intercept at offset 0 of the textblock
  if ($from.parentOffset !== 0) return false

  const { paragraph } = state.schema.nodes

  // Convert non-paragraph block back to paragraph on Backspace at start
  if (bodyNode.type.name !== 'paragraph') {
    const inlineContent =
      bodyNode.type.name === 'blockquote'
        ? bodyNode.firstChild?.content ?? Fragment.empty
        : bodyNode.content
    const tr = state.tr.replaceWith(
      bodyPos,
      bodyPos + bodyNode.nodeSize,
      paragraph.create(null, inlineContent),
    )
    tr.setSelection(TextSelection.create(tr.doc, bodyPos + 1))
    view.dispatch(tr.scrollIntoView())
    return true
  }

  // Empty nested paragraph: collapse empty child back to child-card parent if sole child, else outdent
  const isEmpty = bodyNode.content.size === 0
  const hasChildren =
    remNode.childCount > 1 && remNode.lastChild?.type.name === 'remGroup'
  if (isEmpty && remDepth > 1) {
    const $rem = state.doc.resolve(remPos)
    if (
      $rem.depth >= 2 &&
      $rem.parent.type.name === 'remGroup' &&
      $rem.parent.childCount === 1 &&
      $rem.node($rem.depth - 1).type.name === 'remBlock' &&
      !hasChildren
    ) {
      const parentRemNode = $rem.node($rem.depth - 1)
      const parentRemPos = $rem.before($rem.depth - 1)
      const parentBody = parentRemNode.firstChild
      if (blockHasChildCardDelimiter(parentBody)) {
        const groupPos = $rem.before($rem.depth)
        const tr = state.tr.delete(groupPos, groupPos + $rem.parent.nodeSize)
        const endPos = parentBody
          ? findEditableTextPosInsideBody(parentBody, parentRemPos + 1, true)
          : parentRemPos + 2
        tr.setSelection(TextSelection.create(tr.doc, endPos))
        view.dispatch(tr.scrollIntoView())
        return true
      }
    }
    return outdentSelectedBlocks(editor)
  }

  const visibleOrder = getVisibleRemBlocksOrder(state.doc)
  const curIdx = visibleOrder.findIndex((b) => b.id === remNode.attrs.id)
  if (curIdx <= 0) {
    // Never delete the very first block when at offset 0
    return true
  }

  const prevBlock = visibleOrder[curIdx - 1]
  const prevBody = prevBlock.node.firstChild
  if (!prevBody) return true

  // Empty leaf block: remove and focus end of previous block
  if (isEmpty && !hasChildren) {
    let tr = state.tr.delete(remPos, remPos + remNode.nodeSize)
    const updatedPrev = findRemBlockById(tr.doc, prevBlock.id)
    if (updatedPrev) {
      const pBody = updatedPrev.node.firstChild!
      const endPos = findEditableTextPosInsideBody(
        pBody,
        updatedPrev.pos + 1,
        true,
      )
      tr.setSelection(Selection.near(tr.doc.resolve(endPos), -1))
    }
    view.dispatch(tr.scrollIntoView())
    return true
  }

  // Non-empty leaf paragraph: merge inline content onto previous text block
  if (
    !hasChildren &&
    (prevBody.type.name === 'paragraph' ||
      prevBody.type.name === 'heading' ||
      prevBody.type.name === 'bulletTodo' ||
      prevBody.type.name === 'blockquote')
  ) {
    const curInline = bodyNode.content
    const joinInsertPos = findEditableTextPosInsideBody(
      prevBody,
      prevBlock.pos + 1,
      true,
    )
    let tr = state.tr.delete(remPos, remPos + remNode.nodeSize)
    if (curInline.size > 0) {
      tr.insert(joinInsertPos, curInline)
    }
    tr.setSelection(TextSelection.create(tr.doc, joinInsertPos))
    view.dispatch(tr.scrollIntoView())
    return true
  }

  return true
}

export function navigateAcrossBlocks(
  editor: Editor,
  direction: 'up' | 'down',
): boolean {
  const { state, view } = editor
  if (!state.selection.empty) return false
  if (!view.endOfTextblock(direction)) return false

  const info = findDeepestRemBlockAtPos(state.doc, state.selection.from)
  if (!info) return false

  const visibleOrder = getVisibleRemBlocksOrder(state.doc)
  const curIdx = visibleOrder.findIndex((b) => b.id === info.remNode.attrs.id)
  if (curIdx === -1) return false

  const targetIdx = direction === 'up' ? curIdx - 1 : curIdx + 1
  if (targetIdx < 0 || targetIdx >= visibleOrder.length) return false

  const target = visibleOrder[targetIdx]
  const targetBody = target.node.firstChild
  if (!targetBody) return false

  const pos = findEditableTextPosInsideBody(
    targetBody,
    target.pos + 1,
    direction === 'up',
  )
  const tr = state.tr.setSelection(
    Selection.near(state.doc.resolve(pos), direction === 'up' ? -1 : 1),
  )
  view.dispatch(tr.scrollIntoView())
  return true
}

export type BlockTurnIntoType =
  | 'paragraph'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'todo'
  | 'toggle_done'
  | 'quote'
  | 'code'
  | 'math'
  | 'divider'

export function turnRemBlocksInto(
  editor: Editor,
  blockIds: string[],
  targetType: BlockTurnIntoType,
): void {
  if (blockIds.length === 0) return
  const { state, view } = editor
  const {
    paragraph,
    heading,
    bulletTodo,
    blockquote,
    codeBlock,
    mathBlock,
    horizontalRule,
  } = state.schema.nodes
  let tr = state.tr

  for (const id of blockIds) {
    const found = findRemBlockById(tr.doc, id)
    if (!found) continue
    const body = found.node.firstChild
    if (!body || body.type.name === 'portalBlock') continue
    const bodyPos = found.pos + 1
    const bodyEnd = bodyPos + body.nodeSize

    const inlineContent =
      body.type.name === 'blockquote'
        ? body.firstChild?.content ?? Fragment.empty
        : body.type.name === 'horizontalRule' ||
            body.type.name === 'mathBlock' ||
            body.type.name === 'imageBlock'
          ? Fragment.empty
          : body.content

    if (targetType === 'divider') {
      tr.replaceWith(bodyPos, bodyEnd, horizontalRule.create())
      continue
    }
    if (targetType === 'math') {
      const latex =
        body.type.name === 'mathBlock'
          ? String(body.attrs.latex ?? '').trim()
          : body.textContent.trim()
      tr.replaceWith(bodyPos, bodyEnd, mathBlock.create({ latex }))
      continue
    }
    if (targetType === 'code') {
      const text =
        body.type.name === 'mathBlock'
          ? String(body.attrs.latex ?? '')
          : body.textContent
      tr.replaceWith(
        bodyPos,
        bodyEnd,
        codeBlock.create(null, text ? state.schema.text(text) : undefined),
      )
      continue
    }

    // If coming from codeBlock or mathBlock, convert plain text into inline paragraph text
    const safeInline =
      body.type.name === 'codeBlock'
        ? body.textContent
          ? Fragment.from(state.schema.text(body.textContent))
          : Fragment.empty
        : body.type.name === 'mathBlock'
          ? String(body.attrs.latex ?? '').trim()
            ? Fragment.from(
                state.schema.text(String(body.attrs.latex ?? '').trim()),
              )
            : Fragment.empty
          : inlineContent

    if (targetType === 'paragraph') {
      if (body.isTextblock && body.type.name !== 'codeBlock') {
        tr.setNodeMarkup(bodyPos, paragraph)
      } else {
        tr.replaceWith(bodyPos, bodyEnd, paragraph.create(null, safeInline))
      }
      if (blockIds.length === 1) {
        const updated = tr.doc.nodeAt(bodyPos)
        const endPos = bodyPos + 1 + (updated?.content.size ?? 0)
        tr.setSelection(TextSelection.create(tr.doc, endPos))
      }
    } else if (targetType === 'h1' || targetType === 'h2' || targetType === 'h3') {
      const level = targetType === 'h1' ? 1 : targetType === 'h2' ? 2 : 3
      if (body.isTextblock && body.type.name !== 'codeBlock') {
        tr.setNodeMarkup(bodyPos, heading, { level })
      } else {
        tr.replaceWith(bodyPos, bodyEnd, heading.create({ level }, safeInline))
      }
      if (blockIds.length === 1) {
        const updated = tr.doc.nodeAt(bodyPos)
        const endPos = bodyPos + 1 + (updated?.content.size ?? 0)
        tr.setSelection(TextSelection.create(tr.doc, endPos))
      }
    } else if (targetType === 'todo') {
      const checked =
        body.type.name === 'bulletTodo' ? Boolean(body.attrs.checked) : false
      if (body.isTextblock && body.type.name !== 'codeBlock') {
        tr.setNodeMarkup(bodyPos, bulletTodo, { checked })
      } else {
        tr.replaceWith(
          bodyPos,
          bodyEnd,
          bulletTodo.create({ checked }, safeInline),
        )
      }
      if (blockIds.length === 1) {
        const updated = tr.doc.nodeAt(bodyPos)
        const endPos = bodyPos + 1 + (updated?.content.size ?? 0)
        tr.setSelection(TextSelection.create(tr.doc, endPos))
      }
    } else if (targetType === 'toggle_done') {
      if (body.type.name === 'bulletTodo') {
        tr.setNodeMarkup(bodyPos, undefined, {
          ...body.attrs,
          checked: !body.attrs.checked,
        })
      } else {
        tr.replaceWith(
          bodyPos,
          bodyEnd,
          bulletTodo.create({ checked: false }, safeInline),
        )
      }
    } else if (targetType === 'quote') {
      tr.replaceWith(
        bodyPos,
        bodyEnd,
        blockquote.create(null, paragraph.create(null, safeInline)),
      )
      if (blockIds.length === 1) {
        const updated = tr.doc.nodeAt(bodyPos)
        const endPos = bodyPos + 2 + (updated?.firstChild?.content.size ?? 0)
        tr.setSelection(TextSelection.create(tr.doc, endPos))
      }
    }
  }

  view.dispatch(tr.scrollIntoView())
}

export function setRemBlocksHighlightColor(
  editor: Editor,
  blockIds: string[],
  color: HighlightColor | null,
): void {
  if (blockIds.length === 0) return
  let tr = editor.state.tr
  for (const id of blockIds) {
    const found = findRemBlockById(tr.doc, id)
    if (!found) continue
    tr.setNodeMarkup(found.pos, undefined, {
      ...found.node.attrs,
      highlightColor: color,
    })
  }
  editor.view.dispatch(tr)
}

export function rewriteRemBlocksCardDirection(
  editor: Editor,
  blockIds: string[],
  direction: CardDirection,
): void {
  if (blockIds.length === 0) return
  let tr = editor.state.tr
  const nextOp =
    direction === 'reverse'
      ? '<<'
      : direction === 'bidirectional'
        ? '<>'
        : '::'

  for (const id of blockIds) {
    const found = findRemBlockById(tr.doc, id)
    if (!found) continue
    const body = found.node.firstChild
    if (!body) continue
    body.descendants((child, relPos) => {
      if (child.type.name === 'cardDelimiter') {
        const op = String(child.attrs.operator ?? '::')
        if (op !== ':::' && op !== '↓') {
          const absPos = found.pos + 2 + relPos
          if (tr.doc.nodeAt(absPos)?.type.name === 'cardDelimiter') {
            tr.setNodeMarkup(absPos, undefined, {
              operator: nextOp,
            })
          }
        }
        return false
      }
    })
  }
  editor.view.dispatch(tr)
}

export function swapRemBlocksCardSides(
  editor: Editor,
  blockIds: string[],
): void {
  if (blockIds.length === 0) return
  let tr = editor.state.tr

  for (const id of blockIds) {
    const found = findRemBlockById(tr.doc, id)
    if (!found) continue
    const body = found.node.firstChild
    if (!body || body.type.name === 'portalBlock' || body.type.name === 'codeBlock') {
      continue
    }
    const serialized = serializeBlockNode(body.toJSON())
    const delim = extractCardDelimiter(serialized)
    if (!delim || delim.isMultiline) continue
    const swapped = swapCardSides(serialized)
    if (swapped === serialized) continue

    const nextBodyJson = remContentToBlockNode(swapped)
    const nextBodyNode = editor.schema.nodeFromJSON(nextBodyJson)
    tr.replaceWith(found.pos + 1, found.pos + 1 + body.nodeSize, nextBodyNode)
  }

  editor.view.dispatch(tr)
}

export function rewriteOrInsertCardDirection(
  editor: Editor,
  remId: string,
  direction: CardDirection,
): void {
  const found = findRemBlockById(editor.state.doc, remId)
  if (!found) return
  let hasDelim = false
  found.node.firstChild?.descendants((child) => {
    if (child.type.name === 'cardDelimiter') {
      hasDelim = true
      return false
    }
  })

  if (hasDelim) {
    rewriteRemBlocksCardDirection(editor, [remId], direction)
    return
  }

  // Insert delimiter at end of textblock if not already a card
  const body = found.node.firstChild
  if (!body) return
  const op =
    direction === 'reverse'
      ? '<<'
      : direction === 'bidirectional'
        ? '<>'
        : '::'
  const insertPos = findEditableTextPosInsideBody(body, found.pos + 1, true)
  const delimNode = editor.schema.nodes.cardDelimiter.create({ operator: op })
  const tr = editor.state.tr.insert(insertPos, delimNode)
  tr.setSelection(TextSelection.create(tr.doc, insertPos + delimNode.nodeSize))
  editor.view.dispatch(tr.scrollIntoView())
}

export function duplicateRemBlockById(editor: Editor, remId: string): void {
  const found = findRemBlockById(editor.state.doc, remId)
  if (!found) return

  function cloneWithNewIds(node: PMNode): PMNode {
    if (node.type.name === 'remBlock') {
      const clonedChildren: PMNode[] = []
      node.forEach((child) => clonedChildren.push(cloneWithNewIds(child)))
      return node.type.create(
        { ...node.attrs, id: newId() },
        Fragment.from(clonedChildren),
      )
    }
    if (node.type.name === 'remGroup') {
      const clonedChildren: PMNode[] = []
      node.forEach((child) => clonedChildren.push(cloneWithNewIds(child)))
      return node.type.create(node.attrs, Fragment.from(clonedChildren))
    }
    return node
  }

  const clone = cloneWithNewIds(found.node)
  const insertPos = found.pos + found.node.nodeSize
  const tr = editor.state.tr.insert(insertPos, clone)
  const body = clone.firstChild
  if (body) {
    const focusPos = findEditableTextPosInsideBody(body, insertPos + 1, true)
    tr.setSelection(Selection.near(tr.doc.resolve(focusPos), -1))
  }
  editor.view.dispatch(tr.scrollIntoView())
}

export function deleteRemBlocksByIds(
  editor: Editor,
  blockIds: string[],
): void {
  if (blockIds.length === 0) return
  let tr = editor.state.tr

  for (const id of blockIds) {
    const found = findRemBlockById(tr.doc, id)
    if (!found) continue
    if (tr.doc.childCount === 1 && found.depth === 1) {
      // Last root block: clear its body instead of leaving empty doc
      const bodyPos = found.pos + 1
      const body = found.node.firstChild
      if (body) {
        tr.replaceWith(
          bodyPos,
          found.pos + found.node.nodeSize,
          editor.schema.nodes.paragraph.create(),
        )
        tr.setSelection(TextSelection.create(tr.doc, bodyPos + 1))
      }
    } else {
      tr.delete(found.pos, found.pos + found.node.nodeSize)
    }
  }

  editor.view.dispatch(tr.scrollIntoView())
}

export function insertNewBlockBelow(
  editor: Editor,
  remId: string,
  initialText = '',
): string | null {
  const found = findRemBlockById(editor.state.doc, remId)
  if (!found) return null
  const freshId = newId()
  const { remBlock, paragraph } = editor.schema.nodes
  const newPara = paragraph.create(
    null,
    initialText ? editor.schema.text(initialText) : undefined,
  )
  const newRem = remBlock.create(
    { id: freshId, collapsed: false, highlightColor: null },
    [newPara],
  )
  const insertPos = found.pos + found.node.nodeSize
  const tr = editor.state.tr.insert(insertPos, newRem)
  const caretPos = insertPos + 2 + initialText.length
  tr.setSelection(TextSelection.create(tr.doc, caretPos))
  editor.view.dispatch(tr.scrollIntoView())
  editor.commands.focus()
  return freshId
}

export function ensureEmptyBlockAfter(editor: Editor, remId: string): void {
  const found = findRemBlockById(editor.state.doc, remId)
  if (!found) return
  const $pos = editor.state.doc.resolve(found.pos)
  const afterPos = found.pos + found.node.nodeSize
  if (afterPos < $pos.end()) return

  const { remBlock, paragraph } = editor.schema.nodes
  const newRem = remBlock.create(
    { id: newId(), collapsed: false, highlightColor: null },
    [paragraph.create()],
  )
  editor.view.dispatch(editor.state.tr.insert(afterPos, newRem))
}

export function focusOrInsertBlockBelow(editor: Editor, remId: string): void {
  const found = findRemBlockById(editor.state.doc, remId)
  if (!found) return
  const $pos = editor.state.doc.resolve(found.pos)
  const afterPos = found.pos + found.node.nodeSize
  if (afterPos < $pos.end()) {
    const nextNode = editor.state.doc.nodeAt(afterPos)
    const nextBody = nextNode?.firstChild
    if (nextNode?.type.name === 'remBlock' && nextBody?.isTextblock) {
      const tr = editor.state.tr.setSelection(
        TextSelection.near(editor.state.doc.resolve(afterPos + 2), 1),
      )
      editor.view.dispatch(tr.scrollIntoView())
      editor.commands.focus()
      return
    }
  }
  insertNewBlockBelow(editor, remId)
}

export function focusOrAppendTrailingBlock(editor: Editor): void {
  const { doc, schema } = editor.state
  const lastChild = doc.lastChild
  if (
    lastChild &&
    lastChild.type.name === 'remBlock' &&
    lastChild.childCount === 1 &&
    lastChild.firstChild?.type.name === 'paragraph' &&
    lastChild.firstChild.content.size === 0
  ) {
    const caretPos = doc.content.size - lastChild.nodeSize + 2
    const tr = editor.state.tr.setSelection(TextSelection.create(doc, caretPos))
    editor.view.dispatch(tr.scrollIntoView())
    editor.commands.focus()
    return
  }

  const newRem = schema.nodes.remBlock.create(
    { id: newId(), collapsed: false, highlightColor: null },
    [schema.nodes.paragraph.create()],
  )
  const insertPos = doc.content.size
  const tr = editor.state.tr.insert(insertPos, newRem)
  tr.setSelection(TextSelection.create(tr.doc, insertPos + 2))
  editor.view.dispatch(tr.scrollIntoView())
  editor.commands.focus()
}

export function clearBlocksFormatting(
  editor: Editor,
  blockIds: string[],
): void {
  if (blockIds.length === 0) return
  let tr = editor.state.tr
  for (const id of blockIds) {
    const found = findRemBlockById(tr.doc, id)
    if (!found) continue
    const body = found.node.firstChild
    if (!body || body.type.name === 'portalBlock' || body.type.name === 'codeBlock') {
      continue
    }
    const text = body.textContent
    tr.replaceWith(
      found.pos + 1,
      found.pos + 1 + body.nodeSize,
      editor.schema.nodes.paragraph.create(
        null,
        text ? editor.schema.text(text) : undefined,
      ),
    )
  }
  editor.view.dispatch(tr)
}

export function serializeBlocksToMarkdown(
  editor: Editor,
  blockIds: string[],
): string {
  const idSet = new Set(blockIds)
  const lines: string[] = []

  function walk(parent: PMNode, depth: number) {
    parent.forEach((child) => {
      if (child.type.name !== 'remBlock') return
      const id = String(child.attrs.id ?? '')
      const body = child.firstChild
      const group = child.lastChild?.type.name === 'remGroup' ? child.lastChild : null

      if (idSet.has(id) && body) {
        const indent = '  '.repeat(depth)
        lines.push(`${indent}- ${serializeBlockNode(body.toJSON())}`)
        if (group) {
          group.forEach((gChild) => {
            if (gChild.type.name === 'remBlock') {
              walkSubtree(gChild, depth + 1)
            }
          })
        }
      } else if (group) {
        walk(group, depth)
      }
    })
  }

  function walkSubtree(node: PMNode, depth: number) {
    const body = node.firstChild
    if (body) {
      lines.push(`${'  '.repeat(depth)}- ${serializeBlockNode(body.toJSON())}`)
    }
    const group = node.lastChild?.type.name === 'remGroup' ? node.lastChild : null
    if (group) {
      group.forEach((c) => {
        if (c.type.name === 'remBlock') walkSubtree(c, depth + 1)
      })
    }
  }

  walk(editor.state.doc, 0)
  return lines.join('\n')
}

export type BlockDropPlacement = 'before' | 'after' | 'inside'

interface PasteOutlineTreeNode {
  id: string
  content: string
  children: PasteOutlineTreeNode[]
}

function getLastDeepestOutlineId(nodes: PasteOutlineTreeNode[]): string | null {
  if (nodes.length === 0) return null
  let cur = nodes[nodes.length - 1]
  while (cur.children.length > 0) {
    cur = cur.children[cur.children.length - 1]
  }
  return cur.id
}

export function insertOutlinePasteInEditor(
  editor: Editor,
  lines: ParsedOutlineLine[],
): boolean {
  if (lines.length === 0) return false

  const roots: PasteOutlineTreeNode[] = []
  const stack: Array<{ depth: number; node: PasteOutlineTreeNode }> = []

  for (const line of lines) {
    while (stack.length > 0 && stack[stack.length - 1].depth >= line.depth) {
      stack.pop()
    }
    const treeNode: PasteOutlineTreeNode = {
      id: newId(),
      content: line.content,
      children: [],
    }
    if (stack.length === 0) {
      roots.push(treeNode)
    } else {
      stack[stack.length - 1].node.children.push(treeNode)
    }
    stack.push({ depth: line.depth, node: treeNode })
  }

  function toJson(node: PasteOutlineTreeNode): JSONContent {
    const content: JSONContent[] = [remContentToBlockNode(node.content)]
    if (node.children.length > 0) {
      content.push({
        type: 'remGroup',
        content: node.children.map(toJson),
      })
    }
    return {
      type: 'remBlock',
      attrs: { id: node.id, collapsed: false, highlightColor: null },
      content,
    }
  }

  const rootNodes = roots.map((r) => editor.schema.nodeFromJSON(toJson(r)))
  const info = findDeepestRemBlockAtPos(
    editor.state.doc,
    editor.state.selection.from,
  )
  if (!info) return false

  const bodyNode = info.remNode.firstChild
  const isEmptyLeafParagraph =
    info.remNode.childCount === 1 &&
    bodyNode?.type.name === 'paragraph' &&
    bodyNode.textContent.length === 0 &&
    !hasInlineAtoms(bodyNode)

  const tr = editor.state.tr
  const fragment = Fragment.from(rootNodes)
  if (isEmptyLeafParagraph) {
    tr.replaceWith(info.remPos, info.remPos + info.remNode.nodeSize, fragment)
  } else {
    tr.insert(info.remPos + info.remNode.nodeSize, fragment)
  }

  const lastId = getLastDeepestOutlineId(roots)
  if (lastId) {
    const lastFound = findRemBlockById(tr.doc, lastId)
    if (lastFound?.node.firstChild) {
      const endPos = findEditableTextPosInsideBody(
        lastFound.node.firstChild,
        lastFound.pos + 1,
        true,
      )
      tr.setSelection(Selection.near(tr.doc.resolve(endPos), -1))
    }
  }

  editor.view.dispatch(tr.scrollIntoView())
  return true
}

export function moveRemBlockById(
  editor: Editor,
  sourceId: string,
  targetId: string,
  placement: BlockDropPlacement,
): boolean {
  if (!sourceId || !targetId || sourceId === targetId) return false

  const source = findRemBlockById(editor.state.doc, sourceId)
  const target = findRemBlockById(editor.state.doc, targetId)
  if (!source || !target) return false

  // Cycle guard: disallow dropping a block inside its own subtree
  if (
    target.pos >= source.pos &&
    target.pos < source.pos + source.node.nodeSize
  ) {
    return false
  }

  const tr = editor.state.tr
  const $source = editor.state.doc.resolve(source.pos)
  if (
    $source.depth >= 1 &&
    $source.node($source.depth).type.name === 'remGroup' &&
    $source.node($source.depth).childCount === 1
  ) {
    const groupPos = $source.before($source.depth)
    const groupNode = $source.node($source.depth)
    tr.delete(groupPos, groupPos + groupNode.nodeSize)
  } else {
    tr.delete(source.pos, source.pos + source.node.nodeSize)
  }

  const updatedTarget = findRemBlockById(tr.doc, targetId)
  if (!updatedTarget) return false

  if (placement === 'before') {
    tr.insert(updatedTarget.pos, source.node)
  } else if (placement === 'after') {
    tr.insert(updatedTarget.pos + updatedTarget.node.nodeSize, source.node)
  } else {
    if (updatedTarget.node.attrs.collapsed) {
      tr.setNodeMarkup(updatedTarget.pos, undefined, {
        ...updatedTarget.node.attrs,
        collapsed: false,
      })
    }
    const tNode = tr.doc.nodeAt(updatedTarget.pos)
    if (!tNode) return false
    if (tNode.lastChild?.type.name === 'remGroup') {
      tr.insert(updatedTarget.pos + tNode.nodeSize - 2, source.node)
    } else {
      const remGroupType = editor.state.schema.nodes.remGroup
      const newGroup = remGroupType.create(null, [source.node])
      tr.insert(updatedTarget.pos + tNode.nodeSize - 1, newGroup)
    }
  }

  const moved = findRemBlockById(tr.doc, sourceId)
  if (moved?.node.firstChild) {
    const focusPos = findEditableTextPosInsideBody(
      moved.node.firstChild,
      moved.pos + 1,
      false,
    )
    tr.setSelection(Selection.near(tr.doc.resolve(focusPos), 1))
  }

  editor.view.dispatch(tr.scrollIntoView())
  return true
}
