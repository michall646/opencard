import { Extension, mergeAttributes, Node } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { RemBlockView } from '@/components/editor/NodeViews'
import {
  backspaceInRemBlock,
  indentSelectedBlocks,
  moveSelectedBlocks,
  navigateAcrossBlocks,
  outdentSelectedBlocks,
  splitRemBlockOnEnter,
} from '@/components/editor/outlinerCommands'
import { newId } from '@/lib/tree'

export const NotionDoc = Node.create({
  name: 'doc',
  topNode: true,
  content: 'remBlock+',
})

const REM_GROUP_CLASS =
  'border-l border-border/50 hover:border-primary/40 transition-colors'

export const RemGroupNode = Node.create({
  name: 'remGroup',
  content: 'remBlock+',
  defining: true,

  parseHTML() {
    return [{ tag: 'div[data-rem-group]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-rem-group': '',
        class: REM_GROUP_CLASS,
      }),
      0,
    ]
  },

  addNodeView() {
    return ({ HTMLAttributes }) => {
      const dom = document.createElement('div')
      const attrs = mergeAttributes(HTMLAttributes, {
        'data-rem-group': '',
        class: REM_GROUP_CLASS,
      })
      for (const [key, value] of Object.entries(attrs)) {
        if (value != null) {
          dom.setAttribute(key, String(value))
        }
      }

      return {
        dom,
        contentDOM: dom,
        ignoreMutation(mutation) {
          // Ignore external attribute mutations on the wrapper div itself
          // (e.g., browser extensions injecting `bis_skin_checked="1"`), which
          // otherwise mark the remGroup structurally damaged and make
          // ProseMirror tear down and recreate the entire indented subtree.
          return mutation.type === 'attributes' && mutation.target === dom
        },
      }
    }
  },
})

export const RemBlockNode = Node.create({
  name: 'remBlock',
  group: 'remBlock',
  content: 'blockContent remGroup?',
  defining: true,
  draggable: false,

  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: (el) => (el as HTMLElement).getAttribute('data-rem-id'),
        renderHTML: (attrs) =>
          attrs.id ? { 'data-rem-id': String(attrs.id) } : {},
      },
      collapsed: {
        default: false,
        parseHTML: (el) =>
          (el as HTMLElement).getAttribute('data-collapsed') === 'true',
        renderHTML: (attrs) => ({
          'data-collapsed': String(Boolean(attrs.collapsed)),
        }),
      },
      highlightColor: {
        default: null,
        parseHTML: (el) =>
          (el as HTMLElement).getAttribute('data-highlight-color') || null,
        renderHTML: (attrs) =>
          attrs.highlightColor
            ? { 'data-highlight-color': String(attrs.highlightColor) }
            : {},
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-rem-block]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-rem-block': '' }), 0]
  },

  addNodeView() {
    return ReactNodeViewRenderer(RemBlockView)
  },
})

const UNIQUE_ID_PLUGIN_KEY = new PluginKey('remBlockUniqueId')

export const OutlinerExtension = Extension.create<{
  lastEnterAt: number
}>({
  name: 'outlinerExtension',
  priority: 1000,

  addStorage() {
    return {
      lastEnterAt: 0,
    }
  },

  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const handled = splitRemBlockOnEnter(this.editor)
        if (handled) {
          this.storage.lastEnterAt = performance.now()
        }
        return handled
      },
      Backspace: () => backspaceInRemBlock(this.editor),
      Tab: () => {
        indentSelectedBlocks(this.editor)
        return true
      },
      'Shift-Tab': () => {
        outdentSelectedBlocks(this.editor)
        return true
      },
      'Mod-]': () => {
        indentSelectedBlocks(this.editor)
        return true
      },
      'Mod-[': () => {
        outdentSelectedBlocks(this.editor)
        return true
      },
      'Alt-ArrowUp': () => moveSelectedBlocks(this.editor, -1),
      'Alt-ArrowDown': () => moveSelectedBlocks(this.editor, 1),
      ArrowUp: () => navigateAcrossBlocks(this.editor, 'up'),
      ArrowDown: () => navigateAcrossBlocks(this.editor, 'down'),
    }
  },

  addProseMirrorPlugins() {
    const editor = this.editor
    const storage = this.storage
    return [
      new Plugin({
        key: new PluginKey('remBlockBeforeInput'),
        props: {
          handleDOMEvents: {
            beforeinput: (_view, event) => {
              const inputEvent = event as InputEvent
              if (
                inputEvent.inputType === 'insertParagraph' &&
                !inputEvent.isComposing
              ) {
                inputEvent.preventDefault()
                if (performance.now() - storage.lastEnterAt > 50) {
                  splitRemBlockOnEnter(editor)
                }
                storage.lastEnterAt = 0
                return true
              }
              return false
            },
          },
        },
      }),
      new Plugin({
        key: UNIQUE_ID_PLUGIN_KEY,
        appendTransaction(transactions, _oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged)) return null
          const seen = new Set<string>()
          const tr = newState.tr
          let modified = false

          newState.doc.descendants((node, pos) => {
            if (node.type.name === 'remBlock') {
              const id = node.attrs.id
              if (typeof id !== 'string' || !id || seen.has(id)) {
                const fresh = newId()
                seen.add(fresh)
                tr.setNodeMarkup(pos, undefined, {
                  ...node.attrs,
                  id: fresh,
                })
                modified = true
              } else {
                seen.add(id)
              }
            }
          })

          return modified ? tr : null
        },
      }),
    ]
  },
})
