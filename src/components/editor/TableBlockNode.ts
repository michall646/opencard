import { mergeAttributes, Node } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { TableBlockView } from '@/components/editor/TableBlockView'

function shouldStopTableEvent({ event }: { event: Event }): boolean {
  const target = event.target as HTMLElement | null
  if (!target) return false
  return Boolean(
    target.closest(
      '[data-table-interactive], input, select, textarea, button',
    ),
  )
}

export const TableBlockNode = Node.create({
  name: 'tableBlock',
  group: 'blockContent',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      tableData: {
        default: null,
        parseHTML: (el) => {
          const raw = (el as HTMLElement).getAttribute('data-table-json')
          if (!raw) return null
          try {
            return JSON.parse(raw)
          } catch {
            return null
          }
        },
        renderHTML: (attrs) =>
          attrs.tableData
            ? { 'data-table-json': JSON.stringify(attrs.tableData) }
            : {},
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-table-block]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-table-block': '' })]
  },

  addNodeView() {
    return ReactNodeViewRenderer(TableBlockView, {
      stopEvent: shouldStopTableEvent,
      ignoreMutation: () => true,
    })
  },
})
