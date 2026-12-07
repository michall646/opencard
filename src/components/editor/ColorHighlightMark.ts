import { InputRule } from '@tiptap/core'
import Highlight from '@tiptap/extension-highlight'
import { getHighlightConfig, isHighlightColor } from '@/lib/highlights'
import type { HighlightColor } from '@/types/domain'

export const ColorHighlightMark = Highlight.extend({
  inclusive: false,

  addAttributes() {
    return {
      color: {
        default: 'yellow',
        parseHTML: (el) => {
          const raw = (el as HTMLElement).getAttribute('data-color') ?? 'yellow'
          return isHighlightColor(raw) ? raw : 'yellow'
        },
        renderHTML: (attrs) => {
          const raw = String(attrs.color ?? 'yellow')
          const color: HighlightColor = isHighlightColor(raw) ? raw : 'yellow'
          const cfg = getHighlightConfig(color)
          return {
            'data-color': color,
            class: cfg?.inlineClass ?? '',
          }
        },
      },
    }
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Shift-h': () =>
        this.editor.commands.toggleHighlight({ color: 'yellow' }),
    }
  },

  addInputRules() {
    return [
      new InputRule({
        find: /==(?:(yellow|red|green|blue|purple|orange):)?(\S|\S[^=\n]*?\S)==$/,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from)
          if ($from.parent.type.name === 'codeBlock') return null
          const rawColor = match[1] ?? 'yellow'
          const color: HighlightColor = isHighlightColor(rawColor)
            ? rawColor
            : 'yellow'
          const inner = match[2]
          if (!inner) return null
          const mark = this.type.create({ color })
          state.tr.replaceWith(
            range.from,
            range.to,
            state.schema.text(inner, [mark]),
          )
          state.tr.removeStoredMark(this.type)
        },
      }),
    ]
  },
})
