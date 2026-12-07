import { InputRule, mergeAttributes, Node } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { BulletTodoView } from '@/components/editor/NodeViews'

export const BulletTodoNode = Node.create({
  name: 'bulletTodo',
  group: 'blockContent',
  content: 'inline*',
  defining: true,

  addAttributes() {
    return {
      checked: {
        default: false,
        parseHTML: (el) =>
          (el as HTMLElement).getAttribute('data-checked') === 'true',
        renderHTML: (attrs) => ({
          'data-checked': String(Boolean(attrs.checked)),
        }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-bullet-todo]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, { 'data-bullet-todo': '' }),
      0,
    ]
  },

  addNodeView() {
    return ReactNodeViewRenderer(BulletTodoView)
  },

  addInputRules() {
    return [
      new InputRule({
        find: /^-\s*\[([ xX]?)\]\s$/,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from)
          if ($from.parent.type.name !== 'paragraph') return null
          const checked = match[1]?.toLowerCase() === 'x'
          const blockPos = $from.before($from.depth)
          const tr = state.tr
          tr.setNodeMarkup(blockPos, this.type, { checked })
          tr.delete(range.from, range.to)
        },
      }),
    ]
  },
})
