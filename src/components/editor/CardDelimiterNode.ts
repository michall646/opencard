import { InputRule, mergeAttributes, Node } from '@tiptap/core'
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

export const CardDelimiterNode = Node.create({
  name: 'cardDelimiter',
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

  addInputRules() {
    return [
      new InputRule({
        find: /\s?(:::|>>>|<<<|<>>|::\*|<<\*|<>\*|::1\.?|<<1\.?|<>1\.?|↓|↑|↕)$/,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from)
          if ($from.parent.type.name === 'codeBlock') return null
          if ($from.parentOffset === 0) return null
          if (parentHasDelimiter($from.parent)) return null

          const rawOp = match[1].replace(/1\.$/, '1')
          const op = rawOp as CardOperator
          state.tr.replaceWith(
            range.from,
            range.to,
            this.type.create({ operator: op }),
          )
        },
      }),
      new InputRule({
        find: /\s?(::|<>|<<|>>|→|←|↔|⇐|⇒|⇔)\s$/,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from)
          if ($from.parent.type.name === 'codeBlock') return null
          if ($from.parentOffset === 0) return null
          if (parentHasDelimiter($from.parent)) return null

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
        handler: ({ state, range }) => {
          const $from = state.doc.resolve(range.from)
          if ($from.parent.type.name === 'codeBlock') return null
          if ($from.parentOffset === 0) return null
          if (parentHasDelimiter($from.parent)) return null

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
