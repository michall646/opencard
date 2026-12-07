import { mergeAttributes, Node } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { PortalBlockView } from '@/components/editor/NodeViews'

export const PortalBlockNode = Node.create({
  name: 'portalBlock',
  group: 'blockContent',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      targetId: {
        default: '',
        parseHTML: (el) =>
          (el as HTMLElement).getAttribute('data-target-id') ?? '',
        renderHTML: (attrs) => ({
          'data-target-id': String(attrs.targetId ?? ''),
        }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-portal-block]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-portal-block': '' })]
  },

  addNodeView() {
    return ReactNodeViewRenderer(PortalBlockView)
  },
})
