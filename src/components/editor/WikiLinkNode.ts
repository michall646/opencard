import { InputRule, mergeAttributes, Node } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { WikiLinkView } from '@/components/editor/NodeViews'

export const WikiLinkNode = Node.create({
  name: 'wikiLink',
  inline: true,
  group: 'inline',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      title: {
        default: '',
        parseHTML: (el) => (el as HTMLElement).getAttribute('data-title') ?? '',
        renderHTML: (attrs) => ({
          'data-title': String(attrs.title ?? ''),
        }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-wiki-link]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-wiki-link': '' })]
  },

  addNodeView() {
    return ReactNodeViewRenderer(WikiLinkView, {
      as: 'span',
      className: 'inline',
    })
  },

  addInputRules() {
    return [
      new InputRule({
        find: /\[\[([^\]]+)\]\]$/,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from)
          if ($from.parent.type.name === 'codeBlock') return null
          const title = match[1].trim()
          if (!title) return null
          state.tr.replaceWith(
            range.from,
            range.to,
            this.type.create({ title }),
          )
        },
      }),
    ]
  },
})
