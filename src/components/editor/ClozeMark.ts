import { InputRule, Mark, mergeAttributes } from '@tiptap/core'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    cloze: {
      toggleCloze: (clozeIndex?: number) => ReturnType
    }
  }
}

export const ClozeMark = Mark.create({
  name: 'cloze',
  inclusive: false,
  excludes: '',

  addAttributes() {
    return {
      clozeIndex: {
        default: 1,
        parseHTML: (el) => {
          const raw = (el as HTMLElement).getAttribute('data-cloze-index')
          const parsed = raw ? Number.parseInt(raw, 10) : 1
          return Number.isFinite(parsed) && parsed > 0 ? parsed : 1
        },
        renderHTML: (attrs) => ({
          'data-cloze-index': String(attrs.clozeIndex ?? 1),
        }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-cloze-index]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        class:
          'inline rounded px-1 py-0.5 mx-0.5 bg-primary/15 text-foreground border border-primary/30 font-medium',
      }),
      0,
    ]
  },

  addCommands() {
    return {
      toggleCloze:
        (clozeIndex = 1) =>
        ({ commands }) => {
          return commands.toggleMark(this.name, { clozeIndex })
        },
    }
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Shift-c': () => this.editor.commands.toggleCloze(1),
    }
  },

  addInputRules() {
    return [
      new InputRule({
        find: /\{\{(?:c(\d+)::)?([^}\n]+)\}\}$/,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from)
          if ($from.parent.type.name === 'codeBlock') return null
          const idx = match[1] ? Number.parseInt(match[1], 10) : 1
          const text = match[2]
          if (!text.trim()) return null

          const mark = this.type.create({
            clozeIndex: Number.isFinite(idx) && idx > 0 ? idx : 1,
          })
          const tr = state.tr
          tr.replaceWith(range.from, range.to, state.schema.text(text, [mark]))
        },
      }),
    ]
  },
})
