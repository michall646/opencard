import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

const HASHTAG_PLUGIN_KEY = new PluginKey('hashTagDecoration')
const TAG_REGEX = /(^|\s)(#[a-zA-Z0-9_-]+)/g

export const HashTagPlugin = Extension.create({
  name: 'hashTagDecoration',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: HASHTAG_PLUGIN_KEY,
        props: {
          decorations(state) {
            const decorations: Decoration[] = []

            state.doc.descendants((node, pos) => {
              if (node.type.name === 'codeBlock') return false
              if (!node.isText || !node.text) return
              if (node.marks.some((m) => m.type.name === 'code')) return

              TAG_REGEX.lastIndex = 0
              let match: RegExpExecArray | null
              while ((match = TAG_REGEX.exec(node.text)) !== null) {
                const start = pos + match.index + match[1].length
                const end = start + match[2].length
                decorations.push(
                  Decoration.inline(start, end, {
                    'data-tag': match[2].slice(1).toLowerCase(),
                    title: `Filter by ${match[2]}`,
                    class:
                      'inline rounded px-1.5 py-0.5 bg-muted text-muted-foreground text-xs font-medium cursor-pointer hover:bg-primary/15 hover:text-foreground transition-colors',
                  }),
                )
              }
            })

            return DecorationSet.create(state.doc, decorations)
          },
        },
      }),
    ]
  },
})
