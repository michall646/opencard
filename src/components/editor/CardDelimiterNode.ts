import { type Editor, InputRule, mergeAttributes, Node } from '@tiptap/core'
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { CardDelimiterView } from '@/components/editor/NodeViews'
import type { CardOperator } from '@/lib/cardParser'

function parentHasDelimiter(node: {
  descendants: (cb: (child: { type: { name: string } }) => boolean | void) => void
}): boolean {
  let found = false
  node.descendants((child) => {
    if (child.type.name === 'cardDelimiter') {
      found = true
      return false
    }
  })
  return found
}

function countUnescapedChar(text: string, ch: string): number {
  let count = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') {
      i += 1
      continue
    }
    if (text[i] === ch) count += 1
  }
  return count
}

function isInsideProtectedSpan(textBefore: string): boolean {
  const lastClozeOpen = textBefore.lastIndexOf('{{')
  if (lastClozeOpen !== -1 && textBefore.lastIndexOf('}}') < lastClozeOpen) {
    return true
  }
  const lastWikiOpen = textBefore.lastIndexOf('[[')
  if (lastWikiOpen !== -1 && textBefore.lastIndexOf(']]') < lastWikiOpen) {
    return true
  }
  if (countUnescapedChar(textBefore, '`') % 2 === 1) {
    return true
  }
  if (countUnescapedChar(textBefore, '$') % 2 === 1) {
    return true
  }
  return false
}

function deleteCardDelimiter(
  editor: Editor,
  direction: 'backward' | 'forward',
): boolean {
  const { state, view } = editor
  const { selection } = state

  let delFrom = -1
  let delTo = -1

  if (
    selection instanceof NodeSelection &&
    selection.node.type.name === 'cardDelimiter'
  ) {
    delFrom = selection.from
    delTo = selection.to
  } else if (selection.empty) {
    const { $from } = selection
    if (direction === 'backward' && $from.nodeBefore?.type.name === 'cardDelimiter') {
      delFrom = $from.pos - $from.nodeBefore.nodeSize
      delTo = $from.pos
    } else if (
      direction === 'forward' &&
      $from.nodeAfter?.type.name === 'cardDelimiter'
    ) {
      delFrom = $from.pos
      delTo = $from.pos + $from.nodeAfter.nodeSize
    }
  }

  if (delFrom === -1 || delTo === -1) return false

  const $delFrom = state.doc.resolve(delFrom)
  const textStart = $delFrom.start()
  const textEnd = $delFrom.end()
  const charBefore =
    delFrom > textStart ? state.doc.textBetween(delFrom - 1, delFrom) : ''
  const charAfter =
    delTo < textEnd ? state.doc.textBetween(delTo, delTo + 1) : ''

  const tr = state.tr
  if (
    charBefore &&
    charAfter &&
    !/\s/.test(charBefore) &&
    !/\s/.test(charAfter)
  ) {
    tr.insertText(' ', delFrom, delTo)
    tr.setSelection(TextSelection.create(tr.doc, delFrom + 1))
  } else {
    tr.delete(delFrom, delTo)
    tr.setSelection(TextSelection.create(tr.doc, delFrom))
  }

  view.dispatch(tr.scrollIntoView())
  return true
}

const ORDERED_DOT_ABSORB_OPS = new Set(['::1', '<<1', '<>1'])

export const CardDelimiterNode = Node.create({
  name: 'cardDelimiter',
  priority: 1100,
  inline: true,
  group: 'inline',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      operator: {
        default: '::',
        parseHTML: (el) =>
          (el as HTMLElement).getAttribute('data-operator') ?? '::',
        renderHTML: (attrs) => ({
          'data-operator': String(attrs.operator ?? '::'),
        }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-card-delimiter]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-card-delimiter': '' }),
    ]
  },

  addNodeView() {
    return ReactNodeViewRenderer(CardDelimiterView, {
      as: 'span',
      className: 'inline',
    })
  },

  addKeyboardShortcuts() {
    return {
      Backspace: () => deleteCardDelimiter(this.editor, 'backward'),
      Delete: () => deleteCardDelimiter(this.editor, 'forward'),
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('cardDelimiterOrderedDotAbsorb'),
        props: {
          handleTextInput: (view, from, to, text) => {
            if (from !== to || text !== '.') return false
            const $from = view.state.doc.resolve(from)
            const before = $from.nodeBefore
            if (
              before?.type.name === 'cardDelimiter' &&
              ORDERED_DOT_ABSORB_OPS.has(String(before.attrs.operator ?? '')) &&
              $from.nodeAfter === null
            ) {
              return true
            }
            return false
          },
        },
      }),
    ]
  },

  addInputRules() {
    return [
      new InputRule({
        find: /\s?(:::|>>>|<<<|<>>|::\*|<<\*|<>\*|::1|<<1|<>1|↓|↑|↕)$/,
        undoable: false,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from)
          if ($from.parent.type.name === 'codeBlock') return null
          if ($from.parentOffset === 0) return null
          if (parentHasDelimiter($from.parent)) return null
          const prefix = $from.parent.textBetween(0, $from.parentOffset)
          if (isInsideProtectedSpan(prefix)) return null

          const op = match[1] as CardOperator
          state.tr.replaceWith(
            range.from,
            range.to,
            this.type.create({ operator: op }),
          )
        },
      }),
      new InputRule({
        find: /\s?(::|<>|<<|>>|→|←|↔|⇐|⇒|⇔)\s$/,
        undoable: false,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from)
          if ($from.parent.type.name === 'codeBlock') return null
          if ($from.parentOffset === 0) return null
          if (parentHasDelimiter($from.parent)) return null
          const prefix = $from.parent.textBetween(0, $from.parentOffset)
          if (isInsideProtectedSpan(prefix)) return null

          const op = match[1] as CardOperator
          state.tr.replaceWith(
            range.from,
            range.to,
            this.type.create({ operator: op }),
          )
        },
      }),
      new InputRule({
        find: /\s(==)\s$/,
        undoable: false,
        handler: ({ state, range }) => {
          const $from = state.doc.resolve(range.from)
          if ($from.parent.type.name === 'codeBlock') return null
          if ($from.parentOffset === 0) return null
          if (parentHasDelimiter($from.parent)) return null
          const prefix = $from.parent.textBetween(0, $from.parentOffset)
          if (isInsideProtectedSpan(prefix)) return null

          state.tr.replaceWith(
            range.from,
            range.to,
            this.type.create({ operator: '==' }),
          )
        },
      }),
    ]
  },
})
