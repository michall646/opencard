import { InputRule, mergeAttributes, Node } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { MathBlockView, MathInlineView } from '@/components/editor/MathNodeViews'

function shouldStopMathEvent({ event }: { event: Event }): boolean {
  const target = event.target as HTMLElement | null
  if (!target) return false
  return Boolean(
    target.closest('input, textarea, button, [data-math-editor]'),
  )
}

export const MathInlineNode = Node.create({
  name: 'mathInline',
  inline: true,
  group: 'inline',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: (el) => (el as HTMLElement).getAttribute('data-latex') ?? '',
        renderHTML: (attrs) => ({
          'data-latex': String(attrs.latex ?? ''),
        }),
      },
      display: {
        default: false,
        parseHTML: (el) =>
          (el as HTMLElement).getAttribute('data-display') === 'true',
        renderHTML: (attrs) => ({
          'data-display': String(Boolean(attrs.display)),
        }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-math-inline]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-math-inline': '' }),
    ]
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathInlineView, {
      as: 'span',
      className: 'inline',
      stopEvent: shouldStopMathEvent,
      ignoreMutation: () => true,
    })
  },

  addInputRules() {
    return [
      new InputRule({
        find: /(?<!\\)\$\$([^\n$](?:[^$\n]*?[^\n$])?)\$\$$/,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from)
          if ($from.parent.type.name === 'codeBlock') return null
          const latex = match[1].trim()
          if (!latex) return null
          state.tr.replaceWith(
            range.from,
            range.to,
            this.type.create({ latex, display: true }),
          )
        },
      }),
      new InputRule({
        find: /(?<!\\)(?<!\$)\$([^\s$](?:[^$\n]*?[^\s$])?)\$$/,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from)
          if ($from.parent.type.name === 'codeBlock') return null
          const latex = match[1]
          if (!latex.trim()) return null
          state.tr.replaceWith(
            range.from,
            range.to,
            this.type.create({ latex, display: false }),
          )
        },
      }),
    ]
  },
})

export const MathBlockNode = Node.create({
  name: 'mathBlock',
  group: 'blockContent',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: (el) => (el as HTMLElement).getAttribute('data-latex') ?? '',
        renderHTML: (attrs) => ({
          'data-latex': String(attrs.latex ?? ''),
        }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-math-block]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-math-block': '' })]
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathBlockView, {
      stopEvent: shouldStopMathEvent,
      ignoreMutation: () => true,
    })
  },

  addInputRules() {
    return [
      new InputRule({
        find: /^\$\$\s$/,
        handler: ({ state, range }) => {
          const $from = state.doc.resolve(range.from)
          if ($from.parent.type.name !== 'paragraph') return null
          if (range.from !== $from.start() || range.to !== $from.end()) {
            return null
          }
          const paraPos = $from.before()
          const paraEnd = $from.after()
          state.tr.replaceWith(
            paraPos,
            paraEnd,
            this.type.create({ latex: '' }),
          )
        },
      }),
    ]
  },
})
